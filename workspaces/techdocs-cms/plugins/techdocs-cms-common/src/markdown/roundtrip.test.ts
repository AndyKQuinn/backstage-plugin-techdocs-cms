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
import fs from 'fs';
import path from 'path';
import type { Paragraph, List } from 'mdast';
import { parseDocument } from './parse';
import { serializeDocument } from './serialize';
import type { DocBlock, MdDocument } from './types';

const FIXTURES = path.join(__dirname, '__fixtures__');
const fixtures = fs
  .readdirSync(FIXTURES)
  .filter(f => f.endsWith('.md'))
  .map(f => [f, fs.readFileSync(path.join(FIXTURES, f), 'utf8')] as const);

function markAllDirty(blocks: DocBlock[]) {
  for (const b of blocks) {
    b.dirty = true;
    if (b.type === 'admonition') markAllDirty(b.children);
    if (b.type === 'tabs') b.tabs.forEach(t => markAllDirty(t.children));
  }
}

/** Structure without source positions, for comparing two parses. */
function shape(doc: MdDocument): unknown {
  return JSON.parse(
    JSON.stringify(doc.blocks, (key, value) =>
      ['position', 'raw', 'trailing', 'dirty', 'leading', 'spread'].includes(
        key,
      )
        ? undefined
        : value,
    ),
  );
}

describe('round-trip', () => {
  it('has a fixture corpus', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(10);
  });

  it.each(fixtures)('%s is byte-identical when unedited', (_name, src) => {
    expect(serializeDocument(parseDocument(src))).toBe(src);
  });

  it.each(fixtures)(
    '%s re-serializes every block to the same structure',
    (_name, src) => {
      const doc = parseDocument(src);
      markAllDirty(doc.blocks);
      if (doc.frontMatter) doc.frontMatter.dirty = true;
      const out = serializeDocument(doc);
      expect(shape(parseDocument(out))).toEqual(shape(parseDocument(src)));
    },
  );
});

describe('parseDocument', () => {
  const get = (name: string) =>
    parseDocument(fixtures.find(([n]) => n === name)![1]);

  it('finds admonitions, details and nesting', () => {
    const doc = get('admonitions.md');
    const adms = doc.blocks.filter(b => b.type === 'admonition');
    expect(
      adms.map(a => a.type === 'admonition' && [a.marker, a.kind, a.title]),
    ).toEqual([
      ['!!!', 'note', undefined],
      ['!!!', 'warning', 'Careful now'],
      ['!!!', 'tip', ''],
      ['???', 'info', 'Collapsed'],
      ['???+', 'example', 'Open by default'],
    ]);
    const last = adms[4];
    expect(last.type === 'admonition' && last.classes).toEqual([
      'inline',
      'end',
    ]);
    expect(
      last.type === 'admonition' && last.children.map(c => c.type),
    ).toEqual(['markdown', 'admonition']);
  });

  it('groups tabs and honours ===! and ===+', () => {
    const doc = get('tabs.md');
    const groups = doc.blocks.filter(b => b.type === 'tabs');
    expect(groups).toHaveLength(2);
    expect(
      groups.map(g => g.type === 'tabs' && g.tabs.map(t => t.label)),
    ).toEqual([
      ['macOS', 'Linux'],
      ['New group', 'Active'],
    ]);
    const second = groups[1];
    expect(second.type === 'tabs' && second.newGroup).toBe(true);
    expect(second.type === 'tabs' && second.tabs[1].active).toBe(true);
  });

  it('does not find containers inside code fences', () => {
    const doc = get('fences.md');
    expect(doc.blocks.map(b => b.type)).toEqual([
      'markdown',
      'markdown',
      'markdown',
      'markdown',
      'markdown',
    ]);
  });

  it('keeps unknown syntax as opaque blocks', () => {
    const doc = get('opaque.md');
    expect(
      doc.blocks
        .filter(b => b.type === 'opaque')
        .map(b => b.type === 'opaque' && b.reason),
    ).toEqual([
      'macro',
      'snippet',
      'html',
      'definition-list',
      'math',
      'macro',
      'abbreviation',
    ]);
  });

  it('treats containers of disabled extensions as opaque', () => {
    const src = fixtures.find(([n]) => n === 'tabs.md')![1];
    const doc = parseDocument(src, { markdownExtensions: ['admonition'] });
    expect(doc.blocks.filter(b => b.type === 'opaque')).toHaveLength(4);
    expect(serializeDocument(doc)).toBe(src);
  });

  it('reads front matter', () => {
    const doc = get('frontmatter.md');
    expect(doc.frontMatter?.yaml).toContain('title: Front matter page');
    expect(doc.blocks[0].type).toBe('markdown');
  });

  it('detects CRLF and list style', () => {
    expect(get('crlf.md').style.eol).toBe('\r\n');
    const gfmStyle = get('gfm.md').style;
    expect(gfmStyle.bullet).toBe('-');
    expect(gfmStyle.emphasis).toBe('_');
    expect(gfmStyle.strong).toBe('_');
  });
});

describe('minimal diff', () => {
  it('changes only the edited paragraph', () => {
    const paragraphs = Array.from(
      { length: 60 },
      (_, i) => `Paragraph ${i} has *some* text.\nIt spans two lines.`,
    );
    const src = `# Big page\n\n${paragraphs.join('\n\n')}\n`;
    const doc = parseDocument(src);
    const target = doc.blocks[3];
    if (target.type !== 'markdown') throw new Error('expected markdown');
    const para = target.node as Paragraph;
    const first = para.children[0];
    if (first.type !== 'text') throw new Error('expected text');
    first.value = first.value.replace('has', 'now has');
    target.dirty = true;

    const before = src.split('\n');
    const after = serializeDocument(doc).split('\n');
    expect(after).toHaveLength(before.length);
    const changed = before
      .map((line, i) => (line === after[i] ? -1 : i))
      .filter(i => i >= 0);
    expect(changed).toEqual([8]);
    expect(after[8]).toBe('Paragraph 2 now has *some* text.');
  });

  it('writes new list items in the document style', () => {
    const src = '# List\n\n* one\n* two\n';
    const doc = parseDocument(src);
    const block = doc.blocks[1];
    if (block.type !== 'markdown') throw new Error('expected markdown');
    const list = block.node as List;
    list.children.push({
      type: 'listItem',
      spread: false,
      children: [
        { type: 'paragraph', children: [{ type: 'text', value: 'three' }] },
      ],
    });
    block.dirty = true;
    expect(serializeDocument(doc)).toBe('# List\n\n* one\n* two\n* three\n');
  });

  it('serializes new admonitions as !!! with an indented body', () => {
    const doc = parseDocument('# Page\n');
    doc.blocks.push({
      type: 'admonition',
      marker: '!!!',
      kind: 'note',
      classes: [],
      children: [
        {
          type: 'markdown',
          node: {
            type: 'paragraph',
            children: [{ type: 'text', value: 'Hi' }],
          },
        },
      ],
    });
    expect(serializeDocument(doc)).toBe('# Page\n\n!!! note\n    Hi\n');
  });
});
