import { describe, expect, it } from 'vitest';
import { PLACEHOLDER, configProblems, loadConfig, renderAasa, renderAssetlinks } from '../lib/config';
import { FILLED, FP1, FP2 } from './helpers';

describe('configProblems (the guard behind `deploy.sh synth`)', () => {
  it('accepts a fully filled config', () => {
    expect(configProblems(FILLED)).toEqual([]);
  });

  it.each([
    ['apple.teamId', (c: any) => { c.apple.teamId = PLACEHOLDER; }],
    ['apple.bundleId', (c: any) => { c.apple.bundleId = PLACEHOLDER; }],
    ['android.applicationId', (c: any) => { c.android.applicationId = PLACEHOLDER; }],
    ['android.sha256CertFingerprints[1]', (c: any) => { c.android.sha256CertFingerprints[1] = PLACEHOLDER; }],
  ])('fails while %s is still a placeholder', (field, mutate) => {
    const c = structuredClone(FILLED);
    mutate(c);
    const problems = configProblems(c);
    expect(problems.length).toBe(1);
    expect(problems[0]).toContain(field);
    expect(problems[0]).toContain(PLACEHOLDER);
  });

  it('rejects malformed values and an empty fingerprint list', () => {
    const c = structuredClone(FILLED);
    c.apple.teamId = 'abc';
    c.android.sha256CertFingerprints = ['AA:BB'];
    expect(configProblems(c).join('\n')).toMatch(/teamId is malformed/);
    expect(configProblems(c).join('\n')).toMatch(/sha256CertFingerprints\[0\] is malformed/);
    c.android.sha256CertFingerprints = [];
    expect(configProblems(c)).toContain('android.sha256CertFingerprints is empty');
  });

  it('pins the URL scheme to openvti', () => {
    expect(configProblems({ ...FILLED, urlScheme: 'other' })).toEqual(['urlScheme must be "openvti", got other']);
  });

  it('shipped config parses and every problem it has is a placeholder (never a typo in the template)', () => {
    const problems = configProblems(loadConfig());
    for (const p of problems) expect(p).toContain(PLACEHOLDER);
  });
});

describe('rendered association files', () => {
  it('AASA: appID is teamId.bundleId, per-host path components, no TODO left', () => {
    const invite = JSON.parse(renderAasa(FILLED, 'invite'));
    expect(invite.applinks.details).toEqual([
      { appIDs: ['ABCDE12345.org.example.openvti'], components: [{ '/': '/invite*' }] },
    ]);
    expect(JSON.parse(renderAasa(FILLED, 'witness')).applinks.details[0].components).toEqual([{ '/': '/connect*' }]);
    expect(renderAasa(FILLED, 'invite')).not.toContain(PLACEHOLDER);
  });

  it('assetlinks: package name and every fingerprint', () => {
    const [stmt] = JSON.parse(renderAssetlinks(FILLED));
    expect(stmt.relation).toEqual(['delegate_permission/common.handle_all_urls']);
    expect(stmt.target).toEqual({
      namespace: 'android_app',
      package_name: 'org.example.openvti',
      sha256_cert_fingerprints: [FP1, FP2],
    });
  });
});
