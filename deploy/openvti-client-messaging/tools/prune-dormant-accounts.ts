#!/usr/bin/env bun
/**
 * Prune dormant accounts from the wallet mailbox (affinidi-messaging-mediator).
 *
 * Signs the mediator's admin Trust Tasks, as served at v0.53.0 (the mailbox build, f6ed8159):
 *   - messaging/account/list/0.2 (or 0.1 with --list-version 0.1) with includeActivity, read-only;
 *   - messaging/account/remove/0.1, which removes the account (execute mode only).
 * Each task is a Trust Task document (id, type, issuer, recipient, issuedAt, payload) carrying a Data Integrity
 * proof (eddsa-jcs-2022, proofPurpose authentication), wrapped in the DIDComm envelope
 * https://trusttasks.org/binding/didcomm/0.1/envelope (body = the document). Accounts are named by the SHA-256
 * (lowercase hex) of their DID, which is also what account/list returns in `did`.
 * Verified against crates/affinidi-messaging-mediator at v0.53.0: trust-tasks/messaging/account/{list,remove}/*.bundle.json,
 * src/messages/protocols/trust_tasks/accounts.rs, trust_task_verify.rs, affinidi-messaging-mediator-config did_identity.rs.
 *
 * WHAT IS WIRED: task building, signing, selection, planning, confirmation, audit log, pagination, error handling.
 * WHAT IS NOT: the DIDComm session. Authenticating to the mediator as the admin DID and packing the envelope is done
 * by a separate program you give with --transport-cmd (see `usage`). Without it, only --list-response (an offline
 * dry run over a saved account/list response) works.
 *
 * DRY RUN is the default. Removal needs --execute; the confirmation prompt is skipped only by --yes.
 * NEVER run with --execute against anything real without the operator's explicit yes. Account removal is irreversible
 * (see ../PRIVACY-OPERATIONS.md for what it does and does not erase).
 */
import { createHash, createPrivateKey, createPublicKey, randomUUID, sign, verify } from 'node:crypto'
import { appendFileSync, readFileSync } from 'node:fs'

export const TYPE_BASE = 'https://trusttasks.org/spec/messaging'
export const ENVELOPE_TYPE = 'https://trusttasks.org/binding/didcomm/0.1/envelope'
export const LIST_TYPE = (version: '0.1' | '0.2') => `${TYPE_BASE}/account/list/${version}`
export const REMOVE_TYPE = `${TYPE_BASE}/account/remove/0.1`
/** Upstream's account/list page maximum is 100 at the store (`account_list` clamps `limit`). */
export const PAGE_LIMIT = 100
const DAY_MS = 86_400_000

// ---------------------------------------------------------------------------------------------------------------
// Primitives

/** The key the mediator holds an account under: sha256 of the DID, lowercase hex (did_identity::did_hash). */
export const didHash = (did: string): string => createHash('sha256').update(did, 'utf8').digest('hex')

/** sha256 as a plain Uint8Array. */
export const sha256 = (text: string): Uint8Array => new Uint8Array(createHash('sha256').update(text, 'utf8').digest())

/** RFC 8785 for the value shapes Trust Tasks use (objects, arrays, strings, finite numbers, booleans, null). */
export function jcs(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value)
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('JCS: non-finite number')
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) return `[${value.map(jcs).join(',')}]`
  if (typeof value === 'object') {
    const o = value as Record<string, unknown>
    const keys = Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort() // UTF-16 code unit order, as RFC 8785 requires
    return `{${keys.map((k) => `${JSON.stringify(k)}:${jcs(o[k])}`).join(',')}}`
  }
  throw new Error(`JCS: unsupported value ${typeof value}`)
}

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
export function base58Encode(bytes: Uint8Array): string {
  let zeros = 0
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++
  let n = 0n
  for (const b of bytes) n = (n << 8n) | BigInt(b)
  let out = ''
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out
    n /= 58n
  }
  return '1'.repeat(zeros) + out
}
export function base58Decode(text: string): Uint8Array {
  let n = 0n
  for (const ch of text) {
    const v = B58.indexOf(ch)
    if (v < 0) throw new Error('not base58btc')
    n = n * 58n + BigInt(v)
  }
  const bytes: number[] = []
  while (n > 0n) {
    bytes.unshift(Number(n & 0xffn))
    n >>= 8n
  }
  let zeros = 0
  while (zeros < text.length && text[zeros] === '1') zeros++
  return Uint8Array.from([...new Array(zeros).fill(0), ...bytes])
}

/** RFC 3339 UTC; no fraction on a whole second, as the mediator's re-serialisation writes it. */
export const wireTimestamp = (d: Date): string => d.toISOString().replace(/\.000Z$/, 'Z')

// ---------------------------------------------------------------------------------------------------------------
// Admin identity and proofs

export interface AdminKey {
  did: string
  verificationMethod: string
  /** Ed25519 private key as a JWK ({kty:'OKP',crv:'Ed25519',d,x}). */
  privateKeyJwk: { kty: string; crv: string; d: string; x: string }
}

const ED25519_MULTICODEC = [0xed, 0x01]

/** The did:key a 32-byte Ed25519 public key spells. */
export function didKeyFromPublic(publicKey: Uint8Array): string {
  return `did:key:z${base58Encode(Uint8Array.from([...ED25519_MULTICODEC, ...publicKey]))}`
}

const fromB64Url = (s: string) => new Uint8Array(Buffer.from(s, 'base64url'))

/**
 * Load and check the admin key file: {"did": "...", "verificationMethod"?: "...", "privateKeyJwk": {...}}.
 * Refuses a file whose DID differs from `expectedDid`, a key that is not Ed25519, a public half that does not match
 * the private key, and (for did:key, the admin form setup-identity.sh makes) a DID that does not spell this key.
 */
export function loadAdminKey(raw: unknown, expectedDid: string): AdminKey {
  const f = raw as Partial<AdminKey> | null
  if (!f || typeof f !== 'object') throw new Error('admin key file is not a JSON object')
  if (!f.did || f.did !== expectedDid) throw new Error(`admin key file is for ${f.did ?? '(no did)'}, not ${expectedDid}`)
  const jwk = f.privateKeyJwk
  if (!jwk || jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519' || !jwk.d || !jwk.x) {
    throw new Error('admin key file needs privateKeyJwk: an Ed25519 OKP JWK with d and x')
  }
  const priv = createPrivateKey({ key: jwk as never, format: 'jwk' })
  // A sign/verify probe, not createPublicKey(priv): bun derives an all-zero public key that way.
  const probe = new TextEncoder().encode('prune-dormant-accounts key check')
  const pub = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: jwk.x }, format: 'jwk' })
  if (!verify(null, probe, pub, new Uint8Array(sign(null, probe, priv)))) throw new Error('admin key file: x does not match the private key d')
  let vm = f.verificationMethod
  if (expectedDid.startsWith('did:key:')) {
    const spelled = didKeyFromPublic(fromB64Url(jwk.x))
    if (spelled !== expectedDid) throw new Error('admin key file: the key is not the one this did:key spells')
    vm = vm ?? `${expectedDid}#${expectedDid.slice('did:key:'.length)}`
  }
  if (!vm) throw new Error('admin key file needs verificationMethod for a DID that is not did:key')
  return { did: expectedDid, verificationMethod: vm, privateKeyJwk: jwk }
}

export type TaskDocument = Record<string, unknown>

/** eddsa-jcs-2022: sign sha256(JCS(proof config)) || sha256(JCS(document)). Returns a new, proofed document. */
export function signDocument(document: TaskDocument, key: AdminKey, now: Date): TaskDocument {
  const proofConfig = {
    type: 'DataIntegrityProof',
    cryptosuite: 'eddsa-jcs-2022',
    created: wireTimestamp(now),
    verificationMethod: key.verificationMethod,
    proofPurpose: 'authentication',
  }
  const input = new Uint8Array([...sha256(jcs(proofConfig)), ...sha256(jcs(document))])
  const signature = sign(null, input, createPrivateKey({ key: key.privateKeyJwk as never, format: 'jwk' }))
  return { ...document, proof: { ...proofConfig, proofValue: `z${base58Encode(new Uint8Array(signature))}` } }
}

export interface Envelope {
  id: string
  type: typeof ENVELOPE_TYPE
  thid: string
  body: TaskDocument
}

export interface BuildContext {
  adminDid: string
  mediatorDid: string
  key: AdminKey
  now: () => Date
  uuid?: () => string
}

function buildTask(ctx: BuildContext, type: string, payload: Record<string, unknown>): Envelope {
  const uuid = ctx.uuid ?? randomUUID
  const now = ctx.now()
  const document: TaskDocument = {
    id: `urn:uuid:${uuid()}`,
    type,
    issuer: ctx.adminDid,
    recipient: ctx.mediatorDid,
    issuedAt: wireTimestamp(now),
    // Asks for a trust-task-error document on refusal (what v0.52/v0.53 answer with anyway; from v0.54 required).
    'x-errorFormat': 'trust-task-error',
    payload,
  }
  const body = signDocument(document, ctx.key, now)
  return { id: `urn:uuid:${uuid()}`, type: ENVELOPE_TYPE, thid: document.id as string, body }
}

export const buildListTask = (ctx: BuildContext, version: '0.1' | '0.2', cursor?: string): Envelope =>
  buildTask(ctx, LIST_TYPE(version), {
    includeActivity: true,
    limit: PAGE_LIMIT,
    ...(cursor ? { cursor } : {}),
  })

export const buildRemoveTask = (ctx: BuildContext, accountHash: string): Envelope =>
  buildTask(ctx, REMOVE_TYPE, { did: accountHash })

// ---------------------------------------------------------------------------------------------------------------
// Transport (the seam to the DIDComm session)

export interface Transport {
  /** Send one envelope as the admin DID and return the mediator's answer (an envelope or a bare document). */
  send(envelope: Envelope): Promise<unknown>
}

/** A response document, whichever way it came back: {body: doc} or the doc itself. */
export function responseDocument(answer: unknown): { type: string; payload: Record<string, unknown> } {
  const a = answer as { body?: unknown; type?: unknown; payload?: unknown } | null
  const doc = (a && typeof a.body === 'object' && a.body !== null ? a.body : a) as
    | { type?: unknown; payload?: unknown }
    | null
  if (!doc || typeof doc.type !== 'string') throw new Error('answer is not a Trust Task document')
  const payload = (doc.payload ?? {}) as Record<string, unknown>
  if (/trust-task-error|problem-report/.test(doc.type) || typeof payload.code === 'string') {
    throw new Error(`mediator refused: ${String(payload.code ?? doc.type)} ${String(payload.message ?? payload.detail ?? '')}`.trim())
  }
  return { type: doc.type, payload }
}

/**
 * Runs `argv` (no shell) per envelope: the envelope JSON goes to its stdin, the answer JSON is read from its stdout.
 * The program must authenticate to the mailbox as the admin DID, authcrypt the envelope to the mailbox DID, send it
 * and unpack the reply. A non-zero exit is an error. Nothing is retried.
 */
export function commandTransport(argv: string[], timeoutMs = 30_000): Transport {
  return {
    async send(envelope) {
      const proc = Bun.spawn(argv, { stdin: new Blob([JSON.stringify(envelope)]), stdout: 'pipe', stderr: 'pipe' })
      const timer = setTimeout(() => proc.kill(), timeoutMs)
      const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])
      clearTimeout(timer)
      if (code !== 0) throw new Error(`transport command exited ${code}: ${err.trim().slice(0, 300)}`)
      return JSON.parse(out)
    },
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Accounts, selection, plan

export interface AccountRow {
  /** sha256(DID) hex, the account key. */
  did: string
  accountType: string
  lastAuthenticatedAtMs?: number
  lastReceivedAtMs?: number
  receiveQueueCount?: number
  sendQueueCount?: number
}

/** 0.1 reports Unix seconds, 0.2 an RFC 3339 string. */
export function parseInstantMs(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v * 1000
  if (typeof v === 'string') {
    const ms = Date.parse(v)
    return Number.isNaN(ms) ? undefined : ms
  }
  return undefined
}

export function parseAccounts(payload: Record<string, unknown>): { rows: AccountRow[]; nextCursor?: string } {
  const accounts = payload.accounts
  if (!Array.isArray(accounts)) throw new Error('account/list answer has no accounts array')
  const rows = accounts.map((a: Record<string, unknown>) => {
    if (typeof a.did !== 'string' || typeof a.accountType !== 'string') throw new Error('account/list row without did or accountType')
    return {
      did: a.did,
      accountType: a.accountType,
      lastAuthenticatedAtMs: parseInstantMs(a.lastAuthenticatedAt),
      lastReceivedAtMs: parseInstantMs(a.lastReceivedAt),
      receiveQueueCount: typeof a.receiveQueueCount === 'number' ? a.receiveQueueCount : undefined,
      sendQueueCount: typeof a.sendQueueCount === 'number' ? a.sendQueueCount : undefined,
    }
  })
  const nc = payload.nextCursor
  return { rows, nextCursor: typeof nc === 'string' && nc !== '' && nc !== '0' ? nc : undefined }
}

/** Every page of account/list. Stops on a repeated cursor so a misbehaving mediator cannot loop it. */
export async function listAllAccounts(transport: Transport, ctx: BuildContext, version: '0.1' | '0.2'): Promise<AccountRow[]> {
  const all = new Map<string, AccountRow>()
  const seen = new Set<string>()
  let cursor: string | undefined
  for (let page = 0; page < 10_000; page++) {
    const { payload } = responseDocument(await transport.send(buildListTask(ctx, version, cursor)))
    const { rows, nextCursor } = parseAccounts(payload)
    for (const r of rows) all.set(r.did, r)
    if (!nextCursor || seen.has(nextCursor)) break
    seen.add(nextCursor)
    cursor = nextCursor
  }
  return [...all.values()]
}

export type KeepReason =
  | 'protected-account-type'
  | 'keep-list'
  | 'self'
  | 'active'
  | 'no-activity-record'

export interface PlanEntry {
  did: string
  idleDays: number | null
  lastActivityAt: string | null
  receiveQueueCount?: number
  decision: 'remove' | KeepReason
}

export interface SelectOptions {
  nowMs: number
  idleDays: number
  /** Account hashes never removed (the gateway, operators). */
  keep: Set<string>
  /** The admin's own account hash. */
  selfHash: string
  /** Remove accounts with no recorded activity at all (off: they are kept and reported). */
  includeNoActivity?: boolean
}

/**
 * Standard accounts only: any other role (admin, rootAdmin, mediator, or a role this tool does not know) is kept,
 * as is anything on the keep list, the admin itself, and an account with no activity record unless asked.
 */
export function selectDormant(rows: AccountRow[], o: SelectOptions): PlanEntry[] {
  const cutoff = o.nowMs - o.idleDays * DAY_MS
  return rows.map((r): PlanEntry => {
    const last = Math.max(r.lastAuthenticatedAtMs ?? -Infinity, r.lastReceivedAtMs ?? -Infinity)
    const known = Number.isFinite(last)
    const base = {
      did: r.did,
      idleDays: known ? Math.floor((o.nowMs - last) / DAY_MS) : null,
      lastActivityAt: known ? new Date(last).toISOString() : null,
      receiveQueueCount: r.receiveQueueCount,
    }
    if (r.accountType.toLowerCase() !== 'standard') return { ...base, decision: 'protected-account-type' }
    if (o.keep.has(r.did)) return { ...base, decision: 'keep-list' }
    if (r.did === o.selfHash) return { ...base, decision: 'self' }
    if (!known) return { ...base, decision: o.includeNoActivity ? 'remove' : 'no-activity-record' }
    return { ...base, decision: last < cutoff ? 'remove' : 'active' }
  })
}

export function renderPlan(plan: PlanEntry[], opts: { idleDays: number; execute: boolean; listVersion: string }): string {
  const rm = plan.filter((p) => p.decision === 'remove')
  const counts = new Map<string, number>()
  for (const p of plan) counts.set(p.decision, (counts.get(p.decision) ?? 0) + 1)
  const lines = [
    `${opts.execute ? 'EXECUTE' : 'DRY RUN'}: ${plan.length} accounts listed (account/list/${opts.listVersion}), idle threshold ${opts.idleDays} days`,
    `  ${[...counts].map(([k, v]) => `${k}=${v}`).join('  ')}`,
    rm.length ? `Accounts to remove (${rm.length}):` : 'Nothing to remove.',
    ...rm.map((p) => `  ${p.did}  idle ${p.idleDays ?? 'unknown'}d  last ${p.lastActivityAt ?? 'never recorded'}  queued ${p.receiveQueueCount ?? '?'}`),
  ]
  if (!opts.execute && rm.length) lines.push('Nothing was removed. Re-run with --execute (and --audit-log) to remove them.')
  return lines.join('\n')
}

// ---------------------------------------------------------------------------------------------------------------
// Audit log (append-only JSONL)

export interface AuditSink {
  append(entry: Record<string, unknown>): void
}
export function fileAudit(path: string): AuditSink {
  return { append: (entry) => appendFileSync(path, `${JSON.stringify(entry)}\n`, { mode: 0o600 }) }
}

// ---------------------------------------------------------------------------------------------------------------
// CLI

export interface Args {
  adminDid?: string
  mediatorDid?: string
  keyFile?: string
  transportCmd?: string[]
  listResponse?: string
  listVersion: '0.1' | '0.2'
  idleDays: number
  keep: string[]
  keepFile?: string
  auditLog?: string
  maxRemovals: number
  includeNoActivity: boolean
  execute: boolean
  yes: boolean
  help: boolean
}

export const USAGE = `prune-dormant-accounts.ts: remove wallet-mailbox accounts idle for N days (dry run by default)

  --admin-did DID        the mailbox's admin DID (required)
  --mediator-did DID     the mailbox's own DID, the tasks' recipient (required)
  --admin-key-file PATH  JSON {"did","verificationMethod"?,"privateKeyJwk":{kty:OKP,crv:Ed25519,d,x}} (required)
  --transport-cmd CMD    program (split on spaces, no shell): reads one envelope JSON on stdin, prints the answer JSON.
                         It must sign in to the mailbox as the admin DID and carry the envelope over DIDComm.
  --list-response PATH   offline dry run over a saved account/list response (payload or whole document); no transport
  --list-version 0.1|0.2 account/list version (default 0.2; 0.1 is deprecated upstream, still served at v0.53.0)
  --idle-days N          idle threshold in days (default 30)
  --keep HASH_OR_DID     never remove this account (repeatable; a DID is hashed). Add the gateway, operators.
  --keep-file PATH       one hash or DID per line (# comments allowed)
  --include-no-activity  also remove accounts with no recorded activity (default: kept and reported)
  --max-removals N       refuse to remove more than N in one run (default 100)
  --audit-log PATH       append-only JSONL of every removal attempt (required with --execute)
  --execute              really remove (default: print the plan only)
  --yes                  skip the confirmation prompt (with --execute)
`

export function parseArgs(argv: string[]): Args {
  const a: Args = { listVersion: '0.2', idleDays: 30, keep: [], maxRemovals: 100, includeNoActivity: false, execute: false, yes: false, help: false }
  const need = (i: number, flag: string) => {
    const v = argv[i + 1]
    if (v === undefined || v.startsWith('--')) throw new Error(`${flag} needs a value`)
    return v
  }
  for (let i = 0; i < argv.length; i++) {
    const f = argv[i]
    switch (f) {
      case '--admin-did': a.adminDid = need(i++, f); break
      case '--mediator-did': a.mediatorDid = need(i++, f); break
      case '--admin-key-file': a.keyFile = need(i++, f); break
      case '--transport-cmd': a.transportCmd = need(i++, f).split(/\s+/).filter(Boolean); break
      case '--list-response': a.listResponse = need(i++, f); break
      case '--list-version': {
        const v = need(i++, f)
        if (v !== '0.1' && v !== '0.2') throw new Error('--list-version must be 0.1 or 0.2')
        a.listVersion = v
        break
      }
      case '--idle-days': {
        const n = Number(need(i++, f))
        if (!Number.isInteger(n) || n < 1) throw new Error('--idle-days must be a whole number of days, at least 1')
        a.idleDays = n
        break
      }
      case '--max-removals': {
        const n = Number(need(i++, f))
        if (!Number.isInteger(n) || n < 0) throw new Error('--max-removals must be a whole number')
        a.maxRemovals = n
        break
      }
      case '--keep': a.keep.push(need(i++, f)); break
      case '--keep-file': a.keepFile = need(i++, f); break
      case '--audit-log': a.auditLog = need(i++, f); break
      case '--include-no-activity': a.includeNoActivity = true; break
      case '--execute': a.execute = true; break
      case '--yes': a.yes = true; break
      case '--help': case '-h': a.help = true; break
      default: throw new Error(`unknown argument ${f}`)
    }
  }
  return a
}

const asHash = (v: string) => (/^[0-9a-f]{64}$/.test(v) ? v : didHash(v))

export interface Deps {
  now: () => Date
  readFile: (path: string) => string
  /** Transport for a given argv; tests pass a fake. */
  makeTransport: (argv: string[]) => Transport
  audit: (path: string) => AuditSink
  /** Resolves true when the operator confirms removing `count` accounts. */
  confirm: (count: number) => Promise<boolean>
  isTTY: boolean
  out: (line: string) => void
  uuid?: () => string
}

export const realDeps = (): Deps => ({
  now: () => new Date(),
  readFile: (p) => readFileSync(p, 'utf8'),
  makeTransport: (argv) => commandTransport(argv),
  audit: fileAudit,
  isTTY: Boolean(process.stdin.isTTY),
  out: (l) => console.log(l),
  confirm: async (count) => {
    process.stdout.write(`Type the number ${count} to remove ${count} account(s), anything else cancels: `)
    for await (const line of console) return line.trim() === String(count)
    return false
  },
})

/** Returns the process exit code: 0 ok, 1 refused or failed, 2 usage. */
export async function main(argv: string[], deps: Deps = realDeps()): Promise<number> {
  let args: Args
  try {
    args = parseArgs(argv)
  } catch (e) {
    deps.out(`${(e as Error).message}\n\n${USAGE}`)
    return 2
  }
  if (args.help) {
    deps.out(USAGE)
    return 0
  }
  try {
    // Refuse without a confirmed admin identity, even for a dry run that reads the mailbox.
    if (!args.adminDid || !args.mediatorDid) throw new Error('--admin-did and --mediator-did are required')
    if (args.execute && !args.auditLog) throw new Error('--execute needs --audit-log PATH')
    if (args.execute && args.listResponse) throw new Error('--list-response is for an offline dry run; it cannot be combined with --execute')
    if (!args.listResponse && !args.transportCmd) throw new Error('give --transport-cmd (live) or --list-response (offline dry run)')

    const selfHash = didHash(args.adminDid)
    const keep = new Set(args.keep.map(asHash))
    if (args.keepFile) {
      for (const line of deps.readFile(args.keepFile).split('\n')) {
        const t = line.replace(/#.*/, '').trim()
        if (t) keep.add(asHash(t))
      }
    }

    let key: AdminKey | undefined
    if (args.keyFile) key = loadAdminKey(JSON.parse(deps.readFile(args.keyFile)), args.adminDid)
    if (!args.listResponse && !key) throw new Error('--admin-key-file is required: the tasks must be signed by the admin DID')
    const ctx: BuildContext | undefined = key
      ? { adminDid: args.adminDid, mediatorDid: args.mediatorDid, key, now: deps.now, uuid: deps.uuid }
      : undefined

    let transport: Transport | undefined
    let rows: AccountRow[]
    if (args.listResponse) {
      const doc = JSON.parse(deps.readFile(args.listResponse))
      rows = parseAccounts(responseDocument({ type: 'offline', payload: doc.payload ?? doc.body?.payload ?? doc }).payload).rows
    } else {
      transport = deps.makeTransport(args.transportCmd!)
      rows = await listAllAccounts(transport, ctx!, args.listVersion)
    }

    const plan = selectDormant(rows, { nowMs: deps.now().getTime(), idleDays: args.idleDays, keep, selfHash, includeNoActivity: args.includeNoActivity })
    deps.out(renderPlan(plan, { idleDays: args.idleDays, execute: args.execute, listVersion: args.listVersion }))
    const toRemove = plan.filter((p) => p.decision === 'remove')
    if (!args.execute || toRemove.length === 0) return 0

    if (toRemove.length > args.maxRemovals) {
      throw new Error(`${toRemove.length} removals exceeds --max-removals ${args.maxRemovals}; check the plan, then raise it`)
    }
    if (!args.yes) {
      if (!deps.isTTY) throw new Error('refusing to prompt without a terminal; pass --yes to confirm non-interactively')
      if (!(await deps.confirm(toRemove.length))) {
        deps.out('Cancelled. Nothing was removed.')
        return 1
      }
    }

    const audit = deps.audit(args.auditLog!)
    const runId = (deps.uuid ?? randomUUID)()
    const base = { runId, mediatorDid: args.mediatorDid, adminDidHash: selfHash }
    audit.append({ ...base, at: deps.now().toISOString(), event: 'run-start', idleDays: args.idleDays, planned: toRemove.length })
    let removed = 0
    let failed = 0
    for (const p of toRemove) {
      // The intent is logged before the call, so a crash mid-removal still leaves a record.
      audit.append({ ...base, at: deps.now().toISOString(), event: 'remove-attempt', accountHash: p.did, idleDays: p.idleDays, lastActivityAt: p.lastActivityAt })
      try {
        const { payload } = responseDocument(await transport!.send(buildRemoveTask(ctx!, p.did)))
        const ok = payload.removed === true
        ok ? removed++ : failed++
        audit.append({ ...base, at: deps.now().toISOString(), event: 'remove-result', accountHash: p.did, removed: ok })
      } catch (e) {
        failed++
        audit.append({ ...base, at: deps.now().toISOString(), event: 'remove-result', accountHash: p.did, removed: false, error: (e as Error).message })
      }
    }
    audit.append({ ...base, at: deps.now().toISOString(), event: 'run-end', removed, failed })
    deps.out(`Removed ${removed}, failed ${failed}. Audit log: ${args.auditLog}`)
    return failed ? 1 : 0
  } catch (e) {
    deps.out(`refused: ${(e as Error).message}`)
    return 1
  }
}

if (import.meta.main) {
  process.exit(await main(process.argv.slice(2)))
}
