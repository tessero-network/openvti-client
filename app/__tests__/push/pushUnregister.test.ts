/**
 * Withdrawing this phone's handles from the push gateway (privacy plan 7.4): which handles are sent, what is kept or
 * dropped locally for each answer, and that nothing here throws or logs the token.
 */
import type { PushRegistration } from '@/push/pushGateway'
import { tokenKeyOf, unregisterPushHandles, type KeptWakeHandle, type PushUnregisterDeps } from '@/push/pushWake'
import { watchUnlinkForUnregister } from '@/push/pushOnUnlink'

const TOKEN = 'SECRET-TOKEN-VALUE'
const registration: PushRegistration = { platform: 'fcm', token: TOKEN }
const kept = (handle: string, reg: PushRegistration = registration): KeptWakeHandle => ({
  tokenKey: tokenKeyOf(reg),
  handle: { gateway: 'did:web:push.example.org', handle },
})

function setup(initial: Record<string, KeptWakeHandle>, overrides: Partial<PushUnregisterDeps> = {}) {
  const store = new Map(Object.entries(initial))
  const logs: unknown[][] = []
  const deps: PushUnregisterDeps = {
    gatewayUrl: 'https://push.example.org',
    handles: {
      get: async (a) => store.get(a),
      remove: async (a) => void store.delete(a),
      agents: async () => [...store.keys()],
    },
    currentRegistration: async () => registration,
    unregister: jest.fn(async () => ({ status: 'gone' as const })),
    log: (...args) => void logs.push(args),
    ...overrides,
  }
  return { store, deps, logs }
}

describe('unregisterPushHandles', () => {
  it('sends nothing when the build names no gateway', async () => {
    const { deps } = setup({ a: kept('h1') }, { gatewayUrl: '  ' })
    await expect(unregisterPushHandles(deps)).resolves.toEqual({ status: 'off' })
    expect(deps.unregister).not.toHaveBeenCalled()
  })

  it('sends each kept handle with the current token and drops the record on success', async () => {
    const { deps, store } = setup({ a: kept('h1'), b: kept('h2') })
    const out = await unregisterPushHandles(deps)
    expect(out).toEqual({ status: 'ran', gone: 2, kept: 0, note: undefined })
    expect(deps.unregister).toHaveBeenCalledWith('https://push.example.org', {
      handle: 'h1',
      platform: 'fcm',
      token: TOKEN,
    })
    expect(deps.unregister).toHaveBeenCalledWith('https://push.example.org', {
      handle: 'h2',
      platform: 'fcm',
      token: TOKEN,
    })
    expect(store.size).toBe(0)
  })

  it('only the named agents when given a scope', async () => {
    const { deps, store } = setup({ a: kept('h1'), b: kept('h2') })
    await unregisterPushHandles(deps, { agents: ['b'] })
    expect(deps.unregister).toHaveBeenCalledTimes(1)
    expect([...store.keys()]).toEqual(['a'])
  })

  it('is idempotent: a second run finds nothing to send', async () => {
    const { deps } = setup({ a: kept('h1') })
    await unregisterPushHandles(deps)
    await unregisterPushHandles(deps)
    expect(deps.unregister).toHaveBeenCalledTimes(1)
  })

  it('two runs started together send the handle once', async () => {
    const { deps } = setup({ a: kept('h1') })
    await Promise.all([unregisterPushHandles(deps), unregisterPushHandles(deps, { agents: ['a'] })])
    expect(deps.unregister).toHaveBeenCalledTimes(1)
  })

  it('keeps the record and stops for a gateway without the task', async () => {
    const { deps, store } = setup(
      { a: kept('h1'), b: kept('h2') },
      {
        unregister: jest.fn(async () => ({ status: 'unsupported' as const })),
      }
    )
    const out = await unregisterPushHandles(deps)
    expect(out).toEqual({ status: 'ran', gone: 0, kept: 2, note: 'unsupported' })
    expect(deps.unregister).toHaveBeenCalledTimes(1)
    expect(store.size).toBe(2)
  })

  it('keeps the record on a rate limit', async () => {
    const { deps, store } = setup(
      { a: kept('h1') },
      { unregister: jest.fn(async () => ({ status: 'rateLimited' as const })) }
    )
    const out = await unregisterPushHandles(deps)
    expect(out).toMatchObject({ gone: 0, kept: 1, note: 'rateLimited' })
    expect(store.size).toBe(1)
  })

  it('never throws on a network failure, keeps the record, and logs no token', async () => {
    const { deps, store, logs } = setup(
      { a: kept('h1'), b: kept('h2') },
      {
        unregister: jest.fn(async () => {
          throw new Error('Network request failed')
        }),
      }
    )
    const out = await unregisterPushHandles(deps)
    expect(out).toEqual({ status: 'ran', gone: 0, kept: 2, note: 'unreachable' })
    expect(deps.unregister).toHaveBeenCalledTimes(1)
    expect(store.size).toBe(2)
    expect(JSON.stringify(logs)).not.toContain(TOKEN)
  })

  it('keeps a handle made for another token, and sends nothing for it', async () => {
    const other: PushRegistration = { platform: 'fcm', token: 'an-older-token' }
    const { deps, store } = setup({ a: kept('h1', other) })
    const out = await unregisterPushHandles(deps)
    expect(out).toMatchObject({ gone: 0, kept: 1 })
    expect(deps.unregister).not.toHaveBeenCalled()
    expect(store.size).toBe(1)
  })

  it('keeps everything when the phone holds no token to prove the handles with', async () => {
    const { deps, store } = setup({ a: kept('h1') }, { currentRegistration: async () => undefined })
    await expect(unregisterPushHandles(deps)).resolves.toMatchObject({ gone: 0, kept: 1, note: 'noToken' })
    expect(deps.unregister).not.toHaveBeenCalled()
    expect(store.size).toBe(1)
  })

  it('a store that cannot be read does not throw', async () => {
    const { deps } = setup(
      {},
      {
        handles: {
          get: async () => undefined,
          remove: async () => undefined,
          agents: async () => {
            throw new Error('storage broke')
          },
        },
      }
    )
    await expect(unregisterPushHandles(deps)).resolves.toMatchObject({ status: 'ran', gone: 0 })
  })
})

describe('unregistering when an agent is removed from the phone', () => {
  const emitter = () => {
    let listener: (p?: { vtaDid?: string }) => void = () => undefined
    const remove = jest.fn()
    return {
      emit: (p?: { vtaDid?: string }) => listener(p),
      remove,
      api: {
        addListener: (_e: string, l: typeof listener) => {
          listener = l
          return { remove }
        },
      },
    }
  }

  it('asks the gateway to forget the removed agent only', () => {
    const e = emitter()
    const unregister = jest.fn(async () => undefined)
    const stop = watchUnlinkForUnregister(e.api, 'vta:unlinking', unregister)
    e.emit({ vtaDid: 'did:webvh:agent' })
    expect(unregister).toHaveBeenCalledWith(['did:webvh:agent'])
    e.emit({})
    e.emit(undefined)
    expect(unregister).toHaveBeenCalledTimes(1)
    stop()
    expect(e.remove).toHaveBeenCalled()
  })

  it('a failing unregister does not surface', () => {
    const e = emitter()
    watchUnlinkForUnregister(e.api, 'vta:unlinking', async () => {
      throw new Error('x')
    })
    expect(() => e.emit({ vtaDid: 'did:webvh:agent' })).not.toThrow()
  })
})
