import * as vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { HOSTS } from '../lib/config';
import { REWRITE_FUNCTION_CODE } from '../lib/rewrite-function';

const run = (host: string, uri: string): any => {
  const ctx: any = {};
  vm.createContext(ctx);
  vm.runInContext(REWRITE_FUNCTION_CODE, ctx);
  return ctx.handler({ request: { uri, headers: { host: { value: host } }, querystring: {} } });
};

describe('host rewrite function', () => {
  it('maps each host to its own prefix', () => {
    expect(run(HOSTS.apex, '/').uri).toBe('/apex/index.html');
    expect(run(HOSTS.invite, '/invite').uri).toBe('/invite/invite/index.html');
    expect(run(HOSTS.witness, '/connect/').uri).toBe('/witness/connect/index.html');
    expect(run(HOSTS.apex, '/help').uri).toBe('/apex/help/index.html');
    expect(run(HOSTS.apex, '/privacy').uri).toBe('/apex/privacy/index.html');
  });

  it('leaves files with an extension alone (besides the prefix)', () => {
    expect(run(HOSTS.invite, '/invite/og-image.png').uri).toBe('/invite/invite/og-image.png');
  });

  it('serves the extensionless AASA as a plain object, with no redirect', () => {
    for (const host of [HOSTS.invite, HOSTS.witness]) {
      const key = host.split('.')[0];
      const r = run(host, '/.well-known/apple-app-site-association');
      expect(r.uri).toBe(`/${key}/.well-known/apple-app-site-association`);
      expect(r.statusCode).toBeUndefined();
      expect(run(host, '/.well-known/assetlinks.json').uri).toBe(`/${key}/.well-known/assetlinks.json`);
    }
  });

  it('is case-insensitive on the host, 404s unknown hosts, passes the shared error page through', () => {
    expect(run('INVITE.openvti.tessero.network', '/invite').uri).toBe('/invite/invite/index.html');
    expect(run('d1234.cloudfront.net', '/').statusCode).toBe(404);
    expect(run('d1234.cloudfront.net', '/_errors/404.html').uri).toBe('/_errors/404.html');
  });

  it('never returns a redirect for any known host', () => {
    for (const host of Object.values(HOSTS)) {
      for (const uri of ['/', '/x', '/x/', '/.well-known/apple-app-site-association']) {
        const r = run(host, uri);
        expect(r.statusCode, `${host}${uri}`).toBeUndefined();
        expect(r.headers?.location).toBeUndefined();
      }
    }
  });
});
