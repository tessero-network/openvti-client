/**
 * The phone's side of a push wake-up gateway (OpenVTC vti-push-gateway): it
 * registers this phone's platform push token and gets back an opaque wake
 * handle, which the phone then gives its agent (`device/set-wake`). See
 * docs/plans/push-notifications-plan.md §4.4.
 *
 * Registration goes over HTTPS: it is the gateway's one anonymous task, it
 * needs no proof, and HTTPS is the only transport the gateway rate-limits per
 * source for it (vti-push-gateway README, "Who can spend the record").
 */

export const PUSH_REGISTER_TASK = 'https://trusttasks.org/spec/push/register/0.2'

/**
 * `push/unregister/0.2`: a local Trust Task of the gateway patch set (not in the
 * registry; gateway/patches/README.md, patch 0005). The phone names its handle
 * and proves it holds the token by sending it.
 */
export const PUSH_UNREGISTER_TASK = 'https://trusttasks.org/spec/push/unregister/0.2'

/** A platform push token, as `push/register/0.2` carries it. */
export type PushRegistration =
  | { platform: 'apns'; token: string; topic: string; environment: 'sandbox' | 'production' }
  | { platform: 'fcm'; token: string }

/** The gateway's answer: where to send wakes, and this phone's handle there. */
export interface GatewayWakeHandle {
  /** The gateway's DID, when it has an identity; agents wake only a gateway named by a DID. */
  gateway: string
  handle: string
}

/**
 * The gateway refused the registration. `code` is the Trust Task error code:
 * `permissionDenied` when the gateway does not serve this phone's agent,
 * `taskFailed` when it has no sender for the platform or is at a limit.
 */
export class PushGatewayRefusal extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
    this.name = 'PushGatewayRefusal'
  }
}

/**
 * The gateway refused because this push token already has as many handles as
 * it keeps (GATEWAY_MAX_HANDLES_PER_TOKEN, 4 by default): no new agent can be
 * given a wake channel until old handles lapse (an hour after they are
 * unprovisioned) or the token changes.
 */
export function isHandleLimitRefusal(error: unknown): boolean {
  // vti-push-gateway e542a9d7: `taskFailed`, "task failed: too many handles
  // for this push token" (store.rs:129, api.rs:388-398). `taskFailed` alone
  // also covers a platform with no sender and the gateway's other limits.
  return (
    error instanceof PushGatewayRefusal &&
    error.code === 'taskFailed' &&
    /too many handles for this push token/i.test(error.message)
  )
}

type Fetch = (
  input: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }
) => Promise<{
  ok: boolean
  status: number
  text(): Promise<string>
}>

function newId(): string {
  const bytes = new Uint8Array(16)
  for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `urn:uuid:${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/**
 * Register this phone's push token with the gateway at `gatewayUrl`, naming
 * the agent that will provision and wake it. Returns the wake handle; throws
 * {@link PushGatewayRefusal} when the gateway refuses, and a plain Error when
 * it cannot be reached or answers something unreadable.
 */
export async function registerWithGateway(
  gatewayUrl: string,
  registration: PushRegistration,
  controllerVtaDid: string,
  fetchImpl: Fetch = fetch as unknown as Fetch
): Promise<GatewayWakeHandle> {
  const url = `${gatewayUrl.replace(/\/+$/, '')}/trust-tasks`
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      id: newId(),
      type: PUSH_REGISTER_TASK,
      payload: { registration, controllerVtaDid },
    }),
  })
  const text = await response.text()
  let doc: { type?: unknown; payload?: Record<string, unknown> }
  try {
    doc = JSON.parse(text)
  } catch {
    throw new Error(`push gateway answered ${response.status} with no Trust Task document`)
  }
  const payload = doc.payload ?? {}
  if (typeof doc.type === 'string' && doc.type.includes('trust-task-error')) {
    const code = typeof payload.code === 'string' ? payload.code : 'unknown'
    const message = typeof payload.message === 'string' ? payload.message : 'refused'
    throw new PushGatewayRefusal(code, message)
  }
  const wake = payload.wakeHandle as { gateway?: unknown; handle?: unknown } | undefined
  if (!response.ok || typeof wake?.gateway !== 'string' || typeof wake?.handle !== 'string') {
    throw new Error(`push gateway answered ${response.status} without a wake handle`)
  }
  return { gateway: wake.gateway, handle: wake.handle }
}

/** How long {@link unregisterPush} waits for the gateway: the person's action never waits longer. */
export const UNREGISTER_TIMEOUT_MS = 8_000

/**
 * What the gateway said to an unregister.
 * - `gone`: it answered `unregistered`. It answers that whether the handle was removed, never existed or the token
 *   did not match (no existence oracle), so this means "gone or never ours", and the local record can go.
 * - `unsupported`: the gateway lacks the unregister task (`unsupportedType`); it cannot be asked to forget.
 * - `rateLimited`: over the gateway's budget (`taskFailed`, or HTTP 429); try again later.
 */
export type UnregisterResult = { status: 'gone' } | { status: 'unsupported' } | { status: 'rateLimited' }

/** What an unregister names. The token is only read to build the request body; it never reaches a log or an error. */
export interface PushUnregistration {
  handle: string
  platform: PushRegistration['platform']
  /** Never logged. */
  token: string
}

/**
 * Ask the gateway at `gatewayUrl` to forget `handle` and the token behind it (`push/unregister/0.2`, by knowledge of
 * the token: no proof, issuer or recipient). Idempotent and safe to repeat. Returns what the gateway said; throws
 * {@link PushGatewayRefusal} for a refusal that retrying cannot fix (`malformedRequest`), and a plain Error when the
 * gateway cannot be reached in `timeoutMs` or answers something unreadable. Neither carries the token.
 */
export async function unregisterPush(
  gatewayUrl: string,
  unregistration: PushUnregistration,
  fetchImpl: Fetch = fetch as unknown as Fetch,
  timeoutMs: number = UNREGISTER_TIMEOUT_MS
): Promise<UnregisterResult> {
  const url = `${gatewayUrl.replace(/\/+$/, '')}/trust-tasks`
  const controller = typeof AbortController === 'function' ? new AbortController() : undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller?.abort()
      reject(new Error('push gateway did not answer the unregister in time'))
    }, timeoutMs)
  })
  try {
    const exchange = (async () => {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: newId(),
          type: PUSH_UNREGISTER_TASK,
          payload: {
            handle: unregistration.handle,
            platform: unregistration.platform,
            token: unregistration.token,
          },
        }),
        signal: controller?.signal,
      })
      return { status: response.status, ok: response.ok, text: await response.text() }
    })()
    const answer = await Promise.race([exchange, timedOut])
    if (answer.status === 429) return { status: 'rateLimited' }
    let doc: { type?: unknown; payload?: Record<string, unknown> }
    try {
      doc = JSON.parse(answer.text)
    } catch {
      throw new Error(`push gateway answered ${answer.status} to the unregister with no Trust Task document`)
    }
    const payload = doc.payload ?? {}
    if (typeof doc.type === 'string' && doc.type.includes('trust-task-error')) {
      const code = typeof payload.code === 'string' ? payload.code : 'unknown'
      if (code === 'unsupportedType') return { status: 'unsupported' }
      if (code === 'taskFailed') return { status: 'rateLimited' }
      throw new PushGatewayRefusal(code, typeof payload.message === 'string' ? payload.message : 'refused')
    }
    if (answer.ok && payload.status === 'unregistered') return { status: 'gone' }
    throw new Error(`push gateway answered ${answer.status} to the unregister without a status`)
  } finally {
    if (timer) clearTimeout(timer)
  }
}
