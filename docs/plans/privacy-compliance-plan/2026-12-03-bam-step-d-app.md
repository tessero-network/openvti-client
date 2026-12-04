# 2026-12-03 — Step D, app half: what was built and what differs from the plan

Companion to [`../privacy-compliance-plan.md`](../privacy-compliance-plan.md), §7.4. Not revised afterwards.

## Summary
<!-- plan-part: human -->

> **Human part: for people deciding and reviewing.** What was concluded and what it
> asks for. The findings below are authoritative; if the two disagree, the findings win.

The app now asks the push gateway to forget this phone's handle and token when notifications are turned off, when the phone is wiped (before anything is erased) and when an agent is removed. It is best effort: a gateway that cannot be reached, is slow or lacks the task never blocks what the person asked for, and the existing agent-side wake clear still runs. Two things differ from the plan. The app reads the token from the platform at the moment it unregisters, because it keeps only a fingerprint of it; and there is no retry on the next launch, because the app has no mechanism for one. Nothing was run against a real gateway, and the notice's retention figure stays unconfirmed until the deployed idle setting is known.

How we will know it works: unit tests pin the exact request, each gateway answer, the order (gateway before wipe, gateway before the platform token is withdrawn) and that no token is logged. A real gateway run, with the gateway PR deployed, is still needed.

<!-- plan-part: precision -->

> **Precision part: for implementers and agents.** Each finding with its evidence,
> the position it supersedes and the plan sections it changes.

## Findings and decisions

### 1. The call

`unregisterPush` (`app/src/push/pushGateway.ts`) posts `{id, type: .../push/unregister/0.2, payload: {handle, platform, token}}` to `{PUSH_GATEWAY_URL}/trust-tasks`, with no proof, issuer or recipient (gateway `patches/README.md`, 0005). `unregistered` is `gone`; `unsupportedType` is `unsupported`; `taskFailed` and HTTP 429 are `rateLimited`; `malformedRequest` throws a refusal; a network error or the 8 second timeout throws. No message carries the token. `unregisterPushHandles` (`pushWake.ts`) runs it for the kept handles, one run at a time, and drops a handle's local record only on `gone`. On `unsupported`, `rateLimited` or a network failure it stops and keeps the rest.

### 2. Where it is called

- Notifications turned off (`pushConfig.ts` `toggle(false)`): all kept handles, after the agent clear and before `stopPlatformPush` (on Android that deletes the token the call needs). Not when an approval rule held the change.
- "Wipe this phone" (`WipePhone.tsx`): after the existing `toggle(false)` (when push is on) and always before `wipeThisPhone`, which erases the kept handles with all settings. Called through a new optional `enablePushNotifications.unregister` so it also runs when the setting is already off.
- Agent removal: core already says `vta:unlinking` before an unlink and when the agent revokes the phone; `PushLinkListener` listens (`pushOnUnlink.ts`) and unregisters that agent's handle. Core exports `VTA_UNLINKING_EVENT` for this. The plan's "contact-device removal and sign-out" are read as this agent removal: the app has no other sign-out, and removing another device acts at the agent, not at this phone's gateway handle.

### 3. Differences from the plan

- **Token source.** The plan says the stored token. The phone keeps only `tokenKey` (a 32-bit fingerprint) per handle (`KeptWakeHandle`), by design, so the token is read from the platform without starting anything (`currentPlatformRegistration`). Android returns none once Firebase auto-init is off, so a handle left after notifications were turned off cannot be unregistered later; only the idle sweep removes it. A handle whose fingerprint differs from the current token is kept and not sent.
- **No retry queue.** The app has no deferred-work mechanism (`watchLinkForPush` retries only enabling a wake). None was added. A failed run is retried only when one of the three actions happens again; the gateway's idle sweep is the backstop.
- **Toggle off clears every agent's handle at the gateway,** though the agent-side clear acts only on the current agent: the token is withdrawn for the whole install, and a handle left for another agent could not be removed later.
- **Idle figure.** The gateway example configuration uses 90 days (`GATEWAY_IDLE_TTL_SECS=7776000`); the plan proposed 30. The notice keeps `[token retention TBD]` and marks the deployed value `[to verify at publication]`. The demo notice and Terms text did not need to change.
- **Not changed:** the notification-permission watcher (`pushPermissionWatch.ts`) clears the agent-side wake when the person blocks notifications in system settings but does not unregister; the token is likely still readable there. Also `children-and-age-policy.md` item 3 keeps its `[after step D; ...]` marker: an operator holds no token, so removal on a report still needs the store file or a controller proof.

### 4. Not verified

No request has been sent to a real gateway (patched or not); the wire format is from the gateway PR's README. No on-device check of the token read on iOS or Android, of the unlink listener or of the wipe order beyond the unit tests.
