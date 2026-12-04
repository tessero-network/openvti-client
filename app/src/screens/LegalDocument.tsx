import { testIdWithKey, useTheme } from '@bifold/core'
import React from 'react'
import { useTranslation } from 'react-i18next'
import { ScrollView, StyleSheet, Text, View } from 'react-native'

import { legalValues } from '../legal/constants'
import { LegalDocumentName, sectionsOf } from '../legal/documents'

type LegalDocumentProps = {
  document: LegalDocumentName
}

/**
 * A legal text (Terms of Use or Privacy Notice) as a scrollable page. The words are bundled with the app
 * (`Legal.*` in the localization), so there is nothing to fetch and no loading or error state.
 */
const LegalDocument: React.FC<LegalDocumentProps> = ({ document }) => {
  const { t } = useTranslation()
  const { TextTheme } = useTheme()
  const values = legalValues()
  const sections = sectionsOf(document)
  const style = StyleSheet.create({
    content: { padding: 20, paddingBottom: 40 },
    banner: { ...TextTheme.labelSubtitle, marginBottom: 12 },
    title: { ...TextTheme.headingTwo, marginBottom: 8 },
    meta: { ...TextTheme.normal, marginBottom: 16 },
    heading: { ...TextTheme.bold, marginTop: 12, marginBottom: 4 },
    body: { ...TextTheme.normal, marginBottom: 8 },
  })

  return (
    <ScrollView
      contentContainerStyle={style.content}
      testID={testIdWithKey(`${document}Document`)}
      accessibilityLabel={t(`Legal.${document}.Title`)}
    >
      <Text style={style.banner}>{t('Legal.DraftBanner')}</Text>
      <Text style={style.title} accessibilityRole="header" testID={testIdWithKey(`${document}Title`)}>
        {t(`Legal.${document}.Header`)}
      </Text>
      <Text style={style.meta}>
        {document === 'Terms' ? `${t('Legal.Document.Version', values)}. ` : ''}
        {t(`Legal.${document}.Meta`, values)}
      </Text>
      {sections.map((id) => (
        <View key={id}>
          <Text style={style.heading} accessibilityRole="header">
            {t(`Legal.${document}.${id}.Heading`, values)}
          </Text>
          <Text style={style.body}>{t(`Legal.${document}.${id}.Body`, values)}</Text>
        </View>
      ))}
    </ScrollView>
  )
}

export default LegalDocument
