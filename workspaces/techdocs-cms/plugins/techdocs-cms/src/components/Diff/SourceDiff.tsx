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
import { useEffect, useRef } from 'react';
import { MergeView, unifiedMergeView } from '@codemirror/merge';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { markdown } from '@codemirror/lang-markdown';

/** Read-only CodeMirror diff of two Markdown sources, split or unified. */
export function SourceDiff(props: {
  before: string;
  after: string;
  layout?: 'split' | 'unified';
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { before, after, layout = 'split' } = props;
  useEffect(() => {
    const parent = ref.current;
    if (!parent) return undefined;
    const common = [
      markdown(),
      EditorView.lineWrapping,
      EditorView.editable.of(false),
      EditorState.readOnly.of(true),
    ];
    if (layout === 'split') {
      const view = new MergeView({
        a: { doc: before, extensions: common },
        b: { doc: after, extensions: common },
        parent,
        collapseUnchanged: { margin: 3, minSize: 6 },
      });
      return () => view.destroy();
    }
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: after,
        extensions: [
          ...common,
          unifiedMergeView({
            original: before,
            mergeControls: false,
            collapseUnchanged: { margin: 3, minSize: 6 },
          }),
        ],
      }),
    });
    return () => view.destroy();
  }, [before, after, layout]);
  return (
    <div ref={ref} data-testid="source-diff" style={{ fontSize: '0.8rem' }} />
  );
}
