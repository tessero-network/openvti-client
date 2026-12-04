import { DispatchAction, useStore } from '@bifold/core'
import { act, fireEvent, render } from '@testing-library/react-native'
import fs from 'fs'
import path from 'path'
import React from 'react'

import { BasicAppContext } from '../../__mocks__/helpers/app'
import { TERMS_VERSION } from '../../src/legal/constants'
import Terms, { TermsVersion } from '../../src/screens/Terms'

jest.mock('react-native-splash-screen', () => ({}))
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: jest.requireActual('../../__mocks__/helpers/realTranslation').realT }),
}))

const DOC = path.join(__dirname, '../../../docs/legal/demo-notice.md')
const notice = fs.readFileSync(DOC, 'utf8')
const field = (label: string): string => {
  const match = notice.match(new RegExp(`\\*\\*${label}:\\*\\* (.+)`))
  if (!match) throw new Error(`no ${label} in demo-notice.md`)
  return match[1].trim()
}

let latest: ReturnType<typeof useStore>[0] | undefined
let dispatchRef: ReturnType<typeof useStore>[1] | undefined
const Probe: React.FC = () => {
  const [store, dispatch] = useStore()
  latest = store
  dispatchRef = dispatch
  return null
}

const renderNotice = () =>
  render(
    <BasicAppContext>
      <Probe />
      <Terms />
    </BasicAppContext>
  )

describe('Terms: the first-run notice', () => {
  test('uses the shared terms version', () => {
    expect(TermsVersion).toBe(TERMS_VERSION)
  })

  test('shows the text of docs/legal/demo-notice.md verbatim, with the age statement', () => {
    const { getByText } = renderNotice()
    expect(getByText('Before you start')).toBeTruthy()
    for (const label of ['Paragraph 1', 'Paragraph 2', 'Paragraph 3', 'Paragraph 4', 'Paragraph 5']) {
      expect(getByText(field(label))).toBeTruthy()
    }
    expect(getByText('You must be 18 or older to use this app.')).toBeTruthy()
    expect(getByText('I understand and agree')).toBeTruthy()
  })

  test('is blocked until acknowledged: nothing is stored before the tap', () => {
    renderNotice()
    expect(latest?.onboarding.didAgreeToTerms).toBe(false)
  })

  test('the tap stores the current version and a timestamp, and nothing else is needed', () => {
    const { getByTestId } = renderNotice()
    fireEvent.press(getByTestId('com.ariesbifold:id/Accept'))
    expect(latest?.onboarding.didAgreeToTerms).toBe(TERMS_VERSION)
    expect(Number.isNaN(Date.parse(latest?.onboarding.didAgreeToTermsAt ?? ''))).toBe(false)
  })

  test('the button carries an accessibility label', () => {
    const { getByTestId } = renderNotice()
    expect(getByTestId('com.ariesbifold:id/Accept').props.accessibilityLabel).toBe('I understand and agree')
  })

  test('shows the button again after a version bump (an older stored version is not an acknowledgement)', () => {
    const { queryByTestId } = renderNotice()
    act(() => {
      dispatchRef?.({
        type: DispatchAction.DID_AGREE_TO_TERMS,
        payload: [{ DidAgreeToTerms: String(Number(TERMS_VERSION) - 1) }],
      })
    })
    expect(queryByTestId('com.ariesbifold:id/Accept')).not.toBeNull()
  })

  test('the Terms of Use and Privacy Notice open in place and return to the notice', () => {
    const { getByTestId, queryByTestId, getByText } = renderNotice()
    fireEvent.press(getByTestId('com.ariesbifold:id/ReadTerms'))
    expect(getByText('Terms of Use (demonstration app)')).toBeTruthy()
    expect(queryByTestId('com.ariesbifold:id/Accept')).toBeNull()
    fireEvent.press(getByTestId('com.ariesbifold:id/BackToNotice'))
    fireEvent.press(getByTestId('com.ariesbifold:id/ReadPrivacy'))
    expect(getByText('Privacy Notice (OpenVTI Client demonstration app)')).toBeTruthy()
    fireEvent.press(getByTestId('com.ariesbifold:id/BackToNotice'))
    expect(getByTestId('com.ariesbifold:id/Accept')).toBeTruthy()
  })
})
