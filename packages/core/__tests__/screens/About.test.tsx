import { fireEvent, render } from '@testing-library/react-native'
import React from 'react'

import About from '../../src/screens/About'
import { Screens } from '../../src/types/navigators'
import { testIdWithKey } from '../../src/utils/testable'
import { BasicAppContext } from '../helpers/app'

const mockNavigate = jest.fn()
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ navigate: mockNavigate }),
}))

describe('About screen: the demo marker', () => {
  beforeEach(() => jest.clearAllMocks())

  const renderAbout = () =>
    render(
      <BasicAppContext>
        <About />
      </BasicAppContext>
    )

  test('shows a Demo marker above the rest of the page', () => {
    const { getByTestId, getByText } = renderAbout()
    expect(getByTestId(testIdWithKey('AboutDemo'))).toBeTruthy()
    expect(getByText('About.DemoHeading')).toBeTruthy()
    expect(getByTestId(testIdWithKey('AboutDemo')).props.accessibilityLabel).toBe('About.DemoBody')
  })

  test('links the Terms of Use and the Privacy Notice', () => {
    const { getByTestId } = renderAbout()
    fireEvent.press(getByTestId(testIdWithKey('AboutTermsOfUse')))
    expect(mockNavigate).toHaveBeenLastCalledWith(Screens.TermsOfUse)
    fireEvent.press(getByTestId(testIdWithKey('AboutPrivacyNotice')))
    expect(mockNavigate).toHaveBeenLastCalledWith(Screens.PrivacyNotice)
  })

  test('no longer says the data stays on the device', () => {
    const { queryByText } = renderAbout()
    expect(queryByText(/your data stays on your/)).toBeNull()
  })
})
