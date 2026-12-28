import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

test('Sätteri heading IDs do not prevent Starlight MDX conversion', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const fixture = mkdtempSync(join(root, 'heading-ids-test-'));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  cpSync(join(root, 'test/fixtures/heading-ids'), fixture, { recursive: true });

  const result = spawnSync(process.execPath, [join(root, 'node_modules/astro/bin/astro.mjs'), 'build'], {
    cwd: fixture,
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
    encoding: 'utf8',
    timeout: 120_000,
  });
  assert.equal(result.status, 0, result.error?.message ?? result.stdout + result.stderr);

  const readOutput = (path) => readFileSync(join(fixture, 'dist', path), 'utf8');
  await t.test('custom IDs are valid in HTML and Markdown converts Aside', () => {
    assert.match(readOutput('repro/index.html'), /id="custom-id"/);
    const markdown = readOutput('repro.md');
    assert.match(markdown, /^## My heading$/m);
    assert.match(markdown, /^### \*\*Another heading\*\*$/m);
    assert.match(markdown, /^#### Numeric heading$/m);
    assert.match(markdown, /^#### Spaced heading$/m);
    assert.match(markdown, /^> ### Quoted heading$/m);
    assert.match(markdown, /^> \*\*TIP:\*\*/m);
    assert.match(markdown, /^> Hello$/m);
    assert.doesNotMatch(markdown, /<Aside|^import /m);
  });
  await t.test('literal heading-like examples survive conversion', () => {
    const markdown = readOutput('repro.md');
    assert.match(markdown, /^## Snippet \{#preserve-fence\}$/m);
    assert.match(markdown, /^## Tilde snippet \{#preserve-tilde\}$/m);
    assert.match(markdown, /\x60\{#preserve-inline\}\x60/);
    assert.match(markdown, /\x60\{#preserve-text\}\x60/);
    assert.match(markdown, /\{1 \+ 2\}/);
  });
  await t.test('ordinary MDX and plain Markdown keep existing behavior', () => {
    assert.match(readOutput('control.md'), /^> \*\*NOTE:\*\*/m);
    assert.match(readOutput('plain.md'), /^## Plain heading \{#plain-id\}$/m);
    assert.match(readOutput('plain.md'), /<br>/);
  });
});
