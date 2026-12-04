# Law-enforcement requests policy and transparency page skeleton

> **DRAFT FOR COUNSEL REVIEW. Not legal advice.**
> **Status / open items:** modelled on Signal's `signal.org/bigbrother/` page (primary page read by the research session; R §3.4). Open: who receives requests (`[legal contact email]`), user-notice policy, handling of Australian TOLA and UK IPA technical capability notices (counsel Q10), US legal process rules (SCA/ECPA, CLOUD Act; M), non-US requests.

## 1. Principles

We hold little and say so. We respond only to valid legal process addressed to Tessero PBC, review each request with counsel, push back on overbroad ones, and tell affected people where we may and can (we usually cannot identify them).

## 2. What we can produce

Content: none; we hold only ciphertext and cannot decrypt it (R §3, §8). Possible, while it exists (see `data-map-and-retention.md`):

| Item | Held by | For how long |
|---|---|---|
| Whether an address (DID) has a mailbox, and its activity timestamps | Mailbox | Until account removal or dormant prune |
| Queued ciphertext, recipient/sender hashes, timing and size | Mailbox | Up to 7 days |
| A push token, handle and controller VTA DID, if notifications are on | Gateway | `[token retention TBD]` |
| IP addresses | Not in logs at the default level; momentarily in memory; the host provider may hold network logs `[to verify]` | n/a |
| Log lines | Mailbox, gateway | `[log retention TBD]` |

We hold no names, phone numbers or email addresses. Apple and Google hold their own push records and must be approached directly.

## 3. Procedure

1. Log receipt date, requester, legal basis, scope.
2. Verify authenticity and jurisdiction; counsel reviews.
3. Narrow to what exists; produce the minimum; keep a copy of what was produced.
4. Notify the affected person where lawful and possible; otherwise record why not.
5. Add the entry to the transparency page.

Emergency (imminent harm) requests: `[counsel to define standard]`.

## 4. Transparency page skeleton (publish at `[URL]`)

> **Requests we have received.** We have not received any request as of `[date]`. For each future request we publish: date received, type (subpoena, warrant, court order, other), requesting country, what we produced, and "we cannot turn over information we never had" where that applies.

| Date | Type | Country | Produced |
|---|---|---|---|
| none yet | | | |
