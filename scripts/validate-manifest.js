/**
 * Official Atlassian Forge manifest validator using `@forge/manifest` FullValidationProcessor
 * plus handler export checks against `src/index.js`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import manifestPkg from '@forge/manifest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
process.chdir(rootDir);

const { FullValidationProcessor } = manifestPkg;
const validator = new FullValidationProcessor({});
const result = await validator.process('manifest.yml');

const manifestText = fs.readFileSync(path.join(rootDir, 'manifest.yml'), 'utf8');
const indexSrc = fs.readFileSync(path.join(rootDir, 'src/index.js'), 'utf8');

const errors = [...(result.errors ?? [])].map((e) => `[Forge Schema L${e.line ?? 0}] ${e.message}`);

const handlers = [...manifestText.matchAll(/handler:\s*index\.([a-zA-Z0-9_]+)/g)].map((m) => m[1]);
for (const fnName of handlers) {
  const exported =
    new RegExp(`export\\s+(?:const|async\\s+function|function)\\s+${fnName}\\b`).test(indexSrc) ||
    new RegExp(`export\\s*\\{[\\s\\S]*\\b${fnName}\\b[\\s\\S]*\\}`).test(indexSrc);
  if (!exported) {
    errors.push(`Handler "index.${fnName}" is not exported from src/index.js`);
  }
}

console.log('\n=== Official Atlassian Forge Manifest Validation ===');
if (errors.length > 0) {
  for (const err of errors) console.error(`  [✗] ${err}`);
  process.exit(1);
}
console.log(`  [✓] @forge/manifest FullValidationProcessor: PASS (0 errors)`);
console.log(`  [✓] All ${handlers.length} serverless function exports verified in src/index.js\n`);
