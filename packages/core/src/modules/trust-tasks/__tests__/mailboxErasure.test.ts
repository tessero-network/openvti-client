/**
 * mailboxErasure.ts: the erasure Trust Tasks' wire shapes (golden, as affinidi-messaging-mediator v0.53.0's bundles
 * define them) and the sequence that erases a phone's account: purge receive, purge send, remove, then forget. The
 * mediator is a fake session; the proof is checked against a real key in the credo row (walletMailbox.credo.test.ts).
 */
import * as transportModule from '../module/VtiMediatorTransport'
import {
  accountRemovePayload,
  answerPayload,
  deleteMailboxData,
  deleteMailboxMessages,
  MailboxRefusal,
  messageDeletePayload,
  parseAccountRemoveAnswer,
  parseMessageDeleteAnswer,
  parsePurgeAnswer,
  purgeSentToContact,
  queuePurgePayload,
} from '../module/mailboxErasure'
import { erasureMessageKey } from '../module/mailboxErasureCopy'
import {
  buildMediatorTask,
  closeWalletMailbox,
  mailboxAccountKey,
  MEDIATOR_ACCOUNT_REMOVE,
  MEDIATOR_ACCOUNT_UPDATE,
  MEDIATOR_MESSAGE_DELETE,
  MEDIATOR_QUEUE_PURGE,
  openWalletMailbox,
  walletMailboxOf,
  WALLET_MAILBOX_RECORD_TYPE,
} from '../module/walletMailbox'

jest.mock('@bifold/trust-tasks', () => ({
  ...jest.requireActual('@bifold/trust-tasks'),
  signDocumentProof: jest.fn(
    async (_agent: unknown, document: Record<string, unknown>, did: string, options?: { proofPurpose?: string }) => ({
      ...document,
      proof: { type: 'DataIntegrityProof', verificationMethod: `${did}#key-1`, proofPurpose: options?.proofPurpose },
    })
  ),
}))

const MEDIATOR = 'did:peer:2.mediator'
const MAILBOX = 'did:peer:2.mailbox'
const PEER_MAILBOX = 'did:peer:2.peer-mailbox'
const ENVELOPE = 'https://trusttasks.org/binding/didcomm/0.1/envelope'
const ERROR = 'https://trusttasks.org/spec/trust-task-error/0.5'

describe('wire shapes (golden)', () => {
  const hash = mailboxAccountKey(MAILBOX)

  test('the account key is the sha256 hex of the DID', () => {
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
  })

  test('queue/purge names the account by hash and the queue; peer and dryRun only when given', () => {
    expect(queuePurgePayload(MAILBOX, 'receive')).toEqual({ did: hash, queue: 'receive' })
    expect(queuePurgePayload(MAILBOX, 'send')).toEqual({ did: hash, queue: 'send' })
    expect(queuePurgePayload(MAILBOX, 'send', { peer: 'p', dryRun: true })).toEqual({
      did: hash,
      queue: 'send',
      peer: 'p',
      dryRun: true,
    })
  })

  test('account/remove carries the hash only', () => {
    expect(accountRemovePayload(MAILBOX)).toEqual({ did: hash })
  })

  test('message/delete takes one to a hundred distinct ids', () => {
    expect(messageDeletePayload(MAILBOX, ['a', 'b', 'a'])).toEqual({ did: hash, msgIds: ['a', 'b'] })
    expect(() => messageDeletePayload(MAILBOX, [])).toThrow()
    expect(() => messageDeletePayload(MAILBOX, Array.from({ length: 101 }, (_, i) => String(i)))).toThrow()
  })

  test('the type URIs are the ones the mediator serves', () => {
    expect(MEDIATOR_QUEUE_PURGE).toBe('https://trusttasks.org/spec/messaging/queue/purge/0.1')
    expect(MEDIATOR_MESSAGE_DELETE).toBe('https://trusttasks.org/spec/messaging/message/delete/0.1')
    expect(MEDIATOR_ACCOUNT_REMOVE).toBe('https://trusttasks.org/spec/messaging/account/remove/0.1')
  })

  test('the document carries issuer, recipient, issuedAt and the error-format ask; the whole document, golden', () => {
    const document = buildMediatorTask({ did: MAILBOX, mediatorDid: MEDIATOR }, MEDIATOR_ACCOUNT_REMOVE, accountRemovePayload(MAILBOX), {
      id: 'urn:uuid:11111111-1111-4111-8111-111111111111',
      issuedAt: '2026-12-03T10:00:00Z',
    })
    expect(document).toEqual({
      id: 'urn:uuid:11111111-1111-4111-8111-111111111111',
      type: 'https://trusttasks.org/spec/messaging/account/remove/0.1',
      issuer: MAILBOX,
      recipient: MEDIATOR,
      issuedAt: '2026-12-03T10:00:00Z',
      'x-errorFormat': 'trust-task-error',
      payload: { did: hash },
    })
  })

  test('a fresh document has a new id and a current issuedAt', () => {
    const a = buildMediatorTask({ did: MAILBOX, mediatorDid: MEDIATOR }, MEDIATOR_QUEUE_PURGE, {})
    const b = buildMediatorTask({ did: MAILBOX, mediatorDid: MEDIATOR }, MEDIATOR_QUEUE_PURGE, {})
    expect(a.id).not.toBe(b.id)
    expect(Math.abs(Date.parse(String(a.issuedAt)) - Date.now())).toBeLessThan(10 * 60 * 1000)
  })
})

describe('answers', () => {
  test('purge counts, remove result and delete results are read from the payload', () => {
    expect(parsePurgeAnswer({ payload: { matched: 3, purged: 3, dryRun: false } })).toEqual({
      matched: 3,
      purged: 3,
      dryRun: false,
    })
    expect(parseAccountRemoveAnswer({ payload: { did: 'x', removed: true } })).toEqual({ removed: true })
    expect(parseMessageDeleteAnswer({ payload: { results: [{ msgId: 'a', deleted: true }] } }).results).toHaveLength(1)
  })

  test('a trust-task-error document is a refusal with its code; a malformed answer is an error', () => {
    const refusal = { type: ERROR, payload: { code: 'messaging/account/remove:unknownAccount', message: 'gone' } }
    expect(() => answerPayload(refusal)).toThrow(MailboxRefusal)
    try {
      answerPayload(refusal)
    } catch (error) {
      expect((error as MailboxRefusal).accountGone).toBe(true)
    }
    expect(() => parsePurgeAnswer({ payload: {} })).toThrow(/no counts/)
    expect(() => parseAccountRemoveAnswer({ payload: {} })).toThrow(/no result/)
  })
})

type Answer = (document: Record<string, unknown>) => Record<string, unknown> | Error

function harness(options: { kept?: boolean; answers?: Partial<Record<string, Answer>>; created?: string[] } = {}) {
  const records: { content: { did: string; mediatorDid: string } }[] =
    options.kept === false ? [] : [{ content: { did: MAILBOX, mediatorDid: MEDIATOR } }]
  const asked: Record<string, unknown>[] = []
  const defaults: Record<string, Answer> = {
    [MEDIATOR_ACCOUNT_UPDATE]: () => ({ payload: { account: { acl: { sendForwarded: true } } } }),
    [MEDIATOR_QUEUE_PURGE]: () => ({ payload: { matched: 2, purged: 2, dryRun: false } }),
    [MEDIATOR_ACCOUNT_REMOVE]: (d) => ({ payload: { did: (d.payload as { did: string }).did, removed: true } }),
  }
  const session = {
    start: jest.fn(async () => undefined),
    stop: jest.fn(async () => undefined),
    forwardForMailbox: jest.fn(async () => ({ id: 'x' })),
    ask: jest.fn(async (document: Record<string, unknown>) => {
      asked.push(document)
      const type = String(document.type)
      const answer = (options.answers?.[type] ?? defaults[type])(document)
      if (answer instanceof Error) throw answer
      return { type: ENVELOPE, body: { type: `${type}#response`, ...answer } } as never
    }),
  }
  const agent = {
    config: { logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() } },
    dids: {
      getCreatedDids: jest.fn(async () => []),
      resolveDidDocument: jest.fn(async (did: string) => ({
        service: [{ serviceEndpoint: { uri: did === 'did:peer:2.contact' ? PEER_MAILBOX : MEDIATOR } }],
      })),
    },
    genericRecords: {
      findAllByQuery: jest.fn(async (q: { type?: string; mediatorDid?: string }) =>
        q.type === WALLET_MAILBOX_RECORD_TYPE ? records.filter((r) => !q.mediatorDid || r.content.mediatorDid === q.mediatorDid) : []
      ),
      save: jest.fn(),
      delete: jest.fn(async (record: unknown) => {
        records.splice(records.indexOf(record as never), 1)
      }),
    },
    modules: { didcomm: { registerOutboundTransport: jest.fn() } },
  } as never
  const openDeps = {
    resolveMediator: async (_a: unknown, did: string) => ({ did, wsEndpoint: 'wss://m.example/ws' }) as never,
    makeSession: () => session,
  }
  const types = () => asked.filter((d) => d.type !== MEDIATOR_ACCOUNT_UPDATE).map((d) => String(d.type).split('/').slice(-3).join('/'))
  return { agent, session, asked, records, openDeps, types }
}

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  jest
    .spyOn(transportModule, 'vtiClientIdentityFromDid')
    .mockImplementation(async (_agent, did) => ({ did, kid: `${did}#key-2` }) as never)
})
afterEach(() => jest.restoreAllMocks())

describe('deleteMailboxData', () => {
  test('success: purge receive, purge send, remove, in that order; each signed, addressed and dated; then forgotten', async () => {
    const h = harness()
    const result = await deleteMailboxData(h.agent, { mediatorDid: MEDIATOR, openDeps: h.openDeps })
    expect(result).toMatchObject({ status: 'deleted', purged: 4, remaining: [] })
    expect(h.types()).toEqual(['queue/purge/0.1', 'queue/purge/0.1', 'account/remove/0.1'])
    const [receive, send, remove] = h.asked.filter((d) => d.type !== MEDIATOR_ACCOUNT_UPDATE)
    expect((receive.payload as { queue: string }).queue).toBe('receive')
    expect((send.payload as { queue: string }).queue).toBe('send')
    expect(remove.payload).toEqual({ did: mailboxAccountKey(MAILBOX) })
    for (const document of [receive, send, remove]) {
      expect(document).toMatchObject({ issuer: MAILBOX, recipient: MEDIATOR })
      expect(typeof document.issuedAt).toBe('string')
      expect(document.proof).toMatchObject({ proofPurpose: 'authentication', verificationMethod: `${MAILBOX}#key-1` })
    }
    // the session is closed and the kept mailbox forgotten: the app does not sign in as the erased DID again
    expect(h.session.stop).toHaveBeenCalled()
    expect(walletMailboxOf(h.agent)).toBeUndefined()
    expect(h.records).toHaveLength(0)
  })

  test('nothing is sent when no mediator is named', async () => {
    const h = harness()
    expect(await deleteMailboxData(h.agent, { mediatorDid: undefined })).toMatchObject({ status: 'nothing', reason: 'no-mediator' })
    expect(await deleteMailboxData(h.agent, { mediatorDid: '  ' })).toMatchObject({ status: 'nothing' })
    expect(h.session.start).not.toHaveBeenCalled()
    expect(h.asked).toHaveLength(0)
  })

  test('a phone that never kept a mailbox is not signed up to be erased', async () => {
    const h = harness({ kept: false })
    expect(await deleteMailboxData(h.agent, { mediatorDid: MEDIATOR, openDeps: h.openDeps })).toMatchObject({
      status: 'nothing',
      reason: 'no-mailbox',
    })
    expect(h.session.start).not.toHaveBeenCalled()
  })

  test('offline: the mailbox cannot be opened; nothing is discarded locally', async () => {
    const h = harness()
    const openDeps = { ...h.openDeps, makeSession: () => ({ ...h.session, start: jest.fn(async () => { throw new Error('socket closed') }) }) }
    const result = await deleteMailboxData(h.agent, { mediatorDid: MEDIATOR, openDeps })
    expect(result.status).toBe('failed')
    expect(h.records).toHaveLength(1)
    expect(erasureMessageKey(result)).toBe('DeleteMyData.Failed')
  })

  test('no answer to a purge: failed, unreachable, nothing removed, nothing forgotten', async () => {
    const h = harness({ answers: { [MEDIATOR_QUEUE_PURGE]: () => new Error('did not answer within 15000 ms') } })
    const result = await deleteMailboxData(h.agent, { mediatorDid: MEDIATOR, openDeps: h.openDeps })
    expect(result).toMatchObject({ status: 'failed', purged: 0 })
    expect(result.steps.purgeReceive).toMatchObject({ status: 'failed', reachable: false })
    expect(h.types()).toEqual(['queue/purge/0.1'])
    expect(h.records).toHaveLength(1)
    expect(erasureMessageKey(result)).toBe('DeleteMyData.Failed')
  })

  test('a failed remove after both purges is partial, says so with the plan wording, and keeps the mailbox for a retry', async () => {
    const h = harness({ answers: { [MEDIATOR_ACCOUNT_REMOVE]: () => new Error('did not answer') } })
    const result = await deleteMailboxData(h.agent, { mediatorDid: MEDIATOR, openDeps: h.openDeps })
    expect(result.status).toBe('partial')
    expect(result.remaining).toEqual(['removeAccount', 'forgetLocal'])
    expect(erasureMessageKey(result)).toBe('DeleteMyData.PartialRemove')
    expect(h.records).toHaveLength(1)
    expect(walletMailboxOf(h.agent)).toBeDefined()
    await closeWalletMailbox(h.agent)
  })

  test('retry after that partial finishes the job: the purges find nothing, the remove goes, the record goes', async () => {
    let removes = 0
    const h = harness({
      answers: {
        [MEDIATOR_ACCOUNT_REMOVE]: (d) =>
          ++removes === 1 ? new Error('did not answer') : { payload: { did: (d.payload as { did: string }).did, removed: true } },
        [MEDIATOR_QUEUE_PURGE]: () => ({ payload: { matched: 0, purged: 0, dryRun: false } }),
      },
    })
    expect((await deleteMailboxData(h.agent, { mediatorDid: MEDIATOR, openDeps: h.openDeps })).status).toBe('partial')
    expect((await deleteMailboxData(h.agent, { mediatorDid: MEDIATOR, openDeps: h.openDeps })).status).toBe('deleted')
    expect(h.records).toHaveLength(0)
    // and a third call finds nothing kept and sends nothing
    const before = h.asked.length
    expect(await deleteMailboxData(h.agent, { mediatorDid: MEDIATOR, openDeps: h.openDeps })).toMatchObject({ status: 'nothing' })
    expect(h.asked).toHaveLength(before)
  })

  test('unknownAccount means it is already gone: counted as done, then forgotten', async () => {
    const gone = () => ({ type: ERROR, payload: { code: 'messaging/queue/purge:unknownAccount', message: 'no account' } })
    const goneRemove = () => ({ type: ERROR, payload: { code: 'messaging/account/remove:unknownAccount', message: 'no account' } })
    const h = harness({ answers: { [MEDIATOR_QUEUE_PURGE]: gone, [MEDIATOR_ACCOUNT_REMOVE]: goneRemove } })
    expect(await deleteMailboxData(h.agent, { mediatorDid: MEDIATOR, openDeps: h.openDeps })).toMatchObject({ status: 'deleted' })
    expect(h.records).toHaveLength(0)
  })

  test('a refusal (permission) is a failure the mediator answered: reachable, with its code', async () => {
    const refuse = () => ({ type: ERROR, payload: { code: 'permissionDenied', message: 'no', retryable: false } })
    const h = harness({ answers: { [MEDIATOR_QUEUE_PURGE]: refuse } })
    const result = await deleteMailboxData(h.agent, { mediatorDid: MEDIATOR, openDeps: h.openDeps })
    expect(result.steps.purgeReceive).toMatchObject({ status: 'failed', reachable: true, code: 'permissionDenied' })
    expect(erasureMessageKey(result)).toBe('DeleteMyData.FailedRefused')
  })

  test('a failure to forget the record locally after the remove is partial and retry-safe', async () => {
    const h = harness()
    ;(h.agent as unknown as { genericRecords: { delete: jest.Mock } }).genericRecords.delete.mockRejectedValueOnce(new Error('store busy'))
    const result = await deleteMailboxData(h.agent, { mediatorDid: MEDIATOR, openDeps: h.openDeps })
    expect(result.status).toBe('partial')
    expect(result.remaining).toEqual(['forgetLocal'])
    expect(erasureMessageKey(result)).toBe('DeleteMyData.PartialLocal')
  })

  test('a mailbox that is already open is used, not opened again', async () => {
    const h = harness()
    await openWalletMailbox(h.agent, MEDIATOR, h.openDeps)
    expect(h.session.start).toHaveBeenCalledTimes(1)
    await deleteMailboxData(h.agent, { mediatorDid: MEDIATOR, openDeps: h.openDeps })
    expect(h.session.start).toHaveBeenCalledTimes(1)
  })
})

describe('deleteMailboxMessages and purgeSentToContact', () => {
  test('message/delete is asked with the account hash and the ids', async () => {
    const h = harness({
      answers: { [MEDIATOR_MESSAGE_DELETE]: () => ({ payload: { results: [{ msgId: 'a', deleted: true }] } }) },
    })
    const mailbox = await openWalletMailbox(h.agent, MEDIATOR, h.openDeps)
    const answer = await deleteMailboxMessages(h.agent, mailbox, ['a'])
    expect(answer.results).toEqual([{ msgId: 'a', deleted: true }])
    expect(h.asked.at(-1)?.payload).toEqual({ did: mailboxAccountKey(MAILBOX), msgIds: ['a'] })
    await closeWalletMailbox(h.agent)
  })

  test("a removed contact: the send queue is purged for that contact's mailbox only", async () => {
    const h = harness()
    await openWalletMailbox(h.agent, MEDIATOR, h.openDeps)
    expect(await purgeSentToContact(h.agent, 'did:peer:2.contact')).toBe(2)
    expect(h.asked.at(-1)?.payload).toEqual({
      did: mailboxAccountKey(MAILBOX),
      queue: 'send',
      peer: mailboxAccountKey(PEER_MAILBOX),
    })
    await closeWalletMailbox(h.agent)
  })

  test('with no open mailbox, or no contact DID, or a failing relay, nothing is asked or thrown', async () => {
    const h = harness({ answers: { [MEDIATOR_QUEUE_PURGE]: () => new Error('offline') } })
    expect(await purgeSentToContact(h.agent, 'did:peer:2.contact')).toBeUndefined()
    expect(h.asked).toHaveLength(0)
    await openWalletMailbox(h.agent, MEDIATOR, h.openDeps)
    expect(await purgeSentToContact(h.agent, undefined)).toBeUndefined()
    expect(await purgeSentToContact(h.agent, 'did:peer:2.contact')).toBeUndefined()
    await closeWalletMailbox(h.agent)
  })
})
