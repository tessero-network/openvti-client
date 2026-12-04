// Usage: tsx scripts/build-site.ts [outDir]   (default build/site). Refuses while config has placeholders.
import * as path from 'node:path';
import { loadConfig } from '../lib/config';
import { buildSite } from '../lib/build-site';

const outDir = path.resolve(process.argv[2] ?? path.join(__dirname, '..', 'build', 'site'));
try {
  const pages = buildSite({ outDir, config: loadConfig() });
  console.log(`built ${outDir}\n  ${pages.join('\n  ')}`);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
