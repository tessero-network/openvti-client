# Children and age policy

> **DRAFT FOR COUNSEL REVIEW. Not legal advice.**
> **Status / open items:** assumes Tessero PBC is a for-profit operator, so COPPA applies as a commercial operator (A1; if a non-profit operates the service, relax the COPPA items). Minimum age 18 (A2; fallback 16). Whether an app-store age signal creates "actual knowledge" is an open counsel question (Q8). All legal descriptions are [M] until counsel verifies them.

## 1. Posture

OpenVTI Client is a general-audience demonstration app for adults. It is not directed to children, is not marketed to schools or teens, and the Terms require users to be 18 or older. The store rating is set to the highest available `[to verify]`. The app has no age field, date of birth or parental feature and we do not add one: collecting age would create knowledge we are trying not to hold.

## 2. Frameworks

- **COPPA (16 CFR 312):** covers services directed to under-13s, or general-audience services with actual knowledge of collecting personal information from them. Persistent identifiers (device IDs, push tokens, IPs) count as personal information. The 2025 amendments (compliance date 22 Apr 2026) add a written retention policy and a written security programme; both exist here (`data-map-and-retention.md`, `security-programme.md`).
- **GDPR Art. 8:** applies where consent is the legal basis; we rely on other bases, so Art. 8 matters mainly if a regulator treats the first-run acknowledgement as consent. Default age 16, member states 13 to 16.
- **UK Children's Code:** for services "likely to be accessed by children". Self-assessment: not likely, because of the 18+ rule and no teen marketing; re-assess if marketing changes.
- Marketing: no child-directed marketing, no game or trading-card demos aimed at minors. State app-store age-verification laws (Texas SB 2420 in effect, July 2026; Utah, Louisiana unconfirmed) `[to verify]`.

## 3. Under-13 (and under-18) deletion procedure

1. A report arrives (support mail, store review, a person telling us). Log time and source.
2. Do not ask for proof of age beyond what is needed to act; we cannot identify the user without their address.
3. If the reporter can give the messaging address (DID) or push handle: remove the mailbox with `account/remove` (admin-signed), purge its queues, and unregister the push handle at the gateway `[after step D; until then, manual removal from the store file]`.
4. Record the deletion without the address if possible (date and type only).
5. Tell the reporter what was and was not removed (messages already on other people's phones are theirs).
6. If we cannot identify the account, say so and point to the in-app "Delete my data" `[ships with step C]`.

## 4. Review

When distribution, marketing or the minimum age changes; yearly.
