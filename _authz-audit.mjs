import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'apps/api/src';
const VERB = /@(Get|Post|Put|Patch|Delete|All)\s*\(([^)]*)\)/;
const SIGNATURE = /^\s{2}(?:public\s+|private\s+|protected\s+)?(?:async\s+)?[A-Za-z_]\w*\s*\(/;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) walk(full, out);
    else if (entry.endsWith('.controller.ts')) out.push(full);
  }
  return out;
}

const rows = [];
for (const file of walk(ROOT)) {
  const src = readFileSync(file, 'utf8');
  if (!/@Controller\s*\(/.test(src)) continue;
  const lines = src.split('\n');

  const classIdx = lines.findIndex((l) => /export\s+class\s+\w+/.test(l));
  let classLevelRoles = false;
  for (let i = 0; i < (classIdx === -1 ? lines.length : classIdx); i++) {
    if (/@Roles\s*\(/.test(lines[i])) classLevelRoles = true;
  }

  // Walk method signatures; the decorator block is everything since the previous signature.
  const signatureIndexes = [];
  for (let i = classIdx === -1 ? 0 : classIdx; i < lines.length; i++) {
    if (SIGNATURE.test(lines[i])) signatureIndexes.push(i);
  }

  const methods = [];
  for (let s = 0; s < signatureIndexes.length; s++) {
    const sigIdx = signatureIndexes[s];
    const start = s === 0 ? (classIdx === -1 ? 0 : classIdx) : signatureIndexes[s - 1] + 1;
    const block = lines.slice(start, sigIdx + 1).join('\n');
    const verbMatch = VERB.exec(block);
    if (!verbMatch) continue;
    const guarded = /@Roles\s*\(/.test(block) || classLevelRoles;
    const otherGuard = /@Public\s*\(|@SkipTenant|@AllowAnonymous|@UseGuards\([^)]*(Webhook|Device|ApiKey|Service)/i.test(block);
    if (!guarded && !otherGuard) {
      methods.push({
        verb: verbMatch[1].toUpperCase(),
        path: verbMatch[2].trim().replace(/^['"`]|['"`]$/g, ''),
        line: sigIdx + 1,
      });
    }
  }

  if (methods.length) rows.push({ file: file.replace(/\\/g, '/'), classLevelRoles, methods });
}

rows.sort((a, b) => b.methods.length - a.methods.length);
let total = 0;
for (const row of rows) {
  total += row.methods.length;
  console.log(`${row.methods.length}\t${row.file}`);
  for (const m of row.methods) console.log(`\t${m.verb} ${m.path || '(bare)'} @${m.line}`);
}
console.log(`\nFILES: ${rows.length}  ROUTES WITHOUT @Roles: ${total}`);
