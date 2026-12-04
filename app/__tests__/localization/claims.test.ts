/**
 * The claims the app makes about privacy must stay true (docs/legal/data-map-and-retention.md): the relay servers see
 * technical data, so a sentence that says nothing is recorded, or that data never leaves the phone, is wrong.
 */
import { autoDisableRemoteLoggingIntervalInMinutes } from '../../src/constants'
import en from '../../src/localization/en'
import fr from '../../src/localization/fr'
import ptBr from '../../src/localization/pt-br'

type Tree = { [key: string]: string | Tree }

const strings = (tree: Tree): string[] =>
  Object.values(tree).flatMap((value) => (typeof value === 'string' ? [value] : strings(value)))

const FORBIDDEN = [
  /no analytics are recorded/i,
  /doesn't know when you use digital credentials/i,
  /applied social media lab doesn't/i,
  /your data never leaves your device/i,
  /never leaves your device/i,
  // The relay and its operator see technical data, and a relay is a middleman.
  /untraceable/i,
  /no middleman/i,
  /nowhere else/i,
  // Remote troubleshooting: what the app cannot promise about the endpoint (docs/legal/data-map-and-retention.md, section 6).
  /collected is deleted after 3 days/i,
  /solely for the purpose of customer support/i,
  /contacted the support line/i,
  // The app has no video calls (the legacy BC Wallet flows are removed).
  /video call/i,
  /Service BC/i,
  /FIPPA/i,
]

describe.each([
  ['en', en],
  ['fr', fr],
  ['pt-br', ptBr],
])('%s localization makes no false privacy claim', (_code, tree) => {
  test.each(FORBIDDEN.map((pattern) => [String(pattern), pattern] as const))('no %s', (_name, pattern) => {
    expect(strings(tree as Tree).filter((value) => pattern.test(value))).toEqual([])
  })
})

describe('the welcome text', () => {
  test('says what the relay servers can see, and points to the Privacy Notice', () => {
    const text = en.Onboarding.PrivateConfidentialParagraph
    expect(text).toContain('cannot read them')
    expect(text).toContain('messaging address, IP address and message timing')
    expect(text).toContain('Privacy Notice')
    expect(text).not.toMatch(/no analytics are recorded/i)
  })
})

describe('the camera disclosure', () => {
  test('says the images stay on the phone and that the QR content is then used to connect', () => {
    expect(en.CameraDisclosure.CameraDisclosure).toContain('processed on your phone')
    expect(en.CameraDisclosure.CameraDisclosure).toContain('used to connect you with the other party')
  })
})

describe('no BC Wallet privacy-notice labels remain on the Settings entries', () => {
  test('the Settings menu names the Terms of Use and the Privacy Notice', () => {
    expect(en.Settings.TermsOfUse).toBe('Terms of Use')
    expect(en.Settings.PrivacyStatement).toBe('Privacy Notice')
  })
})

describe('remote troubleshooting says only what the code does', () => {
  test('turns itself off after an hour (constants.ts) and promises nothing about retention or purpose', () => {
    expect(autoDisableRemoteLoggingIntervalInMinutes).toBe(60)
    const text = en.RemoteLogging.CollectionNoticePart2
    expect(text).toContain('turns itself off after 1 hour')
    expect(text).toContain('cannot delete them')
    expect(text).not.toMatch(/deleted after|solely/i)
  })
})
