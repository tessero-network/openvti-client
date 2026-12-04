import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PLACEHOLDER, loadConfig } from '../lib/config';
import { buildSite } from '../lib/build-site';
import { inlineScriptHashes } from '../lib/inline-scripts';
import { SHARED_DIR, SITE_SOURCES } from '../lib/site-paths';
import { FILLED } from './helpers';

let tmp: string;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'openvti-site-')); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

function fakeSources(html = '<html>ok</html>') {
  const mk = (name: string, withWellKnown: boolean) => {
    const d = path.join(tmp, 'src', name);
    fs.mkdirSync(path.join(d, 'page'), { recursive: true });
    fs.writeFileSync(path.join(d, 'page', 'index.html'), html);
    if (withWellKnown) {
      fs.mkdirSync(path.join(d, '.well-known'));
      fs.writeFileSync(path.join(d, '.well-known', 'assetlinks.json'), 'STALE-SOURCE-COPY');
    }
    return d;
  };
  return { apex: mk('apex', false), invite: mk('invite', true), witness: mk('witness', true) };
}

describe('buildSite', () => {
  it('refuses while the config has placeholders', () => {
    const c = structuredClone(FILLED);
    c.apple.teamId = PLACEHOLDER;
    expect(() => buildSite({ outDir: path.join(tmp, 'out'), config: c, sources: fakeSources() })).toThrow(PLACEHOLDER);
    expect(fs.existsSync(path.join(tmp, 'out'))).toBe(false);
  });

  it('lays out per-host prefixes, regenerates .well-known from config and adds the shared error page', () => {
    const out = path.join(tmp, 'out');
    buildSite({ outDir: out, config: FILLED, sources: fakeSources() });
    expect(fs.existsSync(path.join(out, 'apex', '.well-known'))).toBe(false);
    for (const k of ['invite', 'witness']) {
      const aasa = fs.readFileSync(path.join(out, k, '.well-known', 'apple-app-site-association'), 'utf8');
      expect(JSON.parse(aasa).applinks.details[0].appIDs).toEqual(['ABCDE12345.org.example.openvti']);
      expect(fs.readFileSync(path.join(out, k, '.well-known', 'assetlinks.json'), 'utf8')).not.toContain('STALE-SOURCE-COPY');
    }
    expect(fs.existsSync(path.join(out, '_errors', '404.html'))).toBe(true);
  });

  it('fails when a page still points at the retired host', () => {
    expect(() =>
      buildSite({ outDir: path.join(tmp, 'out'), config: FILLED, sources: fakeSources('https://wallet.asml.berkmancenter.org/invite') }),
    ).toThrow(/retired host/);
  });
});

describe('real site sources', () => {
  it('apex placeholders and shared error page exist', () => {
    for (const p of ['index.html', 'help/index.html', 'privacy/index.html']) {
      expect(fs.existsSync(path.join(SITE_SOURCES.apex, p)), p).toBe(true);
    }
    expect(fs.existsSync(path.join(SHARED_DIR, '404.html'))).toBe(true);
  });
  it('the app link sites exist in the repo', () => {
    expect(fs.existsSync(path.join(SITE_SOURCES.invite, 'invite', 'index.html'))).toBe(true);
    expect(fs.existsSync(path.join(SITE_SOURCES.witness, 'connect', 'index.html'))).toBe(true);
  });
  it('shipped config template loads', () => {
    expect(loadConfig().urlScheme).toBe('openvti');
  });
});

describe('inlineScriptHashes', () => {
  it('hashes inline scripts only', () => {
    fs.writeFileSync(path.join(tmp, 'a.html'), '<script>var a=1;</script><script src="x.js"></script><script> </script>');
    const h = inlineScriptHashes(tmp);
    expect(h).toHaveLength(1);
    expect(h[0]).toMatch(/^'sha256-[A-Za-z0-9+/]{43}='$/);
  });
  it('returns nothing for a missing directory', () => {
    expect(inlineScriptHashes(path.join(tmp, 'nope'))).toEqual([]);
  });
});
