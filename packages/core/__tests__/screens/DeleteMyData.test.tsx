import { useNavigation } from '@react-navigation/native'
import { act, fireEvent, render } from '@testing-library/react-native'
import React from 'react'

import DeleteMyData from '../../src/screens/DeleteMyData'
import { deleteMailboxData, type MailboxErasureResult } from '../../src/modules/trust-tasks/module/mailboxErasure'
import { testIdWithKey } from '../../src/utils/testable'

const mockGoBack = jest.fn()
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ goBack: mockGoBack }),
}))
jest.mock('@bifold/react-hooks', () => ({ useAgent: () => ({ agent: { id: 'agent' } }) }))
jest.mock('react-native-config', () => ({ MAILBOX_MEDIATOR_DID: 'did:peer:2.mediator' }))
jest.mock('../../src/modules/trust-tasks/module/mailboxErasure', () => ({ deleteMailboxData: jest.fn() }))

const mockDelete = deleteMailboxData as jest.MockedFunction<typeof deleteMailboxData>
void useNavigation

const result = (over: Partial<MailboxErasureResult>): MailboxErasureResult => ({
  status: 'deleted',
  steps: {},
  purged: 0,
  remaining: [],
  ...over,
})
const done = { status: 'done' } as const

const renderScreen = () =>
  render(<DeleteMyData />)
const press = async (utils: ReturnType<typeof renderScreen>, id: string) => {
  await act(async () => {
    fireEvent.press(utils.getByTestId(testIdWithKey(id)))
  })
}

describe('Delete my data on the relay', () => {
  beforeEach(() => jest.clearAllMocks())

  test('asks first: the body, a destructive confirm and a cancel; nothing is sent yet', () => {
    const utils = renderScreen()
    expect(utils.getByText('DeleteMyData.Body')).toBeTruthy()
    expect(utils.getByTestId(testIdWithKey('DeleteMyDataConfirm'))).toBeTruthy()
    expect(mockDelete).not.toHaveBeenCalled()
    fireEvent.press(utils.getByTestId(testIdWithKey('DeleteMyDataCancel')))
    expect(mockGoBack).toHaveBeenCalled()
  })

  test('success: the mediator named by the build is asked, the result is an alert, and what is not removed is said', async () => {
    mockDelete.mockResolvedValue(result({ status: 'deleted' }))
    const utils = renderScreen()
    await press(utils, 'DeleteMyDataConfirm')
    expect(mockDelete).toHaveBeenCalledWith(expect.anything(), { mediatorDid: 'did:peer:2.mediator' })
    expect(utils.getByText('DeleteMyData.Success')).toBeTruthy()
    expect(utils.getByText('DeleteMyData.NotRemoved')).toBeTruthy()
    expect(utils.getByTestId(testIdWithKey('DeleteMyDataResult')).props.accessibilityRole).toBe('alert')
    expect(utils.queryByTestId(testIdWithKey('DeleteMyDataConfirm'))).toBeNull()
    fireEvent.press(utils.getByTestId(testIdWithKey('DeleteMyDataDone')))
    expect(mockGoBack).toHaveBeenCalled()
  })

  test('shows progress while it runs', async () => {
    let finish: (r: MailboxErasureResult) => void = () => undefined
    mockDelete.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    const utils = renderScreen()
    await press(utils, 'DeleteMyDataConfirm')
    expect(utils.getByTestId(testIdWithKey('DeleteMyDataWorking'))).toBeTruthy()
    await act(async () => finish(result({ status: 'deleted' })))
    expect(utils.queryByTestId(testIdWithKey('DeleteMyDataWorking'))).toBeNull()
  })

  test('failure: says nothing was deleted and offers a retry that runs it again', async () => {
    mockDelete
      .mockResolvedValueOnce(
        result({ status: 'failed', steps: { purgeReceive: { status: 'failed', reason: 'x', reachable: false } } })
      )
      .mockResolvedValueOnce(result({ status: 'deleted' }))
    const utils = renderScreen()
    await press(utils, 'DeleteMyDataConfirm')
    expect(utils.getByText('DeleteMyData.Failed')).toBeTruthy()
    await press(utils, 'DeleteMyDataConfirm')
    expect(mockDelete).toHaveBeenCalledTimes(2)
    expect(utils.getByText('DeleteMyData.Success')).toBeTruthy()
  })

  test('partial: purged but not removed says so, with a retry', async () => {
    mockDelete.mockResolvedValue(
      result({
        status: 'partial',
        steps: { purgeReceive: done, purgeSend: done, removeAccount: { status: 'failed', reason: 'x', reachable: false } },
        remaining: ['removeAccount', 'forgetLocal'],
      })
    )
    const utils = renderScreen()
    await press(utils, 'DeleteMyDataConfirm')
    expect(utils.getByText('DeleteMyData.PartialRemove')).toBeTruthy()
    expect(utils.getByText('DeleteMyData.TryAgain')).toBeTruthy()
  })

  test('nothing to delete (no mailbox kept) is said, not reported as a deletion', async () => {
    mockDelete.mockResolvedValue(result({ status: 'nothing', reason: 'no-mailbox' }))
    const utils = renderScreen()
    await press(utils, 'DeleteMyDataConfirm')
    expect(utils.getByText('DeleteMyData.Nothing')).toBeTruthy()
    expect(utils.queryByText('DeleteMyData.Success')).toBeNull()
  })
})
