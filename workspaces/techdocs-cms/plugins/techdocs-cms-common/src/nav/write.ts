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
import type { List } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { Document, isMap, isScalar, type Pair } from 'yaml';
import { loadMkdocsConfig } from '../mkdocs/config';
import type { FeatureProfile, NavNode } from '../types';
import { dirname, relativePath } from './parse';

const titleFromPath = (path: string) => {
  const parts = path.replace(/\.md$/, '').split('/');
  let base = parts.pop()!;
  if (base === 'index') base = parts.pop() ?? 'Home';
  return base.replace(/[-_]/g, ' ').replace(/^./, c => c.toUpperCase());
};

function toMkdocsValue(items: NavNode[]): unknown[] {
  return items.map(node => {
    switch (node.kind) {
      case 'page':
        return node.title ? { [node.title]: node.path } : node.path;
      case 'link':
        return { [node.title]: node.url };
      default:
        return { [node.title]: toMkdocsValue(node.children) };
    }
  });
}

/**
 * Replaces the `nav:` of an `mkdocs.yml`, leaving every other line (and its
 * comments) untouched. Adds `nav:` at the end when there was none.
 *
 * @public
 */
export function writeMkdocsNav(mkdocsYaml: string, items: NavNode[]): string {
  const { document } = loadMkdocsConfig(mkdocsYaml);
  const contents = document.contents;
  const pair = isMap(contents)
    ? (contents.items as Pair[]).find(
        p => isScalar(p.key) && p.key.value === 'nav',
      )
    : undefined;

  const existing = pair ? mkdocsYaml.slice(...rangeOf(pair)) : '';
  const indentSeq = !/^nav:[^\n]*\n-/.test(existing);
  const rendered = new Document({ nav: toMkdocsValue(items) }).toString({
    indentSeq,
    lineWidth: 0,
  });

  if (!pair) {
    const sep = mkdocsYaml.endsWith('\n') || !mkdocsYaml ? '' : '\n';
    return `${mkdocsYaml}${sep}${rendered}`;
  }
  const [start, end] = rangeOf(pair);
  const after = mkdocsYaml.slice(end).replace(/^[ \t]*\n?/, '');
  return mkdocsYaml.slice(0, start) + rendered + after;
}

function rangeOf(pair: Pair): [number, number] {
  const key = pair.key as { range?: [number, number, number] };
  const value = pair.value as { range?: [number, number, number] } | null;
  const start = key.range![0];
  const end = value?.range ? value.range[1] : key.range![2];
  return [start, end];
}

function literateLines(
  items: NavNode[],
  navDir: string,
  bullet: string,
  indent: string,
  depth: number,
): string[] {
  const pad = indent.repeat(depth);
  return items.flatMap(node => {
    if (node.kind === 'link')
      return [`${pad}${bullet} [${node.title}](${node.url})`];
    if (node.kind === 'page') {
      const title = node.title ?? titleFromPath(node.path);
      return [`${pad}${bullet} [${title}](${relativePath(navDir, node.path)})`];
    }
    const head = node.path
      ? `${pad}${bullet} [${node.title}](${relativePath(navDir, node.path)})`
      : `${pad}${bullet} ${node.title}`;
    return [
      head,
      ...literateLines(node.children, navDir, bullet, indent, depth + 1),
    ];
  });
}

/**
 * Replaces the navigation list of a literate-nav file, keeping any text
 * before and after it. Uses the file's bullet character; nests with four
 * spaces as MkDocs requires.
 *
 * @param navFileDir - Directory of the nav file, relative to `docsDir`.
 * @public
 */
export function writeLiterateNav(
  markdown: string,
  items: NavNode[],
  navFileDir = '',
): string {
  const tree = fromMarkdown(markdown);
  const list = tree.children.find(c => c.type === 'list') as List | undefined;
  const start = list?.position?.start.offset;
  const end = list?.position?.end.offset;
  const firstLine =
    start !== undefined
      ? markdown.slice(start, markdown.indexOf('\n', start))
      : '';
  const bullet = /^\s*([*+-])/.exec(firstLine)?.[1] ?? '*';
  const rendered = literateLines(items, navFileDir, bullet, '    ', 0).join(
    '\n',
  );

  if (start === undefined || end === undefined) {
    const trimmed = markdown.replace(/\s+$/, '');
    return `${trimmed}${trimmed ? '\n\n' : ''}${rendered}\n`;
  }
  return markdown.slice(0, start) + rendered + markdown.slice(end);
}

/**
 * Writes a nav tree back to the site's nav file. Returns undefined when the
 * site's nav isn't editable.
 *
 * @param currentText - Current content of the nav file (`profile.navFile`
 *   for literate-nav, `mkdocsPath` for mkdocs-nav); empty when it is missing.
 * @public
 */
export function writeNavFile(
  profile: FeatureProfile,
  currentText: string,
  items: NavNode[],
): { path: string; content: string } | undefined {
  if (!profile.navEditable) return undefined;
  if (profile.navStrategy === 'mkdocs-nav') {
    return {
      path: profile.mkdocsPath,
      content: writeMkdocsNav(currentText, items),
    };
  }
  if (profile.navStrategy === 'literate-nav' && profile.navFile) {
    const prefix = profile.docsDir ? `${profile.docsDir}/` : '';
    const navDir = dirname(profile.navFile.slice(prefix.length));
    return {
      path: profile.navFile,
      content: writeLiterateNav(currentText, items, navDir),
    };
  }
  return undefined;
}

/**
 * Rewrites nav entries that point at `from` (a file, or a directory prefix
 * ending in `/`) to point at `to`.
 *
 * @public
 */
export function renameNavPath(
  items: NavNode[],
  from: string,
  to: string,
): NavNode[] {
  const map = (p: string) => {
    if (p === from) return to;
    if (from.endsWith('/') && p.startsWith(from))
      return to + p.slice(from.length);
    return p;
  };
  return items.map(node => {
    if (node.kind === 'page') return { ...node, path: map(node.path) };
    if (node.kind === 'section') {
      return {
        ...node,
        ...(node.path ? { path: map(node.path) } : {}),
        children: renameNavPath(node.children, from, to),
      };
    }
    return node;
  });
}

/**
 * Removes nav entries for a page; drops sections left empty.
 *
 * @public
 */
export function removeNavPath(items: NavNode[], path: string): NavNode[] {
  return items.flatMap((node): NavNode[] => {
    if (node.kind === 'page') return node.path === path ? [] : [node];
    if (node.kind === 'section') {
      const children = removeNavPath(node.children, path);
      const { path: sectionPath, ...rest } = node;
      const keepPath = sectionPath && sectionPath !== path;
      if (!children.length && !keepPath && node.children.length) return [];
      return [
        { ...rest, ...(keepPath ? { path: sectionPath } : {}), children },
      ];
    }
    return [node];
  });
}
