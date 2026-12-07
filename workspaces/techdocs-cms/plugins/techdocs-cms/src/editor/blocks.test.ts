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
import { buildFeatureProfile } from '@backstage-community/plugin-techdocs-cms-common';
import { availableItems, matchItems } from './blocks';

describe('insert items', () => {
  it('gates MkDocs blocks on the site config', () => {
    const core = buildFeatureProfile({
      mkdocsPath: 'mkdocs.yml',
      mkdocsText: 'plugins:\n  - techdocs-core\n',
    });
    const plain = buildFeatureProfile({
      mkdocsPath: 'mkdocs.yml',
      mkdocsText:
        'plugins:\n  - search\nmarkdown_extensions:\n  - admonition\n',
    });
    const ids = (p: typeof core) => availableItems(p).map(i => i.id);
    expect(ids(core)).toEqual(
      expect.arrayContaining([
        'admonition',
        'tabs',
        'details',
        'mermaid',
        'taskList',
        'table',
      ]),
    );
    expect(ids(plain)).toContain('admonition');
    expect(ids(plain)).not.toContain('tabs');
    expect(ids(plain)).not.toContain('taskList');
  });

  it('matches by label and keyword', () => {
    const core = buildFeatureProfile({ mkdocsPath: 'mkdocs.yml' });
    expect(matchItems(availableItems(core), 'warn').map(i => i.id)).toEqual([
      'admonition',
    ]);
    expect(matchItems(availableItems(core), 'h2').map(i => i.id)).toEqual([
      'h2',
    ]);
  });
});
