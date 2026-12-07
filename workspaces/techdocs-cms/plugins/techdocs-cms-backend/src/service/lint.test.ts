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
import { lintMarkdown } from './lint';

describe('lintMarkdown', () => {
  it('reports rule, line and message', async () => {
    const issues = await lintMarkdown(
      '# Title\n\n## Skip\n\n#### Jump\n\n!!! note\n\n    Indented body.\n',
      { default: true, MD046: false },
    );
    expect(issues).toEqual([
      expect.objectContaining({ line: 5, rule: 'MD001' }),
    ]);
    expect(issues[0].message).toContain('Heading levels');
  });
});
