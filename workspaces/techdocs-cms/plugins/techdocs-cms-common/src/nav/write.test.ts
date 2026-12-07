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
import { parseLiterateNav, parseMkdocsNav } from './parse';
import {
  removeNavPath,
  renameNavPath,
  writeLiterateNav,
  writeMkdocsNav,
  writeNavFile,
} from './write';

const MKDOCS = `site_name: Payments # the site
# nav below
nav:
  - Home: index.md
  - Guides:
      - Setup: guides/setup.md
      - guides/faq.md
  - Status: https://status.example.com

plugins:
  - techdocs-core # keep me
`;

describe('writeMkdocsNav', () => {
  it('round-trips the parsed nav without changing the file', () => {
    const items = parseMkdocsNav(MKDOCS);
    const out = writeMkdocsNav(MKDOCS, items);
    expect(parseMkdocsNav(out)).toEqual(items);
    expect(out).toContain('site_name: Payments # the site');
    expect(out).toContain('  - techdocs-core # keep me');
    expect(out.replace(/\s+/g, ' ')).toBe(MKDOCS.replace(/\s+/g, ' '));
  });

  it('reorders and only touches the nav block', () => {
    const items = parseMkdocsNav(MKDOCS);
    const out = writeMkdocsNav(MKDOCS, [items[1], items[0], items[2]]);
    expect(
      out.startsWith(
        'site_name: Payments # the site\n# nav below\nnav:\n  - Guides:',
      ),
    ).toBe(true);
    expect(out.endsWith('plugins:\n  - techdocs-core # keep me\n')).toBe(true);
  });

  it('keeps a non-indented sequence style', () => {
    const src = 'site_name: x\nnav:\n- Home: index.md\n- a.md\n';
    const out = writeMkdocsNav(src, parseMkdocsNav(src).reverse());
    expect(out).toBe('site_name: x\nnav:\n- a.md\n- Home: index.md\n');
  });

  it('adds nav when missing', () => {
    expect(
      writeMkdocsNav('site_name: x\n', [{ kind: 'page', path: 'index.md' }]),
    ).toBe('site_name: x\nnav:\n  - index.md\n');
  });

  it('keeps MkDocs YAML tags elsewhere', () => {
    const src = 'site_name: !ENV SITE\nnav:\n  - index.md\n';
    expect(writeMkdocsNav(src, [{ kind: 'page', path: 'b.md' }])).toBe(
      'site_name: !ENV SITE\nnav:\n  - b.md\n',
    );
  });
});

const SUMMARY = `<!-- Navigation for the payments docs -->

* [Home](index.md)
* Guides
    * [Setup](guides/setup.md)
    * [FAQ](guides/faq.md)
* [Status](https://status.example.com)

Text after the list.
`;

describe('writeLiterateNav', () => {
  it('round-trips the parsed nav byte-for-byte', () => {
    expect(writeLiterateNav(SUMMARY, parseLiterateNav(SUMMARY))).toBe(SUMMARY);
  });

  it('writes links relative to the nav file and keeps the bullet style', () => {
    const md = '- [Setup](setup.md)\n';
    const items = parseLiterateNav(md, 'guides');
    const out = writeLiterateNav(
      md,
      [...items, { kind: 'page', path: 'index.md' }],
      'guides',
    );
    expect(out).toBe('- [Setup](setup.md)\n- [Home](../index.md)\n');
  });

  it('creates a list in an empty file', () => {
    expect(
      writeLiterateNav('', [{ kind: 'page', title: 'Home', path: 'index.md' }]),
    ).toBe('* [Home](index.md)\n');
  });
});

describe('writeNavFile', () => {
  it('targets the right file per strategy', () => {
    const literate = buildFeatureProfile({
      mkdocsPath: 'site/mkdocs.yml',
      mkdocsText: 'plugins:\n  - techdocs-core\n  - literate-nav\n',
    });
    expect(
      writeNavFile(literate, '', [{ kind: 'page', title: 'A', path: 'a.md' }]),
    ).toEqual({
      path: 'site/docs/SUMMARY.md',
      content: '* [A](a.md)\n',
    });
    const implicit = buildFeatureProfile({
      mkdocsPath: 'mkdocs.yml',
      mkdocsText: 'site_name: x\n',
    });
    expect(writeNavFile(implicit, '', [])).toBeUndefined();
  });
});

describe('nav path helpers', () => {
  const items = parseLiterateNav(SUMMARY);
  it('renames files and directories', () => {
    const renamed = renameNavPath(items, 'guides/', 'how-to/');
    expect(JSON.stringify(renamed)).toContain('how-to/setup.md');
    expect(JSON.stringify(renamed)).not.toContain('guides/');
  });
  it('removes pages and empty sections', () => {
    let out = removeNavPath(items, 'guides/setup.md');
    out = removeNavPath(out, 'guides/faq.md');
    expect(out.map(n => n.title)).toEqual(['Home', 'Status']);
  });
});
