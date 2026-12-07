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
import { diffPageSources } from './blocks';
import { mergeText, resolveConflicts } from './merge';
import { diffNavTrees } from './nav';
import type { NavTree } from '../types';

describe('diffPageSources', () => {
  it('marks a reworded paragraph as a word-level change', () => {
    const { blocks } = diffPageSources(
      '# T\n\nYou must restart the app.\n\nOther.\n',
      '# T\n\nYou should restart the app.\n\nOther.\n',
    );
    expect(blocks.map(b => b.op)).toEqual(['equal', 'change', 'equal']);
    const change = blocks[1];
    if (change.op !== 'change') throw new Error();
    expect(change.text?.filter(p => p.removed).map(p => p.value)).toEqual([
      'must',
    ]);
    expect(change.text?.filter(p => p.added).map(p => p.value)).toEqual([
      'should',
    ]);
  });

  it('reports inserts and deletes', () => {
    const { blocks } = diffPageSources(
      '# T\n\nA.\n\nB.\n',
      '# T\n\nB.\n\n```js\nx\n```\n',
    );
    expect(blocks.map(b => b.op)).toEqual([
      'equal',
      'delete',
      'equal',
      'insert',
    ]);
  });

  it('diffs inside changed admonitions', () => {
    const { blocks } = diffPageSources(
      '!!! note\n    One.\n\n    Two.\n',
      '!!! note\n    One.\n\n    Two changed.\n',
    );
    const change = blocks[0];
    if (change.op !== 'change') throw new Error();
    expect(change.children?.map(c => c.op)).toEqual(['equal', 'change']);
  });

  it('shows opaque block changes as source diffs', () => {
    const { blocks } = diffPageSources('{{ a }}\n', '{{ b }}\n');
    const change = blocks[0];
    if (change.op !== 'change') throw new Error();
    expect(change.text).toBeUndefined();
    expect(change.source.some(p => p.added)).toBe(true);
  });

  it('reports front matter changes', () => {
    const r = diffPageSources(
      '---\ntitle: A\n---\n\nx\n',
      '---\ntitle: B\n---\n\nx\n',
    );
    expect(r.frontMatter?.some(p => p.added && p.value.includes('B'))).toBe(
      true,
    );
  });
});

describe('mergeText', () => {
  const base = 'para one\n\npara two\n\npara three\n';

  it('merges changes to different paragraphs', () => {
    const r = mergeText(
      base,
      'para one UPSTREAM\n\npara two\n\npara three\n',
      'para one\n\npara two\n\npara three MINE\n',
    );
    expect(r).toEqual({
      clean: true,
      content: 'para one UPSTREAM\n\npara two\n\npara three MINE\n',
    });
  });

  it('reports a conflict on the same paragraph and resolves it', () => {
    const r = mergeText(
      base,
      'para one\n\npara two theirs\n\npara three\n',
      'para one\n\npara two mine\n\npara three\n',
    );
    if (r.clean) throw new Error('expected conflict');
    const conflicts = r.chunks.filter(c => c.kind === 'conflict');
    expect(conflicts).toEqual([
      {
        kind: 'conflict',
        base: ['para two'],
        theirs: ['para two theirs'],
        mine: ['para two mine'],
      },
    ]);
    expect(resolveConflicts(r.chunks, ['theirs'])).toBe(
      'para one\n\npara two theirs\n\npara three\n',
    );
    expect(resolveConflicts(r.chunks, [{ custom: 'para two both' }])).toBe(
      'para one\n\npara two both\n\npara three\n',
    );
    expect(() => resolveConflicts(r.chunks, [])).toThrow();
  });

  it('short-circuits trivial cases', () => {
    expect(mergeText('a', 'a', 'b')).toEqual({ clean: true, content: 'b' });
    expect(mergeText('a', 'b', 'a')).toEqual({ clean: true, content: 'b' });
  });
});

describe('diffNavTrees', () => {
  const before: NavTree = {
    strategy: 'literate-nav',
    editable: true,
    items: [
      { kind: 'page', title: 'Home', path: 'index.md' },
      {
        kind: 'section',
        title: 'Guides',
        children: [
          { kind: 'page', title: 'FAQ', path: 'faq.md' },
          { kind: 'page', title: 'Setup', path: 'setup.md' },
        ],
      },
      { kind: 'section', title: 'Reference', children: [] },
    ],
  };

  it('finds moves, renames, additions and removals', () => {
    const after: NavTree = {
      ...before,
      items: [
        { kind: 'page', title: 'Start here', path: 'index.md' },
        {
          kind: 'section',
          title: 'Guides',
          children: [{ kind: 'page', title: 'New', path: 'new.md' }],
        },
        {
          kind: 'section',
          title: 'Reference',
          children: [{ kind: 'page', title: 'FAQ', path: 'faq.md' }],
        },
      ],
    };
    const changes = diffNavTrees(before, after);
    expect(changes).toEqual(
      expect.arrayContaining([
        { op: 'renamed', key: 'page:index.md', from: 'Home', to: 'Start here' },
        {
          op: 'moved',
          key: 'page:faq.md',
          title: 'FAQ',
          from: ['Guides'],
          to: ['Reference'],
        },
        { op: 'added', key: 'page:new.md', title: 'New', parent: ['Guides'] },
        {
          op: 'removed',
          key: 'page:setup.md',
          title: 'Setup',
          parent: ['Guides'],
        },
      ]),
    );
    expect(changes).toHaveLength(4);
  });
});
