/**
 * The values counsel still has to supply, and the figures the legal texts quote, in ONE place.
 *
 * Every `[…]` token below is shown to people verbatim until counsel replaces it
 * (docs/legal/counsel-review-checklist.md; plan docs/plans/privacy-compliance-plan.md, 5.2 A1, A2, A8, A10).
 * The texts take them as interpolation values (`{{privacyContact}}` and so on), so nothing else in the app
 * repeats them. `unresolvedLegalPlaceholders()` lists what is left.
 */

/** The terms version a person acknowledges. Bump it when the Terms, Privacy Notice or first-run notice change materially. */
export const TERMS_VERSION = '3'

/** Plan 5.2 A2: minimum age. Fallback 16: change this and the first-run notice text together. */
export const MINIMUM_AGE = 18

/** Plan 5.2 A8: the mailbox's message_expiry_seconds (604800). */
export const UNDELIVERED_MESSAGE_DAYS = 7

export const LEGAL_PLACEHOLDERS = {
  operatorDetails: '[to verify: registered name and address]',
  privacyContact: '[privacy contact email]',
  abuseContact: '[abuse contact email]',
  endDate: '[end date]',
  lastUpdated: '[date of publication]',
  tokenRetention: '[token retention TBD; proposal 30 days idle]',
  logRetention: '[log retention TBD]',
  loggingEndpoint: '[logging endpoint TBD]',
  hostingProvider: '[name to verify]',
  hostingRegion: '[region to verify]',
  transferMechanism:
    '[Data Privacy Framework certification and/or standard contractual clauses; to be confirmed, counsel Q7]',
  statusPage: '[status page]',
  liabilityCap: '[amount for counsel; proposed default: a nominal sum]',
} as const

export type LegalPlaceholderKey = keyof typeof LEGAL_PLACEHOLDERS

const TOKEN = /\[[^\]]+\]/

/** Placeholders that still read `[…]`. Empty once counsel has filled them all. */
export const unresolvedLegalPlaceholders = (values: Record<string, string> = LEGAL_PLACEHOLDERS): string[] =>
  Object.entries(values)
    .filter(([, value]) => TOKEN.test(value))
    .map(([key]) => key)

/** Interpolation values for every `Legal.*` string. */
export const legalValues = (): Record<string, unknown> => ({
  ...LEGAL_PLACEHOLDERS,
  version: TERMS_VERSION,
  minimumAge: MINIMUM_AGE,
  undeliveredDays: UNDELIVERED_MESSAGE_DAYS,
  interpolation: { escapeValue: false },
})
