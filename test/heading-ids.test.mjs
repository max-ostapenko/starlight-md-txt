import { test } from 'node:test';
import assert from 'node:assert/strict';
import { constants, cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

test('Sätteri heading IDs do not prevent Starlight MDX conversion', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const temp = mkdtempSync(join(tmpdir(), 'starlight-md-txt-heading-ids-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const fixture = join(temp, 'site');
  cpSync(join(root, 'test/fixtures/heading-ids'), fixture, { recursive: true });
  // Reproduce the repository's workspace layout outside its working tree.
  // Astro/Vite uses dependency paths for virtual style-module metadata; a
  // symlink to the original node_modules from an external root is not enough.
  // Use reflinks where supported and preserve the relative workspace links.
  cpSync(join(root, 'node_modules'), join(temp, 'node_modules'), {
    recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE,
  });
  cpSync(join(root, 'package.json'), join(temp, 'package.json'));
  cpSync(join(root, 'dist'), join(temp, 'dist'), { recursive: true });

  const result = spawnSync(process.execPath, [join(temp, 'node_modules/astro/bin/astro.mjs'), 'build'], {
    cwd: fixture,
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
    encoding: 'utf8',
    timeout: 120_000,
  });
  assert.equal(result.status, 0, result.error?.message ?? result.stdout + result.stderr);

  const readOutput = (path) => readFileSync(join(fixture, 'dist', path), 'utf8');
  await t.test('custom IDs are valid in HTML and Markdown converts Aside', () => {
    const html = readOutput('repro/index.html');
    assert.match(html, /id="custom-id"/);
    assert.match(html, /id="v1\.2"/);
    assert.match(html, /id="docs:install"/);
    assert.match(html, /id="compound-id"/);
    assert.match(html, /class="[^"]*lead[^"]*"/);
    assert.match(html, /data-toc="false"/);
    assert.match(html, /id="linux-install"/);
    assert.match(html, /id="indented-id"/);
    const markdown = readOutput('repro.md');
    assert.match(markdown, /^## My heading$/m);
    assert.match(markdown, /^### \*\*Another heading\*\*$/m);
    assert.match(markdown, /^#### Numeric heading$/m);
    assert.match(markdown, /^#### Spaced heading$/m);
    assert.match(markdown, /^> ### Quoted heading$/m);
    assert.match(markdown, /^## Class heading$/m);
    assert.match(markdown, /^## Compound heading$/m);
    assert.match(markdown, /^## Dot heading$/m);
    assert.match(markdown, /^## Colon heading$/m);
    assert.match(markdown, /^## Install$/m);
    assert.match(markdown, /^## Indented heading$/m);
    assert.match(markdown, /^## Expression heading \{version\}$/m);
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
