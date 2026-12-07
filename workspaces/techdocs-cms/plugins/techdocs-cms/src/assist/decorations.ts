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
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/** A range to highlight. */
export interface AssistMark {
  from: number;
  to: number;
  className: 'cms-misspelled' | 'cms-lint' | 'cms-broken-link';
  title?: string;
  word?: string;
}

export const assistKey = new PluginKey<DecorationSet>('cmsAssist');

/**
 * Holds spelling, lint and link highlights as decorations. Checks run
 * outside the editor and push results in with `setAssistMarks`; edits map
 * existing highlights until the next check.
 */
export const AssistDecorations = Extension.create({
  name: 'cmsAssist',
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: assistKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            const next = tr.getMeta(assistKey) as AssistMark[] | undefined;
            if (next) {
              return DecorationSet.create(
                tr.doc,
                next
                  .filter(m => m.from < m.to && m.to <= tr.doc.content.size)
                  .map(m =>
                    Decoration.inline(m.from, m.to, {
                      class: m.className,
                      ...(m.title ? { title: m.title } : {}),
                      ...(m.word ? { 'data-word': m.word } : {}),
                    }),
                  ),
              );
            }
            return set.map(tr.mapping, tr.doc);
          },
        },
        props: { decorations: state => assistKey.getState(state) },
      }),
    ];
  },
});
