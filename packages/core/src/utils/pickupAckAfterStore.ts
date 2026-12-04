import type { Agent } from '@credo-ts/core'
import {
  DidCommMessagePickupModuleConfig,
  DidCommMessagePickupV2Protocol,
  DidCommMessageReceiver,
  DidCommMessagesReceivedV2Message,
  type DidCommInboundMessageContext,
} from '@credo-ts/didcomm'

/**
 * Credo's Pickup 2.0 `delivery` handler (DidCommMessagePickupV2Protocol.processDelivery, @credo-ts/didcomm) emits each
 * delivered message as a `DidCommMessageReceived` event and answers `messages-received` at once. The event's listener
 * stores the message later, and logs and swallows a failure ("Failed to process message"), so the mediator deletes its
 * copy before the phone has stored it, and a message that fails to store is lost.
 *
 * This replaces that handling on `agent`'s protocol instance: each delivered message goes to the message receiver and
 * is awaited (the record is written when it returns), and only the ids of the ones that were taken are acknowledged. A
 * message that fails stays queued at the mediator and comes again (its `delivered_expiry_seconds` bounds how long).
 * The wallet-mailbox session (VtiMediatorSession) already holds this order itself. Idempotent per agent.
 */
const patched = new WeakSet<Agent>()

export function acknowledgeAfterStorage(agent: Agent): void {
  if (patched.has(agent)) return
  patched.add(agent)
  // The module holds its protocols as instances (not container singletons), and each registered handler calls the
  // instance it was made with, so replacing the method on that instance is what the delivery handler reaches.
  const protocol = agent.dependencyManager
    .resolve(DidCommMessagePickupModuleConfig)
    .protocols.find((candidate) => candidate instanceof DidCommMessagePickupV2Protocol) as
    | DidCommMessagePickupV2Protocol
    | undefined
  if (!protocol) {
    agent.config.logger.warn('Pickup 2.0 is not configured: nothing to acknowledge after storage')
    return
  }
  protocol.processDelivery = async (messageContext: DidCommInboundMessageContext<never>) => {
    messageContext.assertReadyConnection()
    const { appendedAttachments } = messageContext.message as {
      appendedAttachments?: { id: string; lastmodTime?: Date; getDataAsJson: () => unknown }[]
    }
    if (!appendedAttachments) throw new Error('Error processing attachments: the delivery carries none')
    const receiver = messageContext.agentContext.dependencyManager.resolve(DidCommMessageReceiver)
    const taken: string[] = []
    for (const attachment of appendedAttachments) {
      try {
        await receiver.receiveMessage(attachment.getDataAsJson() as never, {
          contextCorrelationId: messageContext.agentContext.contextCorrelationId,
          receivedAt: attachment.lastmodTime,
        })
        taken.push(attachment.id)
      } catch (error) {
        agent.config.logger.error('Failed to process a delivered message; left queued, not acknowledged', { error })
      }
    }
    return new DidCommMessagesReceivedV2Message({ messageIdList: taken })
  }
}
