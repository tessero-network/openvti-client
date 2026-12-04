import * as fs from 'node:fs';
import * as path from 'node:path';
import { type HostingConfig, HOSTS, configProblems, renderAasa, renderAssetlinks } from './config';
import { SHARED_DIR, SITE_SOURCES } from './site-paths';

/** Hosts from the previous deployment; any page still pointing at them was not migrated. */
export const STALE_HOST_RE = /asml\.berkmancenter\.org/;

export interface BuildOptions {
  outDir: string;
  config: HostingConfig;
  sources?: Record<'apex' | 'invite' | 'witness', string>;
  sharedDir?: string;
}

function copyTree(src: string, dst: string, skip: (rel: string) => boolean, rel = ''): void {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (skip(r)) continue;
    if (e.isDirectory()) copyTree(path.join(src, e.name), path.join(dst, e.name), skip, r);
    else fs.copyFileSync(path.join(src, e.name), path.join(dst, e.name));
  }
}

function htmlFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith('.html'))
    .map((e) => path.join(e.parentPath, e.name));
}

/**
 * Assemble the bucket layout in `outDir`: apex/, invite/, witness/ (each from its source dir, minus the source
 * `.well-known`, which is regenerated from config) and _errors/. Throws while the config has placeholders or a
 * page still names a retired host.
 */
export function buildSite(opts: BuildOptions): string[] {
  const problems = configProblems(opts.config);
  if (problems.length) throw new Error(`config not ready:\n  ${problems.join('\n  ')}`);
  const sources = opts.sources ?? SITE_SOURCES;

  fs.rmSync(opts.outDir, { recursive: true, force: true });
  for (const k of ['apex', 'invite', 'witness'] as const) {
    copyTree(sources[k], path.join(opts.outDir, k), (rel) => rel === '.well-known' || rel.startsWith('.well-known/'));
  }
  copyTree(opts.sharedDir ?? SHARED_DIR, path.join(opts.outDir, '_errors'), () => false);

  for (const k of ['invite', 'witness'] as const) {
    const wk = path.join(opts.outDir, k, '.well-known');
    fs.mkdirSync(wk, { recursive: true });
    fs.writeFileSync(path.join(wk, 'apple-app-site-association'), renderAasa(opts.config, k));
    fs.writeFileSync(path.join(wk, 'assetlinks.json'), renderAssetlinks(opts.config));
  }

  const stale = htmlFiles(opts.outDir).filter((f) => STALE_HOST_RE.test(fs.readFileSync(f, 'utf8')));
  if (stale.length) {
    throw new Error(
      `pages still reference the retired host asml.berkmancenter.org (expected ${Object.values(HOSTS).join(', ')}):\n  ` +
        stale.map((f) => path.relative(opts.outDir, f)).join('\n  '),
    );
  }
  return htmlFiles(opts.outDir).map((f) => path.relative(opts.outDir, f)).sort();
}
