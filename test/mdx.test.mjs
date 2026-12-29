import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanMDX } from '../dist/mdx.js';

test('heading attributes accept classes, compounds, punctuation and nested headings', async () => {
  const source = [
    '## Class {.lead}',
    '### Compound {#custom-id .lead data-toc="false"}',
    '## Version {#v1.2}',
    '## Namespace {#docs:install}',
    '## Data {data-toc=false}',
    "## Quoted value {#quoted title='two words'}",
    '## Bare attributes {foo bar}',
    '## No space{#one}',
    '## **Bold** {#two}',
    '> ## Quote {#quote}',
    '<TabItem label="Linux">\n## Install {#linux-install}\n</TabItem>',
    '    ## Indented {#indented}',
    '## Unicode {#é}',
    'Setext {#underlined}\n===',
  ].join('\n\n');
  const result = await cleanMDX(source);
  for (const heading of ['## Class', '### Compound', '## Version', '## Namespace', '## Data', '## Quoted value', '## Bare attributes', '## No space', '## **Bold**', '> ## Quote', '## Install', '## Indented', '## Unicode', '# Setext']) {
    assert.ok(result.split('\n').includes(heading), result);
  }
  assert.doesNotMatch(result, /\{#|\{\.lead|\{data-toc/);
  assert.match(result, /\*\*Linux:\*\*/);
});

test('valid JavaScript and JSX expressions retain their exact expression value', async () => {
  const source = [
    'export const version = "v1";',
    '## Version {version}',
    '## Numeric {.5}',
    '## Assignment {key="val"}',
    '## Math {1 + 2}',
    '## String {"}"}',
    '## Template ' + '{`{${version}}`}',
    '## Object {({ x: "{" })}',
    '## Regex {/}/.test(version)}',
    '## Regex assignment {match=/}/.test(version)}',
    '## Template assignment {key=`}`}',
    '## Expression with suffix {key="val"}!',
    '## JSX {<span title="}">Hi</span>}',
    '## Comment {/* } */}',
    '<Aside type="tip">\n\nInside {version}\n\n</Aside>',
  ].join('\n\n');
  const result = await cleanMDX(source);
  for (const expression of ['{version}', '{.5}', '{key="val"}', '{1 + 2}', '{"}"}', '{`{${version}}`}', '{({ x: "{" })}', '{/}/.test(version)}', '{match=/}/.test(version)}', '{key=`}`}', '{key="val"}!', '{<span title="}">Hi</span>}']) {
    assert.ok(result.includes(expression), result);
  }
  assert.doesNotMatch(result, /export const|\/\* \} \*\/|<Aside/);
  assert.match(result, /^> \*\*TIP:\*\*/m);
});

test('only a trailing heading expression can be interpreted as attributes', async () => {
  for (const body of [
    'Text {#not-a-heading}',
    '## Heading {#id} text',
    '## Heading {#id} {#other}',
    '## Heading {not an expression +}',
    '## Heading {#id}\n\nText {not valid +}',
    '## Heading {#id}\n\nexport const = 1',
    '## Heading {#id}\n\n<Widget value={1 +} />',
    '## Heading {#id}\n\n<Widget value={} />',
  ]) {
    await assert.rejects(cleanMDX(body), undefined, body);
  }
});

test('fenced and inline literal examples and GFM tables are unchanged', async () => {
  const body = [
    '## With attributes {#id .lead}',
    '```md',
    '## Literal {#not-attributes .lead}',
    '```',
    '',
    '## Inline `{#inline .lead}`',
    '',
    '| Head | Value |',
    '| --- | --- |',
    '| Name | Value |',
  ].join('\n');
  const result = await cleanMDX(body);
  assert.match(result, /^## With attributes$/m);
  assert.match(result, /^## Literal \{#not-attributes \.lead\}$/m);
  assert.match(result, /`\{#inline \.lead\}`/);
  assert.match(result, /\| Head \| Value \|/);
});
