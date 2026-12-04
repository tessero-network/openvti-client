# Records of processing (Art. 30) and DPIA screening

> **DRAFT FOR COUNSEL REVIEW. Not legal advice.**
> **Status / open items:** the small-organisation exemption from Art. 30 rarely applies to ongoing processing (M), so a record is kept. Roles assumed (A7). Open: controller details, DPO decision (counsel Q6), whether the screening result needs a full DPIA at the expected scale, hosting provider details. Fields are detailed in `data-map-and-retention.md`.

## 1. Record of processing

| Field | Entry |
|---|---|
| Controller | Tessero PBC `[address]`; contact `[privacy contact email]`; representative: none (A3); DPO: none `[counsel]` |
| Purposes | Relay encrypted messages; wake devices that opted into notifications; secure and troubleshoot the service; respond to legal requests |
| Data subjects | App users (pseudonymous addresses); their contacts' addresses as recipients |
| Categories of data | DIDs, session data, encrypted messages with timestamps and sizes, IP addresses (transient), push tokens and handles, operational logs, opt-in remote logs |
| Recipients | Apple (APNs), Google (FCM), hosting provider `[name]`, the other party in a conversation, authorities under `law-enforcement-requests-policy.md` |
| Transfers | `[hosting region]`; Apple and Google global; mechanism `[DPF/SCC, counsel Q7]` |
| Retention | Queue 7 days; session up to 24 h; account until removed or dormant `[period]`; token `[TBD]`; logs `[TBD]` |
| Security | `security-programme.md` |

## 2. DPIA screening (Art. 35)

| Trigger (EDPB/WP248 criteria, M) | Present? | Note |
|---|---|---|
| Evaluation or scoring | No | None |
| Automated decisions with legal effect | No | None |
| Systematic monitoring | Partly | Relay sees connection timing; no profiling |
| Sensitive data or highly personal | No for us | Content is opaque to us; credentials may contain such data, held on the phone |
| Large scale | No for the pilot `[user cap TBD]` | Re-screen when scale is known |
| Matching or combining datasets | No | |
| Vulnerable subjects (children) | Risk managed | 18+ (A2); `children-and-age-policy.md` |
| Innovative technology | Yes | Decentralised identifiers, hardware attestation |
| Prevents exercising rights | Partly | We cannot identify users easily; Art. 11 and in-app deletion mitigate |

**Screening result (proposed):** a full DPIA is probably not required for a bounded pilot, since fewer than two strong criteria apply and content is opaque; document and re-screen before scale-up, EU/UK availability, or enabling rooms hosted by Tessero. Counsel to confirm.

## 3. Legitimate-interests note (security logs)

Purpose: detect abuse and faults. Necessity: warn-level logs without IPs or content (step E). Balance: data is pseudonymous and short-lived; people can delete the account. `[Counsel to confirm.]`

## 4. Transfer impact

Not assessed. `[Open; depends on hosting location and counsel Q7: DPF adequacy stands after Latombe T-553/23 (3 Sep 2025); appeal C-703/25 P pending (R §4.2).]`
