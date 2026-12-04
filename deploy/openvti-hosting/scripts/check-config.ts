// Exit 1 while hosting-config.json (or $OPENVTI_HOSTING_CONFIG) still has placeholders or malformed values.
import { configProblems, loadConfig } from '../lib/config';

const problems = configProblems(loadConfig());
if (problems.length) {
  console.error('hosting config is not ready:');
  for (const p of problems) console.error(`  - ${p}`);
  console.error('Fill config/hosting-config.json (README: "What you must supply").');
  process.exit(1);
}
console.log('hosting config ok');
