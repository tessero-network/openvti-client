import type { MailboxErasureResult } from './mailboxErasure'

/**
 * The words for an erasure result (localization keys `DeleteMyData.*`; plan section 6.5). What was done is told as it
 * was: "nothing was deleted" only when no step ran, and the plan's partial message only when both queues were purged
 * and the account was not removed.
 */
export function erasureMessageKey(result: MailboxErasureResult): string {
  switch (result.status) {
    case 'deleted':
      return 'DeleteMyData.Success'
    case 'nothing':
      return 'DeleteMyData.Nothing'
    case 'partial': {
      const purged = result.steps.purgeReceive?.status === 'done' && result.steps.purgeSend?.status === 'done'
      if (!purged) return 'DeleteMyData.PartialPurge'
      return result.steps.removeAccount?.status === 'done' ? 'DeleteMyData.PartialLocal' : 'DeleteMyData.PartialRemove'
    }
    case 'failed': {
      const refused = Object.values(result.steps).some((step) => step?.status === 'failed' && step.reachable)
      return refused ? 'DeleteMyData.FailedRefused' : 'DeleteMyData.Failed'
    }
  }
}

/** True when the erasure is finished: nothing more for the person to retry. */
export const erasureFinished = (result: MailboxErasureResult): boolean =>
  result.status === 'deleted' || result.status === 'nothing'
