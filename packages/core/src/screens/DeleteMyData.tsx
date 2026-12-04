import { useAgent } from '@bifold/react-hooks'
import { useNavigation } from '@react-navigation/native'
import React, { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AccessibilityInfo, ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native'
import Config from 'react-native-config'
import { SafeAreaView } from 'react-native-safe-area-context'

import Button from '../components/buttons/Button'
import { ButtonType } from '../components/buttons/Button-api'
import { ThemedText } from '../components/texts/ThemedText'
import { useTheme } from '../contexts/theme'
import { deleteMailboxData, type MailboxErasureResult } from '../modules/trust-tasks/module/mailboxErasure'
import { erasureFinished, erasureMessageKey } from '../modules/trust-tasks/module/mailboxErasureCopy'
import { testIdWithKey } from '../utils/testable'

/**
 * "Delete my data on the relay" (privacy-compliance-plan.md 6.5): asks the wallet mailbox's mediator to purge this
 * phone's queues and remove its account, then forgets the mailbox on this phone. It does not touch anything stored on
 * this phone (that is "Wipe this phone"). Safe to run again after a failure.
 */
const DeleteMyData: React.FC = () => {
  const { t } = useTranslation()
  const { agent } = useAgent()
  const navigation = useNavigation()
  const { ColorPalette, Spacing } = useTheme()
  const [working, setWorking] = useState(false)
  const [result, setResult] = useState<MailboxErasureResult | undefined>()

  const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: ColorPalette.brand.primaryBackground },
    content: { padding: Spacing.md },
    paragraph: { marginBottom: Spacing.md },
    heading: { marginTop: Spacing.sm, marginBottom: Spacing.xs, fontWeight: 'bold' },
    buttons: { marginTop: Spacing.md, gap: Spacing.sm },
  })

  const run = useCallback(async () => {
    if (!agent) return
    setWorking(true)
    let outcome: MailboxErasureResult
    try {
      outcome = await deleteMailboxData(agent, { mediatorDid: Config.MAILBOX_MEDIATOR_DID })
    } catch (error) {
      // Not expected: deleteMailboxData reports its failures. Said as a failure so the person can try again.
      outcome = {
        status: 'failed',
        steps: { purgeReceive: { status: 'failed', reason: String((error as Error)?.message), reachable: false } },
        purged: 0,
        remaining: ['purgeReceive', 'purgeSend', 'removeAccount', 'forgetLocal'],
      }
    }
    setResult(outcome)
    setWorking(false)
    AccessibilityInfo.announceForAccessibility(String(t(erasureMessageKey(outcome))))
  }, [agent, t])

  const finished = result ? erasureFinished(result) : false

  return (
    <SafeAreaView style={styles.container} edges={['bottom', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        {working ? (
          <View accessibilityRole="progressbar" accessibilityLabel={String(t('DeleteMyData.Working'))}>
            <ActivityIndicator />
            <ThemedText testID={testIdWithKey('DeleteMyDataWorking')}>{String(t('DeleteMyData.Working'))}</ThemedText>
          </View>
        ) : result ? (
          <View accessibilityRole="alert" testID={testIdWithKey('DeleteMyDataResult')}>
            <ThemedText style={styles.paragraph}>{String(t(erasureMessageKey(result)))}</ThemedText>
            {result.status === 'deleted' ? (
              <>
                <ThemedText style={styles.paragraph}>{String(t('DeleteMyData.BodyContacts'))}</ThemedText>
                <ThemedText style={styles.heading}>{String(t('DeleteMyData.NotRemovedHeading'))}</ThemedText>
                <ThemedText style={styles.paragraph}>{String(t('DeleteMyData.NotRemoved'))}</ThemedText>
              </>
            ) : null}
          </View>
        ) : (
          <>
            <ThemedText style={styles.paragraph}>{String(t('DeleteMyData.Body'))}</ThemedText>
            <ThemedText style={styles.paragraph}>{String(t('DeleteMyData.BodyContacts'))}</ThemedText>
          </>
        )}
        {!working ? (
          <View style={styles.buttons}>
            {finished ? (
              <Button
                title={String(t('DeleteMyData.Done'))}
                accessibilityLabel={String(t('DeleteMyData.Done'))}
                buttonType={ButtonType.Primary}
                testID={testIdWithKey('DeleteMyDataDone')}
                onPress={() => navigation.goBack()}
              />
            ) : (
              <>
                <Button
                  title={String(t(result ? 'DeleteMyData.TryAgain' : 'DeleteMyData.Confirm'))}
                  accessibilityLabel={String(t(result ? 'DeleteMyData.TryAgain' : 'DeleteMyData.Confirm'))}
                  buttonType={ButtonType.Critical}
                  testID={testIdWithKey('DeleteMyDataConfirm')}
                  onPress={run}
                />
                <Button
                  title={String(t('DeleteMyData.Cancel'))}
                  accessibilityLabel={String(t('DeleteMyData.Cancel'))}
                  buttonType={ButtonType.Secondary}
                  testID={testIdWithKey('DeleteMyDataCancel')}
                  onPress={() => navigation.goBack()}
                />
              </>
            )}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  )
}

export default DeleteMyData
