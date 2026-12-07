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
import type { List, ListItem, Link, Paragraph } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { toString } from 'mdast-util-to-string';
import { parseDocument as parseYaml } from 'yaml';
import { loadMkdocsConfig } from '../mkdocs/config';
import type { FeatureProfile, NavNode, NavTree } from '../types';

const isExternal = (url: string) => /^[a-z][a-z0-9+.-]*:/i.test(url);

/**
 * Joins and normalizes POSIX paths, resolving `.` and `..`.
 *
 * @public
 */
export function joinPath(...parts: string[]): string {
  const out: string[] = [];
  for (const segment of parts.join('/').split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') out.pop();
    else out.push(segment);
  }
  return out.join('/');
}

/**
 * Directory part of a path, '' for top-level files.
 *
 * @public
 */
export function dirname(path: string): string {
  const i = path.lastIndexOf('/');
  return i === -1 ? '' : path.slice(0, i);
}

/**
 * Makes `target` relative to the directory `fromDir`.
 *
 * @public
 */
export function relativePath(fromDir: string, target: string): string {
  const from = fromDir ? fromDir.split('/') : [];
  const to = target.split('/');
  let i = 0;
  while (i < from.length && i < to.length - 1 && from[i] === to[i]) i++;
  return [...from.slice(i).map(() => '..'), ...to.slice(i)].join('/') || '.';
}

function linkNode(title: string, url: string, baseDir: string): NavNode {
  if (isExternal(url)) return { kind: 'link', title, url };
  const clean = url.split('#')[0];
  return { kind: 'page', title, path: joinPath(baseDir, clean) };
}

function firstLink(p: Paragraph | undefined): Link | undefined {
  const child = p?.children.find(c => c.type === 'link');
  return child?.type === 'link' ? child : undefined;
}

function literateItems(list: List, baseDir: string): NavNode[] {
  return list.children.map((item: ListItem): NavNode => {
    const para = item.children.find(c => c.type === 'paragraph') as
      | Paragraph
      | undefined;
    const sub = item.children.find(c => c.type === 'list') as List | undefined;
    const link = firstLink(para);
    const title = link
      ? toString(link)
      : toString(para ?? { type: 'paragraph', children: [] });
    if (sub) {
      return {
        kind: 'section',
        title,
        ...(link && !isExternal(link.url)
          ? { path: joinPath(baseDir, link.url.split('#')[0]) }
          : {}),
        children: literateItems(sub, baseDir),
      };
    }
    if (link) return linkNode(title, link.url, baseDir);
    return { kind: 'section', title, children: [] };
  });
}

/**
 * Reads a literate-nav file. Paths in the result are relative to `docsDir`.
 *
 * @param navFileDir - Directory of the nav file, relative to `docsDir`.
 * @public
 */
export function parseLiterateNav(markdown: string, navFileDir = ''): NavNode[] {
  const tree = fromMarkdown(markdown);
  const list = tree.children.find(c => c.type === 'list') as List | undefined;
  return list ? literateItems(list, navFileDir) : [];
}

function mkdocsItems(value: unknown): NavNode[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): NavNode[] => {
    if (typeof entry === 'string') {
      return [
        isExternal(entry)
          ? { kind: 'link', title: entry, url: entry }
          : { kind: 'page', path: joinPath(entry) },
      ];
    }
    if (entry && typeof entry === 'object') {
      return Object.entries(entry as Record<string, unknown>).map(
        ([title, v]): NavNode => {
          if (typeof v === 'string') return linkNode(title, v, '');
          return { kind: 'section', title, children: mkdocsItems(v) };
        },
      );
    }
    return [];
  });
}

/**
 * Reads the `nav:` of an `mkdocs.yml`. Paths are relative to `docsDir`.
 *
 * @public
 */
export function parseMkdocsNav(mkdocsYaml: string): NavNode[] {
  return mkdocsItems(loadMkdocsConfig(mkdocsYaml).value.nav);
}

const pageTitleFromPath = (path: string) => {
  const base = path.split('/').pop()!.replace(/\.md$/, '');
  return base === 'index'
    ? undefined
    : base.replace(/[-_]/g, ' ').replace(/^./, c => c.toUpperCase());
};

/**
 * Builds a navigation tree from Markdown files, as MkDocs does without a nav:
 * alphabetical, with `index.md` first in each directory.
 *
 * @param paths - Markdown file paths relative to `docsDir`.
 * @param order - Optional per-directory ordering (directory path to entry names).
 * @public
 */
export function implicitNav(
  paths: string[],
  order: Record<string, { names: string[]; title?: string }> = {},
): NavNode[] {
  type Dir = { files: string[]; dirs: Map<string, Dir> };
  const root: Dir = { files: [], dirs: new Map() };
  for (const p of paths.filter(x => x.endsWith('.md'))) {
    const parts = p.split('/');
    let dir = root;
    for (const part of parts.slice(0, -1)) {
      if (!dir.dirs.has(part))
        dir.dirs.set(part, { files: [], dirs: new Map() });
      dir = dir.dirs.get(part)!;
    }
    dir.files.push(p);
  }
  const build = (dir: Dir, dirPath: string): NavNode[] => {
    type Entry = { name: string; node: NavNode };
    const entries: Entry[] = [
      ...dir.files.map(f => ({
        name: f.split('/').pop()!,
        node: {
          kind: 'page',
          path: f,
          ...(pageTitleFromPath(f) ? { title: pageTitleFromPath(f) } : {}),
        } as NavNode,
      })),
      ...[...dir.dirs.entries()].map(([name, d]) => {
        const childPath = joinPath(dirPath, name);
        return {
          name,
          node: {
            kind: 'section',
            title:
              order[childPath]?.title ??
              name.replace(/[-_]/g, ' ').replace(/^./, c => c.toUpperCase()),
            children: build(d, childPath),
          } as NavNode,
        };
      }),
    ];
    const explicit = order[dirPath]?.names;
    entries.sort((a, b) => {
      if (explicit) {
        const ia = explicit.indexOf(a.name);
        const ib = explicit.indexOf(b.name);
        const restIndex = explicit.indexOf('...');
        const rest = restIndex === -1 ? Infinity : restIndex;
        const ra = ia === -1 ? rest : ia;
        const rb = ib === -1 ? rest : ib;
        if (ra !== rb) return ra - rb;
      }
      if (a.name === 'index.md') return -1;
      if (b.name === 'index.md') return 1;
      return a.name.localeCompare(b.name);
    });
    return entries.map(e => e.node);
  };
  return build(root, '');
}

/**
 * Reads an awesome-pages `.pages` file into ordering for {@link implicitNav}.
 *
 * @public
 */
export function parseAwesomePagesFile(yaml: string): {
  names: string[];
  title?: string;
} {
  const value = parseYaml(yaml).toJS() as Record<string, unknown> | null;
  const nav = Array.isArray(value?.nav) ? value!.nav : [];
  return {
    names: nav.map(entry => {
      if (typeof entry === 'string') return entry;
      if (entry && typeof entry === 'object') {
        return String(Object.values(entry as object)[0]);
      }
      return '';
    }),
    ...(typeof value?.title === 'string' ? { title: value.title } : {}),
  };
}

/**
 * Builds the navigation tree for a docs site.
 *
 * @param files - Repo-relative paths of all files under `docsDir`.
 * @param readFile - Reads a repo-relative file, undefined if missing.
 * @public
 */
export async function buildNavTree(
  profile: FeatureProfile,
  files: string[],
  readFile: (path: string) => Promise<string | undefined>,
): Promise<NavTree> {
  const prefix = profile.docsDir ? `${profile.docsDir}/` : '';
  const relative = files
    .filter(f => f.startsWith(prefix))
    .map(f => f.slice(prefix.length));
  const base = { strategy: profile.navStrategy, editable: profile.navEditable };

  switch (profile.navStrategy) {
    case 'literate-nav': {
      const text = profile.navFile
        ? await readFile(profile.navFile)
        : undefined;
      if (text === undefined) return { ...base, items: implicitNav(relative) };
      const navDir = dirname(profile.navFile!.slice(prefix.length));
      return { ...base, items: parseLiterateNav(text, navDir) };
    }
    case 'mkdocs-nav': {
      const text = await readFile(profile.mkdocsPath);
      return { ...base, items: text ? parseMkdocsNav(text) : [] };
    }
    case 'awesome-pages': {
      const order: Record<string, { names: string[]; title?: string }> = {};
      for (const pagesFile of relative.filter(f => f.endsWith('.pages'))) {
        const text = await readFile(prefix + pagesFile);
        if (text !== undefined) {
          try {
            order[dirname(pagesFile)] = parseAwesomePagesFile(text);
          } catch {
            // Ignore broken .pages files; fall back to alphabetical order.
          }
        }
      }
      return { ...base, items: implicitNav(relative, order) };
    }
    default:
      return { ...base, items: implicitNav(relative) };
  }
}
