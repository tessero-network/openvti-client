// The mockups for privacy-compliance-plan.md, drawn with scripts/plans/mockup-kit. Every visible string is copied from
// the plan's section 6 copy (6.1, 6.2) and from docs/legal/{demo-notice,terms-of-use,privacy-notice}.md, which the app
// shows verbatim. Regenerate after any change here, to section 6's copy, or to the theme tokens:
//   node --experimental-strip-types docs/plans/privacy-compliance-plan/mockups/mockups.ts
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { CONTENT_W, HEADER_BOTTOM, TAB_TOP, type Mockup, writeMockups } from '../../../../scripts/plans/mockup-kit/kit.ts'

const PLAN = 'privacy-compliance-plan'
const TOP = HEADER_BOTTOM + 24
const BOTTOM = TAB_TOP - 64
const NO_TAB_BAR = 'onboarding runs above the tabs, so there is no tab bar (§6.1, §6.2).'

export const MOCKUPS: Mockup[] = [
  {
    file: '01-before-you-start.svg',
    title: `Before you start: the first-run notice (${PLAN} §6.1)`,
    draw: (s) => {
      s.header('Before you start')
      let y = s.body('OpenVTI Client is a demonstration app maintained by Tessero PBC. Use it for testing only, and do not put real personal, financial or sensitive information in it.', TOP)
      y = s.body("Your messages are end-to-end encrypted, so the relay servers cannot read them. They can still see technical data needed to deliver them: your messaging address, your IP address, when messages are sent and how large they are, and, if you turn on notifications, your device's push token.", y)
      y = s.body('Messages that have not been delivered are deleted after 7 days.', y)
      y = s.body('You must be 18 or older to use this app.', y)
      y = s.body('Terms of Use', y + 4, '#2B6CB0')
      s.body('Privacy Notice', y, '#2B6CB0')
      s.primaryButton('I understand and agree', BOTTOM + 24)
    },
    omits: { tabBar: NO_TAB_BAR },
    notes: ['The body is one scrollable block; the button is the only way on, there is no skip. Shown again when the terms version changes.', 'The two links open the Terms and the Privacy Notice in place and come back here. Link colour is a mockup choice.', 'Text is as in docs/legal/demo-notice.md. The deletion sentence arrives with step C.'],
  },
  {
    file: '02-terms-of-use.svg',
    title: `Terms of Use (${PLAN} §6.2)`,
    draw: (s) => {
      s.header('Terms of Use')
      let y = s.heading('Terms of Use (demonstration app)', TOP) + 4
      y = s.body('1. What this is', y)
      y = s.body('OpenVTI Client is a demonstration reference app for decentralised identity and verifiable credentials, provided for testing and evaluation. It is not a production service.', y)
      y = s.body('2. Test data only', y + 4)
      y = s.body('Use the app with test data. Do not store or send information you could not afford to lose or that is sensitive.', y)
      y = s.body('3. Who may use it', y + 4)
      y = s.body('You must be 18 or older.', y)
      s.placeholder(y + 8, [CONTENT_W * 0.8, CONTENT_W * 0.6])
    },
    omits: { tabBar: NO_TAB_BAR, primary: 'a read-only text screen with no action; back returns to the caller (§6.2).' },
    notes: ['A scrollable text screen of docs/legal/terms-of-use.md, sections 1 to 11; the first three are drawn, shortened with the text cut at a sentence end. Reached from the notice, About and Settings.'],
  },
  {
    file: '03-privacy-notice.svg',
    title: `Privacy Notice (${PLAN} §6.2)`,
    draw: (s) => {
      s.header('Privacy Notice')
      let y = s.heading('Privacy Notice (OpenVTI Client demonstration app)', TOP) + 4
      y = s.body('1. Who is responsible', y)
      y = s.body('Tessero PBC is the controller of the data described in sections 3 and 4.', y)
      y = s.body('3. What the relay sees', y + 4)
      y = s.body('Messages are end-to-end encrypted. The relay cannot read them. It can see:', y)
      y = s.layerRow('Your messaging address', y + 2)
      y = s.layerRow('The encrypted message, its recipient, timestamps and size', y)
      y = s.layerRow('Your IP address', y)
      s.placeholder(y + 8, [CONTENT_W * 0.8, CONTENT_W * 0.6])
    },
    omits: { tabBar: NO_TAB_BAR, primary: 'a read-only text screen with no action; back returns to the caller (§6.2).' },
    notes: ['A scrollable text screen of docs/legal/privacy-notice.md, sections 1 to 13; sections 1 and 3 are drawn, shortened. The relay data list is drawn as rows; the app shows it as bulleted paragraphs. The `[to verify]` markers stay until counsel signs off.'],
  },
  {
    file: '04-delete-my-data.svg',
    title: `Delete my data on the relay: confirmation (${PLAN} §6.5)`,
    draw: (s) => {
      s.header('Delete my data on the relay')
      s.body("This removes your mailbox and any messages waiting for you or sent by you from the relay. It does not delete messages already on other people's phones, and it does not delete anything on this phone.", TOP)
      const y = s.primaryButton('Delete my data', BOTTOM - 56)
      s.secondaryButton('Cancel', y + 12)
    },
    omits: { tabBar: 'Settings actions open above the tabs (§6.5).' },
    notes: ['Ships with step C; drawn here so the P0 screens are reviewed together. The destructive button tier and the alert role are in the plan (§6.5); the kit has no destructive tier, so the primary tier stands in.', 'Result lines (not drawn): "Your data on the relay was deleted." and the two failure lines in §6.5.'],
  },
]

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const f of writeMockups(path.dirname(fileURLToPath(import.meta.url)), MOCKUPS)) console.log(f)
}
