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
import type { DocsProject } from '@backstage-community/plugin-techdocs-cms-common';
import { readerPathToSource, readerUrl, sourceToReaderPath } from './paths';

const project = {
  profile: { docsDir: 'site/docs' },
  files: [
    'site/docs/index.md',
    'site/docs/guides/faq.md',
    'site/docs/ops/index.md',
  ].map(path => ({ path, type: 'markdown' })),
} as unknown as DocsProject;

describe('paths', () => {
  it.each([
    ['', 'site/docs/index.md'],
    ['guides/faq/', 'site/docs/guides/faq.md'],
    ['ops/', 'site/docs/ops/index.md'],
    ['ops/#anchor', 'site/docs/ops/index.md'],
  ])('maps reader path %p to %p and back', (reader, source) => {
    expect(readerPathToSource(project, reader)).toBe(source);
    expect(sourceToReaderPath(project, source)).toBe(reader.split('#')[0]);
  });

  it('builds reader URLs', () => {
    expect(readerUrl('component:default/docs', 'ops/')).toBe(
      '/docs/default/component/docs/ops/',
    );
  });
});
