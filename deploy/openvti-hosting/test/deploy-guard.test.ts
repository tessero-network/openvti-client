import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLACEHOLDER } from '../lib/config';
import { FILLED } from './helpers';

const ROOT = path.resolve(__dirname, '..');
const withConfig = (cfg: unknown) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'openvti-cfg-'));
  const f = path.join(d, 'c.json');
  fs.writeFileSync(f, JSON.stringify(cfg));
  return { f, done: () => fs.rmSync(d, { recursive: true, force: true }) };
};
// AWS credentials are scrubbed so a failure to stop at the guard could not touch AWS either.
const env = (f: string) => ({ PATH: process.env.PATH, HOME: os.tmpdir(), OPENVTI_HOSTING_CONFIG: f });

describe('deploy.sh synth guard', () => {
  it('fails (exit 1, names the placeholder) while any TODO_USER_SUPPLIED remains', () => {
    const c = structuredClone(FILLED);
    c.android.sha256CertFingerprints = [PLACEHOLDER];
    const { f, done } = withConfig(c);
    try {
      const r = spawnSync('scripts/deploy.sh', ['synth'], { cwd: ROOT, env: env(f), encoding: 'utf8' });
      expect(r.status).toBe(1);
      expect(r.stderr).toContain(PLACEHOLDER);
      expect(r.stderr).not.toContain('synth ok');
    } finally { done(); }
  });

  it('the shipped template fails the guard until the user fills it in', () => {
    const r = spawnSync('npx', ['tsx', 'scripts/check-config.ts'], { cwd: ROOT, env: { ...process.env, OPENVTI_HOSTING_CONFIG: '' }, encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(PLACEHOLDER);
  });

  it('passes the config check with a filled config', () => {
    const { f, done } = withConfig(FILLED);
    try {
      const r = spawnSync('npx', ['tsx', 'scripts/check-config.ts'], { cwd: ROOT, env: env(f), encoding: 'utf8' });
      expect(r.status).toBe(0);
    } finally { done(); }
  });

  it('distribution and upload run the config guard before touching AWS', () => {
    const { f, done } = withConfig(structuredClone({ ...FILLED, apple: { teamId: PLACEHOLDER, bundleId: 'a.b' } }));
    try {
      for (const args of [['distribution', 'x'], ['upload']]) {
        const r = spawnSync('scripts/deploy.sh', args, { cwd: ROOT, env: { ...env(f), AWS_PROFILE: 'company-os' }, encoding: 'utf8' });
        expect(r.status, args.join(' ')).toBe(1);
        expect(r.stderr, args.join(' ')).toContain(PLACEHOLDER);
        expect(r.stdout + r.stderr).not.toContain('aws_guard');
      }
    } finally { done(); }
  });
});

describe('deploy.sh conventions', () => {
  const src = fs.readFileSync(path.join(ROOT, 'scripts', 'deploy.sh'), 'utf8');
  it('uses the account guard and a typed confirmation, and never bypasses them', () => {
    expect(src).toContain('aws_guard');
    expect(src).toContain("Type 'deploy' to continue");
    expect(src).not.toMatch(/--require-approval\s+never[^\n]*--force/);
  });
  it('every `cdk deploy` is preceded by a confirm in the same case branch', () => {
    for (const branch of src.split(/^  [a-z-]+\)\n/m).slice(1)) {
      if (branch.includes('cdk deploy')) expect(branch).toContain('confirm ');
    }
  });
  it('guard pins the account and region', () => {
    const g = fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'aws-guard.sh'), 'utf8');
    expect(g).toContain('EXPECTED_ACCOUNT="148221445084"');
    expect(g).toContain('EXPECTED_REGION="us-east-1"');
  });
});
