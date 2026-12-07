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
import type { DocsProject } from '@backstage-community/plugin-techdocs-cms-common';

const IGNORE_KEY = 'techdocs-cms:ignored-words';

/** Path of the repo dictionary the CMS writes to. */
export function repoDictionaryPath(project: DocsProject): string {
  const root = project.source?.rootDir;
  return root
    ? `${root}/.techdocs-cms/dictionary.txt`
    : '.techdocs-cms/dictionary.txt';
}

function parseWordList(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map(l => l.replace(/#.*$/, '').trim())
    .filter(Boolean);
}

/** Words from the repo: `.techdocs-cms/dictionary.txt` and cspell configs. */
export function repoWords(configFiles: DocsProject['configFiles']): string[] {
  const words: string[] = [];
  for (const f of configFiles) {
    if (f.path.endsWith('.techdocs-cms/dictionary.txt'))
      words.push(...parseWordList(f.content));
    if (/(^|\/)\.?cspell\.json$/.test(f.path)) {
      try {
        const json = JSON.parse(f.content) as {
          words?: unknown;
          ignoreWords?: unknown;
        };
        for (const list of [json.words, json.ignoreWords]) {
          if (Array.isArray(list))
            words.push(
              ...list.filter((w): w is string => typeof w === 'string'),
            );
        }
      } catch {
        // Invalid cspell.json: ignore it.
      }
    }
  }
  return words;
}

/** The user's own ignore list (kept in this browser). */
export const userIgnoreList = {
  get(): string[] {
    try {
      return JSON.parse(localStorage.getItem(IGNORE_KEY) ?? '[]');
    } catch {
      return [];
    }
  },
  add(word: string) {
    const words = new Set(userIgnoreList.get());
    words.add(word);
    localStorage.setItem(IGNORE_KEY, JSON.stringify([...words].sort()));
  },
};

/** Adds a word to the repo dictionary file content, sorted and unique. */
export function addToDictionaryFile(content: string, word: string): string {
  const lines = content.split(/\r?\n/).filter(l => l.trim());
  const comments = lines.filter(l => l.trim().startsWith('#'));
  const words = new Set(
    lines.filter(l => !l.trim().startsWith('#')).map(l => l.trim()),
  );
  words.add(word);
  const sorted = [...words].sort((a, b) =>
    a.localeCompare(b, 'en', { sensitivity: 'base' }),
  );
  return `${[...comments, ...sorted].join('\n')}\n`;
}

/** Everything that counts as correctly spelled besides the dictionary. */
export function mergeWordLists(
  ...lists: Array<string[] | undefined>
): string[] {
  return [...new Set(lists.flatMap(l => l ?? []))];
}
