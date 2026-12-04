/**
 * When this phone loses an agent (the person removes it, or the agent stops accepting this phone), the push gateway
 * forgets the wake handle and token kept for that agent (`push/unregister`). The agent itself is told in core
 * (`device/set-wake` with no handle, in `tellAgentLeaving`); this is the gateway's half, listening for the same
 * "unlinking" event that empties the rooms' cache (core `unlinkEvent`).
 *
 * Fire and forget: the event is said before the unlink and again on a retry, the unlink never waits for the gateway,
 * and a handle the gateway already forgot is not asked about twice.
 */
export interface UnlinkEmitter {
  addListener(event: string, listener: (payload?: { vtaDid?: string }) => void): { remove(): void }
}

/** Start listening; returns the stop. */
export function watchUnlinkForUnregister(
  emitter: UnlinkEmitter,
  event: string,
  unregister: (agents: string[]) => Promise<unknown>
): () => void {
  const subscription = emitter.addListener(event, (payload) => {
    const vtaDid = payload?.vtaDid
    if (!vtaDid) return
    void unregister([vtaDid]).catch(() => undefined)
  })
  return () => subscription.remove()
}
