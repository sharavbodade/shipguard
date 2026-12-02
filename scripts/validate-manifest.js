/**
 * Static validator for ShipGuard's Atlassian Forge 2026 `manifest.yml`,
 * `rovo:skill` package (`SKILL.md`), and exported serverless handlers in `src/index.js`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const errors = [];
const checks = [];

function assert(cond, label, detail = '') {
  if (cond) {
    checks.push(`PASS: ${label}`);
  } else {
    errors.push(`FAIL: ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

const manifestPath = path.join(rootDir, 'manifest.yml');
const manifestText = fs.readFileSync(manifestPath, 'utf8');
const indexSrc = fs.readFileSync(path.join(rootDir, 'src/index.js'), 'utf8');

// 1. Runtime check
assert(/name:\s*nodejs24\.x/.test(manifestText), 'Forge runtime uses nodejs24.x');

// 2. app.rovo metadata constraints (tag <= 8, description <= 100, keywords sum <= 50)
const tagMatch = manifestText.match(/rovo:\s*\n\s+tag:\s*(\S+)/);
assert(Boolean(tagMatch), 'app.rovo.tag declared');
if (tagMatch) {
  assert(
    tagMatch[1].length <= 8 && /^[a-zA-Z0-9]+$/.test(tagMatch[1]),
    `app.rovo.tag "${tagMatch[1]}" is alphanumeric and <= 8 chars`
  );
}

const descMatch = manifestText.match(/rovo:[\s\S]*?description:\s*(.+)/);
assert(Boolean(descMatch), 'app.rovo.description declared');
if (descMatch) {
  const desc = descMatch[1].trim().replace(/^["']|["']$/g, '');
  assert(desc.length <= 100, `app.rovo.description length (${desc.length}) <= 100 chars`);
}

const keywordsBlock = manifestText.match(/keywords:\s*\n((?:\s+-\s+\S+\n)+)/);
assert(Boolean(keywordsBlock), 'app.rovo.keywords declared');
if (keywordsBlock) {
  const kws = [...keywordsBlock[1].matchAll(/-\s+(\S+)/g)].map((m) => m[1]);
  const totalLen = kws.join('').length;
  assert(totalLen <= 50, `app.rovo.keywords combined length (${totalLen}) <= 50 chars`);
}

// 3. Required 2026 Codegeist modules present
for (const mod of [
  'jira:projectPage:',
  'jira:issuePanel:',
  'confluence:macro:',
  'trigger:',
  'rovo:agent:',
  'rovo:skill:',
  'rovo:mcp:',
  'action:',
  'function:'
]) {
  assert(manifestText.includes(mod), `Module "${mod.slice(0, -1)}" declared in manifest.yml`);
}

// 4. Validate actionVerb enum values
const verbs = [...manifestText.matchAll(/actionVerb:\s*(\S+)/g)].map((m) => m[1]);
const validVerbs = new Set(['GET', 'CREATE', 'UPDATE', 'DELETE', 'TRIGGER']);
assert(verbs.length === 5, `Found ${verbs.length} Forge action definitions`);
for (const v of verbs) {
  assert(validVerbs.has(v), `actionVerb "${v}" is a valid Forge enum value`);
}

// 5. Verify all manifest function handlers are exported by src/index.js
const handlers = [...manifestText.matchAll(/handler:\s*index\.([a-zA-Z0-9_]+)/g)].map((m) => m[1]);
assert(handlers.length === 7, `Found ${handlers.length} Forge function handler mappings`);
for (const fnName of handlers) {
  const exported =
    new RegExp(`export\\s+(?:const|async\\s+function|function)\\s+${fnName}\\b`).test(indexSrc) ||
    new RegExp(`export\\s*\\{[\\s\\S]*\\b${fnName}\\b[\\s\\S]*\\}`).test(indexSrc);
  assert(exported, `Handler "index.${fnName}" is exported from src/index.js`);
}

// 6. Verify rovo:skill directory, SKILL.md, and frontmatter name match
const skillDirMatch = manifestText.match(/rovo:skill:[\s\S]*?dir:\s*(\S+)/);
assert(Boolean(skillDirMatch), 'rovo:skill source.dir declared');
if (skillDirMatch) {
  const relDir = skillDirMatch[1].trim();
  const fullSkillDir = path.join(rootDir, relDir);
  const skillMdPath = path.join(fullSkillDir, 'SKILL.md');
  assert(fs.existsSync(skillMdPath), `SKILL.md exists at ${relDir}/SKILL.md`);
  if (fs.existsSync(skillMdPath)) {
    const skillMd = fs.readFileSync(skillMdPath, 'utf8');
    const nameMatch = skillMd.match(/^---[\s\S]*?name:\s*(\S+)[\s\S]*?---/);
    const dirName = path.basename(fullSkillDir);
    assert(
      nameMatch && nameMatch[1] === dirName,
      `SKILL.md frontmatter name ("${nameMatch?.[1]}") matches directory name ("${dirName}")`
    );
  }
}

// 7. Verify required scopes
for (const scope of ['storage:app', 'read:jira-work', 'write:jira-work', 'read:page:confluence', 'read:graph:issue:jira']) {
  assert(manifestText.includes(scope), `Required permission scope "${scope}" declared`);
}

// 8. Verify conversationStarters count <= 3
const startersBlock = manifestText.match(/conversationStarters:\s*\n((?:\s+-\s+.+\n)+)/);
if (startersBlock) {
  const count = startersBlock[1].trim().split('\n').length;
  assert(count >= 1 && count <= 3, `rovo:agent conversationStarters count (${count}) is within 1..3`);
}

console.log('\n=== ShipGuard Forge Manifest Validation ===');
for (const c of checks) console.log(`  [✓] ${c}`);
if (errors.length > 0) {
  console.error('\nValidation Errors:');
  for (const e of errors) console.error(`  [✗] ${e}`);
  process.exit(1);
}
console.log(`\nAll ${checks.length} manifest & handler checks passed!\n`);
