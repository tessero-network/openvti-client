import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { createHash, createPublicKey, generateKeyPairSync, verify } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ENVELOPE_TYPE,
  LIST_TYPE,
  REMOVE_TYPE,
  base58Decode,
  base58Encode,
  buildListTask,
  buildRemoveTask,
  commandTransport,
  didHash,
  didKeyFromPublic,
  fileAudit,
  jcs,
  loadAdminKey,
  main,
  parseAccounts,
  parseArgs,
  sha256,
  responseDocument,
  selectDormant,
  type AccountRow,
  type AdminKey,
  type BuildContext,
  type Deps,
  type Envelope,
  type Transport,
} from './prune-dormant-accounts'

// Everything here runs in a temp dir with fake transports: no network, no real state, config or output dirs.
const NOW = new Date('2026-12-03T12:00:00Z')
const DAY = 86_400
const nowS = NOW.getTime() / 1000
const MEDIATOR = 'did:webvh:QmScid:mailbox.example.invalid'

function makeAdmin(): { did: string; file: unknown; key: AdminKey } {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const jwk = privateKey.export({ format: 'jwk' }) as AdminKey['privateKeyJwk']
  const did = didKeyFromPublic(new Uint8Array(Buffer.from(jwk.x, 'base64url')))
  const file = { did, privateKeyJwk: jwk }
  void publicKey
  return { did, file, key: loadAdminKey(file, did) }
}

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'prune-test-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const acct = (did: string, o: Partial<Record<string, unknown>> = {}) => ({ did, accountType: 'standard', ...o })

describe('primitives', () => {
  test('didHash is the lowercase hex sha256 of the DID', () => {
    expect(didHash('did:example:alice')).toBe(createHash('sha256').update('did:example:alice').digest('hex'))
  })
  test('jcs sorts keys, drops undefined and nests', () => {
    expect(jcs({ b: 1, a: { d: [true, null], c: 'x' }, u: undefined })).toBe('{"a":{"c":"x","d":[true,null]},"b":1}')
  })
  test('base58 round-trips, including leading zero bytes', () => {
    const b = Uint8Array.from([0, 0, 1, 2, 255, 128])
    expect([...base58Decode(base58Encode(b))]).toEqual([...b])
  })
  test('a did:key from a known multicodec prefix starts z6Mk', () => {
    expect(makeAdmin().did.startsWith('did:key:z6Mk')).toBe(true)
  })
})

describe('admin key', () => {
  test('accepts a matching did:key and derives its verification method', () => {
    const a = makeAdmin()
    expect(a.key.verificationMethod).toBe(`${a.did}#${a.did.slice('did:key:'.length)}`)
  })
  test('refuses another DID, a swapped key, and a missing key', () => {
    const a = makeAdmin()
    const b = makeAdmin()
    expect(() => loadAdminKey(a.file, b.did)).toThrow(/not/)
    expect(() => loadAdminKey({ did: a.did, privateKeyJwk: (b.file as { privateKeyJwk: unknown }).privateKeyJwk }, a.did)).toThrow(/spells/)
    expect(() => loadAdminKey({ did: a.did }, a.did)).toThrow(/privateKeyJwk/)
    expect(() => loadAdminKey(null, a.did)).toThrow()
  })
  test('a non-did:key admin needs an explicit verificationMethod', () => {
    const a = makeAdmin()
    const f = { did: 'did:webvh:x:y', privateKeyJwk: (a.file as { privateKeyJwk: unknown }).privateKeyJwk }
    expect(() => loadAdminKey(f, 'did:webvh:x:y')).toThrow(/verificationMethod/)
    expect(loadAdminKey({ ...f, verificationMethod: 'did:webvh:x:y#key-0' }, 'did:webvh:x:y').verificationMethod).toBe('did:webvh:x:y#key-0')
  })
})

function ctxFor(a = makeAdmin()): BuildContext & { admin: ReturnType<typeof makeAdmin> } {
  let n = 0
  return { admin: a, adminDid: a.did, mediatorDid: MEDIATOR, key: a.key, now: () => NOW, uuid: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` }
}

/** Verify a signed document the way the mediator does: eddsa-jcs-2022 over sha256(JCS(config)) || sha256(JCS(doc)). */
function proofVerifies(doc: Record<string, unknown>, did: string): boolean {
  const { proof, ...unsigned } = doc as { proof: Record<string, string> } & Record<string, unknown>
  const { proofValue, ...config } = proof
  const input = new Uint8Array([...sha256(jcs(config)), ...sha256(jcs(unsigned))])
  const raw = base58Decode(did.slice('did:key:z'.length)).slice(2)
  const pub = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(raw).toString('base64url') }, format: 'jwk' })
  return verify(null, input, pub, base58Decode(proofValue.slice(1)))
}

describe('wire format (v0.53.0)', () => {
  test('list task: type, recipient, issuedAt, includeActivity, envelope, verifying proof', () => {
    const c = ctxFor()
    const env = buildListTask(c, '0.2')
    expect(env.type).toBe(ENVELOPE_TYPE)
    expect(env.type).toBe('https://trusttasks.org/binding/didcomm/0.1/envelope')
    expect(env.thid).toBe(env.body.id as string)
    expect(env.body.type).toBe('https://trusttasks.org/spec/messaging/account/list/0.2')
    expect(env.body.issuer).toBe(c.admin.did)
    expect(env.body.recipient).toBe(MEDIATOR)
    expect(env.body.issuedAt).toBe('2026-12-03T12:00:00Z')
    expect(env.body.payload).toEqual({ includeActivity: true, limit: 100 })
    const proof = env.body.proof as Record<string, string>
    expect(proof.type).toBe('DataIntegrityProof')
    expect(proof.cryptosuite).toBe('eddsa-jcs-2022')
    expect(proof.proofPurpose).toBe('authentication')
    expect(proof.verificationMethod).toBe(c.key.verificationMethod)
    expect(proof.proofValue.startsWith('z')).toBe(true)
    expect(proofVerifies(env.body, c.admin.did)).toBe(true)
  })
  test('list 0.1 type and a cursor', () => {
    const env = buildListTask(ctxFor(), '0.1', '17')
    expect(env.body.type).toBe(LIST_TYPE('0.1'))
    expect((env.body.payload as Record<string, unknown>).cursor).toBe('17')
  })
  test('remove task names the account by its hash and its proof verifies; tampering breaks it', () => {
    const c = ctxFor()
    const h = didHash('did:peer:2.abc')
    const env = buildRemoveTask(c, h)
    expect(env.body.type).toBe(REMOVE_TYPE)
    expect(REMOVE_TYPE).toBe('https://trusttasks.org/spec/messaging/account/remove/0.1')
    expect(env.body.payload).toEqual({ did: h })
    expect(proofVerifies(env.body, c.admin.did)).toBe(true)
    expect(proofVerifies({ ...env.body, payload: { did: didHash('other') } }, c.admin.did)).toBe(false)
  })
})

describe('parsing', () => {
  test('0.1 epoch seconds and 0.2 RFC 3339 both parse; next cursor 0 or empty ends', () => {
    const { rows, nextCursor } = parseAccounts({
      accounts: [acct('a', { lastReceivedAt: 1_700_000_000 }), acct('b', { lastAuthenticatedAt: '2026-11-01T00:00:00Z' }), acct('c')],
      nextCursor: '0',
    })
    expect(rows[0].lastReceivedAtMs).toBe(1_700_000_000_000)
    expect(rows[1].lastAuthenticatedAtMs).toBe(Date.parse('2026-11-01T00:00:00Z'))
    expect(rows[2].lastAuthenticatedAtMs).toBeUndefined()
    expect(nextCursor).toBeUndefined()
    expect(parseAccounts({ accounts: [], nextCursor: '5' }).nextCursor).toBe('5')
  })
  test('malformed lists are errors', () => {
    expect(() => parseAccounts({})).toThrow()
    expect(() => parseAccounts({ accounts: [{ accountType: 'standard' }] })).toThrow()
  })
  test('an error document is a refusal, a response is not', () => {
    expect(() => responseDocument({ body: { type: 'https://trusttasks.org/spec/trust-task/0.2/framework#error', payload: { code: 'permissionDenied', message: 'no' } } })).toThrow(/permissionDenied/)
    expect(responseDocument({ body: { type: 'x#response', payload: { removed: true } } }).payload.removed).toBe(true)
    expect(() => responseDocument('nope')).toThrow()
  })
})

describe('selectDormant', () => {
  const day = (n: number) => (nowS - n * DAY) * 1000
  const row = (did: string, o: Partial<AccountRow> = {}): AccountRow => ({ did, accountType: 'standard', ...o })
  const opts = { nowMs: NOW.getTime(), idleDays: 30, keep: new Set<string>(), selfHash: 'self' }
  const decide = (rows: AccountRow[], o = {}) => Object.fromEntries(selectDormant(rows, { ...opts, ...o }).map((p) => [p.did, p.decision]))

  test('idle past the threshold is removed, recent is kept, the latest of the two timestamps counts', () => {
    expect(
      decide([
        row('old', { lastAuthenticatedAtMs: day(60), lastReceivedAtMs: day(45) }),
        row('recentRecv', { lastAuthenticatedAtMs: day(60), lastReceivedAtMs: day(2) }),
        row('edge', { lastAuthenticatedAtMs: day(29) }),
      ]),
    ).toEqual({ old: 'remove', recentRecv: 'active', edge: 'active' })
  })
  test('every non-standard role is protected, including unknown ones, whatever its age', () => {
    const old = { lastAuthenticatedAtMs: day(400) }
    expect(decide([row('m', { accountType: 'mediator', ...old }), row('r', { accountType: 'rootAdmin', ...old }), row('a', { accountType: 'admin', ...old }), row('x', { accountType: 'gateway', ...old })])).toEqual({
      m: 'protected-account-type', r: 'protected-account-type', a: 'protected-account-type', x: 'protected-account-type',
    })
  })
  test('keep list and the admin itself are never removed', () => {
    const old = { lastAuthenticatedAtMs: day(400) }
    expect(decide([row('gw', old), row('self', old)], { keep: new Set(['gw']) })).toEqual({ gw: 'keep-list', self: 'self' })
  })
  test('no activity record: kept by default, removed only on request', () => {
    expect(decide([row('n')])).toEqual({ n: 'no-activity-record' })
    expect(decide([row('n')], { includeNoActivity: true })).toEqual({ n: 'remove' })
  })
})

describe('parseArgs', () => {
  test('defaults are a dry run, 30 days', () => {
    const a = parseArgs([])
    expect(a.execute).toBe(false)
    expect(a.yes).toBe(false)
    expect(a.idleDays).toBe(30)
    expect(a.listVersion).toBe('0.2')
  })
  test('rejects bad values and unknown flags', () => {
    expect(() => parseArgs(['--idle-days', '0'])).toThrow()
    expect(() => parseArgs(['--idle-days', 'x'])).toThrow()
    expect(() => parseArgs(['--list-version', '0.3'])).toThrow()
    expect(() => parseArgs(['--admin-did'])).toThrow()
    expect(() => parseArgs(['--nope'])).toThrow()
  })
})

// A fake mailbox: serves account/list in pages and records/answers account/remove.
function fakeMailbox(accounts: Record<string, unknown>[], pageSize = 2) {
  const sent: Envelope[] = []
  const removed: string[] = []
  const transport: Transport = {
    async send(env) {
      sent.push(env)
      const payload = env.body.payload as Record<string, unknown>
      if ((env.body.type as string).includes('/account/list/')) {
        const start = payload.cursor ? Number(payload.cursor) : 0
        const page = accounts.slice(start, start + pageSize)
        const next = start + pageSize < accounts.length ? String(start + pageSize) : undefined
        return { body: { type: `${env.body.type}#response`, payload: { accounts: page, ...(next ? { nextCursor: next } : {}) } } }
      }
      removed.push(payload.did as string)
      return { body: { type: `${env.body.type}#response`, payload: { did: payload.did, removed: true } } }
    },
  }
  return { transport, sent, removed }
}

function depsFor(files: Record<string, string>, mailbox: ReturnType<typeof fakeMailbox> | undefined, extra: Partial<Deps> = {}) {
  const out: string[] = []
  let n = 0
  const d: Deps = {
    now: () => NOW,
    readFile: (p) => {
      if (!(p in files)) throw new Error(`no such file ${p}`)
      return files[p]
    },
    makeTransport: () => mailbox!.transport,
    audit: fileAudit,
    confirm: async () => true,
    isTTY: true,
    out: (l) => out.push(l),
    uuid: () => `run-${++n}`,
    ...extra,
  }
  return { d, out }
}

describe('main', () => {
  const admin = makeAdmin()
  const files = { '/key.json': JSON.stringify(admin.file) }
  const base = ['--admin-did', admin.did, '--mediator-did', MEDIATOR, '--admin-key-file', '/key.json', '--transport-cmd', 'fake']
  const secondsAgo = (days: number) => Math.floor(nowS - days * DAY)
  const oldHash = didHash('did:peer:old')
  const accounts = () => [
    acct(oldHash, { lastAuthenticatedAt: secondsAgo(90) }),
    acct(didHash('did:peer:new'), { lastAuthenticatedAt: secondsAgo(1) }),
    acct(didHash('did:peer:gateway'), { lastAuthenticatedAt: secondsAgo(200) }),
    acct(didHash('did:key:mediator'), { accountType: 'mediator', lastAuthenticatedAt: secondsAgo(200) }),
    acct(didHash('did:peer:old2'), { lastReceivedAt: secondsAgo(40) }),
  ]

  test('DRY RUN by default: lists (all pages), removes nothing, says so', async () => {
    const mb = fakeMailbox(accounts())
    const { d, out } = depsFor(files, mb)
    expect(await main([...base, '--keep', 'did:peer:gateway'], d)).toBe(0)
    expect(mb.removed).toEqual([])
    expect(mb.sent.length).toBe(3) // 5 accounts at 2 per page
    expect(mb.sent.every((e) => (e.body.type as string).includes('/account/list/'))).toBe(true)
    const text = out.join('\n')
    expect(text).toContain('DRY RUN')
    expect(text).toContain(oldHash)
    expect(text).toContain('Nothing was removed')
  })

  test('--execute --yes removes only dormant standard accounts, in order, and writes the audit log', async () => {
    const mb = fakeMailbox(accounts())
    const audit = join(dir, 'audit.jsonl')
    const { d } = depsFor(files, mb)
    expect(await main([...base, '--keep', 'did:peer:gateway', '--execute', '--yes', '--audit-log', audit], d)).toBe(0)
    expect(mb.removed).toEqual([oldHash, didHash('did:peer:old2')])
    const lines = readFileSync(audit, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    expect(lines.map((l) => l.event)).toEqual(['run-start', 'remove-attempt', 'remove-result', 'remove-attempt', 'remove-result', 'run-end'])
    expect(lines[2]).toMatchObject({ accountHash: oldHash, removed: true })
    expect(lines.at(-1)).toMatchObject({ removed: 2, failed: 0 })
    expect(JSON.stringify(lines)).not.toContain('did:peer:') // hashes only, never a plaintext DID
    // every remove task sent was properly signed by the admin
    for (const e of mb.sent.filter((s) => (s.body.type as string) === REMOVE_TYPE)) expect(proofVerifies(e.body, admin.did)).toBe(true)
  })

  test('audit log is append-only across runs', async () => {
    const audit = join(dir, 'audit.jsonl')
    writeFileSync(audit, '{"event":"earlier"}\n')
    const mb = fakeMailbox(accounts())
    const { d } = depsFor(files, mb)
    await main([...base, '--keep', 'did:peer:gateway', '--execute', '--yes', '--audit-log', audit], d)
    const lines = readFileSync(audit, 'utf8').trim().split('\n')
    expect(lines[0]).toBe('{"event":"earlier"}')
    expect(lines.length).toBe(7)
  })

  test('a declined prompt removes nothing and logs nothing', async () => {
    const mb = fakeMailbox(accounts())
    const audit = join(dir, 'audit.jsonl')
    const { d } = depsFor(files, mb, { confirm: async () => false })
    expect(await main([...base, '--execute', '--audit-log', audit], d)).toBe(1)
    expect(mb.removed).toEqual([])
    expect(() => readFileSync(audit)).toThrow()
  })

  test('no terminal and no --yes refuses to prompt', async () => {
    const mb = fakeMailbox(accounts())
    const { d, out } = depsFor(files, mb, { isTTY: false })
    expect(await main([...base, '--execute', '--audit-log', join(dir, 'a.jsonl')], d)).toBe(1)
    expect(out.join('\n')).toContain('--yes')
    expect(mb.removed).toEqual([])
  })

  test('--execute needs an audit log path', async () => {
    const mb = fakeMailbox(accounts())
    const { d, out } = depsFor(files, mb)
    expect(await main([...base, '--execute', '--yes'], d)).toBe(1)
    expect(out.join('\n')).toContain('--audit-log')
    expect(mb.sent.length).toBe(0)
  })

  test('refuses without a confirmed admin DID and key, before touching the mailbox', async () => {
    const other = makeAdmin()
    for (const args of [
      ['--mediator-did', MEDIATOR, '--transport-cmd', 'fake'], // no admin DID
      ['--admin-did', admin.did, '--mediator-did', MEDIATOR, '--transport-cmd', 'fake'], // no key
      ['--admin-did', other.did, '--mediator-did', MEDIATOR, '--admin-key-file', '/key.json', '--transport-cmd', 'fake'], // key is another DID's
      ['--admin-did', admin.did, '--admin-key-file', '/key.json', '--transport-cmd', 'fake'], // no mediator DID
    ]) {
      const mb = fakeMailbox(accounts())
      const { d } = depsFor(files, mb)
      expect(await main(args, d)).toBe(1)
      expect(mb.sent.length).toBe(0)
    }
  })

  test('the --max-removals cap stops a run before any removal', async () => {
    const mb = fakeMailbox(accounts())
    const { d, out } = depsFor(files, mb)
    expect(await main([...base, '--keep', 'did:peer:gateway', '--execute', '--yes', '--max-removals', '1', '--audit-log', join(dir, 'a.jsonl')], d)).toBe(1)
    expect(out.join('\n')).toContain('--max-removals')
    expect(mb.removed).toEqual([])
  })

  test('a refusal from the mediator on one account is logged, the run goes on, exit is 1', async () => {
    const mb = fakeMailbox(accounts())
    const send = mb.transport.send.bind(mb.transport)
    mb.transport.send = async (env) =>
      (env.body.payload as { did?: string }).did === oldHash && env.body.type === REMOVE_TYPE
        ? { body: { type: 'https://trusttasks.org/spec/trust-task/0.2/framework#error', payload: { code: 'messaging/account/remove:unknownAccount', message: 'gone' } } }
        : send(env)
    const audit = join(dir, 'a.jsonl')
    const { d } = depsFor(files, mb)
    expect(await main([...base, '--keep', 'did:peer:gateway', '--execute', '--yes', '--audit-log', audit], d)).toBe(1)
    expect(mb.removed).toEqual([didHash('did:peer:old2')])
    const results = readFileSync(audit, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((l) => l.event === 'remove-result')
    expect(results[0]).toMatchObject({ accountHash: oldHash, removed: false })
    expect(results[0].error).toContain('unknownAccount')
  })

  test('the admin never removes itself even if listed dormant', async () => {
    const selfHash = didHash(admin.did)
    const mb = fakeMailbox([acct(selfHash, { lastAuthenticatedAt: secondsAgo(500) })])
    const { d } = depsFor(files, mb)
    await main([...base, '--execute', '--yes', '--audit-log', join(dir, 'a.jsonl')], d)
    expect(mb.removed).toEqual([])
  })

  test('--keep-file entries (DIDs and hashes, with comments) are honoured', async () => {
    const mb = fakeMailbox(accounts())
    const keepFile = `# gateway\ndid:peer:old2  # an operator\n${oldHash}\n`
    const { d } = depsFor({ ...files, '/keep.txt': keepFile }, mb)
    await main([...base, '--keep-file', '/keep.txt', '--execute', '--yes', '--audit-log', join(dir, 'a.jsonl')], d)
    expect(mb.removed).toEqual([didHash('did:peer:gateway')])
  })

  test('offline --list-response dry run needs no transport or key, and cannot execute', async () => {
    const saved = JSON.stringify({ type: 'x#response', payload: { accounts: accounts() } })
    const { d, out } = depsFor({ '/list.json': saved }, undefined)
    expect(await main(['--admin-did', admin.did, '--mediator-did', MEDIATOR, '--list-response', '/list.json'], d)).toBe(0)
    expect(out.join('\n')).toContain(oldHash)
    const again = depsFor({ '/list.json': saved }, undefined)
    expect(await main(['--admin-did', admin.did, '--mediator-did', MEDIATOR, '--list-response', '/list.json', '--execute', '--audit-log', join(dir, 'a')], again.d)).toBe(1)
  })

  test('usage errors exit 2; --help exits 0', async () => {
    const { d } = depsFor({}, undefined)
    expect(await main(['--bogus'], d)).toBe(2)
    expect(await main(['--help'], d)).toBe(0)
  })
})

describe('commandTransport', () => {
  const env = (): Envelope => buildListTask(ctxFor(), '0.2')
  test('pipes the envelope to the program and reads its JSON answer', async () => {
    const script = join(dir, 'echo.ts')
    writeFileSync(script, "const e = JSON.parse(await Bun.stdin.text()); console.log(JSON.stringify({ body: { type: 'x#response', payload: { seen: e.body.type } } }))")
    const answer = (await commandTransport([process.execPath, script]).send(env())) as { body: { payload: { seen: string } } }
    expect(answer.body.payload.seen).toBe('https://trusttasks.org/spec/messaging/account/list/0.2')
  })
  test('a failing program is an error carrying its stderr', async () => {
    const script = join(dir, 'fail.ts')
    writeFileSync(script, "console.error('no session'); process.exit(3)")
    await expect(commandTransport([process.execPath, script]).send(env())).rejects.toThrow(/exited 3: no session/)
  })
})
