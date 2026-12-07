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
import { TECHDOCS_CORE_MARKDOWN_EXTENSIONS } from './constants';

describe('TECHDOCS_CORE_MARKDOWN_EXTENSIONS', () => {
  it('includes the extensions the spec requires to be implied', () => {
    for (const ext of [
      'admonition',
      'pymdownx.details',
      'pymdownx.superfences',
      'pymdownx.tabbed',
      'pymdownx.tasklist',
      'toc',
      'tables',
      'footnotes',
    ]) {
      expect(TECHDOCS_CORE_MARKDOWN_EXTENSIONS).toContain(ext);
    }
  });

  it('has no duplicates', () => {
    expect(new Set(TECHDOCS_CORE_MARKDOWN_EXTENSIONS).size).toBe(
      TECHDOCS_CORE_MARKDOWN_EXTENSIONS.length,
    );
  });
});
