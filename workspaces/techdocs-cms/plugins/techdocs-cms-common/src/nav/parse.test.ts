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
import { buildFeatureProfile } from '../mkdocs/config';
import {
  buildNavTree,
  implicitNav,
  parseLiterateNav,
  parseMkdocsNav,
  relativePath,
} from './parse';

describe('parseLiterateNav', () => {
  it('reads nested lists, sections and links', () => {
    expect(
      parseLiterateNav(`* [Overview](index.md)
* Guides
    * [Getting started](guides/getting-started.md)
    * [Docs site](https://example.com)
* [Reference](reference/index.md)
    * [API](reference/api.md#top)
`),
    ).toEqual([
      { kind: 'page', title: 'Overview', path: 'index.md' },
      {
        kind: 'section',
        title: 'Guides',
        children: [
          {
            kind: 'page',
            title: 'Getting started',
            path: 'guides/getting-started.md',
          },
          { kind: 'link', title: 'Docs site', url: 'https://example.com' },
        ],
      },
      {
        kind: 'section',
        title: 'Reference',
        path: 'reference/index.md',
        children: [{ kind: 'page', title: 'API', path: 'reference/api.md' }],
      },
    ]);
  });

  it('resolves paths relative to the nav file directory', () => {
    expect(parseLiterateNav('* [A](a.md)\n', 'sub')).toEqual([
      { kind: 'page', title: 'A', path: 'sub/a.md' },
    ]);
  });
});

describe('parseMkdocsNav', () => {
  it('reads titles, bare paths, sections and links', () => {
    expect(
      parseMkdocsNav(`nav:
  - index.md
  - Reference:
      - Endpoints: reference/endpoints.md
      - Site: https://example.com
`),
    ).toEqual([
      { kind: 'page', path: 'index.md' },
      {
        kind: 'section',
        title: 'Reference',
        children: [
          { kind: 'page', title: 'Endpoints', path: 'reference/endpoints.md' },
          { kind: 'link', title: 'Site', url: 'https://example.com' },
        ],
      },
    ]);
  });
});

describe('implicitNav', () => {
  it('sorts alphabetically with index first', () => {
    const nav = implicitNav(['runbook.md', 'index.md', 'b/x.md', 'a.md']);
    expect(nav.map(n => (n.kind === 'page' ? n.path : n.title))).toEqual([
      'index.md',
      'a.md',
      'B',
      'runbook.md',
    ]);
  });
});

describe('relativePath', () => {
  it.each([
    ['', 'a/b.md', 'a/b.md'],
    ['guides', 'guides/x.md', 'x.md'],
    ['guides', 'ref/y.md', '../ref/y.md'],
    ['a/b', 'c.md', '../../c.md'],
  ])('from %s to %s', (from, to, expected) => {
    expect(relativePath(from, to)).toBe(expected);
  });
});

describe('buildNavTree', () => {
  const files: Record<string, string> = {
    'mkdocs.yml': 'plugins: [techdocs-core, awesome-pages]\n',
    'docs/.pages': 'nav:\n  - guides\n  - ...\n',
    'docs/index.md': '# Home',
    'docs/zeta.md': '# Z',
    'docs/guides/printing.md': '# P',
  };
  it('applies awesome-pages ordering read-only', async () => {
    const profile = buildFeatureProfile({
      mkdocsPath: 'mkdocs.yml',
      mkdocsText: files['mkdocs.yml'],
    });
    const nav = await buildNavTree(
      profile,
      Object.keys(files),
      async p => files[p],
    );
    expect(nav.editable).toBe(false);
    expect(nav.items.map(n => (n.kind === 'page' ? n.path : n.title))).toEqual([
      'Guides',
      'index.md',
      'zeta.md',
    ]);
  });
});
