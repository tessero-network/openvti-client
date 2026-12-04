# Information security programme

> **DRAFT FOR COUNSEL REVIEW. Not legal advice.**
> **Status / open items:** written to meet the "written information-security programme" element of the 2025 COPPA amendments (compliance date 22 Apr 2026; M, counsel to confirm the exact content) and GDPR Art. 32. Statements of fact come from the repository; operational items for the production host are `[to verify]` because it is not in the repository (plan Q1). Assign a named security lead: `[name]`.

## 1. Scope and ownership

Systems: the wallet mailbox (Affinidi mediator, Redis, Caddy), the push gateway and its mediator, remote logging if enabled, and the CI that builds them. Security lead: `[name]`. Reviewed at least every `[12 months]` and after any incident.

## 2. Design measures (in place, from the code)

- End-to-end encryption of message content; the relay holds ciphertext only (R §2.2).
- Trust Task requests to the relay carry a signed proof, are bound to the mediator's DID, expire after 5 minutes and are single-use per sender (R §1.2).
- Short-lived tokens: access 900 s, refresh 86 400 s (`mailbox.toml:130-131`).
- Retention limits: 7-day queue expiry and cleanup processors (`mailbox.toml:186,246,267`).
- No proxy access log by design, so session tokens in WebSocket headers are not logged (`mailbox/Caddyfile:14-16`).
- Gateway store file mode 0600; tokens never logged at info (R §1.3).
- Secrets: mailbox keys in GCP Secret Manager (`mailbox/README.md`); signing and build secrets are CI secrets.
- Container images pinned by digest (`mailbox/docker-compose.yml:70`).
- Signed commits on `main`; reviewed PRs.

## 3. Planned measures (this plan)

Log level `warn`; Redis AOF rewrite and backup retention at most 7 days; dormant-account removal; gateway unregister and idle expiry; remote-log redaction (plan steps D, E, F).

## 4. Operational measures `[to verify for production]`

Access limited to named operators with key-based login; disk encryption on the hosts; host patching routine; uptime checks (R: infrastructure repo `keyring-push-gateway-infra`); backups with retention and encryption; restore test. Each needs a date and an owner before publication.

## 5. Incident response

See `breach-runbook.md`.

## 6. Vendor management

Hosting provider, Apple, Google: record the agreement or terms relied on (Art. 28 for the host) `[to verify]`.

## 7. Training and review

Operators read this and the runbook before getting access `[process to define]`.
