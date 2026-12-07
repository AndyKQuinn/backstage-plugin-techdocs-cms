/*
 * Copyright 2026 The Backstage Authors
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import type { Root } from 'mdast';
import { gfmToMarkdown } from 'mdast-util-gfm';
import { toMarkdown } from 'mdast-util-to-markdown';
import type {
  AdmonitionBlock,
  DocBlock,
  MarkdownStyle,
  MdDocument,
  TabsBlock,
} from './types';

const INDENT = '    ';

function normalizeEol(text: string, eol: string): string {
  const lf = text.replace(/\r\n/g, '\n');
  return eol === '\n' ? lf : lf.replace(/\n/g, eol);
}

function indent(text: string, eol: string): string {
  return text
    .split(/\r?\n/)
    .map(line => (line === '' ? '' : INDENT + line))
    .join(eol);
}

/**
 * Writes one mdast node as Markdown in the document's style.
 *
 * @public
 */
export function stringifyMarkdownNode(
  node: Root['children'][number],
  style: MarkdownStyle,
): string {
  const out = toMarkdown(
    { type: 'root', children: [node] },
    {
      extensions: [gfmToMarkdown()],
      bullet: style.bullet,
      bulletOther: style.bullet === '-' ? '*' : '-',
      emphasis: style.emphasis,
      strong: style.strong,
      fence: style.fence,
      fences: true,
      rule: style.rule,
      listItemIndent: style.listItemIndent,
    },
  );
  return normalizeEol(out.replace(/\n+$/, ''), style.eol);
}

function isClean(block: { raw?: string; dirty?: boolean }): block is {
  raw: string;
} {
  return block.raw !== undefined && !block.dirty;
}

function serializeAdmonition(block: AdmonitionBlock, style: MarkdownStyle) {
  const parts = [block.marker, block.kind, ...block.classes];
  let header = parts.join(' ');
  if (block.title !== undefined) {
    header += ` "${block.title.replace(/"/g, '\\"')}"`;
  }
  const body = serializeBlockList(
    block.leading ?? '',
    block.children,
    style,
    false,
  );
  return body ? header + style.eol + indent(body, style.eol) : header;
}

function serializeTabs(block: TabsBlock, style: MarkdownStyle) {
  const eol = style.eol;
  return block.tabs
    .map((tab, i) => {
      const flags =
        (i === 0 && block.newGroup ? '!' : '') + (tab.active ? '+' : '');
      const header = `===${flags} "${tab.label.replace(/"/g, '\\"')}"`;
      const body = serializeBlockList(
        tab.leading ?? eol,
        tab.children,
        style,
        false,
      );
      const isLast = i === block.tabs.length - 1;
      const sep = isLast ? '' : tab.trailing ?? eol + eol;
      return (body ? header + eol + indent(body, eol) : header) + sep;
    })
    .join('');
}

/**
 * Writes one block. Unchanged blocks return their original source.
 *
 * @public
 */
export function serializeBlock(block: DocBlock, style: MarkdownStyle): string {
  if (isClean(block)) return block.raw;
  switch (block.type) {
    case 'markdown':
      return stringifyMarkdownNode(block.node, style);
    case 'opaque':
      return normalizeEol(block.source, style.eol);
    case 'admonition':
      return serializeAdmonition(block, style);
    case 'tabs':
      return serializeTabs(block, style);
    default:
      throw new Error(`Unknown block type ${(block as DocBlock).type}`);
  }
}

function serializeBlockList(
  leading: string,
  blocks: DocBlock[],
  style: MarkdownStyle,
  topLevel: boolean,
): string {
  const eol = style.eol;
  let out = leading;
  blocks.forEach((block, i) => {
    const isLast = i === blocks.length - 1;
    out += serializeBlock(block, style);
    const next = blocks[i + 1];
    const nextIsNew = next !== undefined && next.raw === undefined;
    if (
      block.trailing !== undefined &&
      !(nextIsNew && (block.trailing.match(/\n/g) ?? []).length < 2)
    ) {
      out += block.trailing;
    } else if (isLast) {
      out += topLevel ? eol : '';
    } else {
      out += eol + eol;
    }
  });
  return out;
}

/**
 * Writes a document back to Markdown. Unchanged blocks keep their exact
 * original bytes; only blocks marked `dirty` (or new) are re-serialized.
 *
 * @public
 */
export function serializeDocument(doc: MdDocument): string {
  const eol = doc.style.eol;
  let out = '';
  if (doc.frontMatter) {
    const fm = doc.frontMatter;
    if (isClean(fm)) {
      out += fm.raw;
    } else {
      const yaml = fm.yaml.replace(/\s+$/, '');
      out += `---${eol}${normalizeEol(yaml, eol)}${yaml ? eol : ''}---`;
    }
    out += fm.trailing ?? eol + eol;
  }
  out += serializeBlockList(doc.leading, doc.blocks, doc.style, true);
  return out;
}
