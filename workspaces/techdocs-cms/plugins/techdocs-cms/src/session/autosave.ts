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
import { createStore, del, get, keys, set, UseStore } from 'idb-keyval';

interface Saved {
  content: string;
  savedAt: number;
}

let store: UseStore | undefined;
const db = () => {
  if (typeof indexedDB === 'undefined') return undefined;
  store ??= createStore('techdocs-cms', 'drafts');
  return store;
};
const key = (entityRef: string, path: string) => `${entityRef}|${path}`;

const timers = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Local (IndexedDB) copies of drafts, so a crash or closed tab never loses
 * work that wasn't staged yet.
 */
export const autosave = {
  /** Saves after a short pause in typing. */
  save(entityRef: string, path: string, content: string) {
    const s = db();
    if (!s) return;
    const k = key(entityRef, path);
    clearTimeout(timers.get(k));
    timers.set(
      k,
      setTimeout(() => {
        set(k, { content, savedAt: Date.now() } as Saved, s).catch(() => {});
      }, 500),
    );
  },
  async load(entityRef: string, path: string): Promise<Saved | undefined> {
    const s = db();
    return s
      ? get<Saved>(key(entityRef, path), s).catch(() => undefined)
      : undefined;
  },
  async clear(entityRef: string, path?: string) {
    const s = db();
    if (!s) return;
    if (path) {
      await del(key(entityRef, path), s);
      return;
    }
    const all = (await keys(s)) as string[];
    await Promise.all(
      all.filter(k => k.startsWith(`${entityRef}|`)).map(k => del(k, s)),
    );
  },
};
