import i18next from 'i18next'

import en from '../../src/localization/en'

/**
 * A real i18next instance over the wallet's English, for tests that must see the words a person reads. The
 * `react-i18next` mock in `__mocks__` returns the key, which is right for layout tests and useless for these.
 */
const instance = i18next.createInstance()
instance.init({
  lng: 'en',
  fallbackLng: 'en',
  resources: { en: { translation: en } },
  initImmediate: false,
  interpolation: { escapeValue: false },
})

export const realT = (key: string, options?: Record<string, unknown>): string => instance.t(key, options) as string
