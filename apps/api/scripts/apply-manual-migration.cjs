/**
 * Temporary applier for the AI platform foundation migration.
 * The SQL is fully idempotent (CREATE ... IF NOT EXISTS, drop-then-add FKs).
 * Bookkeeping mirrors the project's manual-migration convention.
 */
require('reflect-metadata');
require('../src/env-bootstrap');
const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');

const NAME = process.argv[2] || '20261221210000_ai_platform_foundation';

function splitStatements(sql) {
  const statements = [];
  let current = [];
  let inDollar = false;
  for (const rawLine of sql.split(/\r?\n/)) {
    const line = rawLine;
    const trimmed = line.trim();
    if (trimmed.startsWith('--') && current.length === 0) continue;
    current.push(line);
    const dollarHits = (line.match(/\$\$/g) || []).length;
    if (dollarHits % 2 === 1) inDollar = !inDollar;
    if (!inDollar && trimmed.endsWith(';')) {
      statements.push(current.join('\n'));
      current = [];
    }
  }
  if (current.join('').trim()) statements.push(current.join('\n'));
  return statements
    .map((s) => s.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').trim())
    .filter((s) => s.length > 0 && s !== ';');
}

(async () => {
  const prisma = new PrismaClient();
  try {
    const sql = fs.readFileSync(path.join(__dirname, '..', 'prisma', 'migrations', NAME, 'migration.sql'), 'utf8');
    const statements = splitStatements(sql);
    console.log(`Applying ${statements.length} statements for ${NAME}...`);
    let applied = 0;
    for (const statement of statements) {
      try {
        await prisma.$executeRawUnsafe(statement);
        applied += 1;
      } catch (error) {
        console.error(`FAILED statement:\n${statement.slice(0, 200)}\n-> ${error.message}`);
        process.exitCode = 1;
        return;
      }
    }
    await prisma.$executeRawUnsafe(
      `INSERT INTO "_schoolma_manual_migrations" (name, applied_at) VALUES ($1, NOW())
       ON CONFLICT (name) DO UPDATE SET applied_at = NOW()`,
      NAME,
    );
    const tables = await prisma.$queryRawUnsafe(
      `SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND (table_name LIKE 'ai_%' OR table_name LIKE 'teaching_%') ORDER BY table_name`,
    );
    console.log(`Applied ${applied}/${statements.length} statements. Tables now present:`, tables.map((t) => t.table_name).join(', '));
  } finally {
    await prisma.$disconnect();
  }
})().catch((error) => {
  console.error('Apply failed:', error.message);
  process.exit(1);
});
