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
import type { NavNode } from '@backstage-community/plugin-techdocs-cms-common';
import { moveNode, navPaths } from './treeOps';

const tree: NavNode[] = [
  { kind: 'page', title: 'Home', path: 'index.md' },
  {
    kind: 'section',
    title: 'Guides',
    children: [
      { kind: 'page', title: 'Setup', path: 'guides/setup.md' },
      { kind: 'page', title: 'FAQ', path: 'guides/faq.md' },
    ],
  },
  { kind: 'page', title: 'About', path: 'about.md' },
];
const titles = (items: NavNode[]): unknown[] =>
  items.map(n =>
    n.kind === 'section' ? [n.title, titles(n.children)] : n.title,
  );

describe('nav tree ops', () => {
  it('reorders siblings', () => {
    expect(titles(moveNode(tree, [2], [0]))).toEqual([
      'About',
      'Home',
      ['Guides', ['Setup', 'FAQ']],
    ]);
    expect(titles(moveNode(tree, [0], [3]))).toEqual([
      ['Guides', ['Setup', 'FAQ']],
      'About',
      'Home',
    ]);
  });
  it('moves into and out of sections', () => {
    expect(titles(moveNode(tree, [2], [1], true))).toEqual([
      'Home',
      ['Guides', ['Setup', 'FAQ', 'About']],
    ]);
    expect(titles(moveNode(tree, [1, 1], [0]))).toEqual([
      'FAQ',
      'Home',
      ['Guides', ['Setup']],
      'About',
    ]);
  });
  it('refuses to move a section into itself', () => {
    expect(moveNode(tree, [1], [1, 0])).toBe(tree);
  });
  it('lists page paths', () => {
    expect(navPaths(tree)).toEqual([
      'index.md',
      'guides/setup.md',
      'guides/faq.md',
      'about.md',
    ]);
  });
});
