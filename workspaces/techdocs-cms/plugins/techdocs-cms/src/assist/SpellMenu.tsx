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
import { useEffect, useState } from 'react';
import type { Editor } from '@tiptap/core';
import Divider from '@material-ui/core/Divider';
import Menu from '@material-ui/core/Menu';
import MenuItem from '@material-ui/core/MenuItem';
import type { SpellChecker } from './spell';

/**
 * Suggestions for a misspelled word: click (or right-click) a highlighted
 * word to replace it, ignore it, or add it to the repo dictionary.
 */
export function SpellMenu(props: {
  editor: Editor | null;
  spell?: SpellChecker;
  onIgnore(word: string): void;
  onAddToRepo?(word: string): void;
}) {
  const { editor, spell } = props;
  const [target, setTarget] = useState<{
    el: HTMLElement;
    word: string;
    from: number;
    to: number;
  }>();

  useEffect(() => {
    if (!editor || !spell) return undefined;
    // Listen on the document: the editor's view isn't mounted yet on first
    // render, and Tiptap replaces it when switching to Markdown and back.
    const open = (e: MouseEvent) => {
      const el = (e.target as HTMLElement).closest?.(
        '.cms-misspelled',
      ) as HTMLElement | null;
      if (!el || editor.isDestroyed || !editor.isInitialized) return;
      if (!editor.view.dom.contains(el)) return;
      e.preventDefault();
      const word = el.dataset.word ?? el.textContent ?? '';
      const from = editor.view.posAtDOM(el, 0);
      setTarget({ el, word, from, to: from + word.length });
    };
    document.addEventListener('contextmenu', open);
    document.addEventListener('click', open);
    return () => {
      document.removeEventListener('contextmenu', open);
      document.removeEventListener('click', open);
    };
  }, [editor, spell]);

  if (!target || !editor || !spell) return null;
  const close = () => setTarget(undefined);
  const replace = (s: string) => {
    editor
      .chain()
      .focus()
      .insertContentAt({ from: target.from, to: target.to }, s)
      .run();
    close();
  };
  const suggestions = spell.suggest(target.word);
  return (
    <Menu anchorEl={target.el} open onClose={close}>
      {suggestions.length ? (
        suggestions.map(s => (
          <MenuItem key={s} onClick={() => replace(s)}>
            <strong>{s}</strong>
          </MenuItem>
        ))
      ) : (
        <MenuItem disabled>No suggestions</MenuItem>
      )}
      <Divider />
      <MenuItem
        onClick={() => {
          props.onIgnore(target.word);
          close();
        }}
      >
        Ignore “{target.word}”
      </MenuItem>
      {props.onAddToRepo && (
        <MenuItem
          onClick={() => {
            props.onAddToRepo!(target.word);
            close();
          }}
        >
          Add to the docs dictionary
        </MenuItem>
      )}
    </Menu>
  );
}
