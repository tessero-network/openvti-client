/**
 * Making this phone wakeable by its agent (docs/plans/push-notifications-plan.md
 * §4.4, step 1.5): after the phone is registered as a device of its agent,
 *
 * 1. read this phone's platform push token;
 * 2. register it with the push gateway (`push/register`), which returns an
 *    opaque handle;
 * 3. give the handle to the agent (`device/set-wake`), which provisions the
 *    gateway itself, asking it to allow the gateway too as a trigger;
 * 4. give the same handle to the mediator (RFC 0734 `set-device-info`), whose
 *    push webhook is the gateway: a message queued for this phone rings it
 *    (docs/plans/peer-message-notifications-plan.md §3).
 *
 * Off unless a build names a gateway (`PUSH_GATEWAY_URL`): nothing about push is
 * baked into a shipped build. The agent never sees the token, and a locked or
 * closed app shows only generic text when woken (plan §2); this module does
 * not handle wakes.
 */
import { registerWithGateway, unregisterPush, type GatewayWakeHandle, type PushRegistration } from './pushGateway'

export interface PushWakeDeps {
  /** The gateway's HTTPS base URL; empty or undefined means push is off. */
  gatewayUrl?: string
  /** The DID of the agent this phone is linked to, or undefined when it is not linked. */
  agentDid(): string | undefined
  /** This phone's platform push token, or undefined when there is none (permission denied, no services). */
  pushRegistration(): Promise<PushRegistration | undefined>
  /**
   * The wallet mailbox mediator's DID, when a build names one (`MAILBOX_MEDIATOR_DID`): suggested to the agent as a
   * trigger, so the gateway's allowlist admits that mediator's `push/wake` for a message waiting at the mailbox.
   */
  mailboxMediatorDid?: string
  /**
   * Leave the handle at the wallet mailbox's mediator (`messaging/wake/set`, bifold `setMailboxWakeHandle`), so a
   * sender's wake request there rings this phone. Best effort, reported in the outcome; absent when no mailbox is
   * wired.
   */
  setMailboxWake?(wake: GatewayWakeHandle): Promise<boolean>
  /** `device/set-wake` on the linked agent. */
  setWake(
    wake: GatewayWakeHandle,
    opts: { pushPlatform: PushRegistration['platform']; suggestedTriggers?: string[] }
  ): Promise<{ pushCapable: boolean; allowedTriggers?: string[] }>
  /**
   * RFC 0734 `set-device-info` to this phone's mediator, with the handle. Its
   * failure is reported in the outcome, never thrown: approvals still ring.
   */
  setMediatorDeviceInfo?(info: { handle: string; platform: PushRegistration['platform'] }): Promise<void>
  register?: typeof registerWithGateway
  /**
   * The handle each agent was given, and for which token. The gateway mints a
   * new handle at every `push/register`, keeps them, and refuses a token past
   * a few (GATEWAY_MAX_HANDLES_PER_TOKEN, 4): registering at every link,
   * switch or toggle would soon leave a new agent unable to wake the phone.
   * So a handle is registered once per agent and token, and given again.
   */
  handles?: WakeHandleStore
  now?: () => number
}

/** One agent's handle, and a fingerprint of the token it was made for. */
export interface KeptWakeHandle {
  tokenKey: string
  handle: GatewayWakeHandle
  /** When the gateway minted it (ms). Absent on a handle kept before this was recorded. */
  mintedAt?: number
  /**
   * When the agent first answered set-wake with it as wakeable (ms). Only then
   * has the agent provisioned it at the gateway; until then the gateway sweeps
   * it an hour after it was minted.
   */
  provisionedAt?: number
}

export interface WakeHandleStore {
  get(agentDid: string): Promise<KeptWakeHandle | undefined>
  set(agentDid: string, kept: KeptWakeHandle): Promise<void>
}

/**
 * How long a handle the agent has not yet confirmed may be given again before
 * a fresh one is registered. The gateway sweeps a handle that is still
 * unprovisioned an hour after it was minted (vti-push-gateway e542a9d7
 * store.rs:26-30, 528-541); a provisioned one is never swept. Kept inside the
 * hour so a retry never sends a handle the gateway has dropped, and so a failed
 * try does not cost one of the token's few handles every time.
 */
export const UNCONFIRMED_HANDLE_REUSE_MS = 50 * 60 * 1000

/** Whether a kept handle may be given to the agent again, rather than registering a new one. */
export function reusableHandle(kept: KeptWakeHandle | undefined, tokenKey: string, now: number): boolean {
  if (!kept || kept.tokenKey !== tokenKey) return false
  if (kept.provisionedAt !== undefined) return true
  // Kept before mintedAt was recorded: it was given to the agent at once, and
  // nearly always provisioned. Registering again would spend a handle per agent.
  if (kept.mintedAt === undefined) return true
  return now - kept.mintedAt < UNCONFIRMED_HANDLE_REUSE_MS
}

/**
 * A fingerprint of a push token, so a handle is known to be for this token
 * without keeping the token itself (FNV-1a, 32 bits: telling one token from
 * the next, not a secret).
 */
export function tokenKeyOf(registration: PushRegistration): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < registration.token.length; i++) {
    hash ^= registration.token.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return `${registration.platform}:${hash.toString(16).padStart(8, '0')}`
}

export type PushWakeOutcome =
  | { status: 'off' }
  | { status: 'notLinked' }
  | { status: 'noToken' }
  | {
      status: 'wakeable'
      handle: GatewayWakeHandle
      allowedTriggers?: string[]
      /** Whether the mediator was given the handle, so a waiting message rings this phone. */
      messages?: 'set' | 'failed'
      /** Whether the wallet mailbox's mediator holds the handle and can ring its gateway (`wakeCapable`). */
      mailbox?: 'set' | 'failed'
    }
  | { status: 'notWakeable'; handle: GatewayWakeHandle }

/**
 * Make this phone wakeable by its agent. Call it after the phone is registered
 * as a device, and again whenever the platform token changes: a new token gets
 * a new handle, and the agent replaces the old one. Refusals from the gateway
 * or the agent are thrown for the caller to log; they never block the app.
 */
export async function enablePushWake(deps: PushWakeDeps): Promise<PushWakeOutcome> {
  const gatewayUrl = deps.gatewayUrl?.trim()
  if (!gatewayUrl) return { status: 'off' }
  const agentDid = deps.agentDid()
  if (!agentDid) return { status: 'notLinked' }
  const registration = await deps.pushRegistration()
  if (!registration) return { status: 'noToken' }

  // The handle this agent already has for this token, else a new one.
  const now = (deps.now ?? Date.now)()
  const tokenKey = tokenKeyOf(registration)
  const kept = await deps.handles?.get(agentDid).catch(() => undefined)
  const reuse = kept && reusableHandle(kept, tokenKey, now) ? kept : undefined
  const handle = reuse?.handle ?? (await (deps.register ?? registerWithGateway)(gatewayUrl, registration, agentDid))
  if (!handle.gateway.startsWith('did:')) {
    // An agent wakes only a gateway named by a DID; one without an identity
    // answers with its URL, and set-wake would record a channel nothing uses.
    throw new Error('push gateway has no DID identity, so the agent could not wake this phone through it')
  }
  const record: KeptWakeHandle = reuse ?? { tokenKey, handle, mintedAt: now }
  // Kept before set-wake, so a retry after a failed one gives the same handle
  // (within UNCONFIRMED_HANDLE_REUSE_MS) instead of spending another.
  if (!reuse) await deps.handles?.set(agentDid, record).catch(() => undefined)
  // The gateway as a trigger too: it rings this handle for the mediator's
  // waiting messages, and only if the agent allows it here. The wallet
  // mailbox's mediator as well, when a build names one: it rings this handle
  // on a sender's wake request for mail waiting at the mailbox, and the
  // gateway admits it only if the agent allows it here.
  const channel = await deps.setWake(handle, {
    pushPlatform: registration.platform,
    suggestedTriggers: deps.mailboxMediatorDid ? [handle.gateway, deps.mailboxMediatorDid] : [handle.gateway],
  })
  if (!channel.pushCapable) return { status: 'notWakeable', handle }
  if (record.provisionedAt === undefined) {
    await deps.handles?.set(agentDid, { ...record, provisionedAt: now }).catch(() => undefined)
  }
  const outcome: PushWakeOutcome = { status: 'wakeable', handle, allowedTriggers: channel.allowedTriggers }
  if (deps.setMediatorDeviceInfo) {
    outcome.messages = await deps
      .setMediatorDeviceInfo({ handle: handle.handle, platform: registration.platform })
      .then(
        () => 'set' as const,
        () => 'failed' as const
      )
  }
  if (deps.setMailboxWake) {
    outcome.mailbox = await deps.setMailboxWake(handle).then(
      (wakeCapable) => (wakeCapable ? ('set' as const) : ('failed' as const)),
      () => 'failed' as const
    )
  }
  return outcome
}

/** The kept handles, as {@link unregisterPushHandles} needs them: look one up, forget it, list whose are kept. */
export interface UnregisterHandleStore {
  get(agentDid: string): Promise<KeptWakeHandle | undefined>
  remove(agentDid: string): Promise<void>
  agents(): Promise<string[]>
}

export interface PushUnregisterDeps {
  /** The gateway's HTTPS base URL; empty or undefined means push is off and nothing is sent. */
  gatewayUrl?: string
  handles: UnregisterHandleStore
  /**
   * This phone's current platform token, read without starting anything (never minting one): the gateway wants the
   * token a handle was registered with, and the phone keeps only a fingerprint of it.
   */
  currentRegistration(): Promise<PushRegistration | undefined>
  unregister?: typeof unregisterPush
  /** Never given a token. */
  log(message: string, data?: Record<string, unknown>): void
}

/** Which handles to withdraw: every one this phone holds, or the ones kept for these agents. */
export type UnregisterScope = 'all' | { agents: string[] }

/**
 * What a run did. `gone` handles are forgotten here too; `kept` ones stay on the phone for a later try (the gateway
 * could not be reached or asked, or the token has since changed so the handle cannot be proven).
 */
export type PushUnregisterOutcome =
  | { status: 'off' }
  | { status: 'ran'; gone: number; kept: number; note?: 'noToken' | 'unsupported' | 'rateLimited' | 'unreachable' }

// One run at a time: a switch turned off and an unlink that land together would otherwise both send the same request.
let unregisterQueue: Promise<unknown> = Promise.resolve()

/**
 * Ask the gateway to forget this phone's handles and tokens (`push/unregister/0.2`), then drop the local record of each
 * one it answered for. The wake channel at the agent (`device/set-wake`, empty) is a separate step the caller keeps.
 *
 * Best effort, and never throws or waits long: a person's action (turning notifications off, wiping, unlinking)
 * never depends on it. Idempotent: a handle is sent only while it is still kept, and the gateway answers the same
 * whether or not it held it. A failure leaves the record for the next run; the app has no retry queue of its own,
 * so a later run happens only when one of those actions is taken again (the gateway's idle sweep, when a deployment
 * sets one, is the backstop). A gateway without the task (`unsupportedType`) is not asked again in the same run.
 */
export function unregisterPushHandles(
  deps: PushUnregisterDeps,
  scope: UnregisterScope = 'all'
): Promise<PushUnregisterOutcome> {
  const run = unregisterQueue.then(() => runUnregister(deps, scope))
  unregisterQueue = run.catch(() => undefined)
  return run
}

async function runUnregister(deps: PushUnregisterDeps, scope: UnregisterScope): Promise<PushUnregisterOutcome> {
  const gatewayUrl = deps.gatewayUrl?.trim()
  if (!gatewayUrl) return { status: 'off' }
  const outcome = { status: 'ran' as const, gone: 0, kept: 0 } as PushUnregisterOutcome & { status: 'ran' }
  try {
    const agents = scope === 'all' ? await deps.handles.agents() : scope.agents
    const pending: { agentDid: string; kept: KeptWakeHandle }[] = []
    for (const agentDid of agents) {
      const kept = await deps.handles.get(agentDid).catch(() => undefined)
      if (kept) pending.push({ agentDid, kept })
    }
    if (pending.length === 0) return outcome
    const registration = await deps.currentRegistration().catch(() => undefined)
    if (!registration) {
      outcome.kept = pending.length
      outcome.note = 'noToken'
      deps.log('push unregister: no token to prove the handles with', { handles: pending.length })
      return outcome
    }
    const tokenKey = tokenKeyOf(registration)
    const send = deps.unregister ?? unregisterPush
    for (const { agentDid, kept } of pending) {
      if (kept.tokenKey !== tokenKey) {
        // Registered with another token than this phone holds now: the gateway cannot be given what it asks for.
        outcome.kept += 1
        continue
      }
      try {
        const result = await send(gatewayUrl, {
          handle: kept.handle.handle,
          platform: registration.platform,
          token: registration.token,
        })
        if (result.status === 'gone') {
          await deps.handles.remove(agentDid).catch(() => undefined)
          outcome.gone += 1
          continue
        }
        // The gateway cannot or will not say now: leave this one and the rest for a later run.
        outcome.kept += pending.length - outcome.gone - outcome.kept
        outcome.note = result.status
        break
      } catch (e) {
        // Not reachable (or refused as malformed): the same gateway would make every other wait as long.
        outcome.kept += pending.length - outcome.gone - outcome.kept
        outcome.note = 'unreachable'
        deps.log('push unregister: failed', { error: e instanceof Error ? e.message : String(e) })
        break
      }
    }
  } catch (e) {
    deps.log('push unregister: failed', { error: e instanceof Error ? e.message : String(e) })
    outcome.note = 'unreachable'
  }
  deps.log('push unregister', { gone: outcome.gone, kept: outcome.kept, note: outcome.note })
  return outcome
}
