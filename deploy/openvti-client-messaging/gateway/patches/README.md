# Patches applied to vti-push-gateway

The Dockerfile applies these, in order, on top of the pinned commit
(`GATEWAY_COMMIT`), and the `push-gateway-image` workflow runs the gateway's
own test suite with them applied. Each is a clean `git format-patch` against
that commit, kept apart from anything OpenVTI Client-specific.

| Patch | What | Upstream |
| --- | --- | --- |
| `0001-sender-optional-visible-alert-mode-for-interactive-wakes.patch` | Optional visible alert mode: an interactive wake is sent as a notification the platform shows from the app's own string for a key (APNs `alert` + `loc-key`, FCM notification + `body_loc_key`), instead of a silent push that iOS throttles and drops after a force-quit. Off unless `GATEWAY_ALERT_LOC_KEY` is set. Tests and a README section included | Candidate to contribute; not submitted. The project lead offers it upstream; no pull request or issue is opened from here |
| `0002-controllers-optional-DID-host-allowlist-for-closed-deployments.patch` | Optional DID-host allowlist: `GATEWAY_ALLOWED_CONTROLLER_HOSTS` also serves every `did:webvh` / `did:web` controller on a listed host (exact, or `*.` + at least two labels for subdomains only), next to the exact `GATEWAY_ALLOWED_CONTROLLERS` list. For deployments whose DID hosts are closed, so a new VTA needs no redeploy. Not combinable with `*`. Unset = unchanged behaviour. Tests and a README note included | Same as 0001 |
| `0003-message-wake-ring-a-handle-from-a-mediator-push-webhook.patch` | Message wakes: with `GATEWAY_MEDIATOR_WEBHOOK_SECRET` set, `POST /mediator-webhook/{secret}` takes a didcomm-mediator-credo push webhook (`{connectionId, fcmToken}`), reads the token as a wake handle, and wakes it as the gateway's own trigger DID, so only a handle whose controller allowlisted the gateway is rung. One wake per handle per `GATEWAY_MESSAGE_WAKE_MIN_INTERVAL_SECS` (default 30); each carries its own collapse id (`openvti-client-msg-<random>`) so it does not replace an earlier notification. Off when unset. Tests and a README section included | OpenVTI Client-specific in its collapse-id prefix; the webhook route is a candidate to contribute. Not submitted |
| `0004-message-wake-webhook-token-from-a-file.patch` | `GATEWAY_MEDIATOR_WEBHOOK_SECRET_FILE`: the webhook secret from 0003, read from a file and permission-checked like the APNs and FCM keys, for deployments that keep secret values out of the environment (the production infra does). Setting both stops startup. README row included | Same as 0003 |
| `0005-api-push-unregister-authorised-by-knowledge-of-the-token.patch` | `push/unregister/0.2`, a local Trust Task (not in the registry) that removes a handle and its stored token. Authorised by knowledge of the token (SHA-256 digest of the supplied token compared in constant time with the stored one), or by the controller VTA's proof (same checks as `push/provision`). Same answer whether or not anything was removed. Own rate budget, counters `gateway_unregister_total`. Tests and a README section included | Candidate to contribute; not submitted. The URI is ours: upstream could define a different `push/unregister` later |
| `0006-store-optional-idle-ttl-sweep-for-handles.patch` | `GATEWAY_IDLE_TTL_SECS`: drop a handle with no activity (issue, provision, delivered wake) for that long, provisioned or not, in the existing 60 s sweep. `last_active_at` is `serde(default)`, so older snapshots load. Unset or 0 = off. Tests and a README entry included | Same as 0005 |


When `GATEWAY_COMMIT` moves, re-apply each patch onto the new commit
(`git am`), fix conflicts there, and regenerate the file with
`git format-patch -1`.

**Adding or removing a patch changes the image but not `GATEWAY_COMMIT`.** So
the image tag carries the patch set: `GATEWAY_IMAGE_TAG` in `.env.example` is
`<GATEWAY_COMMIT>-pN`, with N the number of `*.patch` files here. Move N in the
same change as the patch; the `push-gateway-image` workflow fails if they
disagree. Without this, a host that already has an image under the old tag
keeps running it.

## `push/unregister/0.2` wire format (patch 0005)

For the app: this is what to send and what comes back. The type URI is
`https://trusttasks.org/spec/push/unregister/0.2`; it is **not** a registry spec,
the gateway only matches the `push/unregister` path and version. Post it to
`POST /trust-tasks` like the other `push/*` documents.

**By token (the phone's call; no proof, no `issuer`, no `recipient`):**

```json
{
  "id": "urn:uuid:5b1d6c1e-0f3a-4a55-9c4e-2a7f0e9d8c11",
  "type": "https://trusttasks.org/spec/push/unregister/0.2",
  "payload": {
    "handle": "7Xk2...the wakeHandle.handle from push/register",
    "platform": "apns",
    "token": "a1b2...the raw device token"
  }
}
```

- `handle`: the handle `push/register` returned (1 to 128 characters).
- `platform`: `"apns"`, `"fcm"` or `"webpush"`, as at registration.
- `token`: the same value that was registered: the APNs hex token, the FCM
  registration token, or for `webpush` the subscription **endpoint URL**.
  1 to 4096 bytes.
- `platform` and `token` come together; one without the other is
  `malformed_request`.

**Response (always, whether the handle was removed, never existed, or the token
did not match):**

```json
{
  "id": "urn:uuid:...",
  "type": "https://trusttasks.org/spec/push/unregister/0.2#response",
  "issuedAt": "2026-12-04T04:13:03.394Z",
  "threadId": "urn:uuid:5b1d6c1e-0f3a-4a55-9c4e-2a7f0e9d8c11",
  "payload": { "handle": "7Xk2...", "status": "unregistered" }
}
```

HTTP status is 200 (the outcome is in the document). The caller cannot tell
"removed" from "was not there" or "wrong token": that is deliberate (no
existence oracle), so treat any success as "this handle is gone or was never
yours", and drop the local record either way. Retrying is safe.

**Errors** are `trust-task-error` documents (HTTP 200; the outcome is in the
document), e.g. for a half-given proof:

```json
{
  "id": "urn:uuid:...",
  "type": "https://trusttasks.org/spec/trust-task-error/0.5",
  "threadId": "urn:uuid:5b1d6c1e-0f3a-4a55-9c4e-2a7f0e9d8c11",
  "payload": {
    "code": "malformedRequest",
    "message": "malformed request: platform and token must be given together",
    "retryable": false,
    "inResponseTo": { "id": "urn:uuid:5b1d6c1e-...", "typeUri": "https://trusttasks.org/spec/push/unregister/0.2" }
  }
}
```

`payload.code` is `malformedRequest` for a payload that does not match,
`taskFailed` (message `rate limit exceeded; retry later`) when over budget (a
global budget for anonymous calls, with the per-IP guard on top, which can also
answer HTTP 429), and `unsupportedType` against a gateway without patch 0005, so
an app can treat that as "this gateway cannot unregister" and carry on.

**By controller proof (the VTA's call, not the phone's):** the same task with
`payload: { "handle": "..." }` (no `platform`, no `token`), `issuer` the
handle's controller VTA, `recipient` the gateway DID, `issuedAt` and a Data
Integrity `proof`, exactly like `push/provision`. Without a proof the answer is
`proofRequired`. A signer that is not the handle's controller gets the same
success response and nothing is removed.

Nothing in the gateway logs the token; the request type's `Debug` output
redacts it. Do not log it in the app either.
