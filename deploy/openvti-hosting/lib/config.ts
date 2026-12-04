import * as fs from 'node:fs';
import * as path from 'node:path';

export const ACCOUNT_ID = '148221445084';
export const REGION = 'us-east-1'; // CloudFront only reads ACM certificates from us-east-1.
export const PARENT_ZONE = 'tessero.network';
export const ZONE_NAME = 'openvti.tessero.network';
export const PLACEHOLDER = 'TODO_USER_SUPPLIED';

/** Host key -> fully qualified host name. The key is also the S3 prefix the host is served from. */
export const HOSTS = {
  apex: ZONE_NAME,
  invite: `invite.${ZONE_NAME}`,
  witness: `witness.${ZONE_NAME}`,
} as const;
export type HostKey = keyof typeof HOSTS;

export interface HostingConfig {
  urlScheme: string;
  apple: { teamId: string; bundleId: string };
  android: { applicationId: string; sha256CertFingerprints: string[] };
  /** AASA path patterns each association host claims (apex claims none). */
  paths: { invite: string[]; witness: string[] };
}

export const DEFAULT_CONFIG_PATH = path.resolve(__dirname, '..', 'config', 'hosting-config.json');

export function loadConfig(file: string = process.env.OPENVTI_HOSTING_CONFIG || DEFAULT_CONFIG_PATH): HostingConfig {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as HostingConfig;
}

const TEAM_ID_RE = /^[A-Z0-9]{10}$/;
const APP_ID_RE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_-]*)+$/;
const SHA256_RE = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/** Every reason the config is not deployable. Empty means ready. */
export function configProblems(c: HostingConfig): string[] {
  const out: string[] = [];
  const check = (label: string, value: string, re: RegExp, hint: string) => {
    if (typeof value !== 'string' || value.includes(PLACEHOLDER)) out.push(`${label} is still ${PLACEHOLDER}`);
    else if (!re.test(value)) out.push(`${label} is malformed (${hint}): ${value}`);
  };
  check('apple.teamId', c.apple?.teamId, TEAM_ID_RE, '10 uppercase letters/digits');
  check('apple.bundleId', c.apple?.bundleId, APP_ID_RE, 'reverse-DNS');
  check('android.applicationId', c.android?.applicationId, APP_ID_RE, 'reverse-DNS');
  const fps = c.android?.sha256CertFingerprints ?? [];
  if (fps.length === 0) out.push('android.sha256CertFingerprints is empty');
  fps.forEach((f, i) => check(`android.sha256CertFingerprints[${i}]`, f, SHA256_RE, 'AA:BB:... 32 bytes, uppercase'));
  if (c.urlScheme !== 'openvti') out.push(`urlScheme must be "openvti", got ${c.urlScheme}`);
  for (const k of ['invite', 'witness'] as const) {
    if (!c.paths?.[k]?.length) out.push(`paths.${k} is empty`);
  }
  return out;
}

export function renderAasa(c: HostingConfig, host: 'invite' | 'witness'): string {
  const doc = {
    applinks: {
      apps: [],
      details: [
        {
          appIDs: [`${c.apple.teamId}.${c.apple.bundleId}`],
          components: c.paths[host].map((p) => ({ '/': p })),
        },
      ],
    },
  };
  return JSON.stringify(doc, null, 2) + '\n';
}

export function renderAssetlinks(c: HostingConfig): string {
  const doc = [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: c.android.applicationId,
        sha256_cert_fingerprints: c.android.sha256CertFingerprints,
      },
    },
  ];
  return JSON.stringify(doc, null, 2) + '\n';
}
