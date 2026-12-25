import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'public']);

function walkFiles(dir, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(fullPath, results);
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

test('source filenames contain only ASCII characters (prevents full-width typos like ＭarketOddsTable.tsx)', () => {
  const files = walkFiles(ROOT_DIR);
  const violations = [];

  for (const filePath of files) {
    const relPath = path.relative(ROOT_DIR, filePath);
    if (!/^[\x20-\x7E]+$/.test(relPath)) {
      const badChars = [...relPath]
        .filter((ch) => ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) > 0x7e)
        .map((ch) => `'${ch}' (U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')})`)
        .join(', ');
      violations.push(`${relPath} contains non-ASCII character(s): ${badChars}. Rename using ASCII characters only.`);
    }
  }

  assert.equal(violations.length, 0, violations.join('\n'));
});

test('no orphaned src/ mirror directory or duplicate component files', () => {
  const srcDir = path.join(ROOT_DIR, 'src');
  if (fs.existsSync(srcDir)) {
    const srcFiles = walkFiles(srcDir).map((f) => path.relative(ROOT_DIR, f));
    assert.fail(
      `Found orphaned src/ directory containing:\n  - ${srcFiles.join('\n  - ')}\n` +
        `This project uses root-level App.tsx, components/, and services/. Move needed files to root directories and delete src/.`
    );
  }

  const componentsDir = path.join(ROOT_DIR, 'components');
  if (fs.existsSync(componentsDir)) {
    const seen = new Map();
    for (const filePath of walkFiles(componentsDir)) {
      const base = path.basename(filePath).toLowerCase();
      const relPath = path.relative(ROOT_DIR, filePath);
      if (seen.has(base)) {
        assert.fail(
          `Duplicate component filename (case-insensitive): ${seen.get(base)} and ${relPath}. Keep only one canonical file.`
        );
      }
      seen.set(base, relPath);
    }
  }
});

test('relative imports in TypeScript files resolve with exact case-sensitive paths', () => {
  const files = walkFiles(ROOT_DIR).filter((f) => {
    const ext = path.extname(f);
    return ext === '.ts' || ext === '.tsx';
  });

  const importRe = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.[^'"]+)['"]/g;
  const violations = [];

  for (const filePath of files) {
    const content = fs.readFileSync(filePath, 'utf8');
    const dir = path.dirname(filePath);
    let match;
    while ((match = importRe.exec(content)) !== null) {
      const specifier = match[1];
      const baseTarget = path.resolve(dir, specifier);
      const candidates = [
        baseTarget,
        ...['.ts', '.tsx', '.js', '.mjs'].map((ext) => baseTarget + ext),
        ...['.ts', '.tsx', '.js', '.mjs'].map((ext) => path.join(baseTarget, `index${ext}`)),
      ];

      const exactMatch = candidates.some((candidate) => {
        if (!fs.existsSync(candidate)) return false;
        const parentDir = path.dirname(candidate);
        const fileName = path.basename(candidate);
        return fs.readdirSync(parentDir).includes(fileName);
      });

      if (!exactMatch) {
        const relFile = path.relative(ROOT_DIR, filePath);
        violations.push(
          `${relFile} imports '${specifier}', which does not resolve to an exact case-matching file on disk.`
        );
      }
    }
  }

  assert.equal(violations.length, 0, violations.join('\n'));
});
