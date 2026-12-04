import { useAgent } from '@bifold/react-hooks'
import { useNavigation } from '@react-navigation/native'
import React, { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AccessibilityInfo, ActivityIndicator, BackHandler, Platform, ScrollView, StyleSheet, View } from 'react-native'
import Config from 'react-native-config'
import { SafeAreaView } from 'react-native-safe-area-context'

import Button from '../components/buttons/Button'
import { ButtonType } from '../components/buttons/Button-api'
import { ThemedText } from '../components/texts/ThemedText'
import { TOKENS, useServices } from '../container-api'
import { useStore } from '../contexts/store'
import { useTheme } from '../contexts/theme'
import { deleteMailboxData, type MailboxErasureResult } from '../modules/trust-tasks/module/mailboxErasure'
import { erasureFinished } from '../modules/trust-tasks/module/mailboxErasureCopy'
import { wipeThisPhone, type WipeResult } from '../utils/wipePhone'
import { testIdWithKey } from '../utils/testable'

type Phase =
  | { name: 'confirm' }
  | { name: 'working' }
  /** The relay was not erased; the person chooses between trying again and wiping anyway. */
  | { name: 'relayProblem'; relay: MailboxErasureResult }
  | { name: 'wiped'; relay?: MailboxErasureResult }
  | { name: 'wipeFailed'; wipe: WipeResult }

/**
 * "Wipe this phone" (privacy-compliance-plan.md 6.5, 7.3): the wallet-wide reset. In order: ask the relay to erase this
 * phone's mailbox (best effort; when it cannot be reached the person may try again or continue locally), clear the
 * wake channel when push is on and have the push gateway forget the handles and token, then erase every local trace (wipePhone.ts) and ask for a restart, since the app
 * returns to first run on its next start.
 */
const WipePhone: React.FC = () => {
  const { t } = useTranslation()
  const { agent } = useAgent()
  const navigation = useNavigation()
  const [store] = useStore()
  const [{ enablePushNotifications }] = useServices([TOKENS.CONFIG])
  const { ColorPalette, Spacing } = useTheme()
  const [phase, setPhase] = useState<Phase>({ name: 'confirm' })

  const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: ColorPalette.brand.primaryBackground },
    content: { padding: Spacing.md },
    paragraph: { marginBottom: Spacing.md },
    buttons: { marginTop: Spacing.md, gap: Spacing.sm },
  })

  const announce = (key: string) => AccessibilityInfo.announceForAccessibility(String(t(key)))

  const wipe = useCallback(
    async (relay?: MailboxErasureResult) => {
      if (!agent) return
      setPhase({ name: 'working' })
      // The wake channel goes before the wallet does: clearing it uses the agent link the wallet holds.
      if (store.preferences.usePushNotifications && enablePushNotifications) {
        try {
          await enablePushNotifications.toggle(false, agent)
        } catch {
          // Push is optional; the wipe goes on, and the gateway's own idle expiry removes an unused handle.
        }
      }
      // Then the push gateway forgets the handles and token, also when the setting is already off or the agent held
      // the change (a handle may be left from an earlier try). It reads them from the settings the wipe erases next,
      // so it must finish first. Best effort: a gateway that cannot be reached does not stop the wipe.
      if (enablePushNotifications?.unregister) {
        try {
          await enablePushNotifications.unregister()
        } catch {
          // As above.
        }
      }
      const outcome = await wipeThisPhone(agent)
      if (outcome.done) {
        setPhase({ name: 'wiped', relay })
        announce('WipePhone.Wiped')
      } else {
        setPhase({ name: 'wipeFailed', wipe: outcome })
        announce('WipePhone.WipeFailed')
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [agent, store.preferences.usePushNotifications, enablePushNotifications]
  )

  const start = useCallback(async () => {
    if (!agent) return
    setPhase({ name: 'working' })
    let relay: MailboxErasureResult
    try {
      relay = await deleteMailboxData(agent, { mediatorDid: Config.MAILBOX_MEDIATOR_DID })
    } catch (error) {
      relay = {
        status: 'failed',
        steps: { purgeReceive: { status: 'failed', reason: String((error as Error)?.message), reachable: false } },
        purged: 0,
        remaining: ['purgeReceive', 'purgeSend', 'removeAccount', 'forgetLocal'],
      }
    }
    if (!erasureFinished(relay)) {
      setPhase({ name: 'relayProblem', relay })
      announce('WipePhone.RelayProblem')
      return
    }
    await wipe(relay)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent, wipe])

  const close = () => {
    if (Platform.OS === 'android') BackHandler.exitApp()
  }

  return (
    <SafeAreaView style={styles.container} edges={['bottom', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        {phase.name === 'confirm' ? (
          <>
            <ThemedText style={styles.paragraph}>{String(t('WipePhone.Body'))}</ThemedText>
            <ThemedText style={styles.paragraph}>{String(t('WipePhone.BodyRelay'))}</ThemedText>
            <View style={styles.buttons}>
              <Button
                title={String(t('WipePhone.Confirm'))}
                accessibilityLabel={String(t('WipePhone.Confirm'))}
                buttonType={ButtonType.Critical}
                testID={testIdWithKey('WipePhoneConfirm')}
                onPress={start}
              />
              <Button
                title={String(t('WipePhone.Cancel'))}
                accessibilityLabel={String(t('WipePhone.Cancel'))}
                buttonType={ButtonType.Secondary}
                testID={testIdWithKey('WipePhoneCancel')}
                onPress={() => navigation.goBack()}
              />
            </View>
          </>
        ) : null}
        {phase.name === 'working' ? (
          <View accessibilityRole="progressbar" accessibilityLabel={String(t('WipePhone.Working'))}>
            <ActivityIndicator />
            <ThemedText testID={testIdWithKey('WipePhoneWorking')}>{String(t('WipePhone.Working'))}</ThemedText>
          </View>
        ) : null}
        {phase.name === 'relayProblem' ? (
          <View accessibilityRole="alert" testID={testIdWithKey('WipePhoneRelayProblem')}>
            <ThemedText style={styles.paragraph}>{String(t('WipePhone.RelayProblem'))}</ThemedText>
            <ThemedText style={styles.paragraph}>{String(t('WipePhone.RelayProblemHint'))}</ThemedText>
            <View style={styles.buttons}>
              <Button
                title={String(t('WipePhone.TryAgain'))}
                accessibilityLabel={String(t('WipePhone.TryAgain'))}
                buttonType={ButtonType.Primary}
                testID={testIdWithKey('WipePhoneTryAgain')}
                onPress={start}
              />
              <Button
                title={String(t('WipePhone.WipeAnyway'))}
                accessibilityLabel={String(t('WipePhone.WipeAnyway'))}
                buttonType={ButtonType.Critical}
                testID={testIdWithKey('WipePhoneAnyway')}
                onPress={() => wipe(phase.relay)}
              />
              <Button
                title={String(t('WipePhone.Cancel'))}
                accessibilityLabel={String(t('WipePhone.Cancel'))}
                buttonType={ButtonType.Secondary}
                testID={testIdWithKey('WipePhoneCancel')}
                onPress={() => navigation.goBack()}
              />
            </View>
          </View>
        ) : null}
        {phase.name === 'wiped' ? (
          <View accessibilityRole="alert" testID={testIdWithKey('WipePhoneWiped')}>
            <ThemedText style={styles.paragraph}>{String(t('WipePhone.Wiped'))}</ThemedText>
            {phase.relay && phase.relay.status !== 'nothing' ? (
              <ThemedText style={styles.paragraph}>
                {String(t(phase.relay.status === 'deleted' ? 'WipePhone.WipedRelay' : 'WipePhone.WipedNoRelay'))}
              </ThemedText>
            ) : null}
            {Platform.OS === 'android' ? (
              <View style={styles.buttons}>
                <Button
                  title={String(t('WipePhone.Close'))}
                  accessibilityLabel={String(t('WipePhone.Close'))}
                  buttonType={ButtonType.Primary}
                  testID={testIdWithKey('WipePhoneClose')}
                  onPress={close}
                />
              </View>
            ) : null}
          </View>
        ) : null}
        {phase.name === 'wipeFailed' ? (
          <View accessibilityRole="alert" testID={testIdWithKey('WipePhoneFailed')}>
            <ThemedText style={styles.paragraph}>{String(t('WipePhone.WipeFailed'))}</ThemedText>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  )
}

export default WipePhone
