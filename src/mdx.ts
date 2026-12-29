import { parse } from 'acorn';
import { mdxExpression } from 'micromark-extension-mdx-expression';
import { markdownLineEnding, markdownSpace } from 'micromark-util-character';
import type { Code, Construct, State, Token } from 'micromark-util-types';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkMdx from 'remark-mdx';
import { gfmTable } from 'micromark-extension-gfm-table';
import { gfmTableFromMarkdown, gfmTableToMarkdown } from 'mdast-util-gfm-table';
import remarkStringify from 'remark-stringify';
import { visit } from 'unist-util-visit';

// GFM tables only (not the full remark-gfm preset), so tables round-trip instead of being
// escaped as text, without strikethrough escaping "~" or bare URLs turning into [url](url).
function remarkGfmTables(this: any) {
  const data = this.data();
  (data.micromarkExtensions ??= []).push(gfmTable());
  (data.fromMarkdownExtensions ??= []).push(gfmTableFromMarkdown());
  (data.toMarkdownExtensions ??= []).push(gfmTableToMarkdown({ tablePipeAlign: false }));
}

// Sätteri accepts a heading suffix with ID/class shorthand or HTML-style
// attribute names and values. Try JavaScript first for ambiguous tokens, as
// Sätteri's MDX parser does ({version}, {.5}, {key="value"} are expressions).
const attributeToken = /[#.][^\s{}"'<>]+|[A-Za-z_:][\w:.-]*(?:=(?:"[^"{}\r\n]*"|'[^'{}\r\n]*'|[^\s{}"'<>`]+))?/;
const attributeList = new RegExp(`^(?:${attributeToken.source})(?:[ \\t]+(?:${attributeToken.source}))*$`);

function isHeadingAttributes(value: string): boolean {
  const trimmed = value.trim();
  if (!attributeList.test(trimmed)) return false;
  // ID shorthand and non-numeric class shorthand cannot start a JS
  // expression. Only ambiguous attribute-shaped tokens need an Acorn check.
  if (trimmed[0] === '#' || /^\.[^0-9]/.test(trimmed)) return true;
  try {
    parse('(' + value + '\n)', { ecmaVersion: 2024, sourceType: 'module' });
    return false;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return true;
  }
}

// Limit the no-Acorn MDX expression tokenizer to attribute-shaped text.
// Ordinary MDX still uses remark-mdx's Acorn tokenizer (including its
// handling of braces in JS strings, comments, templates and regex literals).
// The lookahead is reverted by micromark before either construct is tried.
const attributeProbe: Construct = {
  tokenize(effects, ok, nok) {
    const self = this;
    let token: Token;
    return start;

    function start(code: Code) {
      token = effects.enter('mdxTextExpression');
      effects.consume(code);
      return scan;
    }

    function scan(code: Code): ReturnType<State> {
      if (code === null || markdownLineEnding(code) || code === 123) return nok(code);
      effects.consume(code);
      if (code !== 125) return scan;
      effects.exit('mdxTextExpression');
      return isHeadingAttributes(self.sliceSerialize(token).slice(1, -1)) ? after : nok;
    }

    // A heading attribute group is a line suffix. Checking the remaining
    // whitespace also prevents stealing the first brace of a JS regex or
    // string expression whose actual closing brace is later on the line.
    function after(code: Code): ReturnType<State> {
      if (code === null || markdownLineEnding(code)) return ok(code);
      if (!markdownSpace(code)) return nok(code);
      effects.consume(code);
      return after;
    }
  }
};

function remarkHeadingAttributes(this: any) {
  const relaxed = mdxExpression().text![123]!;
  const construct: Construct = {
    tokenize(effects, ok, nok) {
      return effects.check(attributeProbe, effects.attempt(relaxed, ok, nok), nok);
    }
  };
  (this.data().micromarkExtensions ??= []).push({ text: { 123: construct } });
}

// Function to clean Astro/MDX components using a proper AST-based Remark parser/transformer
export async function cleanMDX(body: string): Promise<string> {
  const processor = unified()
    .use(remarkParse)
    .use(remarkMdx)
    .use(remarkHeadingAttributes)
    .use(remarkGfmTables)
    .use(() => (tree: any) => {
      // Only the trailing expression of a heading may use the relaxed
      // syntax. All normal MDX expressions have an Acorn ESTree result.
      visit(tree, 'heading', (heading: any) => {
        const last = heading.children.at(-1);
        if (last?.type !== 'mdxTextExpression' || last.data?.estree) return;
        heading.children.pop();
        const previous = heading.children.at(-1);
        if (previous?.type === 'text') {
          previous.value = previous.value.trimEnd();
          if (!previous.value) heading.children.pop();
        }
      });
      visit(tree, 'mdxTextExpression', (node: any) => {
        if (!node.data?.estree) throw new SyntaxError('Heading attributes are only valid at the end of a heading');
      });

      // 1. Remove ES module import/export nodes (mdxjsEsm)
      tree.children = tree.children.filter((node: any) => node.type !== 'mdxjsEsm');

      // 2. Transform JSX elements and expressions
      visit(tree, (node: any, index: number | undefined, parent: any) => {
        if (index === undefined || !parent) return;

        // Strip JSX comments ({/* comment */})
        if (node.type === 'mdxFlowExpression' || node.type === 'mdxTextExpression') {
          if (node.value && node.value.trim().startsWith('/*') && node.value.trim().endsWith('*/')) {
            parent.children.splice(index, 1);
            return index;
          }
        }

        if (node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') {
          const name = node.name;
          const attrs: Record<string, any> = {};
          if (node.attributes) {
            for (const attr of node.attributes) {
              if (attr.type === 'mdxJsxAttribute') {
                attrs[attr.name] = attr.value;
              }
            }
          }

          if (name === 'Tabs' || name === 'CardGrid') {
            // Replace with its children directly
            parent.children.splice(index, 1, ...node.children);
            return index; // Re-evaluate from the same index
          }

          if (name === 'TabItem') {
            const label = attrs.label || 'Option';
            // Convert TabItem to a bold label followed by its children
            const titleNode = {
              type: 'paragraph',
              children: [{ type: 'strong', children: [{ type: 'text', value: label + ':' }] }]
            };
            parent.children.splice(index, 1, titleNode, ...node.children);
            return index;
          }

          if (name === 'Aside') {
            const type = (attrs.type || 'note').toUpperCase();
            // Wrap all children of Aside in blockquote nodes
            const blockquoteChildren = [
              {
                type: 'paragraph',
                children: [{ type: 'strong', children: [{ type: 'text', value: type + ':' }] }]
              },
              ...node.children
            ];
            const blockquoteNode = {
              type: 'blockquote',
              children: blockquoteChildren
            };
            parent.children.splice(index, 1, blockquoteNode);
            return index;
          }

          if (name === 'Card' || name === 'LinkCard') {
            const title = attrs.title || 'Card';
            const headingNode = {
              type: 'heading',
              depth: 3,
              children: [{ type: 'text', value: title }]
            };
            parent.children.splice(index, 1, headingNode, ...node.children);
            return index;
          }

          // For any other capitalized custom component (e.g. Steps), just replace with its children
          if (name && name[0] === name[0].toUpperCase()) {
            parent.children.splice(index, 1, ...node.children);
            return index;
          }
        }
      });
    })
    .use(remarkStringify);

  return (await processor.process(body)).toString();
}
