import { render } from '@testing-library/react-native'
import React from 'react'

import { BasicAppContext } from '../../__mocks__/helpers/app'
import { LEGAL_PLACEHOLDERS, MINIMUM_AGE, TERMS_VERSION, unresolvedLegalPlaceholders } from '../../src/legal/constants'
import { PRIVACY_SECTIONS, TERMS_SECTIONS } from '../../src/legal/documents'
import PrivacyNotice from '../../src/screens/PrivacyNotice'
import TermsOfUse from '../../src/screens/TermsOfUse'

jest.mock('react-native-splash-screen', () => ({}))
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: jest.requireActual('../../__mocks__/helpers/realTranslation').realT }),
}))

const renderIn = (ui: React.ReactElement) => render(<BasicAppContext>{ui}</BasicAppContext>)

describe('Terms of Use screen', () => {
  test('renders every section, the version and the age requirement', () => {
    const { getByText, queryByText } = renderIn(<TermsOfUse />)
    expect(getByText('Terms of Use (demonstration app)')).toBeTruthy()
    expect(getByText(/Version 3\. Operator: Tessero PBC/)).toBeTruthy()
    expect(TERMS_VERSION).toBe('3')
    expect(getByText('1. What this is')).toBeTruthy()
    expect(getByText('11. Governing law')).toBeTruthy()
    expect(
      getByText(`You must be ${MINIMUM_AGE} or older. If you are younger, do not use the app.`, { exact: false })
    ).toBeTruthy()
    expect(TERMS_SECTIONS).toHaveLength(11)
    // Nothing is left uninterpolated or missing.
    expect(queryByText(/\{\{/)).toBeNull()
    expect(queryByText(/^Legal\./)).toBeNull()
  })

  test('shows the counsel placeholders as obvious tokens', () => {
    const { getByText } = renderIn(<TermsOfUse />)
    expect(
      getByText(new RegExp(LEGAL_PLACEHOLDERS.abuseContact.replace(/[[\]]/g, '\\$&')), { exact: false })
    ).toBeTruthy()
  })
})

describe('Privacy Notice screen', () => {
  test('renders every section with the relay and push gateway data', () => {
    const { getByText, queryByText } = renderIn(<PrivacyNotice />)
    expect(getByText('Privacy Notice (OpenVTI Client demonstration app)')).toBeTruthy()
    expect(getByText('3. What the relay sees')).toBeTruthy()
    expect(getByText(/Your IP address\./)).toBeTruthy()
    expect(getByText('4. What the push gateway sees (only if you turn on notifications)')).toBeTruthy()
    expect(PRIVACY_SECTIONS).toHaveLength(13)
    expect(queryByText(/\{\{/)).toBeNull()
    expect(queryByText(/^Legal\./)).toBeNull()
  })

  test('does not promise features that have not shipped (push unregister); step C is in', () => {
    const { queryByText } = renderIn(<PrivacyNotice />)
    expect(queryByText(/Delete my data on the relay/)).toBeTruthy()
    expect(queryByText(/unregister/i)).toBeNull()
    expect(queryByText(/ships with step/)).toBeNull()
  })
})

describe('legal placeholders', () => {
  test('are listed in one place, and unresolvedLegalPlaceholders finds the `[…]` ones', () => {
    expect(unresolvedLegalPlaceholders()).toEqual(Object.keys(LEGAL_PLACEHOLDERS))
    expect(unresolvedLegalPlaceholders({ privacyContact: 'privacy@example.org', endDate: '[end date]' })).toEqual([
      'endDate',
    ])
  })
})
