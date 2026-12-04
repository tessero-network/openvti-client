# Privacy compliance — an honest demo notice, a way to erase your data, and the papers counsel needs

**Status:** Proposed. Draft for counsel and owner review; nothing is built. Step A (this plan and the draft legal documents) is the first PR of the stack. Step C (§7.3) is implemented on `feat/privacy-erasure`, not yet run against a live mailbox; see the status under §7.3.
<!-- plan-format: tiers -->
**Roadmap epic:** none yet.
**Scope:** What OpenVTI Client must tell people, let them delete, and document so that running the relay servers (mediator and push gateway) for a bounded demo is defensible under GDPR/UK GDPR, COPPA, ePrivacy and the app-store rules, and which small changes to the app, the gateway and the mediator's operation get there.
**Companions:** [`privacy-compliance-plan/`](./privacy-compliance-plan/) — review index in §12
**Parent / related:** [push-notifications-plan.md](./push-notifications-plan.md), [mediator-migration-plan/m3_affinidi_mailbox_subtask.md](./mediator-migration-plan/m3_affinidi_mailbox_subtask.md), [release-flow-plan.md](./release-flow-plan.md). Draft legal documents: [`docs/legal/`](../legal/README.md). Not legal advice.

## Overview
<!-- plan-part: human -->

> **Human part: for people deciding and reviewing.** What this is, what a person
> sees, how we'll know it works, and what is needed from whom. It adds nothing: the
> numbered precision part below is authoritative, and if the two disagree, the
> precision part wins and this part is the bug.

The first time someone opens the app they see a short notice: this is a demonstration app run by Tessero PBC, it is for test data, you must be 18 or older, and the servers that relay your messages can see technical data (your messaging address, IP address, message timing and size, and a push token if you turn notifications on) even though they cannot read the messages. They tap "I understand and agree" to go on. Later, in Settings, they can tap "Delete my data" and the relay forgets their mailbox. Today none of this exists: the Terms screen is a placeholder that onboarding skips, and the welcome text says "No analytics are recorded" (§2, §6).

```mermaid
flowchart LR
    open["Open the app for the first time"] --> notice["Before you start: demo notice"]
    notice -->|"I understand and agree"| onboard["Onboarding as today"]
    notice -.->|"Terms of Use or Privacy Notice"| docs["Read the full text"]
    docs -.-> notice
    onboard --> settings["Settings"]
    settings -->|"Delete my data"| confirm["Confirm deletion"]
    confirm -->|"Delete my data"| done["Relay data deleted"]
    confirm -->|"relay unreachable"| failed["Nothing was deleted: try again"]
```
The journey a person takes: a one-time notice with an acknowledgement, then deletion on demand. Dotted arrows are optional reading. (§6)

![Screens 1 to 4: 1. Before you start, the first-run notice; 2. Terms of Use; 3. Privacy Notice; 4. Delete my data on the relay](./privacy-compliance-plan/mockups/sheet.png)
The screens a person sees, in the app's theme: the notice, the two documents and the deletion confirmation. Sources: [01](./privacy-compliance-plan/mockups/01-before-you-start.svg), [02](./privacy-compliance-plan/mockups/02-terms-of-use.svg), [03](./privacy-compliance-plan/mockups/03-privacy-notice.svg), [04](./privacy-compliance-plan/mockups/04-delete-my-data.svg). The documents are drawn shortened; the app shows them in full. (§6)

Assumed in these mockups: the link colour on the notice and the primary tier for "Delete my data" are mockup choices; no header title or main action is a stand-in.

The work is a stack of six PRs on one feature branch, in three tiers that each stand alone. P0: the written documents for counsel, the in-app notice and Terms, and the "Delete my data" action. P1: the push gateway can drop a device's token (it cannot today), idle handles expire, and the relay's logs and storage are tightened. P2: iOS and Android hygiene and log redaction (§7.0).

This plan **makes no claim that the demo label exempts us** from any law: no exemption for a demo, beta or free service was found. It does not claim that encryption takes metadata outside GDPR. The honest framing is a minimal-metadata relay with content opaque to us, short retention and user-controlled deletion. Deleting an account does not erase copies already delivered into other people's queues or phones, and the same address can sign up again (§1, §3.1, §9).

The draft legal documents in `docs/legal/` (privacy notice, Terms, demo notice, data map, security programme, breach runbook, law-enforcement policy, Art. 30 record and DPIA screening, children and age policy, store posture, counsel checklist) are drafts for counsel review, not advice. Where this plan had to assume something it marks it **Assumption:** with a fallback, and §5.2 collects them all (§5.2, §7.1).

Two things were investigated that change the research notes: the production mailbox's delete operations are present and reachable at the v0.53.0 source (so the app can erase data it never asked to erase before), and an iOS `PrivacyInfo.xcprivacy` already exists (the notes said none) (§2.2, §2.5).

**How it works underneath**

```mermaid
flowchart LR
    phone["Phone app"] -->|"DIDComm over TLS: ciphertext, DIDs, IP, timing, size"| mbx["Wallet mailbox (Affinidi mediator, Redis)"]
    phone -->|"push/register over HTTPS: push token"| gw["Push gateway (vti-push-gateway + local patches)"]
    mbx -->|"wake webhook: handle only"| gw
    gw -->|"contentless push"| apns["Apple APNs / Google FCM"]
    phone -.->|"opt-in only: logs"| loki["Remote logging (Loki)"]
    classDef new fill:#e8f0ff,stroke:#336
    delnode["Delete my data (step C)"]:::new -->|"queue/purge, account/remove"| mbx
    unreg["push/unregister (step D)"]:::new --> gw
```
What each server sees, and the two new erasure paths drawn in blue: step C's purge and remove on the mailbox, and step D's unregister on the gateway. (§2.1, §3.2, §3.3)

**How we'll know it works**

| Claim | Proved by | Runs where | Status |
|---|---|---|---|
| The checker accepts the plan and its companion | `check-plans.ts` (§8.1) | CI "Plan structure" and by hand | Run in step A |
| Every factual claim in the legal drafts traces to code or the research notes, or is marked `[to verify]` | Companion's evidence table, re-read by counsel (§8.1) | By hand | Done once in step A |
| The first-run notice blocks onboarding until acknowledged, and re-appears on a version bump | jest, `app` and `packages/core` (§8.2) | CI | Planned (step B) |
| The "No analytics are recorded" claim is gone and the replacement is true | jest string test plus dependency grep (§8.2) | CI | Planned (step B) |
| "Delete my data" sends purge and remove, discards the mailbox identity, and reports failure honestly | jest with the mailbox test harness (§8.3) | CI | Planned (step C) |
| The mediator actually erases on those requests | Lab run against the pinned mailbox image (§8.3) | Lab stack | Planned (step C) |
| Delivered mail is acknowledged after durable storage | jest, plus a lab observation of the queue (§8.3) | CI and lab | Planned (step C) |
| The gateway forgets a token on `push/unregister` and idle handles expire | Rust tests in the gateway patch set (§8.4) | Gateway CI, by hand | Planned (step D) |
| Logs carry no DIDs or IPs at the new level; deleted ciphertext leaves the AOF | Config review plus a lab run (§8.5) | Lab stack | Planned (step E) |
| The dormant-account script lists, and under explicit instruction removes, idle accounts | `bun test` (§8.5) | CI | Planned (step E) |
| Hardware behaviour of any of this on a physical phone | Not covered: no step changes attestation or BLE (§8.6) | n/a | Not covered |

Simulators prove the UI and wiring; only the lab run proves the relay erases, and only the production configuration, which this repository does not contain, proves what the live relay does (§8, §9).

**Where it stands:** Proposed. Counsel has not reviewed anything. Step A is ready for review. Steps B to F wait for Brendan's go-ahead on each tier; the production mailbox's configuration and operator are not in this repository and must be confirmed before anything is published (§2.1, §11).

**Open decisions**

| Question | Recommendation | Who decides | By when, or what it blocks |
|---|---|---|---|
| How long a push token is kept after the phone was last seen | 30 days idle, then the handle is dropped; the phone re-registers when it next opens the app. Shortest value in the 30 to 90 day range the research suggested, and re-registration is automatic (§5.3 D3) | Brendan | Blocks the retention figure in the privacy notice and step D's default |
| Whether `delivered_expiry_seconds` is set to a short value | Yes, 3 days: delivered-but-unacknowledged mail goes sooner; the cost is a phone that crashes before acknowledging loses its redelivery margin after 3 days (§5.3 D4) | Brendan | Step E; the privacy notice's "7 days" wording |
| Whether to appoint EU and UK representatives | No, for the pilot: do not market in the EU or UK and do not open storefronts there. Appoint them (Art. 27) only if that changes (§5.3 D5) | Brendan, then counsel | Blocks any EU/UK availability |
| Whether to gate the pilot with `explicit_allow` and an enrolment step | Not yet: say it in the documents as the fallback and use it if a user cap is needed (§5.3 D6) | Brendan | Step E documentation only |
| Whether to encrypt tokens at rest in the gateway store | No: document 0600 plus disk encryption first, encrypt only if counsel asks (§5.3 D7) | Brendan | Not blocking |

**Decisions made**

| Decision | Who | When | Why |
|---|---|---|---|
| The privacy work ships as a stack of six PRs on `feat/privacy-compliance`, A to F, in tiers P0, P1, P2 | Brendan | 2026-12-03 | Each tier ships alone; paperwork and the deletion action are the two items that most support the "minimal-metadata relay with user-controlled deletion" position |
| Legal documents are drafted in the repository under `docs/legal/` as drafts for counsel | Brendan | 2026-12-03 | Counsel needs one reviewable set; nothing in them is published until reviewed |

**Not doing:** no change to the VTA, room hosts or the witness server (not ours to operate, or out of scope); no age verification; no export feature (Art. 15/20 export is a later option, §11); no geoblocking code (store availability is configured in the store consoles); no claim of compliance (§1.2).

---

<!-- plan-part: precision -->

> **Precision part: for implementers and agents.** Complete, exact and normative:
> implement from this part. Sections are numbered, and a bare `§n` means this
> plan's section n.

## 1. Scope, non-goals and baseline

### 1.1 Scope

OpenVTI Client is a mobile wallet; the servers its phones talk to for messaging are a wallet mailbox (Affinidi mediator on Redis) and, when push is on, a push gateway. This plan covers:

- the written records and notices a controller of those two servers is expected to have (the draft documents under `docs/legal/`);
- the in-app Terms, privacy notice, demo notice, acknowledgement, About marker and the correction of the claim "No analytics are recorded";
- a client action that erases what the mailbox holds for this phone, wired into contact deletion and a new wallet wipe;
- local patches to the push gateway (unregister, idle expiry) and the app calls that use them;
- mediator operations: log level, Redis AOF and backup hygiene, a dormant-account prune script, a delivered-mail expiry value, and a pilot-gating document;
- client hygiene found in the audit (iOS and Android declarations, Firebase when push is off, legacy BC Wallet strings, remote-log redaction, attestation-evidence notes).

### 1.2 Non-goals and non-claims

- **Not legal advice and not a compliance claim.** The documents are drafts for counsel (`docs/legal/README.md`). No step asserts that the product complies with any law.
- No exemption is claimed for the demo, beta, free or pilot label. None was found (§4.1). The label supports expectation-setting and, backed by facts (store tracks, short retention, an end date), a bounded-pilot story.
- Encryption does not take identifiers and metadata out of GDPR (§4.2).
- No change to the VTA (users choose their own; the plan neither operates nor recommends one), to room hosts, or to the witness server.
- No user export (this plan's §11, Q4), no age verification, no EU/UK representative appointment, no DPO decision (counsel questions in `docs/legal/counsel-review-checklist.md`).
- Account removal does not erase messages already delivered into other people's queues or phones, and the removed address may sign up again under open sign-up (§2.2, §9).

### 1.3 Baseline

| Item | Value |
|---|---|
| OpenVTI Client | `01d5e6f0` on `rebrand/openvti-client`; this plan's branch `feat/privacy-docs` is cut from `feat/privacy-compliance` at the same commit |
| Upstream clones read (read-only), `/var/tmp/brendan-upstream-privacy-2026-12-03/` (`.keep-until` 2026-12-17) | push gateway `gw` at `e542a9d` (OpenVTC `vti-push-gateway`, PR #35); wallet mailbox source `mbx` at `f6ed815` (`affinidi-messaging-mediator` v0.53.0); `tdk` at `5558061` (affinidi-tdk-rs, the bundled gateway mediator, v0.33.1); `tt` (Trust Tasks specs) |
| Research basis | `/srv/dev/scratch/2026-12-03-bam-privacy-compliance-research.md` and `…-gap-closure-plan.md` (Brendan's BAM session, 2026-12-03) |
| Not read | The production mailbox's real configuration, host, operator and logging (they are CI secrets and a private infrastructure repository, `deploy/openvti-client-messaging/mailbox/README.md`); Apple and Google policy text (not fetched); Signal's own GDPR article (403 to the fetcher) |

## 2. Current state

Evidence tags: **[V]** read in this tree at `01d5e6f0`, or in the pinned clone at the stated commit, while writing this plan; **[R]** carried from the research notes (read by the earlier session, not re-read); **[D]** stated in repo documents only; **[M]** model background knowledge, to be checked against the primary text.

### 2.1 Who sees what

- **Wallet mailbox** (the server the app's `MEDIATOR_URL` points at). The production value is a build-time CI secret, so the operator and its logging cannot be read from the repo [V: `.github/workflows/staging.yaml`, per research]. Its deploy package is `deploy/openvti-client-messaging/mailbox/`: Affinidi mediator at v0.53.0 (`f6ed8159`), `mediator_acl_mode = "explicit_deny"` (open sign-up, `mailbox.toml:81`), `global_acl_default` includes `LOCAL` (`mailbox.toml:122`), `message_expiry_seconds = "604800"` (7 days, `mailbox.toml:186`), `delivered_expiry_seconds = "0"` (`mailbox.toml:189`; the comment at `:187-188` says collected-but-unacknowledged mail keeps the full 7 days, so 0 means off), `log_level = "info"` with JSON lines (`mailbox.toml:27-29`), Redis with `--appendonly yes --appendfsync everysec` (`mailbox/docker-compose.yml:74`), and Caddy with no access log by design (`mailbox/Caddyfile:14-16`). Its README says it is a test deployment [R].
- **Gateway's mediator** (`deploy/openvti-client-messaging/mediator/`): `affinidi-tdk-rs` v0.33.1, `explicit_allow` (`mediator.toml:91`), only the gateway signs in. Not what phones talk to.
- **Push gateway** (`deploy/openvti-client-messaging/gateway/`, upstream `vti-push-gateway` `e542a9d` plus local patches `0001` to `0004`, listed in `gateway/patches/`). Stores raw APNs/FCM tokens in clear text in `gateway-store.json`; the store maps handle to registration, controller VTA, allowed triggers and `created_at`; the API has `push/register/0.2`, `push/provision/0.2` and `push/wake/0.2` and no unregister [V: `gw/tests/api.rs:31-33`; `gw/src/store.rs:73,519,533`]. The only sweeps are for never-provisioned handles (`GATEWAY_UNPROVISIONED_TTL_SECS`, default 3600) and dead tokens [V: `gw/src/main.rs:44`; R for the default]. "Stored in clear text" and "no unregister" are also in `push-notifications-plan.md` §8 ("Push tokens are stored in clear text"; "No unregister at the gateway") [V: that plan, lines 486-489]. Push is off by default (`PUSH_GATEWAY_URL` empty) [R].
- **Personal agent (VTA)**, **room host**: chosen or operated by others; they are outside the controller analysis here (§1.2). Room hosts that Tessero runs would become ours [R].
- **Third parties** [R]: Apple APNs, Google FCM, Let's Encrypt, Cloudflare (dev tunnels), GitHub raw (OCA schema fetch), the OTA update server (off by default), DID resolution hosts, links to SurveyMonkey and keyring.app. Firebase `app` and `messaging` are in `app/package.json:85-86` [V] and the Google config files are committed [R], even when push is off. No analytics SDK appears in the package manifests searched [R].
- **Remote logging**: `packages/remote-logs`. Opt-in with a warning and an auto-disable timer, but transport severity is fixed at `debug` (`logger.ts:94`), labels include `session_id` (`logger.ts:102-109`), and `report(bifoldError)` calls the Loki transport directly with no check of `remoteLoggingEnabled` (`logger.ts:158-172`); it is called from `ErrorBoundary.tsx:47` and `ErrorModal.tsx:52`, and the transport throws when no `lokiUrl` is set (`transports/loki.ts:36-37`). So an error report can be sent without the person having opted in, whenever a Loki URL is configured [V]. Whether the production build sets one is not known.

### 2.2 What the mailbox can erase, and what the app sends

At the v0.53.0 source the following are implemented, and reachable by a phone account under our config [V unless noted]:

| Operation | Source | Notes |
|---|---|---|
| `messaging/message/delete` | `mbx/crates/affinidi-messaging-mediator/src/messages/protocols/mediator_ops.rs:1128-1233` | Own account allowed (`DeletionAuthority::Owner`); refused only for privileged (admin/root) targets (`guard_privileged_target`). Up to 100 ids per call |
| `messaging/queue/purge` | `mediator_ops.rs:1305-1358` | Whole queue of one account, optional `olderThanSeconds` (`:1278-1288`) |
| `messaging/account/remove` | `trust_tasks/accounts.rs:539-571` | Self or admin; refuses protected accounts |
| Pickup `messages-received` ack | `message_pickup.rs` | Deletes delivered mail on acknowledgement [R] |

Also from the research [R], re-checked only for existence above: the Trust Task gates (`recipient` = mediator DID, `issuedAt` within 5 minutes, a Data Integrity proof by a key in the issuer's DID, issuer = authenticated sender, `(sender, id)` claimed once); `account/remove` does not delete messages the account **sent** that sit in others' queues; peer queues, `SESSION:*` (until TTL), the audit log, others' access lists and global counters remain; the DID can re-register; `SESSION:<id>` holds the plaintext DID; Redis AOF keeps appended ciphertext until a rewrite.

The app today sends only `account/update` to the mailbox (`packages/core/src/modules/trust-tasks/module/walletMailbox.ts`, `VtiMediatorTransport.ts`) [R; both files exist, `git ls-files`]. No client call for purge, delete or remove exists [R, by grep]. `messagePickupLifecycle.ts` handles background and foreground transitions and contains no acknowledgement logic [V: file header, lines 1-24]; whether Credo acknowledges delivered mail after storage was checked in step C: the wallet mailbox session does, Credo's stock Pickup 2.0 handler does not (this plan's §7.3 status; the companion is `2026-12-03-bam-step-c.md`).

### 2.3 Terms, notices and consent

- `Terms.tsx` shows a placeholder (`app/src/screens/Terms.tsx:37`, "TODO: Replace with OpenVTI Client terms of service") and `isTermsComplete()` returns `completed: true` so onboarding skips it (`app/src/onboarding.ts:18-21`) [V]. The screen dispatches `DID_AGREE_TO_TERMS` with `TermsVersion` (`Terms.tsx:32-35`) [V], which step B reuses.
- The welcome text `PrivateConfidentialParagraph` says "The Applied Social Media Lab doesn't know when you use digital credentials, unless you're interacting with them. No analytics are recorded." (`app/src/localization/en/index.ts:89`; also `pt-br/index.ts:83`) [V]. It names an entity other than the one About names (§5.2 A1) and the claim is broader than what the servers see (§2.1).
- About says "This repository and the App Store and Google Play builds are maintained by Tessero PBC as a service to the community, to provide a demonstration reference app." (`packages/core/src/screens/About.tsx:116-118`) [V].
- No age statement, date-of-birth field or parental feature exists [R]. Consent exists only for remote logging and the OS push prompt [R].

### 2.4 Local deletion today

Per-contact and per-chat deletion work locally; "Clear chat" removes this phone's copy only; there is no wallet-wide reset and no export; Android cloud backup is disabled; iOS backup exclusion is verified only for chat media [R].

### 2.5 Platform declarations

- iOS `Info.plist` (`app/ios/AriesBifold/Info.plist`) [V]: camera string "Camera used for QR Code scanning and video calls" (`:98`); location string "We include this permission because a library our app uses references it, even though we don't use it directly" (`:104`); microphone string "… to enable video calls" (`:106`); Bluetooth, Face ID, Local Network and Photo Library keys present.
- **`app/ios/PrivacyInfo.xcprivacy` exists** and is in the Xcode project (`project.pbxproj:12,56,206`). It declares four required-reason API categories (UserDefaults, FileTimestamp, DiskSpace, SystemBootTime) and no `NSPrivacyCollectedDataTypes`, `NSPrivacyTracking` or tracking-domain keys [V]. The research notes said none existed; that is corrected here and step F reviews and extends it rather than adding it.
- Android manifest permissions [V: `AndroidManifest.xml:7-24`]: network, Wi-Fi state and multicast, audio settings, biometric and fingerprint, internet, vibrate, camera, post-notifications, record-audio, wake-lock, Bluetooth. No location, contacts or SMS.
- Legacy BC Wallet strings about ID photo, birthdate and a government-ID video call remain; reachability is unconfirmed [R].

## 3. Design

### 3.1 The position the documents and steps support

"A minimal-metadata relay with content opaque to us, short retention and user-controlled deletion." Encryption earns specific credit and nothing more [M, counsel to confirm]: no access to content (no Art. 9 exposure, a short "what we can produce" answer); Art. 25 and 32 credit; Art. 34(3)(a) (no duty to notify individuals of a breach of data rendered unintelligible; the 72-hour authority notice for metadata still applies); a stronger Art. 11 and 12(2) position on requests we cannot attribute; DSA mere-conduit and ECPA content-versus-metadata arguments; legitimate-interests and ePrivacy "strictly necessary" arguments for routing data and tokens. What it does not do: metadata (DIDs, IPs, timestamps, sizes, tokens) stays personal data in our hands (Recital 26; Breyer C-582/14) [M].

Roles, assumed and flagged (§5.2 A7): Tessero PBC is controller for the mailbox it operates and for push-token storage. Apple and Google are independent. Hosting providers are processors needing Art. 28 terms.

### 3.2 Data flows (the data map's backbone)

`docs/legal/data-map-and-retention.md` lists every field by system. The systems are the phone, the mailbox and its Redis (accounts, sessions, queued ciphertext, rate-limiter state in memory), the Caddy proxy (no access log), the gateway store, JSON logs, optional Loki, and Apple/Google push services.

### 3.3 Erasure paths

1. **Mailbox, user-triggered (step C).** In order: `queue/purge` for `receive`, `queue/purge` for `send`, `account/remove` with `did` set to the SHA-256 of the account DID, each as a Trust Task (type URI `https://trusttasks.org/spec/messaging/<task>/0.1`, wrapped in the DIDComm Trust Tasks envelope `https://trusttasks.org/binding/didcomm/0.1/envelope`) signed by the key the app already uses for `account/update`. After success the app discards its mailbox DID and session, so the next start creates a fresh account.
2. **Mailbox, automatic.** `message_expiry_seconds` (7 days) and the two cleanup processors (`mailbox.toml:246,267`); acknowledgement on receipt; optional `delivered_expiry_seconds`; the dormant-account prune (step E).
3. **Push gateway, user-triggered (step D).** New non-standard Trust Task `push/unregister` carrying `{handle, token}`; the gateway removes the handle if the SHA-256 of the supplied token equals the stored digest (the store already indexes by digest). Alternative authoriser: a controller-VTA proof, as `provision` uses. Only the phone knows its raw token, so no VTA and no new key is needed (§5.2 A5).
4. **Gateway, automatic.** `last_active_at` (serde default), updated on register, provision and wake; `sweep_idle(ttl)` driven by `GATEWAY_IDLE_TTL_SECS` (unset means off).
5. **Existing workaround (kept):** a controller-signed `provision` with `allowedTriggers: []` makes the handle "unprovisioned", and the existing sweep drops it within about a minute; it needs the user's VTA [R].

### 3.4 What the app tells people

The first-run notice, Terms, Privacy Notice and a "Demo" marker in About (§6). The documents' text lives in `docs/legal/`; step B copies the notice and Terms text into localization and renders the Terms and Privacy Notice in app. English only at first; other locales fall back to English (§5.2 A12).

## 4. Constraints (cited)

All [M] or [S] unless marked. Counsel verifies each against the primary text (`docs/legal/counsel-review-checklist.md`).

### 4.1 Demo status and stores

- GDPR Art. 3(2): applies to offering goods or services to people in the Union "irrespective of whether a payment … is required" [V, gdpr-info.eu, per research]. Recital 18: the household exemption does not cover whoever provides the means [M].
- COPPA covers commercial operators, not non-profits (FTC FAQ B.5) [V per research]; applies to services directed to under-13s or with actual knowledge; the 2025 amendments (90 FR 16918, published 22 Apr 2025, effective 23 Jun 2025, main compliance date 22 Apr 2026) add a written retention policy, a written information-security programme and separate consent for third-party disclosure [M for the content; dates V per research].
- Apple App Review Guideline 2.2: "Demos, betas, and trial versions of your app don't belong on the App Store – use TestFlight instead." [V per research; text not re-fetched]. TestFlight: up to 10,000 external testers, 90-day builds [R]. Google exempts internal-track-only apps from the Data safety form; closed, open and production tracks need it [V per research].
- A non-EU operator not targeting the EU has an Art. 3(2) argument (EDPB 3/2018, read via summary only) [V partial].

### 4.2 GDPR and related

Art. 11 and 12(2) (identification), Art. 13 (notice), Art. 25, 28, 30, 32, 33 (72 hours), 34(3)(a), 35, 37, 27 (representative) [M]. ePrivacy Art. 5(3) "strictly necessary" for push tokens, with the OS notification permission as the opt-in [M]. EU-US Data Privacy Framework adequacy 10 Jul 2023; General Court dismissed Latombe 3 Sep 2025 (T-553/23); appeal pending as C-703/25 P [V per research]. Keep SCCs as fallback.

### 4.3 Other

Texas SB 2420 in effect after the Supreme Court allowed enforcement (July 2026) [V per research]; Utah and Louisiana unconfirmed. EU Regulation (EU) 2026/1881 interim derogation until 3 Apr 2028 [V search level]. UK Online Safety Act, DSA Art. 4 and 13, SCA/ECPA, NCMEC reporting [M]. The full survey is in the research notes §4; the counsel checklist lists what to verify.

## 5. Decisions, assumptions and rejected alternatives

### 5.1 Decisions and rejected alternatives

- **Erasure goes through the mediator's own Trust Tasks, not a bespoke endpoint.** They exist upstream, are reachable by phone accounts under our config (§2.2), and need no change to a server we run from an upstream image. Rejected: a custom purge service (new attack surface, maintained fork).
- **Gateway unregister is authorised by token knowledge, with a controller-VTA proof as an alternative.** Rejected: requiring the VTA only, because VTA choice is the user's and some users have none reachable (§3.3). Rejected: an unauthenticated unregister by handle, because handles are not secret from the mediator's wake webhook and anyone holding one could drop a stranger's registration.
- **The notice and Terms are shown in-app and acknowledged by tap, once per version.** Rejected: link-only Terms in the store listing (not reviewable at first run).
- **No age gate or date-of-birth field.** Stating 18+ and the store rating is the minimum; collecting age would create the "actual knowledge" the posture avoids (§5.2 A2).
- **Pilot gating by documentation first.** `explicit_allow` plus enrolment stays documented as the fallback (`mailbox.toml:20-22` already describes it for the other mediator) and is used only when a user cap is wanted (D6).
- **Client hygiene is P2.** None of it changes what the servers hold; it changes what the stores and OS are told.

### 5.2 Assumptions register

Every assumption the plan and the legal drafts make, in one place. Each has the reason and a same-tier fallback.

| # | Assumption | Reason | Fallback if wrong | Investigated or assumed |
|---|---|---|---|---|
| A1 | The operating entity is **Tessero PBC**, a for-profit public benefit corporation, so COPPA applies as a commercial operator | About says "Tessero PBC maintains the app" (`About.tsx:116-118`); the localization still names "The Applied Social Media Lab" (`en/index.ts:89`), and URLs name keyring.app | If counsel finds a non-profit entity operates the service, relax the COPPA items in `children-and-age-policy.md`; keep the rest. Step B replaces the old name with whichever entity counsel confirms | Investigated the strings; entity status assumed |
| A2 | Minimum age is **18**; store rating set to the highest available | One clause, avoids Art. 8 country variation (13 to 16), keeps COPPA out of actual-knowledge territory | **16+**: change one constant and the clause; Art. 8 default is 16 | Assumed |
| A3 | Distribution is TestFlight and Play internal/closed tracks, available in the US and Canada, **not marketed in the EU or UK**, and not available in China, India, Korea or Australia until cleared | Apple 2.2; the research's launch-territory recommendation; Art. 3(2) argument. The research also suggested launching EU/UK; this plan narrows it because no EU/UK representative is appointed | Appoint EU/UK representatives (Art. 27) and a DSA legal representative before enabling those storefronts; drafts keep EU/UK rights text so nothing needs rewriting | Assumed; store behaviour not verified |
| A4 | The production mailbox is built from `affinidi/affinidi-messaging-mediator` v0.53.0 and its config matches `deploy/.../mailbox.toml` | `deploy/.../mailbox/README.md` says so | The delete operations were re-read at v0.53.0 (this plan's §2.2), so only the production config is unverified. If production differs, step C's lab test fails and step C is blocked until the image is aligned | Source investigated; production config assumed |
| A5 | Gateway `push/unregister` is authorised by token knowledge (SHA-256 digest match), with controller-VTA proof as an alternative | Only the phone knows its raw token; needs no new key | Controller-VTA proof only (the existing `provision` workaround, §3.3 item 5) | Design proposal; gateway source read at `e542a9d` |
| A6 | No VTA is baked into builds or onboarding | Keeps the VTA outside our controller analysis | If a default exists, name it in the privacy notice and treat its operator as a recipient. Step B greps for it and records the result | Not yet checked in code; step B acceptance |
| A7 | Tessero PBC is controller of the mailbox it operates and of push-token storage | The research's role analysis [M] | If counsel says processor or joint controller, `records-of-processing-and-dpia-screening.md` and the notice change; no code change | Assumed |
| A8 | The queue TTL in production is 7 days | `mailbox.toml:186` | If production differs, the privacy notice quotes the real figure | Assumed |
| A9 | Push-token retention default: **30 days idle** | Shortest value in the 30 to 90 day range; re-registration is automatic | 90 days: one environment variable, one number in the notice | Proposal |
| A10 | The pilot's end date and user cap are unset | Not in the research | The documents carry `[end date]` and `[user cap]` placeholders; step A does not invent them | Placeholder |
| A11 | Apple and Google policy text and form fields are as the research recalls | Not fetched | `store-and-distribution-posture.md` marks each answer `[to verify]` | Assumed |
| A12 | English-only Terms and notices at first | Counsel reviews one language | Other locales fall back to English and are listed as untranslated in the PR | Assumed |
| A13 | The Settings route for "Delete my data" is a new row in the existing Settings screen | A screen's location is not specified in the research | Any other route; copy is unchanged | Assumed |

### 5.3 Open decisions

Recommendation first, with pros and cons.

- **D3. Push-token idle retention.** Recommend 30 days. Pros: shortest listed; devices re-register on launch. Cons: a phone unopened for 31 days stops getting wakes until opened. Alternative 90 days: fewer lost wakes, longer retention to justify.
- **D4. `delivered_expiry_seconds`.** Recommend 3 days. Pros: delivered-but-unacknowledged mail leaves sooner; matches the shorter retention story. Cons: a phone that collected and crashed before acknowledging loses redelivery after 3 days (`mailbox.toml:187-188`). Alternative: leave 0.
- **D5. EU/UK and DSA representatives.** Recommend none for the pilot (A3). Pros: no recurring cost; honest with the unmarketed posture. Cons: any EU/UK user who finds the app is outside the posture; the Art. 3(2) argument is not a safe harbour.
- **D6. `explicit_allow` gating.** Recommend not yet. Pros: no onboarding friction. Cons: no hard user cap; open sign-up accounts accumulate until the prune script runs.
- **D7. Gateway token encryption at rest.** Recommend document-first. Pros: no key management. Cons: clear-text tokens at rest rely on file mode 0600 and disk encryption.

## 6. UX: screens, states, copy, accessibility

Mockups for 6.1, 6.2 and 6.5 are in `privacy-compliance-plan/mockups/` (step B), generated from the app's theme by `scripts/plans/mockup-kit`; the copy below is the text they draw. The About row (6.3) and the welcome text (6.4) change existing screens and are not drawn.

### 6.1 "Before you start" (first run), above the tabs, no tab bar

- Header title: "Before you start". Main action: "I understand and agree". Secondary links: "Terms of Use", "Privacy Notice".
- Body (verbatim in `docs/legal/demo-notice.md`):
  - "OpenVTI Client is a demonstration app maintained by Tessero PBC. Use it for testing only, and do not put real personal, financial or sensitive information in it."
  - "Your messages are end-to-end encrypted, so the relay servers cannot read them. They can still see technical data needed to deliver them: your messaging address, your IP address, when messages are sent and how large they are, and, if you turn on notifications, your device's push token."
  - "Messages that have not been delivered are deleted after 7 days."
  - "You must be 18 or older to use this app."
- States: shown on first run and again whenever `TermsVersion` changes; the button is the only way on (no skip); no error state. If the Terms or Privacy Notice cannot render, the screen shows the same text bundled with the app (they are local, not fetched), so there is no loading state.
- Accessibility: the body is one scrollable text block with a heading role on the title; the button and both links meet the app's minimum touch target; text scales with the system font size.

### 6.2 Terms of Use and Privacy Notice screens

Header titles "Terms of Use" and "Privacy Notice". Body: the text of `docs/legal/terms-of-use.md` and `privacy-notice.md` with draft banners and `[to verify]` markers removed only after counsel signs off. A scrollable text screen with no action (back returns to the caller). Also reachable from About and Settings.

### 6.3 About

Adds a row "Demo: OpenVTI Client is a demonstration app" with links to the Terms of Use and Privacy Notice. Existing About text stays.

### 6.4 Welcome text correction

`PrivateConfidentialParagraph` becomes: "Your privacy is important.\n\nThe relay servers that deliver your messages cannot read them, but they can see technical data such as your messaging address, IP address and message timing. See the Privacy Notice for the details. The app does not include an analytics service.\n\nYou approve every use of your digital credentials, and only provide the information that's needed." The last claim is checked against the dependency lists in step B (§7.2); if an analytics component is found, the sentence is removed and the finding recorded.

### 6.5 "Delete my data" (step C), in Settings, above the tabs

- Settings row: "Delete my data on the relay".
- Screen title: "Delete my data on the relay". Body: "This removes your mailbox and any messages waiting for you or sent by you from the relay. It does not delete messages already on other people's phones, and it does not delete anything on this phone." Main action: "Delete my data". Cancel: "Cancel".
- Success: "Your data on the relay was deleted."
- Failure (relay unreachable or refused): "We could not reach the relay. Nothing was deleted. Try again." Partial failure (purge succeeded, remove failed): "Your waiting messages were deleted but your mailbox could not be removed. Try again."
- Accessibility: the destructive action uses the app's destructive button tier and an alert role; the result is announced to screen readers.
- Contact deletion and "Wipe this phone" (§7.3) reuse the same action; "Wipe this phone" screen title "Wipe this phone", body "This deletes everything stored in this app on this phone, including your contacts, chats and credentials. It cannot be undone.", main action "Wipe this phone".

## 7. Steps and acceptance criteria

### 7.0 Tiers, lanes and order

Each tier is a complete, working product that builds on the one before. If time runs out after any tier, what exists works. No step depends on a later tier. Where a step's text would refer to a later step's feature, it carries a marker that is filled in when that step ships (for example, the notice's deletion sentence arrives with step C).

| Tier | Exit criterion | Demo or test |
|---|---|---|
| P0 | The draft legal set exists for counsel; a fresh install shows the notice and does not continue until it is acknowledged; a person can erase their mailbox from Settings | Fresh install on a simulator shows "Before you start"; "Delete my data" removes the account on a lab mailbox (§8.3) |
| P1 | A phone's push token can be dropped at the gateway and idle handles expire; relay logs, AOF and dormant accounts are controlled | Gateway test: register, unregister, wake returns an unknown handle; script dry-run lists dormant accounts (§8.4, §8.5) |
| P2 | The iOS and Android declarations match what the app does; remote-log reports redact and honour the opt-in | A privacy-manifest review checklist passes; a jest test shows `report` does nothing without opt-in (§8.6) |

| Lane | Owner | Steps |
|---|---|---|
| Documents | Brendan | 7.1 |
| App and UI | Brendan | 7.2, 7.3, 7.6 |
| Push gateway | Brendan | 7.4 |
| Mediator operations | Brendan | 7.5 |

```mermaid
flowchart LR
    A["PR 1: plan and legal drafts (P0)"] --> B["PR 2: in-app notice and Terms (P0)"]
    A --> E["PR 5: mediator ops (P1)"]
    A --> F["PR 6: client hygiene (P2)"]
    C["PR 3: mediator erasure client (P0)"] --> D["PR 4: gateway unregister (P1)"]
    linkStyle 3 stroke-width:4px
```
Critical path: PR 3 then PR 4, because the gateway's app-side unregister needs the wipe action that step C adds. PR 1 and PR 3 can start together; PR 2, PR 5 and PR 6 wait only on PR 1.

| PR n of N | Step | Tier | Base | Can start after |
|---|---|---|---|---|
| 1 of 6 | 7.1 | P0 | feat/privacy-compliance | none |
| 2 of 6 | 7.2 | P0 | feat/privacy-compliance | PR 1 |
| 3 of 6 | 7.3 | P0 | feat/privacy-compliance | none |
| 4 of 6 | 7.4 | P1 | feat/privacy-compliance | PR 3 |
| 5 of 6 | 7.5 | P1 | feat/privacy-compliance | PR 1 |
| 6 of 6 | 7.6 | P2 | feat/privacy-compliance | PR 1 |

PRs do not depend on each other's code except where "Can start after" says. Each PR targets `feat/privacy-compliance`. Within P0, stopping after PR 1 leaves the documents; after PR 2, an honest notice; after PR 3, deletion.

### 7.1 This plan and the draft legal documents (P0)

**Owner:** Brendan

Adds this plan, its dated companion and `docs/legal/` (README index plus eleven drafts). Docs only.

Acceptance:
- `node --experimental-strip-types scripts/plans/check-plans.ts` passes for the plan and the companion.
- Every file in `docs/legal/` carries a "DRAFT FOR COUNSEL REVIEW, not legal advice" banner and a "Status / open items" header; the README indexes all of them.
- Every factual claim about our systems traces to a file and line, the research notes, or is marked `[to verify]`; the companion records the evidence and what was re-read (companion "Precision check").
- Placeholders (`[privacy contact email]`, `[end date]`, `[user cap]`, `[token retention TBD]`) are marked and not filled with invented values.
- The documents' retention figures match §2.1 (7-day queue TTL, token retention marked TBD with the A9 proposal).
- The README row for this plan is added to `docs/plans/README.md`.

### 7.2 In-app notice, Terms, Privacy Notice, About marker, claim fix (P0)

**Owner:** Brendan

Changes: `isTermsComplete()` (`app/src/onboarding.ts:18-21`) returns completed only when the stored `DidAgreeToTerms` equals the current `TermsVersion`; `Terms.tsx` shows the notice of this plan's §6.1 with the two links; new "Terms of Use" and "Privacy Notice" text screens (this plan's §6.2); About row (this plan's §6.3); the welcome-text correction (this plan's §6.4) in `en` and `pt-br` (pt-br marked as English until translated, A12); the entity name replaced per A1; mockups generated per `docs/plans/CLAUDE.md` with a contact sheet.

Acceptance:
- Fresh install shows "Before you start", no way past it except "I understand and agree"; the acknowledgement persists; bumping `TermsVersion` shows it again.
- Existing installs (state with no stored version) see the notice once on next launch (migration, §9.3).
- The strings equal `docs/legal/demo-notice.md` verbatim.
- `PrivateConfidentialParagraph` no longer contains "No analytics are recorded"; a test fails if that phrase returns.
- A dependency check (recorded in the PR) of `app/package.json` and `packages/*/package.json` finds no analytics service; if one is found, the "does not include an analytics service" sentence is removed.
- A grep records whether any default VTA is baked into onboarding or build config (A6); the finding goes in the PR and, if one exists, in the privacy notice draft.
- About shows the Demo row with working links.
- Mockups for §6.1, §6.2 and §6.5 are committed with their sheet (the checker passes).

### 7.3 Mediator erasure client: "Delete my data" (P0)

**Owner:** Brendan

Implements §3.3 item 1 and §6.5 in `packages/core/src/modules/trust-tasks/module/` beside `walletMailbox.ts`: a `deleteMailboxData()` that sends `queue/purge` (`receive`), `queue/purge` (`send`), then `account/remove` (§3.3), each as a signed Trust Task using the existing signer; discards the mailbox DID and session afterwards; reports success, partial failure and failure as in §6.5. Wires it into contact deletion (for the contact's relationship, as far as the app holds mailbox state for it) and into a new "Wipe this phone" action that also clears the wallet, stored files and local settings and, when push is on, clears the wake channel as the app already does (agent `set-wake`) and, once step D has shipped, calls unregister. Adds the notice sentence "You can erase your data on the relay at any time in Settings." to the notice string without bumping `TermsVersion` (not a material change). Also checks acknowledgement on receipt.

Acceptance:
- Unit tests with the mailbox test harness (`packages/core/src/modules/trust-tasks/__tests__/walletMailbox.test.ts`): ordering purge receive, purge send, remove; each carries `recipient`, `issuedAt` and a proof; on a failed `remove` after successful purges the partial message is shown; on network failure nothing is discarded locally.
- A lab run against the pinned mailbox image shows the account and its queued messages gone and the DID able to re-register (the documented residual).
- Acknowledgement: with evidence from `messagePickupLifecycle.ts` and the Credo pickup code, the plan's companion records whether `messages-received` is sent after durable local storage. If not, the step adds it and tests it. **Assumption:** Credo's message-pickup client acknowledges after processing; **fallback:** send the ack explicitly after storage.
- Wallet wipe removes the wallet, chat media files, the keychain entries the app owns and local settings, and returns the app to first run (the §6.1 notice shows again).
- Nothing is sent when the mediator URL is unset.
- The removal clears the stored mailbox identity so that the next start creates a new account.

**Status (step C, 2026-12-03, branch `feat/privacy-erasure`):** implemented; deviations and findings are in `privacy-compliance-plan/2026-12-03-bam-step-c.md`.

- Unit tests, ordering, `recipient`/`issuedAt`/proof, partial and network failure: done (`mailboxErasure.test.ts`; the proofs verify against a real key in `walletMailbox.credo.test.ts`).
- Lab run against the pinned mailbox image (account and queues gone, DID able to re-register): **not done**; nothing here was run against a live v0.53.0 mailbox.
- Acknowledgement: checked. The mailbox session acknowledges after storage; Credo's stock Pickup 2.0 handler did not, and is replaced by `acknowledgeAfterStorage` with a test.
- Wallet wipe (store, chat media, keychain, hardware and approval keys, settings; returns to first run): implemented with existing primitives; **not exercised on a device**.
- Nothing is sent when `MAILBOX_MEDIATOR_DID` is unset: done (tested).
- The removal clears the stored mailbox identity: done (tested). The next start mints a new mailbox and signs it up.

### 7.4 Push gateway: unregister and idle expiry, and the app call (P1)

**Owner:** Brendan

Local patches `0005` and `0006` under `deploy/openvti-client-messaging/gateway/patches/` (the series applies on `vti-push-gateway` `e542a9d`; see `gateway/patches/README.md`): `push/unregister/0.2` with payload `{handle, token}`, authorised by SHA-256 digest match, or a controller-VTA proof; rate-limited by peer IP; replay-protected (`gw/src/replay.rs` pattern); the type URI is marked non-standard and an upstream PR is offered but not required. `last_active_at` with `#[serde(default)]`; `sweep_idle(ttl)` driven by `GATEWAY_IDLE_TTL_SECS` (unset means off; recommended 30 days, A9). The app calls unregister on wipe, contact-device removal and sign-out, in addition to the existing agent `set-wake` clear.

Acceptance:
- Gateway tests: unregister with the right token removes the handle; wrong token, unknown handle and replayed request are refused without disclosing which; wake to an unregistered handle returns the unknown-handle result; idle sweep removes only handles older than the TTL and leaves a recently woken handle; a store file without `last_active_at` loads (default now).
- App test: wipe calls unregister once with the stored token and tolerates a gateway failure.
- The gateway image stays an Actions artifact only (not published).
- This step registers its upstream-facing gap in `docs/VTI_UPSTREAM_FINDINGS.md` in the same PR if a `VTI-Q` applies (this plan's §10).
- The privacy notice draft's token-retention line is updated from "TBD" to the chosen number in the same PR.

**Status (step D, app half, 2026-12-03, branch `feat/privacy-unregister`):** implemented against the wire format of `gateway/patches/README.md` (branch `feat/privacy-gateway`); deviations are in `privacy-compliance-plan/2026-12-03-bam-step-d-app.md`. The gateway half is a separate PR.

- App test: wipe calls unregister before the local wipe and tolerates a gateway failure: done (`WipePhone.test.tsx`; the call sends each kept handle once with the token the platform holds now, `pushUnregister.test.ts`). The token is read from the platform, not "stored" (the phone keeps only a fingerprint of it).
- Request-shape golden test, success, `unsupportedType`, rate limit, network failure, timeout, idempotency, toggle off, agent removal: done (`pushGateway.test.ts`, `pushUnregister.test.ts`, `pushConfig.test.ts`).
- Called from: notifications turned off (all kept handles, before the platform token is withdrawn), "Wipe this phone" (before the local wipe), and removal of an agent (that agent's handle). The existing agent-side `device/set-wake` clear is unchanged.
- Not done: no run against a real gateway; no retry queue (the app has none, and none was invented); the notice's token-retention figure stays `[to verify at publication]` until the deployed idle setting is confirmed.

### 7.5 Mediator operations (P1)

**Owner:** Brendan

Config and scripts only: `log_level = "warn"` in `mailbox.toml` (and `mediator.toml`) with a note that this removes plaintext DIDs from auth/pickup lines at the older v0.33.1 build; keep Caddy's no-access-log; Redis hygiene (scheduled `BGREWRITEAOF` or tuned `auto-aof-rewrite-*`, and a backup-retention limit of at most 7 days to match the queue TTL, written in the operations document); a dormant-account prune script in TypeScript with tests (admin-signed `account/list` with activity, then `account/remove` for accounts idle longer than N days; dry run by default; audit log; never run with execute without an explicit yes); a decision record for `delivered_expiry_seconds` (D4); a pilot-gating document describing `explicit_allow` plus enrolment (D6); a re-verification table of items against v0.53.0.

Acceptance:
- `bun test` passes for the script, including: dry run prints and removes nothing; `--execute` requires an explicit confirmation flag; idle threshold boundaries; admin-signing failure aborts; audit log lines written.
- A lab run shows info-level lines at `warn` contain no DID or IP; a lab run shows the AOF size shrinks after a rewrite following a purge.
- The re-verification table lists each item (delete, purge, remove, ack, logs, expiry) with the v0.53.0 file and line.
- The Redis and log changes are described with the exact commands to apply them to the production host (not applied by the PR).

### 7.6 Client hygiene (P2)

**Owner:** Brendan

(a) iOS: remove or justify the location permission; update the camera and microphone strings to what the app does (QR scanning, no video calls); review `PrivacyInfo.xcprivacy` and add collected-data and tracking declarations that match the privacy notice (this plan's §2.5). (b) Android: confirm each manifest permission has a stated purpose in the Data safety answers. (c) Firebase: decide whether the `@react-native-firebase/app` and `messaging` SDKs load when push is off; if they do, gate or remove. (d) Remove legacy BC Wallet ID-photo, birthdate and video-call strings and flows after confirming they are unreachable. (e) Remote logging: `report()` honours `remoteLoggingEnabled`; redact DIDs and tokens before the Loki transport; name the endpoint and retention in the privacy notice. (f) Attestation evidence: record what each counterparty receives (platform, auth method, per-key public key, certificate chain) in `docs/legal/data-map-and-retention.md` and decide per-relationship versus reused keys in a dated companion.

Acceptance:
- A review checklist in the PR shows each item done or deferred with a reason.
- Tests: `report()` sends nothing when remote logging is off; redaction removes DID and token patterns; the strings no longer mention video calls.
- The Info.plist and manifest changes are built once on iOS and Android by hand (record the result); this step does not change attestation behaviour.

**Status (step F, 2026-12-03, branch `feat/privacy-hygiene`):** implemented without a native build; findings, deviations and the list of native changes that still need a device or CI build are in `privacy-compliance-plan/2026-12-03-bam-step-f.md`. The legacy BC Wallet person-credential flow was not removed (it is wired into the container), only the unreferenced ID-verification and video-call strings.

## 8. Testing

### 8.1 Step A (documents)

`node --experimental-strip-types scripts/plans/check-plans.ts` (the structure check, run in CI as "Plan structure"). The factual-claim trace is by hand and recorded in the companion. A fresh reviewer re-reads the plan against the tree (companion "Precision check"). No app tests: docs only (`docs/plans/CLAUDE.md`, "A plan-only PR runs no app tests locally").

### 8.2 Step B

`cd app && TZ=GMT yarn jest --findRelatedTests` on `onboarding.ts`, `Terms.tsx` and the localization; tests: notice blocks onboarding, persists the acknowledgement, re-appears on version bump, existing-install migration, forbidden-phrase test, About row. Mockups: the kit's own test and the checker. Simulators prove the UI only.

### 8.3 Step C

`cd packages/core && yarn test walletMailbox`; lab test (`vti-lab-and-field` skill) with the pinned mailbox image to prove the relay erases and that purge, remove and ack behave at v0.53.0. Negative cases: network failure, partial failure, no mediator URL, replayed Trust Task id, expired `issuedAt`. The lab proves our config, not production's (A4). Physical phones are not needed.

### 8.4 Step D

Rust tests in the gateway patch set (`cargo test` against `e542a9d` plus patches, with `nice -n 10`); app test for the unregister call. Negative: wrong token, replay, rate limit, store without `last_active_at`.

### 8.5 Step E

`bun test` for the prune script; lab run for log content and AOF size; configuration changes reviewed against v0.53.0 (§7.5). Production application is a manual operations step.

### 8.6 Step F

Jest for redaction and `report()` gating; by-hand native builds. Hardware: **not covered**, because nothing in this plan changes attestation, BLE or background behaviour; physical phones are not needed. Requested testing requirements: none were specified for this work beyond "acceptance criteria and tests per step"; each step's criteria above are those.

## 9. Security, privacy, migration and rollout

### 9.1 Security and privacy

- Exposure after this plan: unchanged data is held (§2.1), but with stated retention, erasure paths and written records. New code handles tokens (unregister compares digests, never logs the token) and signs deletion Trust Tasks with an existing key.
- Threats considered: a stranger unregistering someone's handle (requires the token); a replayed unregister or deletion (replay protection, `(sender, id)` once); accidental deletion (confirmation screen, §6.5); the prune script removing active accounts (dry run by default, threshold, audit log); the notice being skipped (no skip control, version gate).
- Residuals: delivered copies in others' queues and phones; same-address re-registration; Redis AOF until rewrite; Apple and Google push timing; disappearing-message timers are advisory; the VTA and room-host data are others' [R].

### 9.2 Rollout

Ship P0 to TestFlight and the Play closed track only; the store submissions use `store-and-distribution-posture.md` answers after counsel review. Steps D and E need operator action on the hosts (patch deploy, config, Redis); each PR carries the exact commands and rollback (revert the config; remove the patch from the series).

### 9.3 Migration and compatibility

Existing installs have no stored terms version and see the notice once. The wipe and delete actions are new and additive. A removed mailbox account re-creates on next sign-in. Older app versions never call unregister, so their tokens persist until the idle sweep. Gateway store files without `last_active_at` default to the load time.

### 9.4 Retention and end of pilot

The documents commit to an end date and executed deletion (`[end date]` placeholder, A10). On the end date the operator purges the mailbox and gateway store and records it.

## 10. Upstream asks and blocked on whom

This plan has no `VTI-Qn` or `VTI-NN` ids: its gaps are in the OpenVTC push gateway and the Affinidi mediator, not in VTI's specification or a VTA. Step D registers the gateway gap (no unregister, no idle expiry) in `docs/VTI_UPSTREAM_FINDINGS.md` in its own PR if counsel or Brendan wants it tracked there; step D's fallback needs no upstream change.

| Ask | Id | Blocks (step, tier) | Fallback meanwhile |
|---|---|---|---|

The table is empty because no upstream ask carries an id. The one candidate, an upstream `push/unregister` and idle expiry in `vti-push-gateway`, would be offered as a PR but is not required: local patches `0005` and `0006` carry both in step 7.4 (P1), and the existing `provision` with empty `allowedTriggers` workaround stays documented.

Blocked on people: counsel's answers to `docs/legal/counsel-review-checklist.md` (blocks publishing any document); Brendan's choices D3 to D7 and the pilot end date and user cap (A10); the operator of the production mailbox for its real configuration (A4). Not blocked on any device.

## 11. Open questions

| # | Question | Owner | Blocks |
|---|---|---|---|
| Q1 | Who is the operator of the production mailbox and what is its real configuration and log sink? | Brendan | Publishing the data map; step C lab-to-production claim |
| Q2 | What are the pilot's end date and user cap? | Brendan | The documents' placeholders |
| Q3 | Does the production build set a Loki URL, and where is it? | Brendan | Step F(e) and the privacy notice's remote-logging line |
| Q4 | Should a user export ("what we hold about this DID", including mediator `account/get`) be built? | Brendan, after counsel | Not blocking; Art. 15 and 20 answers use an in-app statement meanwhile |
| Q5 | Does Credo acknowledge delivered mail after storage? | Step C implementer | Closes in step C (§7.3) |
| Q6 | The fifteen counsel questions | Counsel | `docs/legal/counsel-review-checklist.md` maps each to a document |

## 12. Reviews

| Rev | Companion |
|---|---|
| 2026-12-03 | [2026-12-03-bam.md](./privacy-compliance-plan/2026-12-03-bam.md): completeness and correctness check, research basis, corrections to the research notes |
