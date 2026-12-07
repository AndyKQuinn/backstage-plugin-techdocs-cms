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
// Tests read Markdown fixtures from disk.
// eslint-disable-next-line no-restricted-imports
import fs from 'fs';
// eslint-disable-next-line no-restricted-imports
import path from 'path';
import type { JSONContent } from '@tiptap/core';
import { getSchema } from '@tiptap/core';
import { parseDocument } from '@backstage-community/plugin-techdocs-cms-common';
import { editorJsonToMarkdown, toEditorModel } from './model';
import { createNormalizer } from './normalize';
import { createCmsExtensions } from './schema';

const extensions = createCmsExtensions();
const schema = getSchema(extensions);
const normalize = createNormalizer(extensions);

const FIXTURES = path.resolve(
  __dirname,
  '../../../techdocs-cms-common/src/markdown/__fixtures__',
);

/** What the editor would report after loading the JSON. */
const load = (json: JSONContent) =>
  schema.nodeFromJSON(json).toJSON() as JSONContent;

function open(source: string) {
  const model = toEditorModel(parseDocument(source), normalize);
  return { model, json: load(model.json) };
}

function mapText(json: JSONContent, fn: (t: string) => string): JSONContent {
  return {
    ...json,
    ...(json.text !== undefined ? { text: fn(json.text) } : {}),
    ...(json.content ? { content: json.content.map(c => mapText(c, fn)) } : {}),
  };
}

describe('editor model', () => {
  const fixtures = fs.readdirSync(FIXTURES).filter(f => f.endsWith('.md'));

  it.each(fixtures)('round-trips %s byte-for-byte through the editor', name => {
    const source = fs.readFileSync(path.join(FIXTURES, name), 'utf8');
    const { model, json } = open(source);
    expect(() => schema.nodeFromJSON(json).check()).not.toThrow();
    expect(editorJsonToMarkdown(model, json)).toBe(source);
  });

  it('re-serializes only the edited block', () => {
    const source =
      '# Title\n\nFirst  paragraph   with *odd*   spacing.\n\nSecond paragraph.\n';
    const { model, json } = open(source);
    const edited = { ...json, content: [...json.content!] };
    edited.content[2] = mapText(edited.content[2], t =>
      t.replace('Second', 'Changed'),
    );
    expect(editorJsonToMarkdown(model, edited)).toBe(
      '# Title\n\nFirst  paragraph   with *odd*   spacing.\n\nChanged paragraph.\n',
    );
  });

  it('keeps marks, links and inline raw source', () => {
    const source =
      'A **bold _and italic_** [link](a.md "T") with <kbd>Ctrl</kbd> and `code`.\n';
    const { model, json } = open(source);
    const edited = mapText(json, t => t.replace('A ', 'An '));
    expect(editorJsonToMarkdown(model, edited)).toBe(
      'An **bold _and italic_** [link](a.md "T") with <kbd>Ctrl</kbd> and `code`.\n',
    );
  });

  it('edits inside an admonition keep sibling blocks byte-identical', () => {
    const source = [
      '!!! warning "Careful"',
      '',
      '    Keep   this   exact.',
      '',
      '    Change this.',
      '',
      'After.',
      '',
    ].join('\n');
    const { model, json } = open(source);
    const adm = json.content![0];
    const edited = {
      ...json,
      content: [
        {
          ...adm,
          content: [
            adm.content![0],
            mapText(adm.content![1], t => t.replace('Change', 'Changed')),
          ],
        },
        json.content![1],
      ],
    };
    expect(editorJsonToMarkdown(model, edited)).toBe(
      source.replace('Change this', 'Changed this'),
    );
  });

  it('appends new blocks with a blank line', () => {
    const source = 'One.\n';
    const { model, json } = open(source);
    const edited = {
      ...json,
      content: [
        ...json.content!,
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'New' }],
        },
        {
          type: 'admonition',
          attrs: { kind: 'tip', marker: '!!!' },
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] },
          ],
        },
      ],
    };
    expect(editorJsonToMarkdown(model, load(edited))).toBe(
      'One.\n\n## New\n\n!!! tip\n\n    Hi\n',
    );
  });

  it('deleting the last block keeps a single final newline', () => {
    const { model, json } = open('One.\n\nTwo.\n');
    expect(
      editorJsonToMarkdown(model, { ...json, content: [json.content![0]] }),
    ).toBe('One.\n');
  });

  it('does not reuse a split block id twice', () => {
    const { model, json } = open('Hello world.\n');
    const p = json.content![0];
    const edited = {
      ...json,
      content: [
        { ...p, content: [{ type: 'text', text: 'Hello' }] },
        { ...p, content: [{ type: 'text', text: 'world.' }] },
      ],
    };
    expect(editorJsonToMarkdown(model, edited)).toBe('Hello\n\nworld.\n');
  });

  it('maps task lists, tables and mermaid', () => {
    const source = [
      '- [x] done',
      '- [ ] todo',
      '',
      '| A | B |',
      '| :- | -: |',
      '| 1 | 2 |',
      '',
      '```mermaid',
      'graph TD; A-->B',
      '```',
      '',
    ].join('\n');
    const { model, json } = open(source);
    expect(json.content!.map(n => n.type)).toEqual([
      'taskList',
      'table',
      'mermaid',
    ]);
    const edited = mapText(
      json,
      t => (({ todo: 'todo!', '1': 'one' } as Record<string, string>)[t] ?? t),
    );
    expect(editorJsonToMarkdown(model, edited)).toBe(
      source
        .replace('todo', 'todo!')
        .replace(
          '| A | B |\n| :- | -: |\n| 1 | 2 |',
          '| A   |  B |\n| :-- | -: |\n| one |  2 |',
        ),
    );
  });
});
