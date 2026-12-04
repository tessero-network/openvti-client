import { Button, ButtonType, DispatchAction, testIdWithKey, useTheme, useStore } from '@bifold/core'
import React, { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { TERMS_VERSION } from '../legal/constants'
import { LegalDocumentName } from '../legal/documents'
import LegalDocument from './LegalDocument'

export const TermsVersion = TERMS_VERSION

/**
 * "Before you start": the first-run demo notice. Onboarding does not go on until the person taps "I understand and
 * agree" for the current `TermsVersion` (src/onboarding.ts); a new version shows it again. The Terms of Use and the
 * Privacy Notice open in place (the onboarding stack holds the route while a task is open), then return here.
 */
const Terms: React.FC = () => {
  const [store, dispatch] = useStore()
  const { t } = useTranslation()
  const { TextTheme, ColorPalette } = useTheme()
  const [reading, setReading] = useState<LegalDocumentName | undefined>()
  const style = StyleSheet.create({
    safeAreaView: {
      flex: 1,
      backgroundColor: ColorPalette.brand.primaryBackground,
    },
    scrollViewContentContainer: {
      padding: 20,
      flexGrow: 1,
    },
    footer: {
      paddingHorizontal: 20,
      paddingVertical: 10,
    },
    title: {
      ...TextTheme.headingTwo,
      marginBottom: 16,
    },
    bodyText: {
      ...TextTheme.normal,
      flexShrink: 1,
      marginBottom: 12,
    },
    link: {
      ...TextTheme.normal,
      color: ColorPalette.brand.link,
      textDecorationLine: 'underline',
      minHeight: 44,
      textAlignVertical: 'center',
    },
    back: {
      paddingHorizontal: 20,
      paddingTop: 10,
      minHeight: 44,
      justifyContent: 'center',
    },
  })

  const onSubmitPressed = useCallback(() => {
    dispatch({
      type: DispatchAction.DID_AGREE_TO_TERMS,
      payload: [{ DidAgreeToTerms: TermsVersion, DidAgreeToTermsAt: new Date().toISOString() }],
    })
  }, [dispatch])

  if (reading) {
    return (
      <SafeAreaView edges={['left', 'right', 'bottom']} style={style.safeAreaView}>
        <TouchableOpacity
          style={style.back}
          onPress={() => setReading(undefined)}
          accessibilityRole="button"
          accessibilityLabel={t('Legal.Document.Back')}
          testID={testIdWithKey('BackToNotice')}
        >
          <Text style={[TextTheme.normal, { color: ColorPalette.brand.link }]}>{t('Legal.Document.Back')}</Text>
        </TouchableOpacity>
        <LegalDocument document={reading} />
      </SafeAreaView>
    )
  }

  const acknowledged = store.onboarding.didAgreeToTerms === TermsVersion && store.authentication.didAuthenticate

  return (
    <SafeAreaView edges={['left', 'right', 'bottom']} style={style.safeAreaView}>
      <ScrollView contentContainerStyle={style.scrollViewContentContainer} testID={testIdWithKey('NoticeScroll')}>
        <Text style={style.title} accessibilityRole="header" testID={testIdWithKey('NoticeTitle')}>
          {t('Legal.Notice.Title')}
        </Text>
        <Text style={style.bodyText}>{t('Legal.Notice.Paragraph1')}</Text>
        <Text style={style.bodyText}>{t('Legal.Notice.Paragraph2')}</Text>
        <Text style={style.bodyText}>{t('Legal.Notice.Paragraph3')}</Text>
        <Text style={style.bodyText}>{t('Legal.Notice.Paragraph4')}</Text>
        <Text style={style.bodyText}>{t('Legal.Notice.Paragraph5')}</Text>
        <Text
          style={style.link}
          accessibilityRole="link"
          accessibilityLabel={t('Legal.Notice.TermsLink')}
          testID={testIdWithKey('ReadTerms')}
          onPress={() => setReading('Terms')}
        >
          {t('Legal.Notice.TermsLink')}
        </Text>
        <Text
          style={style.link}
          accessibilityRole="link"
          accessibilityLabel={t('Legal.Notice.PrivacyLink')}
          testID={testIdWithKey('ReadPrivacy')}
          onPress={() => setReading('Privacy')}
        >
          {t('Legal.Notice.PrivacyLink')}
        </Text>
        <View style={{ marginBottom: 30 }} />
      </ScrollView>
      {!acknowledged && (
        <View style={style.footer}>
          <Button
            title={t('Legal.Notice.Agree')}
            accessibilityLabel={t('Legal.Notice.Agree')}
            accessibilityHint={t('Legal.Notice.AgreeHint')}
            testID={testIdWithKey('Accept')}
            onPress={onSubmitPressed}
            buttonType={ButtonType.Primary}
          />
        </View>
      )}
    </SafeAreaView>
  )
}

export default Terms
