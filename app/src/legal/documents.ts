/** The order of the sections of each legal text; their words are `Legal.<Terms|Privacy>.<id>.Heading|Body`. */
export const TERMS_SECTIONS = [
  'What',
  'TestData',
  'Who',
  'Seen',
  'Acceptable',
  'Deletion',
  'End',
  'Warranty',
  'Liability',
  'Third',
  'Law',
] as const

export const PRIVACY_SECTIONS = [
  'Who',
  'App',
  'Relay',
  'Gateway',
  'NotCollect',
  'RemoteLogs',
  'Bases',
  'Recipients',
  'Transfers',
  'Rights',
  'Children',
  'Security',
  'Changes',
] as const

export type LegalDocumentName = 'Terms' | 'Privacy'

export const sectionsOf = (document: LegalDocumentName): readonly string[] =>
  document === 'Terms' ? TERMS_SECTIONS : PRIVACY_SECTIONS
