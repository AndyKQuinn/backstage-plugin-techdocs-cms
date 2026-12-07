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
import type { NavNode, NavTree } from '../types';

/**
 * One change between two navigation trees.
 *
 * @public
 */
export type NavChange =
  | { op: 'added'; key: string; title?: string; parent: string[] }
  | { op: 'removed'; key: string; title?: string; parent: string[] }
  | { op: 'moved'; key: string; title?: string; from: string[]; to: string[] }
  | { op: 'renamed'; key: string; from?: string; to?: string }
  | { op: 'reordered'; key: string; title?: string; parent: string[] };

interface FlatEntry {
  key: string;
  title?: string;
  parent: string[];
  index: number;
}

function keyOf(node: NavNode, parent: string[]): string {
  switch (node.kind) {
    case 'page':
      return `page:${node.path}`;
    case 'link':
      return `link:${node.url}`;
    default:
      return node.path
        ? `section:${node.path}`
        : `section:${[...parent, node.title].join('/')}`;
  }
}

function flatten(
  items: NavNode[],
  parent: string[] = [],
  out = new Map<string, FlatEntry>(),
) {
  items.forEach((node, index) => {
    const key = keyOf(node, parent);
    out.set(key, { key, title: node.title, parent, index });
    if (node.kind === 'section')
      flatten(node.children, [...parent, node.title], out);
  });
  return out;
}

const samePath = (a: string[], b: string[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Compares two navigation trees: added, removed, moved, renamed and
 * reordered entries. Pages are matched by path, links by URL and sections by
 * their path or title.
 *
 * @public
 */
export function diffNavTrees(before: NavTree, after: NavTree): NavChange[] {
  const a = flatten(before.items);
  const b = flatten(after.items);
  const changes: NavChange[] = [];
  for (const [key, entry] of a) {
    if (!b.has(key))
      changes.push({
        op: 'removed',
        key,
        title: entry.title,
        parent: entry.parent,
      });
  }
  for (const [key, entry] of b) {
    const old = a.get(key);
    if (!old) {
      changes.push({
        op: 'added',
        key,
        title: entry.title,
        parent: entry.parent,
      });
      continue;
    }
    if (!samePath(old.parent, entry.parent)) {
      changes.push({
        op: 'moved',
        key,
        title: entry.title,
        from: old.parent,
        to: entry.parent,
      });
    } else if (old.index !== entry.index) {
      changes.push({
        op: 'reordered',
        key,
        title: entry.title,
        parent: entry.parent,
      });
    }
    if (old.title !== entry.title) {
      changes.push({ op: 'renamed', key, from: old.title, to: entry.title });
    }
  }
  return changes;
}
