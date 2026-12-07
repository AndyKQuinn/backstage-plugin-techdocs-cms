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
import type NSpell from 'nspell';
import type { TechDocsCmsApi } from '@backstage-community/plugin-techdocs-cms-common';

/** A loaded spellchecker. */
export interface SpellChecker {
  correct(word: string): boolean;
  suggest(word: string): string[];
  add(word: string): void;
}

const loaded = new Map<string, Promise<NSpell>>();

const idle = () =>
  new Promise<void>(resolve => {
    const ric = (globalThis as any).requestIdleCallback as
      | ((cb: () => void, opts?: { timeout: number }) => void)
      | undefined;
    if (ric) ric(() => resolve(), { timeout: 2000 });
    else setTimeout(resolve, 50);
  });

/**
 * Loads nspell and the Hunspell dictionary (from the backend) once per
 * language, when the browser is idle.
 */
export async function loadSpellChecker(
  api: Pick<TechDocsCmsApi, 'getDictionary'>,
  lang: string,
  extraWords: string[],
): Promise<SpellChecker> {
  if (!loaded.has(lang)) {
    loaded.set(
      lang,
      (async () => {
        const [{ default: nspell }, dict] = await Promise.all([
          import('nspell'),
          api.getDictionary(lang),
        ]);
        await idle();
        return nspell(dict);
      })(),
    );
  }
  const spell = await loaded.get(lang)!;
  for (const w of extraWords) spell.add(w);
  const cache = new Map<string, boolean>();
  return {
    correct(word) {
      let ok = cache.get(word);
      if (ok === undefined) {
        ok = spell.correct(word) || spell.correct(word.toLowerCase());
        cache.set(word, ok);
      }
      return ok;
    },
    suggest: word => spell.suggest(word).slice(0, 6),
    add(word) {
      spell.add(word);
      cache.set(word, true);
    },
  };
}
