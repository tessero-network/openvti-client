/**
 * Acknowledgement on receipt (privacy-compliance-plan.md 7.3, question Q5): the mailbox session sends Pickup 3.0
 * `messages-received` (which makes the mediator delete its copy) only after the consumer of the message has settled,
 * and withholds it when the consumer throws, so a message that was not stored is delivered again, not lost. The
 * mailbox's consumer is `takeMailboxMessage`, which awaits Credo's `receiveMessage` (the record is written before it
 * returns), so "consumer settled" is "durably stored".
 */
import type { DidCommV2PlaintextMessage } from '@credo-ts/didcomm'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'

import { VtiMediatorSession, type VtiClientIdentity, type VtiMediatorEndpoints } from '../module/VtiMediatorTransport'

const identity: VtiClientIdentity = { did: 'did:peer:2.phone', kid: 'did:peer:2.phone#key-2', senderKey: {} as never }
const mediator: VtiMediatorEndpoints = {
  did: 'did:peer:2.mediator',
  authEndpoint: 'https://mediator.example/mediator/v1',
  wsEndpoint: 'wss://mediator.example/mediator/v1/ws',
  publicJwk: {} as never,
  kid: 'did:peer:2.mediator#key-1',
}
const agent = {
  config: { logger: { info: () => undefined, debug: () => undefined, warn: () => undefined, error: () => undefined } },
} as never
const FORWARD = 'https://didcomm.org/routing/2.0/forward'
const DELIVERY = 'https://didcomm.org/messagepickup/3.0/delivery'

const RAW = JSON.stringify({ protected: 'e30', ciphertext: 'c1' })
const QUEUE_ID = bytesToHex(sha256(utf8ToBytes(RAW)))
const message = { id: 'm1', type: FORWARD, from: 'did:peer:2.sender', body: { next: 'did:peer:2.contact' } }

function sessionWith(onMessage: (p: DidCommV2PlaintextMessage) => Promise<void>) {
  const onError = jest.fn()
  const session = new VtiMediatorSession(agent, identity, mediator, { onMessage, onError })
  const internals = session as unknown as {
    unpack: (e: unknown) => Promise<unknown>
    acknowledge: (ids: string[]) => Promise<void>
    handleFrame: (raw: string) => Promise<void>
    handleDelivery: (d: unknown) => Promise<void>
  }
  internals.unpack = async () => message
  const acknowledge = jest.fn(async (_ids: string[]) => undefined)
  internals.acknowledge = acknowledge
  return { acknowledge, onError, live: () => internals.handleFrame(RAW), internals }
}

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => jest.restoreAllMocks())

const tick = () => new Promise((resolve) => setImmediate(resolve))

describe('a live message', () => {
  it('is acknowledged only after the consumer has finished storing it', async () => {
    let finish: () => void = () => undefined
    const stored = new Promise<void>((resolve) => (finish = resolve))
    const s = sessionWith(() => stored)
    const handled = s.live()
    await tick()
    expect(s.acknowledge).not.toHaveBeenCalled()
    finish()
    await handled
    expect(s.acknowledge).toHaveBeenCalledTimes(1)
    expect(s.acknowledge).toHaveBeenCalledWith([QUEUE_ID])
  })

  it('is not acknowledged when the consumer throws, so the mediator delivers it again, and is then taken afresh', async () => {
    const consumer = jest.fn().mockRejectedValueOnce(new Error('store busy')).mockResolvedValue(undefined)
    const s = sessionWith(consumer)
    await s.live()
    expect(s.acknowledge).not.toHaveBeenCalled()
    expect(s.onError).toHaveBeenCalledTimes(1)
    await s.live()
    expect(consumer).toHaveBeenCalledTimes(2)
    expect(s.acknowledge).toHaveBeenCalledWith([QUEUE_ID])
  })

  it('a copy of an already stored message is acknowledged without being handed on again', async () => {
    const consumer = jest.fn(async () => undefined)
    const s = sessionWith(consumer)
    await s.live()
    await s.live()
    expect(consumer).toHaveBeenCalledTimes(1)
    expect(s.acknowledge).toHaveBeenCalledTimes(2)
  })
})

describe('a backlog drain', () => {
  const delivery = (id = QUEUE_ID) => ({
    type: DELIVERY,
    attachments: [{ id, data: { base64: Buffer.from(JSON.stringify({ protected: 'e30' })).toString('base64url') } }],
  })

  it('acknowledges after the consumer has finished, in one message listing what was taken', async () => {
    const order: string[] = []
    const s = sessionWith(async () => {
      await tick()
      order.push('stored')
    })
    s.acknowledge.mockImplementation(async () => {
      order.push('acknowledged')
    })
    await s.internals.handleDelivery(delivery())
    expect(order).toEqual(['stored', 'acknowledged'])
    expect(s.acknowledge).toHaveBeenCalledWith([QUEUE_ID])
  })

  it('leaves a message queued, unacknowledged, when the consumer throws', async () => {
    const s = sessionWith(async () => {
      throw new Error('store busy')
    })
    await s.internals.handleDelivery(delivery())
    expect(s.acknowledge).not.toHaveBeenCalled()
    expect(s.onError).toHaveBeenCalled()
  })
})
