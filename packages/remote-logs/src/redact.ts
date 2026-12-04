/**
 * Redaction for anything that leaves the phone for the remote-logging endpoint.
 *
 * Applied on the Loki path only (see `transports/loki.ts`), so a person who
 * turns remote troubleshooting on does not also send their identifiers, tokens
 * or push handles. It is a safety net, not a licence to log secrets: the
 * patterns catch shapes (a DID, a JWT, a long opaque run), and the key list
 * catches values whose field names say what they are.
 */

export const REDACTED = '[redacted]'

// did:<method>:<method-specific id and optional path/query/fragment>. The class
// is the DID syntax's own characters; it stops at a quote, a backslash or a space.
const DID = /\bdid:([a-z0-9]+):[A-Za-z0-9._%:;~+=,@#?&/-]+/g
const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}(?:\.[A-Za-z0-9_-]*)?/g
const AUTH_HEADER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi
const URL_CREDENTIALS = /([A-Za-z][A-Za-z0-9+.-]*:\/\/)[^/\s:@"'\\]+:[^/\s@"'\\]+@/g
// A run of base58, base64url or hex with no separator: keys, hashes, push
// tokens, encoded DID documents. Linear (no nested quantifiers).
const OPAQUE_RUN = /[A-Za-z0-9_-]{40,}/g

// Field names (lower-cased, `_` and `-` removed) whose value is withheld whatever it looks like.
const SENSITIVE_KEY_SUFFIX = /(token|secret|password|passphrase|handle|mnemonic|privatekey|apikey|authorization|cookie)$/
const SENSITIVE_KEY_EXACT = new Set(['pin', 'jwt', 'seed', 'did', 'mydid', 'theirdid', 'recipientkeys', 'verkey'])

const MAX_DEPTH = 8

/** Redact identifiers and secrets from a string. */
export const redactString = (text: string): string =>
  text
    .replace(DID, (_m, method: string) => `did:${method}:${REDACTED}`)
    .replace(JWT, REDACTED)
    .replace(AUTH_HEADER, (_m, scheme: string) => `${scheme} ${REDACTED}`)
    .replace(URL_CREDENTIALS, `$1${REDACTED}@`)
    .replace(OPAQUE_RUN, REDACTED)

const isSensitiveKey = (key: string): boolean => {
  const k = key.toLowerCase().replace(/[_-]/g, '')
  return SENSITIVE_KEY_EXACT.has(k) || SENSITIVE_KEY_SUFFIX.test(k)
}

/**
 * Redact a value of any shape: strings by pattern, object fields by name.
 * Does not mutate its input; cycles and very deep values are cut short.
 */
export const redactValue = (value: unknown, depth = 0, seen: WeakSet<object> = new WeakSet()): unknown => {
  if (typeof value === 'string') return redactString(value)
  if (value === null || typeof value !== 'object') return value
  if (depth >= MAX_DEPTH || seen.has(value)) return REDACTED
  seen.add(value)

  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1, seen))

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
      ...(value.stack ? { stack: redactString(value.stack) } : {}),
    }
  }

  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] = isSensitiveKey(key) && item !== undefined && item !== null ? REDACTED : redactValue(item, depth + 1, seen)
  }
  return out
}
