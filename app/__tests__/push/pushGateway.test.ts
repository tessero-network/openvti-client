/**
 * Registering this phone's push token with a push wake-up gateway
 * (push notifications plan §4.4): the request it sends, and how it reads the
 * gateway's answers. The shapes are vti-push-gateway e542a9d7's (src/api.rs,
 * handle_register; src/types.rs, PushRegistration).
 */
import { PUSH_REGISTER_TASK, PushGatewayRefusal, registerWithGateway, unregisterPush } from '@/push/pushGateway'

const AGENT = 'did:webvh:QmAgent:agent.example.org'
const GATEWAY_DID = 'did:webvh:QmGateway:push.example.org:gateway'

function gatewayAnswering(status: number, body: unknown) {
  const calls: { url: string; init: { method: string; headers: Record<string, string>; body: string } }[] = []
  const fetchImpl = async (url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
    calls.push({ url, init })
    return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) }
  }
  return { fetchImpl, calls }
}

describe('registering with the push gateway', () => {
  it('posts push/register 0.2 naming the token and the agent, and returns the wake handle', async () => {
    const { fetchImpl, calls } = gatewayAnswering(200, {
      type: `${PUSH_REGISTER_TASK}#response`,
      payload: { wakeHandle: { gateway: GATEWAY_DID, handle: 'zHandle' } },
    })
    const handle = await registerWithGateway(
      'https://push.example.org/',
      { platform: 'fcm', token: 'fcm-token' },
      AGENT,
      fetchImpl
    )
    expect(handle).toEqual({ gateway: GATEWAY_DID, handle: 'zHandle' })
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://push.example.org/trust-tasks')
    expect(calls[0].init.method).toBe('POST')
    const doc = JSON.parse(calls[0].init.body)
    expect(doc.type).toBe('https://trusttasks.org/spec/push/register/0.2')
    expect(doc.id).toMatch(/^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(doc.payload).toEqual({ registration: { platform: 'fcm', token: 'fcm-token' }, controllerVtaDid: AGENT })
    // Registration is anonymous: the phone signs nothing at the gateway.
    expect(doc.proof).toBeUndefined()
  })

  it('carries an APNs token with its topic and environment', async () => {
    const { fetchImpl, calls } = gatewayAnswering(200, {
      payload: { wakeHandle: { gateway: GATEWAY_DID, handle: 'h' } },
    })
    await registerWithGateway(
      'https://push.example.org',
      { platform: 'apns', token: 'ab'.repeat(32), topic: 'asml.bkc.harvard.wallet.pushtest', environment: 'sandbox' },
      AGENT,
      fetchImpl
    )
    expect(JSON.parse(calls[0].init.body).payload.registration).toEqual({
      platform: 'apns',
      token: 'ab'.repeat(32),
      topic: 'asml.bkc.harvard.wallet.pushtest',
      environment: 'sandbox',
    })
  })

  it('throws a refusal with the gateway code when the agent is not served', async () => {
    const { fetchImpl } = gatewayAnswering(200, {
      type: 'https://trusttasks.org/spec/trust-task-error/0.1',
      payload: { code: 'permissionDenied', message: 'permission denied: controller VTA is not served by this gateway' },
    })
    const attempt = registerWithGateway('https://push.example.org', { platform: 'fcm', token: 't' }, AGENT, fetchImpl)
    await expect(attempt).rejects.toBeInstanceOf(PushGatewayRefusal)
    await expect(attempt).rejects.toMatchObject({ code: 'permissionDenied' })
  })

  it('throws a refusal when the gateway has no sender for the platform', async () => {
    const { fetchImpl } = gatewayAnswering(200, {
      type: 'https://trusttasks.org/spec/trust-task-error/0.1',
      payload: { code: 'taskFailed', message: 'no sender configured for this platform' },
    })
    await expect(
      registerWithGateway('https://push.example.org', { platform: 'fcm', token: 't' }, AGENT, fetchImpl)
    ).rejects.toMatchObject({ code: 'taskFailed' })
  })

  it('fails plainly on an answer with no wake handle or no document', async () => {
    const noHandle = gatewayAnswering(200, { payload: {} })
    await expect(
      registerWithGateway('https://push.example.org', { platform: 'fcm', token: 't' }, AGENT, noHandle.fetchImpl)
    ).rejects.toThrow('without a wake handle')

    const notJson = async () => ({ ok: false, status: 502, text: async () => '<html>Bad Gateway</html>' })
    await expect(
      registerWithGateway('https://push.example.org', { platform: 'fcm', token: 't' }, AGENT, notJson)
    ).rejects.toThrow('502 with no Trust Task document')
  })
})

describe('unregistering from the push gateway', () => {
  const UNREGISTER = 'https://trusttasks.org/spec/push/unregister/0.2'
  const success = { type: `${UNREGISTER}#response`, payload: { handle: 'zHandle', status: 'unregistered' } }
  const errorDoc = (code: string, message = 'refused') => ({
    type: 'https://trusttasks.org/spec/trust-task-error/0.5',
    payload: { code, message, retryable: false },
  })

  it('posts push/unregister 0.2 with handle, platform and token, and nothing else (golden)', async () => {
    const { fetchImpl, calls } = gatewayAnswering(200, success)
    const result = await unregisterPush(
      'https://push.example.org/',
      { handle: 'zHandle', platform: 'apns', token: 'ab'.repeat(32) },
      fetchImpl
    )
    expect(result).toEqual({ status: 'gone' })
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://push.example.org/trust-tasks')
    expect(calls[0].init.method).toBe('POST')
    expect(calls[0].init.headers).toEqual({ 'content-type': 'application/json' })
    const doc = JSON.parse(calls[0].init.body)
    expect(Object.keys(doc).sort()).toEqual(['id', 'payload', 'type'])
    expect(doc.id).toMatch(/^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(doc.type).toBe(UNREGISTER)
    expect(doc.payload).toEqual({ handle: 'zHandle', platform: 'apns', token: 'ab'.repeat(32) })
  })

  it('sends an FCM token the same way', async () => {
    const { fetchImpl, calls } = gatewayAnswering(200, success)
    await unregisterPush('https://push.example.org', { handle: 'h', platform: 'fcm', token: 'fcm-token' }, fetchImpl)
    expect(JSON.parse(calls[0].init.body).payload).toEqual({ handle: 'h', platform: 'fcm', token: 'fcm-token' })
  })

  it('is idempotent: asking again for the same handle sends the same shape and gets the same answer', async () => {
    const { fetchImpl, calls } = gatewayAnswering(200, success)
    const args = { handle: 'zHandle', platform: 'fcm' as const, token: 't' }
    await expect(unregisterPush('https://push.example.org', args, fetchImpl)).resolves.toEqual({ status: 'gone' })
    await expect(unregisterPush('https://push.example.org', args, fetchImpl)).resolves.toEqual({ status: 'gone' })
    expect(JSON.parse(calls[0].init.body).payload).toEqual(JSON.parse(calls[1].init.body).payload)
  })

  it('reads unsupportedType as a gateway that cannot unregister', async () => {
    const { fetchImpl } = gatewayAnswering(200, errorDoc('unsupportedType'))
    await expect(
      unregisterPush('https://push.example.org', { handle: 'h', platform: 'fcm', token: 't' }, fetchImpl)
    ).resolves.toEqual({ status: 'unsupported' })
  })

  it('reads taskFailed and HTTP 429 as a rate limit', async () => {
    const limited = gatewayAnswering(200, errorDoc('taskFailed', 'rate limit exceeded; retry later'))
    await expect(
      unregisterPush('https://push.example.org', { handle: 'h', platform: 'fcm', token: 't' }, limited.fetchImpl)
    ).resolves.toEqual({ status: 'rateLimited' })
    const tooMany = gatewayAnswering(429, 'slow down')
    await expect(
      unregisterPush('https://push.example.org', { handle: 'h', platform: 'fcm', token: 't' }, tooMany.fetchImpl)
    ).resolves.toEqual({ status: 'rateLimited' })
  })

  it('throws a refusal for malformedRequest, and an error for an unreadable answer', async () => {
    const malformed = gatewayAnswering(200, errorDoc('malformedRequest'))
    await expect(
      unregisterPush('https://push.example.org', { handle: 'h', platform: 'fcm', token: 't' }, malformed.fetchImpl)
    ).rejects.toBeInstanceOf(PushGatewayRefusal)
    const garbage = async () => ({ ok: true, status: 200, text: async () => '<html>' })
    await expect(
      unregisterPush('https://push.example.org', { handle: 'h', platform: 'fcm', token: 't' }, garbage)
    ).rejects.toThrow(/no Trust Task document/)
  })

  it('fails on a network error, and gives up after the timeout, without the token in either message', async () => {
    const token = 'SECRET-TOKEN-VALUE'
    const down = async () => {
      throw new Error('Network request failed')
    }
    const err = await unregisterPush('https://push.example.org', { handle: 'h', platform: 'fcm', token }, down).catch(
      (e: Error) => e
    )
    expect((err as Error).message).toBe('Network request failed')
    const silent = () => new Promise<never>(() => undefined)
    const slow = await unregisterPush(
      'https://push.example.org',
      { handle: 'h', platform: 'fcm', token },
      silent,
      20
    ).catch((e: Error) => e)
    expect((slow as Error).message).toMatch(/did not answer the unregister in time/)
    expect((slow as Error).message).not.toContain(token)
  })
})
