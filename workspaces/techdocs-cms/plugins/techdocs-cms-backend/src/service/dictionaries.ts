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
import { promises as fs } from 'fs';
import { dirname, join } from 'path';

/** Hunspell dictionaries shipped with the backend, by language. */
const PACKAGES: Record<string, string> = {
  en: 'dictionary-en',
};

const cache = new Map<
  string,
  Promise<{ aff: string; dic: string } | undefined>
>();

/**
 * Reads a Hunspell dictionary from its npm package. The `dictionary-*`
 * packages only work in Node, so the backend serves them to the editor.
 */
export function loadDictionary(
  lang: string,
): Promise<{ aff: string; dic: string } | undefined> {
  const pkg = PACKAGES[lang];
  if (!pkg) return Promise.resolve(undefined);
  if (!cache.has(lang)) {
    cache.set(
      lang,
      (async () => {
        const dir = dirname(require.resolve(pkg));
        const [aff, dic] = await Promise.all([
          fs.readFile(join(dir, 'index.aff'), 'utf8'),
          fs.readFile(join(dir, 'index.dic'), 'utf8'),
        ]);
        return { aff, dic };
      })(),
    );
  }
  return cache.get(lang)!;
}
