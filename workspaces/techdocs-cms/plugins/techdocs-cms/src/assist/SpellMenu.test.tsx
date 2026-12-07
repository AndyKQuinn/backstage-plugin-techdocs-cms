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
import { render } from '@testing-library/react';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { SpellMenu } from './SpellMenu';
import type { SpellChecker } from './spell';

const spell = {
  check: () => true,
  suggest: () => [],
} as unknown as SpellChecker;

describe('SpellMenu', () => {
  it('works with an editor that is not mounted yet', () => {
    // No element: like the first render, before <EditorContent> mounts it.
    const editor = new Editor({ element: null, extensions: [StarterKit] });
    expect(() =>
      render(<SpellMenu editor={editor} spell={spell} onIgnore={() => {}} />),
    ).not.toThrow();
    document.body.click();
    editor.destroy();
  });
});
