# Data map and retention

> **DRAFT FOR COUNSEL REVIEW. Not legal advice.**
> **Status / open items:** built from the research notes (R) and code at `01d5e6f0`; sections 5, 6 and 9 updated in step F. "Production" rows are `[to verify]` because the production mailbox's configuration and host are not in the repository (plan A4, Q1). Retention figures marked TBD are decisions for Brendan (plan D3, D4). Legal bases are proposals for counsel.

Legend: **V** read in code/config at the stated location; **R** from the research notes; **TBD** not decided.

## 1. Phone (not ours to hold)

| Data | Where | Retention | Evidence |
|---|---|---|---|
| Chats, contacts, credentials, keys | Askar wallet on the phone | User-set: forever (default), 1 year, 6 months, 30 days; disappearing timers enforced by the recipient's app only | R §2.3 |
| Chat photos | App-private files, iOS excluded from backup | Until deleted | R §2.2 |
| Attestation evidence | Only when hardware attestation is on (`useHardwareAttestation`, default false, `packages/core/src/contexts/store.tsx:54` V). Added to each relationship credential the phone issues, so the counterparty (and a witness in a witnessed exchange) receives it: platform, authentication method, hardware public key, certificate chain. Detail and the linkability finding in section 9 | Held by the counterparty | `evidence.ts:338-382` V; `vrc-manager.ts:709-720` V; section 9 |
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

APNs and FCM learn that a push for this app went to a device at a time (R §2.1, D). They are independent providers under their own terms. Firebase `app` and `messaging` SDKs are bundled even with push off (`app/package.json:85-86` V), but start nothing before the person turns notifications on: Android auto-initialisation is off in `app/firebase.json` (`messaging_auto_init_enabled: false`, merged into the manifest by the library's `build.gradle:84-90`), iOS remote-notification registration is off (`messaging_ios_auto_register_for_remote_messages: false`) and iOS Firebase Messaging auto-initialisation is off in `Info.plist` (`FirebaseMessagingAutoInitEnabled`, added in step F, needs a device build to confirm), the iOS pods are `Firebase/CoreOnly` with no Analytics (`Podfile:65-68`), analytics collection is deactivated on both platforms (`Info.plist`, `AndroidManifest.xml`), and `IS_ANALYTICS_ENABLED` is false in `GoogleService-Info.plist`. `FIRApp configure` runs at launch and contacts nobody by itself. Only `src/push/pushPlatform.ts` turns the start-up back on (`app/__tests__/push/pushPlatform.test.ts` pins this). After the person opts in, Android registers with FCM and iOS with APNs (the gateway sends to APNs directly); Google then learns of the install.

## 6. Remote logging (Grafana Loki, opt-in)

Switch: Settings, Developer, "Remote troubleshooting", behind a collection notice and a checkbox. While on, the logger runs at debug severity (`packages/remote-logs/src/logger.ts:75` V) and labels each line with a random six-digit `session_id`, the app name, version and OS version (`logger.ts:104-110`, `app/src/utils/logger.ts:15-22` V). It switches itself off after 60 minutes (`app/src/constants.ts:1` V; timer in `logger.ts:112-116` V), or sooner if the person turns it off.

Fixed in step F: `report()` and `reportProblem()` used to send an incident report (title, description, code, message, stack) to Loki whenever `REMOTE_LOGGING_URL` was set, without the opt-in (`ErrorBoundary.tsx:47`, `ErrorModal.tsx:52`). They now send nothing unless remote logging is on (`logger.ts` `report`, `app/src/utils/logger.ts` `reportProblem`; tests in `packages/remote-logs/src/__tests__/logger.comprehensive.test.ts` and `app/__tests__/reportProblem.test.ts`). The share-sheet problem report, which the person sends themselves, is unchanged.

Redaction (step F): everything sent through the Loki transport passes `redactValue` (`packages/remote-logs/src/redact.ts`): DIDs (the method is kept), JWTs, `Bearer`/`Basic` credentials, credentials in URLs, any run of 40 or more base58/base64url/hex characters (keys, hashes, push tokens, encoded DID documents), and the values of fields named `token`, `secret`, `password`, `handle`, `mnemonic`, `privateKey`, `apiKey`, `authorization`, `cookie`, `pin`, `jwt`, `seed`, `did`, `verKey`, `recipientKeys` (name matched after lower-casing and dropping `_` and `-`). It is a safety net based on shapes: IP addresses, free text, timings and message sizes are not removed, and a secret that does not look like any of these would pass. The on-phone log buffer used for the share-sheet report is separate (`app/src/utils/logBuffer.ts`) and only shortens long tokens.

Endpoint, operator and retention: unknown. `REMOTE_LOGGING_URL` is empty in `app/.env.sample` and the production value is not in the repository; the repository's own Loki example has retention off (`packages/remote-logs/loki-config.yaml:47-48` V). `[confirm with the log endpoint operator: who runs it, where, how long lines are kept, who can read them, and whether it is used for anything beyond fault finding]`. Until then, the warning screen promises neither deletion nor a sole purpose (it said "deleted after 3 days" and "solely for customer support", neither verifiable). Basis: consent for the opt-in path (the switch and checkbox). Open point: the Developer switch reads the logger's state once (`Developer.tsx:120`) and does not appear to follow the one-hour auto-off, so it can still read on after the logger has turned itself off `[to verify on a device]`.

## 7. Other parties the app may contact

Let's Encrypt (certificates), Cloudflare (dev tunnels only), GitHub raw (OCA schema fetch), the OTA update server (off by default), DID resolution hosts, VTA and room hosts the user chooses (R §2.1). Each `[to verify per build]`.

## 8. Not held

Names, phone numbers, emails, contact lists, location, message content, chat history (R §2.1, §2.5; Android manifest `app/android/app/src/main/AndroidManifest.xml:7-24` V).

## 9. What a counterparty learns from attestation evidence

Read from the code that builds it, not from `docs/HARDWARE_ATTESTATION_FLOW.md`. When hardware attestation is on, the phone signs each relationship credential it issues with a key held in secure hardware and attaches one evidence block (`vrc-manager.ts:709-720` V, built by `HardwareEvidenceBuilder.buildEvidenceBlock`, `packages/core/src/hardware-signing/evidence.ts:338-382` V). The credential goes to the counterparty and, in a witnessed exchange, the witness sees it (`vrc-manager.ts:1165-1168`). It contains:

| Field | Value | Notes |
|---|---|---|
| `type` | `BiometricAttestation` or `DeviceAuthentication`, plus `HardwareKeyAttestation` | Reveals whether the person approved with a biometric or the device passcode |
| `authenticationMethod` (and legacy `biometricMethod`) | `FaceID`, `TouchID`, `Fingerprint`, `Face`, `Iris` or `DevicePasscode` | The exact method; the legacy field is present for non-passcode methods |
| `hardwareBinding` | `keyStorage` (`SecureEnclave`, `StrongBox`, `TEE`, `Software`, `Unknown`), `platform` (`ios` or `android`), P-256, ECDSA-SHA256, `publicKey` (base64) | Platform, hardware class and the device key's public half |
| `attestation` | `format` (`apple-appattest-v1` or `android-key-attestation-v3`) and the PEM certificate chain from Apple or Google | Chain contents below |
| `signature` | The ECDSA signature and the hash of the signed content | |
| `id`, `created` | Random `urn:uuid` and an ISO timestamp | Signing time to the millisecond |

What the certificate chain carries (from the platform's formats, not from our code): on Android the leaf certificate holds the key attestation extension (OID 1.3.6.1.4.1.11129.2.1.17, `AttestationModule.kt:66`), which includes security level, the app's package name and signing-certificate digest, OS version and patch levels, and the verified-boot state and key; the app does not request device-identifier attestation (no `setDevicePropertiesAttestationIncluded` in `AttestationModule.kt`). On iOS the chain is Apple's App Attest credential certificate, whose extension carries a nonce and which is specific to the key. The evidence does not carry the App Attest `rawAttestationObject`. `[to verify on a device: the fields actually present in a real Android chain and an iOS chain]`.

Is the key per relationship? No. One key per install, reused for every relationship, every credential and the Bluetooth co-presence signature. Android uses one fixed alias, `vrc_hardware_signing_key` (`AttestationModule.kt:62`); iOS uses one fixed keychain tag, `<bundle id>.com.advancedidentity.vrc.hardware-signing-key`, and one App Attest key id in the keychain (`Attestation.mm:289-295`, `:316-336`); `ensureHardwareKey` returns the existing key when `hasHardwareSigningKey()` is true (`key.ts:101-110`) and takes no relationship argument. The key is replaced only when it is invalidated (Android: new biometric enrolment, `setInvalidatedByBiometricEnrollment(true)`, `AttestationModule.kt:277, 316`; or the old biometric-only key migration), when attestation recovery fails, or on "Wipe this phone" (`wipePhone.ts:54`).

Consequence: the public key, and the leaf certificate, are a stable identifier. Any two counterparties (or a witness and a counterparty) that compare notes can tell they dealt with the same phone, even though each relationship otherwise uses its own DIDs. That undercuts the pairwise-DID design for people who turn attestation on. It is a recommendation for a later change, not done here: a key per relationship (the attestation is per key, so a fresh App Attest or Android attestation for each, at a cost in time and in Apple/Google calls), or a presentation that proves "a genuine hardware key signed this" without revealing the key. See the step F companion note.

Retention: held by each counterparty and witness for as long as they keep the credential; the app cannot recall it. The Privacy Notice states the categories (section 8).
