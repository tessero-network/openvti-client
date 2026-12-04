import AsyncStorage from '@react-native-async-storage/async-storage'
import { deleteHardwareSigningKey } from '@bifold/react-native-attestation'
import RNFS from 'react-native-fs'

import { resetUvKey } from '../../src/modules/trust-tasks/module/uvKey'
import { closeWalletMailbox } from '../../src/modules/trust-tasks/module/walletMailbox'
import { wipeAllWalletSecrets } from '../../src/services/keychain'
import { wipeThisPhone } from '../../src/utils/wipePhone'

jest.mock('@react-native-async-storage/async-storage', () => ({ clear: jest.fn(async () => undefined) }))
jest.mock('@bifold/react-native-attestation', () => ({ deleteHardwareSigningKey: jest.fn(async () => true) }))
jest.mock('react-native-fs', () => ({
  exists: jest.fn(async () => true),
  unlink: jest.fn(async () => undefined),
  LibraryDirectoryPath: '/lib',
  DocumentDirectoryPath: '/docs',
}))
jest.mock('../../src/modules/trust-tasks/module/uvKey', () => ({ resetUvKey: jest.fn(async () => undefined) }))
jest.mock('../../src/modules/trust-tasks/module/walletMailbox', () => ({ closeWalletMailbox: jest.fn(async () => undefined) }))
jest.mock('../../src/services/keychain', () => ({ wipeAllWalletSecrets: jest.fn(async () => undefined) }))

const calls: string[] = []
const askar = {
  isStoreOpen: true,
  closeStore: jest.fn(async () => void calls.push('closeStore')),
  deleteStore: jest.fn(async () => void calls.push('deleteStore')),
}
const agent = { modules: { askar } } as never

beforeEach(() => {
  calls.length = 0
  jest.clearAllMocks()
  ;(closeWalletMailbox as jest.Mock).mockImplementation(async () => void calls.push('mailbox'))
  ;(deleteHardwareSigningKey as jest.Mock).mockImplementation(async () => void calls.push('hardwareKey'))
  ;(resetUvKey as jest.Mock).mockImplementation(async () => void calls.push('approvalKey'))
  ;(RNFS.unlink as jest.Mock).mockImplementation(async () => void calls.push('media'))
  ;(wipeAllWalletSecrets as jest.Mock).mockImplementation(async () => void calls.push('keychain'))
  ;(AsyncStorage.clear as jest.Mock).mockImplementation(async () => void calls.push('settings'))
})

describe('wipeThisPhone', () => {
  test('removes the wallet, keys, media, keychain and settings, in an order that ends with the settings', async () => {
    expect(await wipeThisPhone(agent)).toEqual({ done: true, failed: [] })
    expect(calls).toEqual(['mailbox', 'closeStore', 'deleteStore', 'hardwareKey', 'approvalKey', 'media', 'keychain', 'settings'])
    expect(RNFS.unlink).toHaveBeenCalledWith('/lib/Application Support/chat-media')
  })

  test('a wallet store that cannot be deleted stops the wipe before the keychain key or settings go', async () => {
    askar.deleteStore.mockRejectedValueOnce(new Error('locked'))
    const result = await wipeThisPhone(agent)
    expect(result.done).toBe(false)
    expect(result.failed).toEqual([{ step: 'walletStore', message: 'locked' }])
    expect(wipeAllWalletSecrets).not.toHaveBeenCalled()
    expect(AsyncStorage.clear).not.toHaveBeenCalled()
  })

  test('another step failing is reported and the rest still run', async () => {
    ;(deleteHardwareSigningKey as jest.Mock).mockRejectedValueOnce(new Error('no key'))
    const result = await wipeThisPhone(agent)
    expect(result.done).toBe(true)
    expect(result.failed).toEqual([{ step: 'hardwareKey', message: 'no key' }])
    expect(AsyncStorage.clear).toHaveBeenCalled()
  })

  test('settings that cannot be cleared mean the app is not back at first run: not done', async () => {
    ;(AsyncStorage.clear as jest.Mock).mockRejectedValueOnce(new Error('disk'))
    expect((await wipeThisPhone(agent)).done).toBe(false)
  })
})
