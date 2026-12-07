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
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { configApiRef, useApi } from '@backstage/core-plugin-api';
import { techdocsCmsApiRef } from '../api/TechDocsCmsClient';
import { useEditorSession } from '../session/EditorSession';
import { assistKey, AssistMark } from './decorations';
import { mergeWordLists, repoWords, userIgnoreList } from './dictionary';
import { lintConfig, lintMarkdown, Problem } from './lint';
import { checkLinks } from './linkCheck';
import { proseWords } from './prose';
import { loadSpellChecker, SpellChecker } from './spell';

const CHECK_DELAY_MS = 700;

/**
 * Runs spelling, lint and link checks on the open page when typing pauses,
 * highlights problems in the editor and lists them for the Problems panel.
 */
export function useAssist(options: {
  editor: Editor | null;
  path: string;
  markdown: string;
  /** Other pages' sources, for anchor checks (may be empty until loaded). */
  pages: Record<string, string>;
  enabled?: boolean;
}) {
  const { editor, path, markdown, pages, enabled = true } = options;
  const api = useApi(techdocsCmsApiRef);
  const config = useApi(configApiRef);
  const session = useEditorSession();
  const { project } = session;
  const [spell, setSpell] = useState<SpellChecker>();
  const [spellError, setSpellError] = useState<string>();
  const [problems, setProblems] = useState<Problem[]>([]);
  const [tick, setTick] = useState(0);

  const settings = useMemo(
    () => ({
      spellcheck:
        config.getOptionalBoolean('techdocsCms.spellcheck.enabled') ?? true,
      language:
        config.getOptionalString('techdocsCms.spellcheck.language') ?? 'en',
      words:
        config.getOptionalStringArray('techdocsCms.spellcheck.words') ?? [],
      lint: config.getOptionalBoolean('techdocsCms.lint.enabled') ?? true,
    }),
    [config],
  );

  useEffect(() => {
    if (!enabled || !settings.spellcheck) return;
    const words = mergeWordLists(
      settings.words,
      repoWords(project.configFiles),
      userIgnoreList.get(),
    );
    loadSpellChecker(api, settings.language, words)
      .then(setSpell)
      .catch(e => setSpellError(`Spellcheck unavailable: ${e.message}`));
  }, [api, enabled, settings, project.configFiles]);

  const files = useMemo(() => {
    const set = new Set(project.files.map(f => f.path));
    for (const d of Object.values(session.drafts)) set.add(d.path);
    for (const s of session.structural) {
      if (s.action === 'delete') set.delete(s.path);
      if (s.action === 'move') {
        set.delete(s.previousPath);
        set.add(s.path);
      }
    }
    return set;
  }, [project.files, session.drafts, session.structural]);

  const lintCfg = useMemo(
    () => lintConfig(project.configFiles),
    [project.configFiles],
  );
  const run = useRef(0);

  useEffect(() => {
    if (!enabled || !editor || editor.isDestroyed) return undefined;
    const id = ++run.current;
    const timer = setTimeout(async () => {
      const doc = editor.state.doc;
      const marks: AssistMark[] = [];
      const found: Problem[] = [];
      if (spell) {
        for (const w of proseWords(doc)) {
          if (!spell.correct(w.word)) {
            marks.push({
              from: w.from,
              to: w.to,
              className: 'cms-misspelled',
              word: w.word,
            });
            found.push({
              kind: 'spelling',
              message: `Possible misspelling: ${w.word}`,
              from: w.from,
              to: w.to,
              context: w.word,
            });
          }
        }
      }
      for (const l of checkLinks(doc, {
        path,
        files,
        pages,
        current: markdown,
      })) {
        marks.push({
          from: l.from!,
          to: l.to!,
          className: 'cms-broken-link',
          title: l.message,
        });
        found.push(l);
      }
      if (settings.lint) {
        try {
          found.push(...(await lintMarkdown(api, markdown, lintCfg)));
        } catch {
          // Lint is best-effort.
        }
      }
      if (id !== run.current || editor.isDestroyed) return;
      editor.view.dispatch(
        editor.state.tr
          .setMeta(assistKey, marks)
          .setMeta('addToHistory', false),
      );
      setProblems(found);
    }, CHECK_DELAY_MS);
    return () => clearTimeout(timer);
  }, [
    api,
    editor,
    enabled,
    spell,
    markdown,
    files,
    pages,
    path,
    lintCfg,
    settings.lint,
    tick,
  ]);

  /** Accepts a word for this user (browser) only. */
  const ignoreWord = useCallback(
    (word: string) => {
      userIgnoreList.add(word);
      spell?.add(word);
      setTick(t => t + 1);
    },
    [spell],
  );

  return {
    problems,
    spell,
    spellError,
    ignoreWord,
    recheck: () => setTick(t => t + 1),
  };
}
