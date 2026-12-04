# Personal-data breach runbook

> **DRAFT FOR COUNSEL REVIEW. Not legal advice.**
> **Status / open items:** the 72-hour clock is GDPR Art. 33 (M). Open: the supervisory authority to notify (depends on A1 and A3; none if no EU/UK presence, counsel Q5), the incident lead and deputy `[names]`, `[status page URL]`, `[privacy contact email]`, US state breach-law thresholds (not researched).

## 1. What counts

Unauthorised access, loss or disclosure of data in section 2 of `data-map-and-retention.md`: the mailbox and Redis (including backups and AOF), the push gateway store, logs, remote-logging data, or keys and secrets that protect them.

## 2. First hour

1. Whoever notices tells the incident lead `[name]` and writes the time ("awareness time" starts the 72 hours).
2. Contain: rotate the affected keys and tokens, isolate the host, stop the service if needed.
3. Preserve logs and take a disk snapshot before cleaning.

## 3. Assess (by hour 24)

What data (list from the data map), how many addresses or tokens, whether ciphertext only or also tokens, DIDs or IPs, whether keys leaked. Content cannot be read by us, so a breach limited to ciphertext is a breach of metadata and availability (M).

## 4. Notify authority (by hour 72)

If the breach is likely to risk people's rights, notify the competent supervisory authority with: nature and categories, approximate numbers, likely consequences, measures taken, contact. If not all facts are known, notify in phases. Record every breach, notified or not, in the breach log. US and other regimes: counsel to list `[not researched]`.

## 5. Tell the people affected: the no-accounts route

We hold no email or phone, so we cannot message people directly. Route, in order:
1. An in-app banner shown at next launch, delivered by a version-pinned notice screen (the same mechanism as the first-run notice, plan §7.2).
2. A notice on `[status page URL]` and the project page.
3. A push notification only if the breach affects push and the person has enabled it (content-free: "Open the app").
Art. 34(3)(a): individual notice is not required where the data was unintelligible to anyone not authorised (M); metadata breaches still need the authority notice. Counsel to confirm.

## 6. After

Fix the cause, update the data map and this runbook, record lessons, retention of the incident file `[period]`.
