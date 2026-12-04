import axios from 'axios'

import { REDACTED, redactString, redactValue } from '../redact'
import { lokiTransport } from '../transports/loki'

jest.mock('axios')
const mockAxios = axios as jest.Mocked<typeof axios>

describe('redactString', () => {
  it('removes DIDs and keeps the method', () => {
    const out = redactString('sent to did:webvh:QmScid123456789:example.com:agents#key-1 ok')
    expect(out).toBe(`sent to did:webvh:${REDACTED} ok`)
    expect(redactString('did:peer:4zQmAbCdEf and did:key:z6Mkabc')).toBe(`did:peer:${REDACTED} and did:key:${REDACTED}`)
  })

  it('removes JWTs, authorization headers and URL credentials', () => {
    const jwt = 'eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiJhYmMifQ.c2lnbmF0dXJl'
    expect(redactString(`token ${jwt}`)).not.toContain('eyJ')
    expect(redactString('Authorization: Bearer abcdef0123456789.xyz')).toBe(`Authorization: Bearer ${REDACTED}`)
    expect(redactString('https://user:hunter2@loki.example.com/push')).toBe(`https://${REDACTED}@loki.example.com/push`)
  })

  it('removes long opaque runs such as a push token or a public key, and keeps ordinary words', () => {
    const apns = 'a'.repeat(64)
    const base58 = '6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK'
    expect(redactString(`apns ${apns} key ${base58}`)).toBe(`apns ${REDACTED} key ${REDACTED}`)
    expect(redactString('Connected to mediator in 120 ms')).toBe('Connected to mediator in 120 ms')
    expect(redactString('https://example.com/trust-tasks/push/register/0.2')).toBe(
      'https://example.com/trust-tasks/push/register/0.2'
    )
  })
})

describe('redactValue', () => {
  it('withholds values by field name, at any depth', () => {
    const out = redactValue({
      userId: 123,
      handle: 'h-1234',
      push: { token: 'x', wakeHandle: 'abc', tokenKey: 42 },
      headers: { Authorization: 'Bearer zzzzzzzzzz', 'refresh_token': 'r' },
      list: [{ password: 'p', ok: 1 }],
    })
    expect(out).toEqual({
      userId: 123,
      handle: REDACTED,
      push: { token: REDACTED, wakeHandle: REDACTED, tokenKey: 42 },
      headers: { Authorization: REDACTED, refresh_token: REDACTED },
      list: [{ password: REDACTED, ok: 1 }],
    })
  })

  it('redacts patterns inside strings and Error objects, and does not mutate the input', () => {
    const input = { message: 'for did:peer:4abc', nested: { e: new Error('failed for did:key:z6Mkabc') } }
    const out = redactValue(input) as { message: string; nested: { e: { message: string } } }
    expect(out.message).toBe(`for did:peer:${REDACTED}`)
    expect(out.nested.e.message).toBe(`failed for did:key:${REDACTED}`)
    expect(input.message).toBe('for did:peer:4abc')
  })

  it('survives cycles', () => {
    const a: Record<string, unknown> = { name: 'a' }
    a.self = a
    expect(() => redactValue(a)).not.toThrow()
  })
})

describe('lokiTransport applies redaction', () => {
  it('sends no DID or handle', () => {
    mockAxios.post.mockResolvedValue({ status: 204 })
    lokiTransport({
      msg: 'm',
      rawMsg: [{ message: 'connect did:webvh:Qm123456:example.com', data: { handle: 'h-1', n: 1 } }],
      level: { severity: 1, text: 'info' },
      options: { lokiUrl: 'https://user:pass@loki.example.com/push', lokiLabels: { app: 'x' } },
    } as never)
    const payload = mockAxios.post.mock.calls[0][1] as { streams: { values: string[][] }[] }
    const body = payload.streams[0].values[0][1]
    expect(body).not.toContain('Qm123456')
    expect(body).not.toContain('h-1')
    expect(body).toContain('"n":1')
  })
})
