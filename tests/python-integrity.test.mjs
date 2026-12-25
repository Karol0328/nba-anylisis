import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const SCRIPTS_DIR = path.join(ROOT_DIR, 'scripts');

function listPythonFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listPythonFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.py')) {
      results.push(fullPath);
    }
  }
  return results;
}

test('all Python scripts under scripts/ are valid UTF-8 without corruption and compile cleanly', () => {
  const pyFiles = listPythonFiles(SCRIPTS_DIR);
  assert.ok(pyFiles.length > 0, 'Expected at least one .py file under scripts/');

  const decoder = new TextDecoder('utf-8', { fatal: true });

  for (const filePath of pyFiles) {
    const relPath = path.relative(ROOT_DIR, filePath);
    const buf = fs.readFileSync(filePath);

    assert.ok(buf.length > 0, `${relPath} is empty.`);

    let text;
    try {
      text = decoder.decode(buf);
    } catch {
      assert.fail(
        `${relPath} is not valid UTF-8. Restore a clean copy from git history (e.g. git checkout <good-sha> -- ${relPath}).`
      );
    }

    assert.ok(
      !text.includes('\uFFFD') && !text.includes('\0'),
      `${relPath} contains corrupted bytes (U+FFFD replacement char or NUL). ` +
        `This typically happens when an external sync tool corrupts non-TS files. ` +
        `Restore from the last valid commit (e.g. git checkout <good-sha> -- ${relPath}).`
    );

    try {
      execFileSync(
        'python3',
        ['-B', '-c', "import sys; compile(open(sys.argv[1], encoding='utf-8').read(), sys.argv[1], 'exec')", filePath],
        {
          stdio: 'pipe',
          encoding: 'utf8',
        }
      );
    } catch (err) {
      const stderr = err && typeof err === 'object' && 'stderr' in err ? String(err.stderr) : String(err);
      assert.fail(`${relPath} failed Python syntax compilation:\n${stderr}`);
    }
  }
});
