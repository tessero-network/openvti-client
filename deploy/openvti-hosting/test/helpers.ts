import { type HostingConfig } from '../lib/config';

export const FP1 = Array.from({ length: 32 }, (_, i) => (i * 7 % 256).toString(16).padStart(2, '0').toUpperCase()).join(':');
export const FP2 = Array.from({ length: 32 }, (_, i) => ((i * 11 + 3) % 256).toString(16).padStart(2, '0').toUpperCase()).join(':');

/** A fully filled config using obviously fake values (never the real ones). */
export const FILLED: HostingConfig = {
  urlScheme: 'openvti',
  apple: { teamId: 'ABCDE12345', bundleId: 'org.example.openvti' },
  android: { applicationId: 'org.example.openvti', sha256CertFingerprints: [FP1, FP2] },
  paths: { invite: ['/invite*'], witness: ['/connect*'] },
};
