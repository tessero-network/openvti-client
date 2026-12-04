/**
 * The first-run notice, Terms of Use and Privacy Notice (plan docs/plans/privacy-compliance-plan.md, 6.1 and 6.2).
 *
 * Source text: docs/legal/{demo-notice,terms-of-use,privacy-notice}.md. These are drafts for counsel; the draft banner
 * and the `[to verify]` markers stay in the text until counsel signs off. Values counsel must supply are
 * `{{interpolation}}` tokens filled from src/legal/constants.ts, the one place that holds them.
 * Steps C and D have shipped; the sentences that depend on the deployed gateway keep their `[to verify at publication]` markers.
 * The notice strings equal docs/legal/demo-notice.md verbatim; a test holds them to it.
 */
// prettier-ignore
const legal = {
  "DraftBanner": "Draft for counsel review. Not legal advice.",
  "Notice": {
    "Title": "Before you start",
    "Paragraph1": "OpenVTI Client is a demonstration app maintained by Tessero PBC. Use it for testing only, and do not put real personal, financial or sensitive information in it.",
    "Paragraph2": "Your messages are end-to-end encrypted, so the relay servers cannot read them. They can still see technical data needed to deliver them: your messaging address, your IP address, when messages are sent and how large they are, and, if you turn on notifications, your device's push token.",
    "Paragraph3": "Messages that have not been delivered are deleted after 7 days.",
    "Paragraph4": "You must be 18 or older to use this app.",
    "Paragraph5": "You can erase your data on the relay at any time in Settings.",
    "TermsLink": "Terms of Use",
    "PrivacyLink": "Privacy Notice",
    "Agree": "I understand and agree",
    "AgreeHint": "Acknowledges this notice and continues to the app.",
  },
  "Document": {
    "Back": "Back to the notice",
    "Version": "Version {{version}}",
  },
  "Terms": {
    "Title": "Terms of Use",
    "Header": "Terms of Use (demonstration app)",
    "Meta": "Operator: Tessero PBC {{operatorDetails}}. Contact: {{privacyContact}}.",
    "What": {
      "Heading": "1. What this is",
      "Body": "OpenVTI Client is a demonstration reference app for decentralised identity and verifiable credentials, provided for testing and evaluation. It is not a production service. There is no promise of availability, continuity or fitness for any purpose.",
    },
    "TestData": {
      "Heading": "2. Test data only",
      "Body": "Use the app with test data. Do not store or send information you could not afford to lose or that is sensitive (government identifiers, health, financial or children's data). Messages may be lost, delayed or deleted at any time.",
    },
    "Who": {
      "Heading": "3. Who may use it",
      "Body": "You must be {{minimumAge}} or older. If you are younger, do not use the app. If we learn that someone under {{minimumAge}} uses it we may remove the data we hold for them.",
    },
    "Seen": {
      "Heading": "4. What we can see",
      "Body": "Messages are end-to-end encrypted between the people in a conversation. The relay servers carry them and cannot read them, but can see technical data such as your messaging address, IP address, message timing and size and, if you enable notifications, a push token. The Privacy Notice sets this out with retention periods.",
    },
    "Acceptable": {
      "Heading": "5. Acceptable use and reporting",
      "Body": "Do not use the app to break the law, harass or abuse anyone, share content that exploits children, spread malware, or interfere with the service. Because messages are end-to-end encrypted we cannot see content and cannot moderate it; you can block or remove a contact in the app. Report abuse to {{abuseContact}}. We may stop serving an address that abuses the relay itself.",
    },
    "Deletion": {
      "Heading": "6. Deletion",
      "Body": "You can delete a contact, clear a chat or wipe the app on your phone. You can also ask the relay to delete your data in Settings (\"Delete my data on the relay\"). This does not remove copies already on other people's phones or messages already delivered to other people's queues.",
    },
    "End": {
      "Heading": "7. End of the pilot, and changes",
      "Body": "The pilot is planned to end on {{endDate}}. On that date, or earlier if we stop the service, we will delete the data held on the relay and the push gateway and record that we did [to verify: where it is announced]. We may change these Terms. Material changes are shown in the app and need a new acknowledgement.",
    },
    "Warranty": {
      "Heading": "8. No warranty",
      "Body": "The app and relay are provided \"as is\" and \"as available\", without warranties of any kind, to the extent the law allows.",
    },
    "Liability": {
      "Heading": "9. Limitation of liability",
      "Body": "To the extent the law allows, Tessero PBC is not liable for indirect or consequential loss, or loss of data or profit, arising from use of the demonstration app. Nothing here limits liability that cannot be limited by law, for example for death or personal injury caused by negligence, or for fraud. Where the app is free, our total liability for a claim is limited to {{liabilityCap}}.",
    },
    "Third": {
      "Heading": "10. Third-party components",
      "Body": "The app talks to services we do not run, including the personal agent (VTA) you choose, Apple and Google notification services, and any room host you join. Their terms and privacy practices are theirs.",
    },
    "Law": {
      "Heading": "11. Governing law",
      "Body": "[For counsel. Not drafted.]",
    },
  },
  "Privacy": {
    "Title": "Privacy Notice",
    "Header": "Privacy Notice (OpenVTI Client demonstration app)",
    "Meta": "Last updated: {{lastUpdated}}. Applies to the OpenVTI Client app and the relay servers Tessero PBC operates for it.",
    "Who": {
      "Heading": "1. Who is responsible",
      "Body": "Tessero PBC {{operatorDetails}} is the controller of the data described in sections 3 and 4. Contact: {{privacyContact}}. EU/UK representative: none appointed, because the app is not offered or marketed in the EU or UK [Assumption A3; to verify with counsel]. Data protection officer: none appointed [counsel Q6].",
    },
    "App": {
      "Heading": "2. What this app is",
      "Body": "A demonstration reference app (see the Terms of Use). Your chats, contacts and credentials are stored on your phone, not with us. We operate two services that your phone may talk to: a message relay (a mailbox that holds encrypted messages until your phone collects them) and, if you turn on notifications, a push gateway (which asks Apple or Google to wake your phone). We do not operate your personal agent (VTA), which you choose, or room hosts, unless we say so.",
    },
    "Relay": {
      "Heading": "3. What the relay sees",
      "Body": "Messages are end-to-end encrypted. The relay cannot read them. It can see:\n\n• Your messaging address (a DID, a pseudonymous identifier) and a session record. Why: to sign you in and deliver mail. How long: the account until you delete it or it is removed as dormant [dormant period: set in step E]; session records expire after 24 hours (refresh token).\n\n• The encrypted message, its recipient's address, timestamps and size. Why: to deliver it. How long: up to {{undeliveredDays}} days if not delivered; removed when your phone acknowledges receipt [to verify against production].\n\n• Your IP address. Why: inherent to a network connection. How long: not written to our logs at the default level [to verify]; the proxy keeps no access log; held in memory by the rate limiter.\n\n• Operational logs (structured, warn level or above after step E). Why: security and fault finding. How long: {{logRetention}}.",
    },
    "Gateway": {
      "Heading": "4. What the push gateway sees (only if you turn on notifications)",
      "Body": "Your push token from Apple or Google, a random handle we create for it, which agent may trigger a wake, and when it was registered. The token is stored unencrypted on the gateway's disk, which has restricted file permissions [disk encryption: to verify]. Notifications carry no message content. Retention: {{tokenRetention}}. When you switch notifications off or wipe the app, the app asks the gateway to delete every token and handle it holds for you; when you remove an agent from the app, it asks for the one kept for that agent. This works only where the gateway runs a version that supports it [to verify at publication: deployed gateway version], and only if your phone can reach the gateway at that moment. Otherwise, or if you just uninstall the app, the registration stays until the gateway drops it for inactivity, where the gateway sets that period [to verify at publication: idle period]. Apple and Google learn that a notification for this app was sent to your device at a certain time.",
    },
    "NotCollect": {
      "Heading": "5. What we do not collect",
      "Body": "No name, phone number or email address is needed to use the app. The app does not include an analytics service [to verify at publication; plan 7.2], and does not use your location or record audio. We do not sell data and do not use it for advertising.",
    },
    "RemoteLogs": {
      "Heading": "6. Optional remote logging",
      "Body": "If you switch it on (Settings, Developer), detailed logs go to {{loggingEndpoint}} and the app switches it off again after 1 hour. Before sending, the app removes the addresses (DIDs), keys and tokens it recognises, but other details, such as timings and your IP address as seen by the endpoint, remain. Error reports are sent to the same endpoint only while remote logging is on. How long the endpoint keeps the logs, who runs it and what else it is used for: [confirm with the log endpoint operator]; until then we make no promise about deletion.",
    },
    "Bases": {
      "Heading": "7. Why we may use it (legal bases) [for counsel]",
      "Body": "• Relaying your messages and keeping your mailbox: performance of the service you asked for (Art. 6(1)(b) GDPR).\n\n• Security logs and abuse prevention: legitimate interests (Art. 6(1)(f)).\n\n• Push token: storing it is strictly necessary to deliver the notification you enabled (ePrivacy Art. 5(3) exemption), with the operating-system permission as your choice.\n\n• The tap that acknowledges the first-run notice is not consent in the GDPR sense; it records that you were told.",
    },
    "Recipients": {
      "Heading": "8. Who receives data",
      "Body": "Apple (APNs) and Google (FCM) for push; our hosting provider {{hostingProvider}} as a processor; the people you message. If you turn on hardware attestation, each relationship credential you issue also carries a block of evidence that the people you exchange credentials with (and a witness, in a witnessed exchange) keep: your phone's platform (iOS or Android); whether you approved with a biometric (and which) or the device passcode; the public key of a signing key held in your phone's secure hardware; and the certificate chain Apple or Google issued for that key, which on Android can include app, operating-system and security-patch details. The same key is used for every relationship, so people you exchange credentials with can tell they dealt with the same phone. The key is deleted when you wipe the app; we cannot recall evidence others already hold. We disclose to authorities only under our law-enforcement requests policy, and can produce very little.",
    },
    "Transfers": {
      "Heading": "9. Transfers",
      "Body": "The relay and gateway are hosted in {{hostingRegion}}. Apple and Google process push data in their own locations. Where data leaves the UK or EU we rely on {{transferMechanism}}.",
    },
    "Rights": {
      "Heading": "10. Your rights, and how to use them",
      "Body": "Access, correction, erasure, restriction, objection and portability apply where we can identify you. We hold no name or email, so we can identify you only by what the app can prove: control of your messaging address. In Settings, \"Delete my data on the relay\" removes your mailbox and the messages waiting for you or sent by you from the relay. Switching off notifications, wiping the app or removing an agent asks the push gateway to remove the matching push registration, where the deployed gateway supports it [to verify at publication: deployed gateway version].\n\nTo ask what we hold about an address, write to {{privacyContact}}, quoting the address; we can act on it only if you can prove control of that address [mechanism to be designed; plan Q4].\n\nDeleting a contact or wiping the app does not remove copies already delivered to other people's phones or queues. Your address can sign up again unless we block it. You can complain to your data protection authority; in the UK, the ICO.",
    },
    "Children": {
      "Heading": "11. Children",
      "Body": "The app is for people {{minimumAge}} and over. We do not knowingly keep data from younger children and delete it when we learn of it.",
    },
    "Security": {
      "Heading": "12. Security",
      "Body": "Messages are encrypted end to end; connections use TLS; access to servers is limited to named operators. If a breach affects you we will tell you in the app and on {{statusPage}}.",
    },
    "Changes": {
      "Heading": "13. Changes",
      "Body": "Material changes are shown in the app. The pilot ends on {{endDate}}, when relay and gateway data are deleted.",
    },
  },
}

export default legal
