/**
 * Removing a contact withdraws, from the relay, what this phone sent that contact and they have not collected
 * (privacy-compliance-plan.md 7.3). Best effort: the relay never decides whether the contact goes.
 */
import { act, renderHook } from '@testing-library/react-native'
import { useAgent } from '@bifold/react-hooks'

import { useDeleteContact } from '../../../src/modules/vrc/hooks/useDeleteContact'
import { useOpenIDCredentials } from '../../../src/modules/openid/context/OpenIDCredentialRecordProvider'
import { purgeSentToContact } from '../../../src/modules/trust-tasks/module/mailboxErasure'

jest.mock('@bifold/react-hooks')
jest.mock('../../../src/modules/openid/context/OpenIDCredentialRecordProvider')
jest.mock('react-native-toast-message', () => ({ __esModule: true, default: { show: jest.fn() } }))
jest.mock('../../../src/modules/chat/history', () => ({ deleteChatMessages: jest.fn(async () => undefined) }))
jest.mock('../../../src/modules/trust-tasks/module/mailboxErasure', () => ({ purgeSentToContact: jest.fn() }))

const mockPurge = purgeSentToContact as jest.MockedFunction<typeof purgeSentToContact>

describe('useDeleteContact: the relay copy', () => {
  let order: string[]
  beforeEach(() => {
    order = []
    mockPurge.mockReset().mockImplementation(async () => {
      order.push('purge')
      return 1
    })
    ;(useAgent as jest.Mock).mockReturnValue({
      agent: {
        context: {},
        modules: {
          didcomm: {
            connections: {
              getById: jest.fn(async () => ({ outOfBandId: undefined, theirDid: 'did:peer:2.contact' })),
              deleteById: jest.fn(async () => {
                order.push('deleteConnection')
              }),
            },
            oob: { deleteById: jest.fn() },
          },
        },
        dependencyManager: { resolve: () => ({ findByCounterpartyRelationshipDid: async () => null, delete: jest.fn() }) },
      },
    })
    ;(useOpenIDCredentials as jest.Mock).mockReturnValue({
      openIdState: { w3cCredentialRecords: [] },
      removeCredential: jest.fn(),
    })
  })

  const remove = async () => {
    const { result } = renderHook(() => useDeleteContact())
    let removed: boolean | undefined
    await act(async () => {
      removed = await result.current.deleteContact({ issuerId: 'did:peer:alice', connectionId: 'conn-1' })
    })
    return removed
  }

  test('the contact’s mailbox is purged from the send queue before the connection that names it goes', async () => {
    expect(await remove()).toBe(true)
    expect(mockPurge).toHaveBeenCalledWith(expect.anything(), 'did:peer:2.contact')
    expect(order).toEqual(['purge', 'deleteConnection'])
  })

  test('a relay that fails does not stop the contact from being removed', async () => {
    mockPurge.mockRejectedValueOnce(new Error('offline'))
    expect(await remove()).toBe(true)
    expect(order).toEqual(['deleteConnection'])
  })
})
