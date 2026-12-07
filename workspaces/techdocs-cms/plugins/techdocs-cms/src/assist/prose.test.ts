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
import { getSchema } from '@tiptap/core';
import { createCmsExtensions } from '../editor/schema';
import { addToDictionaryFile, repoWords } from './dictionary';
import { checkLinks } from './linkCheck';
import { findText, isCheckable, proseWords } from './prose';

const schema = getSchema(createCmsExtensions());
const doc = (content: unknown[]) =>
  schema.nodeFromJSON({ type: 'doc', content });
const p = (...content: unknown[]) => ({ type: 'paragraph', content });
const t = (text: string, marks?: unknown[]) => ({
  type: 'text',
  text,
  ...(marks ? { marks } : {}),
});

describe('assist', () => {
  it('extracts prose words with positions, skipping code and URLs', () => {
    const d = doc([
      p(
        t('Helo wrld, see '),
        t('someCode', [{ type: 'code' }]),
        t(' at https://exmple.com now.'),
      ),
      { type: 'codeBlock', content: [t('notprose')] },
    ]);
    const words = proseWords(d);
    expect(words.map(w => w.word)).toEqual([
      'Helo',
      'wrld',
      'see',
      'at',
      'now',
    ]);
    expect(d.textBetween(words[1].from, words[1].to)).toBe('wrld');
  });

  it('skips acronyms and camelCase', () => {
    expect(isCheckable('API')).toBe(false);
    expect(isCheckable('iOS')).toBe(false);
    expect(isCheckable('docs')).toBe(true);
  });

  it('finds text for jumps', () => {
    const d = doc([p(t('first')), p(t('second line'))]);
    const r = findText(d, 'line')!;
    expect(d.textBetween(r.from, r.to)).toBe('line');
  });

  it('reads repo words and adds to the dictionary file', () => {
    expect(
      repoWords([
        {
          path: 'site/.techdocs-cms/dictionary.txt',
          content: '# team words\nKubernetes\nnginx\n',
        },
        {
          path: 'site/cspell.json',
          content: '{"words": ["Backstage"], "ignoreWords": ["foo"]}',
        },
      ]),
    ).toEqual(['Kubernetes', 'nginx', 'Backstage', 'foo']);
    expect(addToDictionaryFile('# words\nzeta\nAlpha\n', 'beta')).toBe(
      '# words\nAlpha\nbeta\nzeta\n',
    );
  });

  it('flags broken links and anchors', () => {
    const link = (href: string) => [{ type: 'link', attrs: { href } }];
    const d = doc([
      p(
        t('ok', link('setup.md#install')),
        t(' bad', link('nope.md')),
        t(' anchor', link('setup.md#missing')),
      ),
    ]);
    const problems = checkLinks(d, {
      path: 'docs/index.md',
      files: new Set(['docs/index.md', 'docs/setup.md']),
      pages: { 'docs/setup.md': '# Setup\n\n## Install\n' },
      current: '',
    });
    expect(problems.map(x => x.message)).toEqual([
      'Link to a missing page or file: nope.md',
      'No heading “#missing” on docs/setup.md',
    ]);
  });
});
