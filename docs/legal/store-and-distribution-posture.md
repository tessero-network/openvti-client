# Store and distribution posture

> **DRAFT FOR COUNSEL REVIEW. Not legal advice.**
> **Status / open items:** Apple and Google policy text was not fetched by the research session (M); every form answer below is `[to verify]` against the current console before submission. Distribution is assumed (A3): TestFlight and Play internal/closed tracks, US and Canada, no EU/UK marketing, not available in China, India, Korea, Australia until cleared.

## 1. Distribution route

| Channel | Use | Notes |
|---|---|---|
| Apple TestFlight | Primary iOS route | Up to 10,000 external testers, 90-day builds (R). Apple Guideline 2.2: "Demos, betas, and trial versions of your app don't belong on the App Store – use TestFlight instead." (V per research) |
| Google Play internal testing | Android | Internal-track-only apps are exempt from the Data safety form (V per research) |
| Google Play closed testing | Android, wider | Needs the Data safety form, privacy policy, UGC policy, age rating |
| Public store listing | Not planned | If later: describe as a reference app without the words "demo" or "beta" (Apple 2.2 risk); counsel to advise |

Territories: restrict storefront availability in each console `[to configure]`. About already says the builds are maintained by Tessero PBC as "a demonstration reference app" (`packages/core/src/screens/About.tsx:116-118`).

## 2. Apple privacy label (drafted)

| Question | Draft answer | Basis |
|---|---|---|
| Data used to track you | None | No advertising or cross-app tracking found `[to verify]` |
| Contact info, financial, health, location, contacts, browsing, search | Not collected | Manifest permissions have no location/contacts (`AndroidManifest.xml:7-24`); the iOS location purpose string is kept only because a bundled camera library contains location-tagging code the app never turns on; nothing requests location (plan step F) |
| Identifiers: Device ID | Collected (push token), linked to a handle, not used for tracking; only if the user enables notifications | Gateway store |
| User content: other user content | Message ciphertext, processed on our servers, not linked to identity we hold | Mailbox |
| Usage data, diagnostics | Only if remote logging is enabled by the user: error reports no longer go to the endpoint without it (step F) | Remote logs |
| Privacy manifest | `app/ios/PrivacyInfo.xcprivacy` (step F): `NSPrivacyTracking` false, no tracking domains; collected types Device ID (push token, only if notifications are on), Other User Content (relay mailbox, ciphertext) and Other Diagnostic Data (only if remote logging is on), each not linked to identity, not for tracking, purpose app functionality; required-reason APIs as before, minus the app-group reason `1C8F.1` (the app has no app group). Other reasons are inherited from dependencies and not individually verified `[to verify in an Xcode privacy report]` | Plan §2.5 |
| Reviewer notes | No account exists; 5.1.1(v) account deletion: "Delete my data on the relay" and "Wipe this phone" (both in Settings); UGC 1.2: block/remove contact; abuse contact `[abuse contact email]` | |

## 3. Google Data safety (drafted)

Data collected and shared: Device or other IDs (push token, optional); Messages (encrypted, end-to-end, not readable by us); App activity: none; Location: none; Contacts: none. Data encrypted in transit: yes. Users can request deletion: yes, in-app (relay data and, with a gateway that supports it, the push registration: switching notifications off or wiping the phone asks the gateway to delete it `[to verify at publication: deployed gateway version]`). Privacy policy URL: `[URL of privacy-notice.md rendering]`. Permissions with stated purpose: camera (QR scanning), notifications, Bluetooth (nearby exchange), biometrics (unlock). Record audio and the microphone hardware feature were removed from the manifest in step F: nothing in the app records audio (the bundled WebRTC and in-call libraries are never started). The iOS `audio` and `voip` background modes were removed for the same reason; only `remote-notification` remains.

## 4. Age ratings

Apple and Google: choose the highest available adult rating consistent with the Terms (18+) `[to verify the options]`. Consistency between the rating, the Terms and the notice matters more than the exact value.

## 5. Listing text

Must name Tessero PBC (A1), link the privacy notice and Terms, state "test data only", and not market in the EU or UK.

## 6. Commitments to store reviewers

An end date (`[end date]`) and deletion at the end of the pilot; a way to contact us; a way to report abuse.
