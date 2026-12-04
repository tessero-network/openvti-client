import { act, fireEvent, render } from '@testing-library/react-native'
import React from 'react'

import WipePhone from '../../src/screens/WipePhone'
import { deleteMailboxData, type MailboxErasureResult } from '../../src/modules/trust-tasks/module/mailboxErasure'
import { wipeThisPhone } from '../../src/utils/wipePhone'
import { testIdWithKey } from '../../src/utils/testable'

const mockGoBack = jest.fn()
const mockToggle = jest.fn(async () => undefined)
const mockUnregister = jest.fn(async () => undefined)
let mockPushOn = false
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ goBack: mockGoBack }),
}))
jest.mock('@bifold/react-hooks', () => ({ useAgent: () => ({ agent: { id: 'agent' } }) }))
jest.mock('react-native-config', () => ({ MAILBOX_MEDIATOR_DID: 'did:peer:2.mediator' }))
jest.mock('../../src/modules/trust-tasks/module/mailboxErasure', () => ({ deleteMailboxData: jest.fn() }))
jest.mock('../../src/utils/wipePhone', () => ({ wipeThisPhone: jest.fn() }))
jest.mock('../../src/contexts/store', () => ({
  ...jest.requireActual('../../src/contexts/store'),
  useStore: () => [{ preferences: { usePushNotifications: mockPushOn } }, jest.fn()],
}))
jest.mock('../../src/container-api', () => ({
  ...jest.requireActual('../../src/container-api'),
  useServices: () => [{ enablePushNotifications: { toggle: mockToggle, unregister: mockUnregister } }],
}))

const mockDelete = deleteMailboxData as jest.MockedFunction<typeof deleteMailboxData>
const mockWipe = wipeThisPhone as jest.MockedFunction<typeof wipeThisPhone>

const relay = (over: Partial<MailboxErasureResult>): MailboxErasureResult => ({
  status: 'deleted',
  steps: {},
  purged: 0,
  remaining: [],
  ...over,
})
const unreachable = relay({
  status: 'failed',
  steps: { purgeReceive: { status: 'failed', reason: 'timeout', reachable: false } },
  remaining: ['purgeReceive', 'purgeSend', 'removeAccount', 'forgetLocal'],
})

const renderScreen = () =>
  render(<WipePhone />)
const press = async (utils: ReturnType<typeof renderScreen>, id: string) => {
  await act(async () => {
    fireEvent.press(utils.getByTestId(testIdWithKey(id)))
  })
}

describe('Wipe this phone', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockPushOn = false
    mockUnregister.mockReset()
    mockUnregister.mockResolvedValue(undefined)
    mockWipe.mockResolvedValue({ done: true, failed: [] })
  })

  test('asks first, with the plan wording; nothing is touched before the confirm', () => {
    const utils = renderScreen()
    expect(utils.getByText('WipePhone.Body')).toBeTruthy()
    expect(mockDelete).not.toHaveBeenCalled()
    expect(mockWipe).not.toHaveBeenCalled()
  })

  test('relay first, then the wake channel (when push is on), then the local wipe, in that order', async () => {
    mockPushOn = true
    const order: string[] = []
    mockDelete.mockImplementation(async () => (order.push('relay'), relay({ status: 'deleted' })))
    mockToggle.mockImplementation(async () => void order.push('wake'))
    mockWipe.mockImplementation(async () => (order.push('local'), { done: true, failed: [] }))
    const utils = renderScreen()
    await press(utils, 'WipePhoneConfirm')
    expect(order).toEqual(['relay', 'wake', 'local'])
    expect(mockToggle).toHaveBeenCalledWith(false, expect.anything())
    expect(utils.getByText('WipePhone.Wiped')).toBeTruthy()
    expect(utils.getByText('WipePhone.WipedRelay')).toBeTruthy()
  })

  test('the push gateway forgets the phone before the local wipe, also when the setting is off, and a failure does not stop the wipe', async () => {
    const order: string[] = []
    mockDelete.mockResolvedValue(relay({ status: 'deleted' }))
    mockUnregister.mockImplementationOnce(async () => {
      order.push('unregister')
      throw new Error('gateway down')
    })
    mockWipe.mockImplementation(async () => (order.push('local'), { done: true, failed: [] }))
    const utils = renderScreen()
    await press(utils, 'WipePhoneConfirm')
    expect(order).toEqual(['unregister', 'local'])
    expect(mockUnregister).toHaveBeenCalledTimes(1)
    expect(utils.getByText('WipePhone.Wiped')).toBeTruthy()
  })

  test('push on: the wake channel, then the gateway, then the local wipe', async () => {
    mockPushOn = true
    const order: string[] = []
    mockDelete.mockResolvedValue(relay({ status: 'deleted' }))
    mockToggle.mockImplementation(async () => void order.push('wake'))
    mockUnregister.mockImplementation(async () => void order.push('unregister'))
    mockWipe.mockImplementation(async () => (order.push('local'), { done: true, failed: [] }))
    const utils = renderScreen()
    await press(utils, 'WipePhoneConfirm')
    expect(order).toEqual(['wake', 'unregister', 'local'])
  })

  test('push off: the wake channel is not touched', async () => {
    mockDelete.mockResolvedValue(relay({ status: 'nothing', reason: 'no-mailbox' }))
    const utils = renderScreen()
    await press(utils, 'WipePhoneConfirm')
    expect(mockToggle).not.toHaveBeenCalled()
    expect(mockWipe).toHaveBeenCalledTimes(1)
  })

  test('relay unreachable: nothing is wiped until the person chooses; retry asks the relay again', async () => {
    mockDelete.mockResolvedValueOnce(unreachable).mockResolvedValueOnce(relay({ status: 'deleted' }))
    const utils = renderScreen()
    await press(utils, 'WipePhoneConfirm')
    expect(utils.getByTestId(testIdWithKey('WipePhoneRelayProblem'))).toBeTruthy()
    expect(mockWipe).not.toHaveBeenCalled()
    await press(utils, 'WipePhoneTryAgain')
    expect(mockDelete).toHaveBeenCalledTimes(2)
    expect(mockWipe).toHaveBeenCalledTimes(1)
  })

  test('relay unreachable: "wipe anyway" continues locally and says the relay was not deleted', async () => {
    mockDelete.mockResolvedValue(unreachable)
    const utils = renderScreen()
    await press(utils, 'WipePhoneConfirm')
    await press(utils, 'WipePhoneAnyway')
    expect(mockWipe).toHaveBeenCalledTimes(1)
    expect(utils.getByText('WipePhone.WipedNoRelay')).toBeTruthy()
  })

  test('a local wipe that did not finish is reported, not called done', async () => {
    mockDelete.mockResolvedValue(relay({ status: 'nothing' }))
    mockWipe.mockResolvedValue({ done: false, failed: [{ step: 'walletStore', message: 'busy' }] })
    const utils = renderScreen()
    await press(utils, 'WipePhoneConfirm')
    expect(utils.getByText('WipePhone.WipeFailed')).toBeTruthy()
    expect(utils.queryByText('WipePhone.Wiped')).toBeNull()
  })
})
