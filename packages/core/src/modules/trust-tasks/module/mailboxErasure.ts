import type { Agent } from '@credo-ts/core'

import { releaseWarn } from './releaseLog'
import {
  askMediator,
  closeWalletMailbox,
  forgetKeptMailbox,
  keptMailboxDid,
  mailboxAccountKey,
  mailboxNamedBy,
  MEDIATOR_ACCOUNT_REMOVE,
  MEDIATOR_MESSAGE_DELETE,
  MEDIATOR_QUEUE_PURGE,
  openWalletMailbox,
  walletMailboxOf,
  type OpenWalletMailboxDeps,
  type WalletMailbox,
} from './walletMailbox'

/**
 * mailboxErasure: what a phone may ask its mailbox's mediator to erase, as the affinidi mediator v0.53.0 serves it
 * (`messaging/queue/purge/0.1`, `messaging/message/delete/0.1`, `messaging/account/remove/0.1`; each needs `recipient`,
 * `issuedAt` and a proof by the mailbox DID, all carried by `askMediator`, the signer `account/update` already uses).
 * The payload names the account by the sha256 hex of its DID (`mailboxAccountKey`), as every account task does.
 *
 * A full self-erasure is `queue/purge` send, `queue/purge` receive, then `account/remove`. The send queue goes first
 * because `account/remove` leaves the copies the account sent, sitting in other accounts' queues, alone.
 *
 * What stays after it (privacy-compliance-plan.md section 3.3): messages already collected by other people, copies on
 * other phones, a session record until its expiry, and the DID's ability to sign up again (open sign-up). Hence the
 * kept mailbox DID is forgotten here, so this phone never signs in as it again.
 */

export type MailboxQueue = 'receive' | 'send'

/** `messaging/queue/purge/0.1` payload. `did` is the account's hash; `peer` limits it to one counterparty's hash. */
export const queuePurgePayload = (
  did: string,
  queue: MailboxQueue,
  options: { peer?: string; dryRun?: boolean } = {}
): Record<string, unknown> => ({
  did: mailboxAccountKey(did),
  queue,
  ...(options.peer ? { peer: options.peer } : {}),
  ...(options.dryRun ? { dryRun: true } : {}),
})

/** `messaging/message/delete/0.1` payload: one to a hundred message ids in the account's own queues. */
export const messageDeletePayload = (did: string, msgIds: string[]): Record<string, unknown> => {
  if (msgIds.length < 1 || msgIds.length > 100) throw new Error('message/delete takes 1 to 100 message ids')
  return { did: mailboxAccountKey(did), msgIds: [...new Set(msgIds)] }
}

/** `messaging/account/remove/0.1` payload. */
export const accountRemovePayload = (did: string): Record<string, unknown> => ({ did: mailboxAccountKey(did) })

/** The mediator answered, and said no: its `trust-task-error` code, and whether asking again could help. */
export class MailboxRefusal extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable: boolean
  ) {
    super(message)
    this.name = 'MailboxRefusal'
  }
  /** The account is not there: for an erasure, that is the state wanted. */
  get accountGone(): boolean {
    return this.code.endsWith(':unknownAccount')
  }
}

/** The answer's payload; throws {@link MailboxRefusal} for a `trust-task-error` document. */
export function answerPayload(answer: Record<string, unknown>): Record<string, unknown> {
  const payload = (answer.payload ?? {}) as Record<string, unknown>
  if (String(answer.type ?? '').includes('/trust-task-error/')) {
    throw new MailboxRefusal(
      typeof payload.code === 'string' ? payload.code : 'unknown',
      typeof payload.message === 'string' ? payload.message : 'the mediator refused the task',
      payload.retryable === true
    )
  }
  return payload
}

export interface PurgeAnswer {
  matched: number
  purged: number
  dryRun: boolean
}

export function parsePurgeAnswer(answer: Record<string, unknown>): PurgeAnswer {
  const payload = answerPayload(answer)
  if (typeof payload.purged !== 'number' || typeof payload.matched !== 'number')
    throw new Error('the mediator answered queue/purge with no counts')
  return { matched: payload.matched, purged: payload.purged, dryRun: payload.dryRun === true }
}

export function parseAccountRemoveAnswer(answer: Record<string, unknown>): { removed: boolean } {
  const payload = answerPayload(answer)
  if (typeof payload.removed !== 'boolean') throw new Error('the mediator answered account/remove with no result')
  return { removed: payload.removed }
}

export interface MessageDeleteAnswer {
  results: { msgId: string; deleted: boolean; reason?: string }[]
}

export function parseMessageDeleteAnswer(answer: Record<string, unknown>): MessageDeleteAnswer {
  const payload = answerPayload(answer)
  if (!Array.isArray(payload.results)) throw new Error('the mediator answered message/delete with no results')
  return { results: payload.results as MessageDeleteAnswer['results'] }
}

/** Delete these messages from the open mailbox's own queues (`messaging/message/delete`). */
export async function deleteMailboxMessages(
  agent: Agent,
  mailbox: WalletMailbox,
  msgIds: string[]
): Promise<MessageDeleteAnswer> {
  return parseMessageDeleteAnswer(
    await askMediator(agent, mailbox, MEDIATOR_MESSAGE_DELETE, messageDeletePayload(mailbox.did, msgIds))
  )
}

export type ErasureStep = 'purgeReceive' | 'purgeSend' | 'removeAccount' | 'forgetLocal'

export type StepOutcome =
  | { status: 'done'; purged?: number }
  | { status: 'failed'; reason: string; code?: string; reachable: boolean }

/**
 * - `deleted`: the account and its queues are gone and this phone forgot it.
 * - `partial`: some steps ran, some did not; `remaining` says which. Safe to run again.
 * - `failed`: nothing was done; `reachable` on a step says whether the mediator answered at all.
 * - `nothing`: there is nothing to erase, and nothing was sent: no mediator named by this build, or no mailbox kept
 *   (never opened, or already erased).
 */
export interface MailboxErasureResult {
  status: 'deleted' | 'partial' | 'failed' | 'nothing'
  steps: Partial<Record<ErasureStep, StepOutcome>>
  /** Messages removed from the two queues. */
  purged: number
  /** Steps still to do. */
  remaining: ErasureStep[]
  /** Why `nothing`. */
  reason?: 'no-mediator' | 'no-mailbox'
}

export interface DeleteMailboxDataDeps {
  /** The mailbox mediator this build names (`MAILBOX_MEDIATOR_DID`); undefined or blank: nothing is sent. */
  mediatorDid: string | undefined
  /** Passed to `openWalletMailbox` when the mailbox is not open (tests give a fake session). */
  openDeps?: OpenWalletMailboxDeps
}

const failure = (error: unknown): StepOutcome => {
  if (error instanceof MailboxRefusal)
    return { status: 'failed', reason: error.message, code: error.code, reachable: true }
  // A timeout, a closed socket or a problem-report: the answer did not come, or is no Trust Task answer.
  return { status: 'failed', reason: (error as Error)?.message ?? String(error), reachable: false }
}

/**
 * Erase this phone's account at its mailbox mediator, then forget it locally. Idempotent and safe to repeat: a step
 * the mediator reports as already done (`unknownAccount`, nothing to purge) counts as done, nothing is forgotten
 * locally until the account is gone, and a second call after success finds no kept mailbox and sends nothing.
 *
 * Never opens a mailbox that was never kept (that would register a new account to erase it), and never opens one again
 * after the account is removed: the session is closed and the kept DID forgotten before this returns.
 */
export async function deleteMailboxData(agent: Agent, deps: DeleteMailboxDataDeps): Promise<MailboxErasureResult> {
  const mediatorDid = deps.mediatorDid?.trim()
  const steps: MailboxErasureResult['steps'] = {}
  let purged = 0
  const result = (status: MailboxErasureResult['status'], reason?: MailboxErasureResult['reason']) => {
    const order: ErasureStep[] = ['purgeReceive', 'purgeSend', 'removeAccount', 'forgetLocal']
    const remaining = status === 'nothing' ? [] : order.filter((step) => steps[step]?.status !== 'done')
    return { status, steps, purged, remaining: status === 'deleted' ? [] : remaining, reason }
  }
  if (!mediatorDid) return result('nothing', 'no-mediator')
  if (!(await keptMailboxDid(agent, mediatorDid))) return result('nothing', 'no-mailbox')

  let mailbox = walletMailboxOf(agent)
  if (mailbox?.mediatorDid !== mediatorDid) {
    try {
      mailbox = await openWalletMailbox(agent, mediatorDid, deps.openDeps)
    } catch (error) {
      steps.purgeReceive = failure(error)
      return result('failed')
    }
  }
  const open = mailbox

  const purge = async (step: 'purgeReceive' | 'purgeSend', queue: MailboxQueue): Promise<boolean> => {
    try {
      const answer = parsePurgeAnswer(await askMediator(agent, open, MEDIATOR_QUEUE_PURGE, queuePurgePayload(open.did, queue)))
      purged += answer.purged
      steps[step] = { status: 'done', purged: answer.purged }
      return true
    } catch (error) {
      if (error instanceof MailboxRefusal && error.accountGone) {
        steps[step] = { status: 'done', purged: 0 }
        return true
      }
      steps[step] = failure(error)
      return false
    }
  }

  if (!(await purge('purgeReceive', 'receive')) || !(await purge('purgeSend', 'send'))) {
    return result(Object.values(steps).some((s) => s.status === 'done') ? 'partial' : 'failed')
  }

  try {
    const { removed } = parseAccountRemoveAnswer(
      await askMediator(agent, open, MEDIATOR_ACCOUNT_REMOVE, accountRemovePayload(open.did))
    )
    // `removed: false` is an account that was already gone.
    steps.removeAccount = { status: 'done' }
    if (!removed) releaseWarn('[TrustTasks:MailboxErasure] account/remove answered removed:false; treated as already gone')
  } catch (error) {
    if (error instanceof MailboxRefusal && error.accountGone) steps.removeAccount = { status: 'done' }
    else {
      steps.removeAccount = failure(error)
      return result('partial')
    }
  }

  // The account is gone: stop signing in as it (a kept-open session would reconnect and sign the DID up again),
  // then forget the DID so the next open mints a new one.
  try {
    await closeWalletMailbox(agent)
    await forgetKeptMailbox(agent, mediatorDid)
    steps.forgetLocal = { status: 'done' }
  } catch (error) {
    steps.forgetLocal = failure(error)
    return result('partial')
  }
  return result('deleted')
}

/**
 * When a contact is removed: purge, from this phone's send queue, what it sent that contact's mailbox and the
 * contact has not collected (`queue/purge` send with `peer`). Best effort and silent: the contact's removal never
 * waits on, or fails because of, the mediator. Does nothing when no mailbox is open or the contact's mailbox cannot be
 * found. Returns the number purged, or undefined when nothing was asked or the ask failed.
 */
export async function purgeSentToContact(agent: Agent, theirDid: string | undefined): Promise<number | undefined> {
  const mailbox = walletMailboxOf(agent)
  if (!mailbox || !theirDid) return undefined
  try {
    const theirMailbox = await mailboxNamedBy(agent, theirDid)
    if (!theirMailbox) return undefined
    const answer = parsePurgeAnswer(
      await askMediator(
        agent,
        mailbox,
        MEDIATOR_QUEUE_PURGE,
        queuePurgePayload(mailbox.did, 'send', { peer: mailboxAccountKey(theirMailbox) })
      )
    )
    return answer.purged
  } catch (error) {
    releaseWarn(`[TrustTasks:MailboxErasure] sent messages for a removed contact were not purged: ${(error as Error).message}`)
    return undefined
  }
}
