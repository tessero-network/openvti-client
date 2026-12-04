# Data map and retention

> **DRAFT FOR COUNSEL REVIEW. Not legal advice.**
> **Status / open items:** built from the research notes (R) and code at `01d5e6f0`. "Production" rows are `[to verify]` because the production mailbox's configuration and host are not in the repository (plan A4, Q1). Retention figures marked TBD are decisions for Brendan (plan D3, D4). Legal bases are proposals for counsel.

Legend: **V** read in code/config at the stated location; **R** from the research notes; **TBD** not decided.

## 1. Phone (not ours to hold)

| Data | Where | Retention | Evidence |
|---|---|---|---|
| Chats, contacts, credentials, keys | Askar wallet on the phone | User-set: forever (default), 1 year, 6 months, 30 days; disappearing timers enforced by the recipient's app only | R §2.3 |
| Chat photos | App-private files, iOS excluded from backup | Until deleted | R §2.2 |
| Attestation evidence | Sent to every counterparty in a relationship credential: platform, whether biometric or passcode, per-key public key, certificate chain (Android chains may carry device/OS/patch fields) | Held by the counterparty | R §2.5 `[to verify]`; minimisation decision in plan step F |
| Co-presence (Bluetooth) evidence | Signed into a witnessed-exchange transcript | Held by the witness and counterparty | R §2.5 |

The app developer is generally not a controller of purely on-device data we cannot access, except where the app sends data off the phone (EDPB 07/2020; M).

## 2. Wallet mailbox (Affinidi mediator v0.53.0 on Redis)

| Data | Contents | Retention | Basis (proposed) | Evidence |
|---|---|---|---|---|
| Account | DID hash, ACL flags, activity timestamps | Until `account/remove` or dormant prune `[period TBD, step E]`. Open sign-up: accounts are never removed otherwise | Contract, 6(1)(b) | `mailbox.toml:81,122` V; `account/remove` `trust_tasks/accounts.rs:539` V |
| Session | `SESSION:<id>` holding the plaintext DID; access JWT 900 s, refresh 86 400 s | Until TTL (up to 24 h) | Contract; security | `mailbox.toml:130-131` V; plaintext DID R |
| Queued message | Ciphertext, sender/recipient hashes, timestamps, size (1 MiB cap) | 7 days (`message_expiry_seconds = "604800"`), removed on acknowledgement; `delivered_expiry_seconds = "0"` (off; collected-but-unacked mail keeps 7 days; proposal 3 days, D4) | Contract | `mailbox.toml:186-189` V |
| Redis AOF | Appended writes including ciphertext | Until an AOF rewrite; `--appendonly yes --appendfsync everysec`; rewrite schedule and backups `[TBD, step E]` | Security | `mailbox/docker-compose.yml:74` V |
| Logs | JSON lines at `info` (DIDs in some auth/pickup lines at v0.33.1; v0.53.0 mostly hashes; no client IPs at info) | `[log retention TBD]`; level to `warn` in step E | Legitimate interests, 6(1)(f) | `mailbox.toml:27-29` V; R §1.2 |
| Rate limiter | Client IP buckets | In memory only | Legitimate interests | R §1.2 |
| Proxy (Caddy) | No access log | None | n/a | `mailbox/Caddyfile:14-16` V |
| Network metadata | Client IP at the TCP level | Not stored by us beyond the above | n/a | R §2.1 |

What `account/remove` leaves behind: messages the account sent that sit in others' queues, peer queues, `SESSION:*` until TTL, audit log, others' access lists, global counters; the DID can re-register (R §1.2).

## 3. Gateway's mediator (`deploy/openvti-client-messaging/mediator/`)

Only the gateway signs in (`explicit_allow`, `mediator.toml:91` V). Same fields and 7-day expiry (`mediator.toml:125` V). It is not reachable by phones.

## 4. Push gateway

| Data | Contents | Retention | Basis | Evidence |
|---|---|---|---|---|
| Registration | Handle; raw APNs/FCM token in clear text; controller VTA DID; allowed triggers; `created_at` (file mode 0600) | `[token retention TBD; proposal 30 days idle]`. Without the local patches: provisioned handles never expire; unprovisioned are swept after `GATEWAY_UNPROVISIONED_TTL_SECS` (default 3600); dead tokens swept. With patch 0006 and `GATEWAY_IDLE_TTL_SECS` set (example configuration 90 days, unset or 0 = off), a handle with no activity for that long is dropped, provisioned or not `[to verify at publication: deployed value]` | ePrivacy 5(3) strictly necessary; 6(1)(b) | `gw/src/store.rs:73,519,533` V; `gw/src/main.rs:44` V; default value R |
| Wake webhook | A handle only, never a token | Not stored | n/a | R §2.1 |
| Logs | No tokens or IPs at info; DIDs at warn | `[TBD]` | Legitimate interests | R §1.3 |

From this app version, the app calls `push/unregister/0.2` (handle, platform, token) when notifications are turned off, on "Wipe this phone" and when an agent is removed (`app/src/push/pushGateway.ts`, `pushWake.ts` V; plan 7.4). It works only against a gateway with patch 0005 (`unsupportedType` otherwise, treated as "cannot unregister") `[to verify at publication: deployed gateway version]`. It is best effort with an 8 second timeout and no retry queue: if the gateway cannot be reached, the record stays on the phone and on the gateway until the next such action or the idle sweep. The gateway answers the same whether or not it held the handle, and nothing logs the token. Older app versions never call it, and a phone whose token changed or was deleted before the call (Android, after turning notifications off while offline) cannot prove the old handle, so a stale registration persists until the idle sweep (`docs/plans/push-notifications-plan.md:486-489`, V).

## 5. Apple and Google

APNs and FCM learn that a push for this app went to a device at a time (R §2.1, D). They are independent providers under their own terms. Firebase `app` and `messaging` SDKs are bundled even with push off (`app/package.json:85-86` V).

## 6. Remote logging (Grafana Loki, opt-in)

Forced debug severity (`packages/remote-logs/src/logger.ts:94` V); label `session_id` (`logger.ts:102-109` V); `report()` sends to Loki without checking the opt-in whenever a Loki URL is set (`logger.ts:158-172` V; `ErrorBoundary.tsx:47`, `ErrorModal.tsx:52`). Endpoint, operator and retention: unknown `[TBD]`. Basis: consent for the opt-in path; the error-report path needs fixing (step F).

## 7. Other parties the app may contact

Let's Encrypt (certificates), Cloudflare (dev tunnels only), GitHub raw (OCA schema fetch), the OTA update server (off by default), DID resolution hosts, VTA and room hosts the user chooses (R §2.1). Each `[to verify per build]`.

## 8. Not held

Names, phone numbers, emails, contact lists, location, message content, chat history (R §2.1, §2.5; Android manifest `app/android/app/src/main/AndroidManifest.xml:7-24` V).
