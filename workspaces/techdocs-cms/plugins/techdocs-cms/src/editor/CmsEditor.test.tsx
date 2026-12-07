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
import { act } from '@testing-library/react';
import { renderInTestApp } from '@backstage/test-utils';
import { buildFeatureProfile } from '@backstage-community/plugin-techdocs-cms-common';
import { CmsEditor } from './CmsEditor';

const profile = buildFeatureProfile({
  mkdocsPath: 'mkdocs.yml',
  mkdocsText: 'site_name: x\nmarkdown_extensions:\n  - admonition\n',
});

describe('CmsEditor', () => {
  // Opening a page must never look like an edit: that would start a save.
  it.each([true, false])(
    'reports no change on open (readOnly=%s)',
    async readOnly => {
      jest.useFakeTimers();
      const onChange = jest.fn();
      const { rerender } = await renderInTestApp(
        <CmsEditor
          path="docs/index.md"
          content={'# Title\n\n!!! note\n    Body.\n'}
          profile={profile}
          readOnly={readOnly}
          onChange={onChange}
        />,
      );
      // Flip editability, as the page does when permissions finish loading.
      rerender(
        <CmsEditor
          path="docs/index.md"
          content={'# Title\n\n!!! note\n    Body.\n'}
          profile={profile}
          readOnly={!readOnly}
          onChange={onChange}
        />,
      );
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      expect(onChange).not.toHaveBeenCalled();
      jest.useRealTimers();
    },
  );
});
