# Privacy operations for the wallet mailbox

What the wallet mailbox (`mailbox/`, the mediator the app's `MEDIATOR_URL` points at) stores and logs, the knobs that
bound it, the erasure operations a phone can invoke, what they leave behind, and a runbook for an admin "delete this DID"
request. Operational notes, not legal advice.

**Version tags.** Every statement is marked with what it was checked against:

- **[v0.53.0]**: read in the source of `affinidi/affinidi-messaging-mediator` at tag v0.53.0 (`f6ed8159`), the build
  `mailbox/` runs. Paths are under `crates/affinidi-messaging-mediator/` unless noted.
- **[v0.33.1]**: the bundled `mediator/` (affinidi-tdk-rs `5558061`), the push gateway's closed mediator. Holds no
  phone's mail; the earlier research was done against it, and nothing here was assumed to carry over.
- **[config]**: what this directory's files set; **[local]**: run here on a throwaway process; **[not verified]**: a
  deduction or a deployment fact we could not check from here.

Nothing was run against a live v0.53.0 mediator for this document. The Redis behaviour was run locally, on Redis 8.10.3,
not the pinned 7.4.6 (the multi-part AOF format and `BGREWRITEAOF` behave the same from 7.0).

## 1. What the mailbox stores

In Redis (`mailbox/docker-compose.yml`, AOF on) [v0.53.0 unless noted]:

| Data | Form | Lifetime |
|---|---|---|
| Queued messages | the DIDComm envelope as received (anoncrypt/authcrypt ciphertext), plus metadata: sender and recipient as SHA-256 DID hashes, size, timestamps, `EXPIRES_AT`, first-delivery stamp | until acknowledged or deleted, else `message_expiry_seconds` (7 days); collected-but-unacknowledged mail `delivered_expiry_seconds` (2 days) [config] |
| Expiry index `MSG_EXPIRY:<slot>` | message ids by expiry time | with the message |
| Account `DID:<hash>`, `KNOWN_DIDS`, access list | account keyed by the SHA-256 of the DID (`affinidi-messaging-mediator-config/src/did_identity.rs`), role, ACL bits, queue limits | until `account/remove` |
| Activity and counters | last-received and last-authenticated times; lifetime message and byte counters | until `account/remove` |
| `PEER_Q:<sender hash>` | how many messages that sender has queued per recipient hash | with the queue |
| `SESSION:<id>` | the **plaintext DID**, sign-in challenge, state, refresh-token hash | Redis `EXPIRE` set from the session lifetimes (15 min access, 24 h refresh [config]; which of the two sets the key's TTL was not checked) |
| `TRUST_TASK_CLAIM:<sha256(sender, task id)>` | the task's digest, to refuse a replay | its acceptance window: 5 minutes, or up to 30 days when the task states `expiresAt` (`src/messages/protocols/trust_task_verify.rs` header) |
| `AUDIT_LOG` | a fixed-size ring of privileged actions: actor and target hashes, action, detail | the ring's size, not time (`AUDIT_LOG_MAX_ENTRIES`) |
| Forwarding queue (`FORWARD_Q`) | forwards waiting to be relayed | with external forwarding off [config] nothing is relayed onward |

Not stored: client IP addresses. The per-IP rate limiter keeps them in memory only, and the logs below carry none [v0.53.0:
`request_metrics.rs`; not re-checked for the limiter's memory use].

DID hashes are pseudonymous, not anonymous: the hash of a `did:key` or `did:peer` is easy to confirm for someone who has
the DID, and the DID travels in contact exchanges. Treat a hash as personal data.

## 2. What the mailbox logs

Docker captures the mediator's stdout (JSON lines). Caddy has no access log (`mailbox/Caddyfile`; its comment says why).

- `mailbox.toml` sets `log_level = "warn"` [config]. `log_level` is applied unless `RUST_LOG` is set in the container,
  in which case `RUST_LOG` replaces it entirely (`src/server.rs`, `install_production_tracing`) [v0.53.0].
- At **info** [v0.53.0], per request or sign-in:
  - `handlers/authenticate/response.rs`: "Authentication successful", with `did_hash`; `refresh.rs`: refresh lines with
    the DID hash; `challenge.rs`: "DID is blocked from connecting", `did_hash`;
  - `store/redis/database/store.rs`: "Message hash(..) from(..) to(..) stored", all hashes;
  - `routing.rs`: "FORWARD_ENQUEUED" with both DID hashes and the endpoint;
  - **plaintext DID** of the sender: `messages/protocols/message_pickup.rs` (Status-Request, live_delivery change,
    Delivery-Request), `discover_features.rs`, `ping.rs`;
  - **plaintext DID** only when `mediator_acl_mode = "explicit_allow"`: `challenge.rs`, "DID(..) is unknown ..."
    (this mailbox is not in that mode);
  - one `http_access` line per request: request id, method, route template, status, latency. No IP, no query string.
- At **warn**, a phone's DID appears in one place: `routing.rs` "Next hop (<DID>) couldn't be resolved" (a resolver
  outage while routing to a recipient). `v1_mediation.rs` also logs plaintext DIDs but is built only with DIDComm v1
  (not in `MEDIATOR_FEATURES`). Config-time warnings name the mediator's own DID.
- At **debug and trace** plaintext DIDs are logged freely (for example `message_pickup.rs` "Body: recipient_did").
  Never use them in production.
- So `log_level = "warn"` silences every line above except the one `routing.rs` warn. If `RUST_LOG` is ever needed, keep
  the three plaintext targets quiet (`...::messages::protocols::message_pickup`, `...::discover_features`, `...::ping`,
  each under the crate `affinidi_messaging_mediator`); that form still logs DID hashes at info. The filter text is in the
  `mailbox.toml` comment. It was written from the source, not run against a live mediator [not verified].
- Docker's default `json-file` log driver keeps container logs until the container is removed, with no size limit. Set
  `max-size` and `max-file` (or journald with a retention) on the host so logs age out within the same 7 days
  [not verified: the host's daemon config is in the infrastructure repo].
- Bundled `mediator/` [v0.33.1]: its `log_level` stays `info` on purpose. It serves only the push gateway and agent
  mediators (organisational DIDs, no phone), and the HANDOVER troubleshooting rows read its info lines. Its source has the
  same plaintext-DID lines in `message_pickup.rs`.

## 3. Retention knobs

| Knob | Value | Where | Effect |
|---|---|---|---|
| `limits.message_expiry_seconds` | 604800 (7 d) | `mailbox.toml` | longest any message waits [v0.53.0] |
| `limits.delivered_expiry_seconds` | 172800 (2 d) | `mailbox.toml` | see below |
| `security.jwt_access_expiry` / `jwt_refresh_expiry` | 900 / 86400 | `mailbox.toml` | session life |
| `processors.message_expiry_cleanup.enabled` | true | `mailbox.toml` | the sweep that removes expired mail |
| Redis `auto-aof-rewrite-percentage` / `-min-size` | 50 / 4mb | `docker-compose.yml` | how soon deleted data leaves the AOF |
| Redis `--save ""` | off | `docker-compose.yml` | no RDB snapshot copy |
| Daily `BGREWRITEAOF` | cron on the host | section 5 | forces the rewrite on a quiet box |
| Backups of `data/redis` | at most 7 days | host | a backup outlives the deletions made after it |
| Container logs | host log driver | section 2 | not set here |

**`delivered_expiry_seconds`** [v0.53.0: `src/common/config/limits.rs`, `store/redis/store.rs` `mark_delivered`,
`store/redis/database/cluster_scripts.rs` `MARK_DELIVERED`, `CHANGELOG.md` 0.28.7]: when a message is first handed to its
recipient (fetch, WebSocket, pickup), its expiry is brought forward to `now + this`, if that is earlier than the expiry it
has; it is never pushed back, and only the first handover counts. Acknowledging deletes the message outright and is
unaffected; never-collected mail keeps the full 7 days. Value `0` is off. **Assumption:** 172800 (2 days) is set, because
the app should acknowledge on receipt (research item 8, not checked in this change) and a phone that collected but
crashed before storing still has 2 days to fetch it again. Upstream suggests 86400 for clients that reconnect within
minutes and says there is "no safe value" for a fleet that is offline for days; the clock starts at handover, not at
queueing, so a phone that was offline for days still gets its mail. Trade-off: shorter means unacknowledged copies leave
the store sooner (less retained), but a client that loses a collected message before storing it has less time to get it
again. Watch `messages_delivered_expiry_advanced_total` and `messages_poison_suspected_total` on `/metrics`. To revert:
set `"0"` and restart.

## 4. Erasure a phone can invoke

All are Trust Tasks (or pickup messages) the phone signs with its mailbox DID, carried in the DIDComm envelope
`https://trusttasks.org/binding/didcomm/0.1/envelope` [v0.53.0], with `recipient` = the mailbox DID, `issuedAt` within 5
minutes, and (for the three that require it) a Data Integrity proof by a key in the issuer's DID. A phone names itself by
the SHA-256 hex of its DID. Account `acl` bits (`LOCAL` and the rest of `global_acl_default`) are what the mailbox grants a
self-registered phone [config].

| Operation | Type URI / message | Payload | Authority [v0.53.0] |
|---|---|---|---|
| Acknowledge (delete on receipt) | DIDComm pickup 3.0 `https://didcomm.org/messagepickup/3.0/messages-received` (`src/messages/protocols/message_pickup.rs`) | message ids | the recipient's own session |
| Delete messages | `https://trusttasks.org/spec/messaging/message/delete/0.1` | `msgIds` (1..100), optional `did` | self; admin for another account; proof and `issuedAt` required |
| Purge a queue | `https://trusttasks.org/spec/messaging/queue/purge/0.1` | `queue` `receive` or `send`, optional `olderThanSeconds`, `peer`, `storedBefore`, `dryRun`, `did` | self; admin for another account (a privileged target needs a root admin); proof and `issuedAt` required |
| Remove the account | `https://trusttasks.org/spec/messaging/account/remove/0.1` | `did` = the SHA-256 hash | self or admin; refuses the mediator and root-admin accounts; another privileged account needs a root admin; proof and `issuedAt` required |
| REST delete | `DELETE <api_prefix>/delete` (`src/handlers/message_delete.rs`) | message ids | the owner |

What `account/remove` does (`affinidi-messaging-mediator-common/src/store/redis/database/accounts.rs`, `store.rs`
`account_remove`) [v0.53.0]: blocks the account, drops its outbox stream key **without purging copies already in others'
queues**, purges its inbox, removes it from the admin set if it was one, deletes its DID v1 routing keys, removes it from
`KNOWN_DIDS`, deletes its account record and access list, its activity and counters, its wake handle and did:scid source
record, and (when DID multiplexing is on) its mux grants.

Order for a full self-erasure: `queue/purge` `send`, `queue/purge` `receive`, then `account/remove` (the plan's item 7).
`queue/purge` `send` first, because `account/remove` leaves the outbox's downstream copies alone. That the purge also
removes the recipient-side copy is read from the receipt semantics (`ops::removal_reason`: an owner's outbox purge reads as
`withdrawn`), not exercised live [not verified].

## 5. Forcing Redis erasure

A deleted message is a `DEL` (and an inbox entry removal) appended to the AOF, and its original write stays in the
incremental file until a rewrite. Run locally on Redis 8.10.3 [local]: 200 keys written then deleted left all 200 payloads
in `appendonly.aof.1.incr.aof`; after `BGREWRITEAOF` the base file was 89 bytes, the new incremental file 0 bytes, the old
files were gone and `grep` found 0 payloads.

- Automatic: compose sets `--auto-aof-rewrite-percentage 50 --auto-aof-rewrite-min-size 4mb` [config]. Stock is 100 % and
  64 MB, which a light mailbox can take a long time to reach.
- Forced, daily, from the host: `docker compose exec -T redis redis-cli BGREWRITEAOF` (cron line in
  `mailbox/README.md`). A compose sidecar was not added: it would need access to the Redis container or the Docker socket
  for no gain over cron. On demand (an erasure request), run the same command.
- Check command and what it proves:

  ```sh
  docker compose exec -T redis redis-cli info persistence | grep -E 'aof_rewrite_in_progress|aof_last_bgrewrite_status|aof_rewrites:|aof_current_size|aof_base_size'
  docker compose exec -T redis ls -l /data/appendonlydir
  ```

  `aof_rewrite_in_progress:0` with `aof_last_bgrewrite_status:ok` and a raised `aof_rewrites` proves a rewrite finished
  since you last looked; a new `*.base.rdb` sequence number and a near-empty, freshly dated `*.incr.aof` prove the old
  incremental file (where the deleted writes lived) has been replaced. It does **not** prove: that no copy exists in a
  backup, a snapshot you took by hand, the filesystem's free blocks, a log, or the phone; or that a particular message was
  deleted (it shows only that nothing deleted before the rewrite survives in the AOF). For a specific id,
  `grep -c <msg id> /data/appendonlydir/*.incr.aof` before the rewrite shows it present, and 0 after. The base file is an
  RDB image that may compress values, so a grep there is not proof of absence.
- `--save ""` is set so no `dump.rdb` accumulates beside the AOF. If one exists from an earlier run of this stack, delete
  it once after the first rewrite (Redis stopped, or it will be written again if save points are re-enabled).
- Sessions hold the plaintext DID and expire by themselves; to remove one now (it logs that phone out, which signs in
  again at once): scan `SESSION:*`, compare `HGET <key> did`, `DEL` the match (section 8, step 6).

## 6. What `account/remove` does not erase

[v0.53.0 unless noted]

- Messages the account **sent** that sit in other accounts' queues (until acknowledged or expired; use `queue/purge` `send`
  first, section 8).
- Forwards already on the forwarding queue (`accounts.rs` comment: left to flush).
- The `SESSION:<id>` hash with the plaintext DID, until its TTL.
- `AUDIT_LOG` entries naming the account's hash, until the ring overwrites them; other accounts' access lists that
  list its hash; mediator-wide counters; `PEER_Q` residue.
- `TRUST_TASK_CLAIM` records (hashes) until their window ends.
- Copies in Redis files (AOF until rewritten, any backup), Docker container logs, and the phone's own storage and its
  contacts' phones.
- **The DID can come straight back.** Sign-up is open (`explicit_deny`), so the next sign-in recreates an account. To
  keep a DID out you would use `explicit_allow` (see `mailbox/README.md`); a persistent per-DID block after removal was
  not verified.

## 7. Dormant-account prune tool

`tools/prune-dormant-accounts.ts` (bun; tests: `cd tools && bun test`). Dry run by default: it lists accounts with
`messaging/account/list` and `includeActivity: true`, keeps anything not `standard`, anything on `--keep` / `--keep-file`
(add the gateway and operators), the admin itself, and anything with no recorded activity unless `--include-no-activity`,
and prints which accounts idle for `--idle-days` (default 30) it would remove. `--execute` plus `--audit-log PATH` removes
them with `messaging/account/remove`, after a typed confirmation (skip with `--yes`), at most `--max-removals` (default
100). The audit log is append-only JSONL, one line per attempt and result, DID hashes only. Never run it with `--execute`
against a real mailbox without the operator's explicit yes; removal is irreversible.

**Wire format** [v0.53.0: `trust-tasks/messaging/account/{list,remove}/*.bundle.json`, `trust_tasks/accounts.rs`]:

- types `https://trusttasks.org/spec/messaging/account/list/0.2` (default) or `.../0.1` (`--list-version 0.1`; 0.1 is
  marked superseded by 0.2 but both are served, `trust-tasks.toml`), and `.../account/remove/0.1`;
- document members `id`, `type`, `issuer` (the admin DID, which must equal the authenticated sender), `recipient` (the
  mailbox DID), `issuedAt`, `payload`, and `x-errorFormat: trust-task-error` (the repo's phone code sends it too; v0.54+
  needs it), with a `DataIntegrityProof`, `eddsa-jcs-2022`, `proofPurpose: authentication`, over
  `sha256(JCS(proof config)) || sha256(JCS(document))`, as `packages/trust-tasks/src/documentProof.ts` does;
- envelope `https://trusttasks.org/binding/didcomm/0.1/envelope`, body = the document, `thid` = the document id;
- `payload.did` is the account hash. `account/list` returns the same hash in `did`; `lastReceivedAt` and
  `lastAuthenticatedAt` are epoch seconds in 0.1 and RFC 3339 strings in 0.2 (both parsed). `account/list` is admin-only;
  the mediator, root-admin and (for a non-root admin) other privileged accounts are refused by `account/remove`.

**What is wired, and what is not.** Wired and tested: building and signing both tasks (the proof is verified in the tests
with an independent check), paging, selection, planning, the prompt, caps, the audit log, error handling, and
`--list-response` (an offline dry run over a saved list). Not wired: the DIDComm session itself (authenticating to the
mailbox as the admin DID, authcrypting the envelope to the mailbox DID, sending it, and unpacking the reply). The tool
runs the program you give as `--transport-cmd` once per envelope: envelope JSON on stdin, answer JSON on stdout, non-zero
exit is an error. Until such a program exists (the Rust `mediator/account-tool` shows how with the Affinidi SDK; it
targets the bundled v0.33.1 mediator), only the offline dry run works. The tool has never been run against a real mailbox.

## 8. Runbook: "delete this DID"

An admin request from the person (or a regulator) to erase one DID. Needs the admin DID and key and a transport as in
section 7 [not wired], or an admin session by other means. Do each step with a signed Trust Task from the admin.

1. **Identify the account.** Hash the DID: `printf %s '<DID>' | sha256sum`. Never write the DID into a ticket; write the
   hash. Confirm it exists with `messaging/account/get` (admin) and note its queue counts.
2. **Purge what it sent:** `queue/purge`, `did: <hash>`, `queue: send` (a `dryRun: true` first shows the count). Then
   `queue/purge`, `queue: receive`.
3. **Remove the account:** `account/remove`, `did: <hash>`. Expect `removed: true`. The answer `unknownAccount` means it
   was already gone (then go on).
4. **Check by listing:** `account/get` for the hash now answers `unknownAccount`.
5. **Force the Redis rewrite:** `docker compose exec -T redis redis-cli BGREWRITEAOF`, wait for
   `aof_rewrite_in_progress:0`, run the section 5 check, and keep its output with the request record.
6. **Sessions:** it expires by itself; to end it now:
   `docker compose exec -T redis sh -c 'for k in $(redis-cli --scan --pattern "SESSION:*"); do [ "$(redis-cli hget "$k" did)" = "$1" ] && redis-cli del "$k"; done' sh '<DID>'`.
   This puts the DID on a process list for a moment, so run it on the host console only.
7. **Backups and logs:** list the backups of `data/redis` older than the removal; they age out within 7 days; delete them
   sooner if the request requires it. Container logs hold no DID at `warn` apart from the section 2 case.
8. **Say what remains** (section 6) in the reply: the DID can sign up again; copies the contact's phone already holds are
   theirs; the audit ring may still hold the hash until it turns over.
9. **Record it** (date, hash, who asked, steps done, the check output) in the operator's request log, with hashes only.
   The prune tool's `--audit-log` is the model.

For a many-accounts clean-up use the prune tool (section 7), not this runbook.
