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
import type { NavNode } from '@backstage-community/plugin-techdocs-cms-common';

/** Position of a node: child indexes from the root. */
export type TreePath = number[];

export function getAt(items: NavNode[], path: TreePath): NavNode | undefined {
  let list = items;
  let node: NavNode | undefined;
  for (const i of path) {
    node = list[i];
    if (!node) return undefined;
    list = node.kind === 'section' ? node.children : [];
  }
  return node;
}

function update(
  items: NavNode[],
  parent: TreePath,
  fn: (list: NavNode[]) => NavNode[],
): NavNode[] {
  if (!parent.length) return fn(items);
  const [head, ...rest] = parent;
  return items.map((n, i) =>
    i === head && n.kind === 'section'
      ? { ...n, children: update(n.children, rest, fn) }
      : n,
  );
}

export function removeAt(items: NavNode[], path: TreePath): NavNode[] {
  const parent = path.slice(0, -1);
  const index = path[path.length - 1];
  return update(items, parent, list => list.filter((_, i) => i !== index));
}

export function insertAt(
  items: NavNode[],
  path: TreePath,
  node: NavNode,
): NavNode[] {
  const parent = path.slice(0, -1);
  const index = path[path.length - 1];
  return update(items, parent, list => [
    ...list.slice(0, index),
    node,
    ...list.slice(index),
  ]);
}

export function replaceAt(
  items: NavNode[],
  path: TreePath,
  node: NavNode,
): NavNode[] {
  const parent = path.slice(0, -1);
  const index = path[path.length - 1];
  return update(items, parent, list =>
    list.map((n, i) => (i === index ? node : n)),
  );
}

const isPrefix = (a: TreePath, b: TreePath) =>
  a.length <= b.length && a.every((x, i) => x === b[i]);

/**
 * Moves a node. `to` is where it should end up, in terms of the tree
 * before the move; `inside` drops it as the last child of the section at `to`.
 */
export function moveNode(
  items: NavNode[],
  from: TreePath,
  to: TreePath,
  inside = false,
): NavNode[] {
  if (isPrefix(from, to)) return items; // into itself
  const node = getAt(items, from);
  if (!node) return items;
  let target = [...to];
  if (inside) {
    const section = getAt(items, to);
    if (section?.kind !== 'section') return items;
    target = [...to, section.children.length];
  }
  // Removing `from` shifts later siblings on the shared ancestor level.
  const depth = from.length - 1;
  if (
    target.length > depth &&
    from.slice(0, depth).every((x, i) => x === target[i]) &&
    target[depth] > from[depth]
  ) {
    target[depth] -= 1;
  }
  return insertAt(removeAt(items, from), target, node);
}

/** Every page path in the tree. */
export function navPaths(items: NavNode[]): string[] {
  return items.flatMap(n => {
    if (n.kind === 'page') return [n.path];
    if (n.kind === 'section')
      return [...(n.path ? [n.path] : []), ...navPaths(n.children)];
    return [];
  });
}
