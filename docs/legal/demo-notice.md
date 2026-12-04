# First-run demo notice

> **DRAFT FOR COUNSEL REVIEW. Not legal advice.**
> **Status / open items:** text for the "Before you start" screen (plan §6.1). Needs counsel's approval of the wording, confirmation of the entity name (A1) and the minimum age (A2). The deletion sentence is added only when step C ships.

## Text (paste into localization)

**Title:** Before you start

**Paragraph 1:** OpenVTI Client is a demonstration app maintained by Tessero PBC. Use it for testing only, and do not put real personal, financial or sensitive information in it.

**Paragraph 2:** Your messages are end-to-end encrypted, so the relay servers cannot read them. They can still see technical data needed to deliver them: your messaging address, your IP address, when messages are sent and how large they are, and, if you turn on notifications, your device's push token.

**Paragraph 3:** Messages that have not been delivered are deleted after 7 days.

**Paragraph 4:** You must be 18 or older to use this app.

**Added when step C ships `[ships with step C]`:** You can erase your data on the relay at any time in Settings.

**Links:** Terms of Use | Privacy Notice

**Button:** I understand and agree

## Notes for counsel

- The 7-day figure is the mailbox's `message_expiry_seconds = "604800"` (`deploy/openvti-client-messaging/mailbox/mailbox.toml:186`). Production is assumed to match (A8) `[to verify]`.
- "If you turn on notifications" reflects that push is off by default (`PUSH_GATEWAY_URL` empty; R).
- The notice does not mention what Apple and Google see about push delivery; the Privacy Notice does.
- The acknowledgement is a tap stored with a version number. It is not consent under Art. 6(1)(a), and the Privacy Notice says so.
