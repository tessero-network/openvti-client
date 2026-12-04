import AsyncStorage from '@react-native-async-storage/async-storage'
import { deleteHardwareSigningKey } from '@bifold/react-native-attestation'
import type { Agent } from '@credo-ts/core'
import RNFS from 'react-native-fs'

import { chatMediaRoot } from '../modules/chat/history'
import { resetUvKey } from '../modules/trust-tasks/module/uvKey'
import { closeWalletMailbox } from '../modules/trust-tasks/module/walletMailbox'
import { wipeAllWalletSecrets } from '../services/keychain'

export type WipeStep = 'mailboxSession' | 'hardwareKey' | 'approvalKey' | 'chatMedia' | 'walletStore' | 'keychain' | 'settings'

export interface WipeResult {
  /** True when the wallet store and the local settings are gone: the app is back at first run on its next start. */
  done: boolean
  /** Steps that threw, with their words. A failed `walletStore` stops the wipe before anything else is touched. */
  failed: { step: WipeStep; message: string }[]
}

/**
 * Erase everything this app keeps on this phone, and return it to first run (the "Before you start" notice shows
 * again): the wallet store (contacts, chats, credentials, keys), the chat media files, the keychain entries the app
 * owns, the hardware signing key, the approval key and every local setting.
 *
 * Order matters. The wallet store goes first and alone decides whether the rest runs: if it cannot be deleted the
 * phone still holds a working wallet, and taking its keychain key or its settings would leave one nobody can open.
 * The settings go last, because they hold the onboarding state that sends the app back to first run. Nothing here
 * touches the mediator (mailboxErasure.ts does, before this) or the push gateway; the caller does those first.
 *
 * Reuses the primitives the app already has: `deleteStore` (as Import Wallet does), `wipeWalletKey`'s keychain reset,
 * `resetUvKey`, `deleteHardwareSigningKey`, and file removal as Clear chat does it. Not exercised on a real device.
 */
export async function wipeThisPhone(agent: Agent): Promise<WipeResult> {
  const failed: WipeResult['failed'] = []
  const attempt = async (step: WipeStep, run: () => Promise<unknown>): Promise<boolean> => {
    try {
      await run()
      return true
    } catch (error) {
      failed.push({ step, message: error instanceof Error ? error.message : String(error) })
      return false
    }
  }

  // No session left to sign the mailbox DID in again while the wallet goes.
  await attempt('mailboxSession', () => closeWalletMailbox(agent))

  const stored = await attempt('walletStore', async () => {
    if (agent.modules.askar.isStoreOpen) await agent.modules.askar.closeStore()
    await agent.modules.askar.deleteStore()
  })
  if (!stored) return { done: false, failed }

  await attempt('hardwareKey', () => deleteHardwareSigningKey())
  await attempt('approvalKey', () => resetUvKey())
  await attempt('chatMedia', async () => {
    const root = chatMediaRoot()
    if (await RNFS.exists(root)) await RNFS.unlink(root)
  })
  await attempt('keychain', () => wipeAllWalletSecrets())
  const cleared = await attempt('settings', () => AsyncStorage.clear())
  return { done: cleared, failed }
}
