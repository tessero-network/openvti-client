import * as path from 'node:path';

/** Repo root is deploy/openvti-hosting/../.. */
export const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
export const SITE_SOURCES = {
  apex: path.resolve(__dirname, '..', 'site', 'apex'),
  invite: path.join(REPO_ROOT, 'app', 'universal-link-site'),
  witness: path.join(REPO_ROOT, 'app', 'witness-link-site'),
} as const;
export const SHARED_DIR = path.resolve(__dirname, '..', 'site', 'shared');
export const ERROR_PAGE_PATH = '/_errors/404.html';
