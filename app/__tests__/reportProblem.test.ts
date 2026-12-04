/**
 * An error screen is not consent to send data off the phone: the problem report
 * goes to the remote-logging endpoint only while the person has remote
 * troubleshooting switched on. The share-sheet report and the reference code
 * do not depend on it.
 */
const mockLoki = jest.fn()
const mockOffer = jest.fn()
const mockState = { enabled: false, sessionId: 0 }

jest.mock('react-native-config', () => ({
  __esModule: true,
  default: { REMOTE_LOGGING_URL: 'https://u:p@loki.example.com/push' },
}))
jest.mock('react-native-device-info', () => ({
  getApplicationName: () => 'OpenVTI',
  getBuildNumber: () => '1',
  getSystemName: () => 'iOS',
  getSystemVersion: () => '18',
  getVersion: () => '1.0',
}))
jest.mock('@bifold/remote-logs', () => ({
  RemoteLogger: class {
    get remoteLoggingEnabled() {
      return mockState.enabled
    }
    get sessionId() {
      return mockState.sessionId
    }
    error = jest.fn()
  },
  lokiTransport: (...args: unknown[]) => mockLoki(...args),
}))
jest.mock('../src/utils/problemReport', () => ({ offerProblemReport: (...args: unknown[]) => mockOffer(...args) }))

import { reportProblem } from '../src/utils/logger'

const error = { title: 'T', description: 'D', code: 1, message: 'M', stack: undefined } as never

describe('reportProblem', () => {
  beforeEach(() => {
    mockLoki.mockClear()
    mockOffer.mockClear()
  })

  it('sends nothing to the endpoint while remote logging is off, but still returns a code and offers the report', () => {
    mockState.enabled = false
    const code = reportProblem(error)
    expect(mockLoki).not.toHaveBeenCalled()
    expect(code).toBeTruthy()
    expect(mockOffer).toHaveBeenCalledTimes(1)
  })

  it('sends to the endpoint, with the session id, while remote logging is on', () => {
    mockState.enabled = true
    mockState.sessionId = 123456
    reportProblem(error)
    expect(mockLoki).toHaveBeenCalledTimes(1)
    expect(mockLoki.mock.calls[0][0].options.lokiLabels.session_id).toBe('123456')
    expect(mockLoki.mock.calls[0][0].options.job).toBe('incident-report')
  })
})
