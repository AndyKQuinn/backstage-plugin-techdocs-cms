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
import {
  extractLinks,
  headingAnchors,
  inboundLinks,
  resolveLink,
  relocateLinks,
  rewriteLinks,
} from './links';

describe('links', () => {
  it('resolves relative links', () => {
    expect(resolveLink('docs/guides/a.md', '../index.md#top')).toEqual({
      target: 'docs/index.md',
      anchor: 'top',
    });
    expect(resolveLink('docs/a.md', 'https://x.io')).toEqual({});
    expect(resolveLink('docs/a.md', '#here')).toEqual({
      target: 'docs/a.md',
      anchor: 'here',
    });
  });

  it('extracts links and images with offsets', () => {
    const md =
      'See [FAQ](guides/faq.md "t") and ![x](img/a.png).\n\n[ref]: other.md\n';
    const links = extractLinks('docs/index.md', md);
    expect(links.map(l => [l.kind, l.target])).toEqual([
      ['link', 'docs/guides/faq.md'],
      ['image', 'docs/img/a.png'],
      ['link', 'docs/other.md'],
    ]);
    expect(md.slice(links[0].start, links[0].end)).toBe('guides/faq.md');
  });

  it('computes MkDocs heading anchors', () => {
    expect([
      ...headingAnchors(
        '# Hello, World!\n## Setup\n## Setup\n## Custom {#my-id}\n',
      ),
    ]).toEqual(['hello-world', 'setup', 'setup_1', 'my-id']);
  });

  it('finds inbound links and rewrites them', () => {
    const pages = {
      'docs/index.md': 'Go to [FAQ](guides/faq.md#q1).\n',
      'docs/guides/setup.md': '[faq](faq.md) and [home](../index.md)\n',
      'docs/other.md': 'Nothing here.\n',
    };
    const inbound = inboundLinks(pages, 'docs/guides/faq.md');
    expect(inbound.map(i => i.path)).toEqual([
      'docs/index.md',
      'docs/guides/setup.md',
    ]);
    expect(
      rewriteLinks(
        'docs/index.md',
        pages['docs/index.md'],
        'docs/guides/faq.md',
        'docs/help/faq.md',
      ),
    ).toBe('Go to [FAQ](help/faq.md#q1).\n');
    expect(
      rewriteLinks(
        'docs/guides/setup.md',
        pages['docs/guides/setup.md'],
        'docs/guides/faq.md',
        'docs/help/faq.md',
      ),
    ).toBe('[faq](../help/faq.md) and [home](../index.md)\n');
  });

  it("keeps a moved page's own links working", () => {
    expect(
      relocateLinks(
        'docs/a.md',
        '[b](b.md) [x](https://x.io) [top](#t) [img](img/p.png)\n',
        'docs/sub/a.md',
      ),
    ).toBe('[b](../b.md) [x](https://x.io) [top](#t) [img](../img/p.png)\n');
  });
});
