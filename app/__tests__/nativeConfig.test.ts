/**
 * The native declarations match what the app does (docs/legal/store-and-distribution-posture.md, plan 7.6).
 * These are read from the files; whether a build honours them needs a device build.
 */
import fs from 'fs'
import path from 'path'

/** A minimal reader for the XML property lists in this repository: dict, array, string, true, false, integer. */
function parsePlist(xml: string): Record<string, unknown> {
  const tokens = xml.replace(/<!--[\s\S]*?-->|<\?xml[^>]*\?>|<!DOCTYPE[^>]*>/g, '').match(/<[^>]+>|[^<]+/g) ?? []
  let i = tokens.findIndex((token) => token.startsWith('<plist')) + 1
  const text = (value: string) =>
    value
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&')
  const next = (): unknown => {
    while (!tokens[i].startsWith('<')) i++
    const tag = tokens[i++]
    if (tag === '<true/>') return true
    if (tag === '<false/>') return false
    if (tag === '<dict/>') return {}
    if (tag === '<array/>') return []
    if (tag === '<dict>') {
      const out: Record<string, unknown> = {}
      while (tokens[i] !== '</dict>') {
        if (tokens[i] === '<key>') {
          const key = text(tokens[i + 1])
          i += 3
          out[key] = next()
        } else i++
      }
      i++
      return out
    }
    if (tag === '<array>') {
      const out: unknown[] = []
      while (tokens[i] !== '</array>') {
        if (tokens[i].startsWith('<') && !tokens[i].startsWith('</')) out.push(next())
        else i++
      }
      i++
      return out
    }
    const body = tokens[i] && !tokens[i].startsWith('<') ? tokens[i++] : ''
    i++ // the closing tag
    return tag === '<integer>' ? Number(body) : text(body)
  }
  return next() as Record<string, unknown>
}

const APP = path.join(__dirname, '..')
const read = (rel: string) => fs.readFileSync(path.join(APP, rel), 'utf8')
const info = parsePlist(read('ios/AriesBifold/Info.plist')) as Record<string, unknown>
const privacy = parsePlist(read('ios/PrivacyInfo.xcprivacy')) as Record<string, unknown>
const manifest = read('android/app/src/main/AndroidManifest.xml')

describe('Info.plist purpose strings say what the app does', () => {
  it('names QR scanning for the camera and no video calls', () => {
    expect(info.NSCameraUsageDescription).toMatch(/QR/)
    expect(JSON.stringify(info)).not.toMatch(/video call/i)
  })

  it('says the microphone and location are not used, and keeps no audio background mode', () => {
    expect(info.NSMicrophoneUsageDescription).toMatch(/does not record audio/i)
    expect(info.NSLocationWhenInUseUsageDescription).toMatch(/does not use your location/i)
    expect(info.UIBackgroundModes).toEqual(['remote-notification'])
  })

  it("keeps Firebase Messaging's own start-up off until the person turns notifications on", () => {
    expect(info.FirebaseMessagingAutoInitEnabled).toBe(false)
    expect(info.FIREBASE_ANALYTICS_COLLECTION_DEACTIVATED).toBe(true)
  })
})

describe('Android manifest', () => {
  it('declares no microphone permission or feature, and no location permission', () => {
    expect(manifest).not.toMatch(/RECORD_AUDIO/)
    expect(manifest).not.toMatch(/hardware\.microphone/)
    expect(manifest).not.toMatch(/ACCESS_(FINE|COARSE)_LOCATION/)
  })
})

describe('PrivacyInfo.xcprivacy', () => {
  const collected = privacy.NSPrivacyCollectedDataTypes as Array<Record<string, unknown>>

  it('declares no tracking', () => {
    expect(privacy.NSPrivacyTracking).toBe(false)
    expect(privacy.NSPrivacyTrackingDomains).toEqual([])
  })

  it('declares what the privacy notice says is collected, none linked to identity or used for tracking', () => {
    expect(collected.map((c) => c.NSPrivacyCollectedDataType).sort()).toEqual([
      'NSPrivacyCollectedDataTypeDeviceID',
      'NSPrivacyCollectedDataTypeOtherDiagnosticData',
      'NSPrivacyCollectedDataTypeOtherUserContent',
    ])
    for (const c of collected) {
      expect(c.NSPrivacyCollectedDataTypeLinked).toBe(false)
      expect(c.NSPrivacyCollectedDataTypeTracking).toBe(false)
      expect(c.NSPrivacyCollectedDataTypePurposes).toEqual(['NSPrivacyCollectedDataTypePurposeAppFunctionality'])
    }
  })

  it('claims no app-group reason: the app has no app group', () => {
    expect(JSON.stringify(privacy)).not.toContain('1C8F.1')
    expect(read('ios/AriesBifold/AriesBifold.entitlements')).not.toMatch(/application-groups/)
  })
})
