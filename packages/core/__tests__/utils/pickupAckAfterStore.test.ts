import { DidCommMessagePickupModuleConfig, DidCommMessagePickupV2Protocol } from '@credo-ts/didcomm'

import { acknowledgeAfterStorage } from '../../src/utils/pickupAckAfterStore'

/** Credo's stock handler acknowledges every delivered id at once and stores later; see pickupAckAfterStore.ts. */
function setup(receive: (message: unknown) => Promise<void>) {
  // An instance of the real class, as the module's config holds it.
  const protocol = Object.assign(Object.create(DidCommMessagePickupV2Protocol.prototype), {
    processDelivery: async () => {
      throw new Error('the stock handler must have been replaced')
    },
  }) as { processDelivery: (c: unknown) => Promise<{ messageIdList: string[] }> }
  const receiver = { receiveMessage: jest.fn(receive) }
  const error = jest.fn()
  const agent = {
    config: { logger: { error } },
    dependencyManager: {
      resolve: (token: unknown) => (token === DidCommMessagePickupModuleConfig ? { protocols: [protocol] } : receiver),
    },
  }
  const context = (ids: string[]) => ({
    assertReadyConnection: jest.fn(),
    message: { appendedAttachments: ids.map((id) => ({ id, getDataAsJson: () => ({ id }) })) },
    agentContext: { contextCorrelationId: 'default', dependencyManager: { resolve: () => receiver } },
  })
  return { agent: agent as never, protocol, receiver, error, context }
}

describe('acknowledge after storage (Credo pickup 2.0 delivery)', () => {
  it('stores each message, in order, before the acknowledgement is returned', async () => {
    const order: string[] = []
    const s = setup(async (m) => {
      await new Promise((resolve) => setImmediate(resolve))
      order.push(`stored ${(m as { id: string }).id}`)
    })
    acknowledgeAfterStorage(s.agent)
    const answer = await s.protocol.processDelivery(s.context(['a', 'b']))
    order.push('acknowledged')
    expect(order).toEqual(['stored a', 'stored b', 'acknowledged'])
    expect(answer.messageIdList).toEqual(['a', 'b'])
  })

  it('a message that fails to store is left out of the acknowledgement, and the others are still taken', async () => {
    const s = setup(async (m) => {
      if ((m as { id: string }).id === 'b') throw new Error('store busy')
    })
    acknowledgeAfterStorage(s.agent)
    const answer = await s.protocol.processDelivery(s.context(['a', 'b', 'c']))
    expect(answer.messageIdList).toEqual(['a', 'c'])
    expect(s.error).toHaveBeenCalledTimes(1)
  })

  it('a delivery with no attachments is refused, as the stock handler does', async () => {
    const s = setup(async () => undefined)
    acknowledgeAfterStorage(s.agent)
    await expect(
      s.protocol.processDelivery({ assertReadyConnection: jest.fn(), message: {}, agentContext: {} })
    ).rejects.toThrow(/attachments/)
  })

  it('is applied once per agent', async () => {
    const s = setup(async () => undefined)
    acknowledgeAfterStorage(s.agent)
    const first = s.protocol.processDelivery
    acknowledgeAfterStorage(s.agent)
    expect(s.protocol.processDelivery).toBe(first)
  })
})
