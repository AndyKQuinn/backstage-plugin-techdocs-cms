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
import type { Root } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { toString } from 'mdast-util-to-string';
import { visit } from 'unist-util-visit';
import {
  dirname,
  joinPath,
  relativePath,
} from '@backstage-community/plugin-techdocs-cms-common';

/** A link or image in a page. */
export interface PageLink {
  url: string;
  /** Repo path it points at, for internal links. */
  target?: string;
  anchor?: string;
  kind: 'link' | 'image';
  line: number;
  /** Offsets of the URL text in the source, when it could be located. */
  start?: number;
  end?: number;
}

const isExternal = (url: string) => /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(url);

/** Resolves a link in `fromPath` to a repo path (undefined if external). */
export function resolveLink(
  fromPath: string,
  url: string,
): { target?: string; anchor?: string } {
  if (isExternal(url)) return {};
  const [rawPath, anchor] = url.split('#');
  const path = decodeURIComponent(rawPath.split('?')[0]);
  if (!path) return { target: fromPath, ...(anchor ? { anchor } : {}) };
  if (path.startsWith('/')) return {};
  return {
    target: joinPath(dirname(fromPath), path),
    ...(anchor ? { anchor } : {}),
  };
}

/** Finds links and images in a page, with source offsets of their URLs. */
export function extractLinks(path: string, markdown: string): PageLink[] {
  let tree: Root;
  try {
    tree = fromMarkdown(markdown);
  } catch {
    return [];
  }
  const out: PageLink[] = [];
  visit(tree, ['link', 'image', 'definition'], (node: any) => {
    const url: string = node.url;
    if (!url) return;
    const pos = node.position;
    let start: number | undefined;
    let end: number | undefined;
    const from: number | undefined = pos?.start.offset;
    if (from !== undefined) {
      const text = markdown.slice(from, pos.end.offset);
      const idx = text.lastIndexOf(url);
      if (idx >= 0) {
        start = from + idx;
        end = start + url.length;
      }
    }
    out.push({
      url,
      ...resolveLink(path, url),
      kind: node.type === 'image' ? 'image' : 'link',
      line: pos?.start.line ?? 0,
      ...(start !== undefined ? { start, end } : {}),
    });
  });
  return out;
}

/** MkDocs (Python-Markdown toc) heading ids. */
export function headingSlug(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[-\s]+/g, '-');
}

/** Heading anchors of a page, including explicit `{#id}` attributes. */
export function headingAnchors(markdown: string): Set<string> {
  const anchors = new Set<string>();
  let tree: Root;
  try {
    tree = fromMarkdown(markdown);
  } catch {
    return anchors;
  }
  const seen = new Map<string, number>();
  visit(tree, 'heading', node => {
    const text = toString(node);
    const explicit = /\{\s*#([\w-]+)[^}]*\}\s*$/.exec(text)?.[1];
    if (explicit) {
      anchors.add(explicit);
      return;
    }
    const base = headingSlug(text);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    anchors.add(n ? `${base}_${n}` : base);
  });
  return anchors;
}

/** Pages (from `pages`) that link to `target`. */
export function inboundLinks(
  pages: Record<string, string>,
  target: string,
): Array<{ path: string; links: PageLink[] }> {
  const isDir = target.endsWith('/');
  return Object.entries(pages)
    .map(([path, md]) => ({
      path,
      links: extractLinks(path, md).filter(l =>
        isDir ? l.target?.startsWith(target) : l.target === target,
      ),
    }))
    .filter(e => e.path !== target && e.links.length);
}

/**
 * Rewrites links in a page that point at `from` to point at `to`, keeping
 * anchors and relative style. Returns the page unchanged if nothing matched.
 */
export function rewriteLinks(
  path: string,
  markdown: string,
  from: string,
  to: string,
  /** Where this page itself ends up, if it moves too. */
  newPath = path,
): string {
  const links = extractLinks(path, markdown).filter(
    l => l.start !== undefined && l.target === from,
  );
  let out = markdown;
  for (const l of links.sort((a, b) => b.start! - a.start!)) {
    const rel = relativePath(dirname(newPath), to);
    const url = rel + (l.anchor ? `#${l.anchor}` : '');
    out = out.slice(0, l.start) + url + out.slice(l.end);
  }
  return out;
}

/**
 * Rewrites a page's own internal links for its new location, so they keep
 * pointing at the same files after it moves from `path` to `newPath`.
 */
export function relocateLinks(
  path: string,
  markdown: string,
  newPath: string,
): string {
  const links = extractLinks(path, markdown).filter(
    l =>
      l.start !== undefined && l.target !== undefined && !l.url.startsWith('#'),
  );
  let out = markdown;
  for (const l of links.sort((a, b) => b.start! - a.start!)) {
    const target = l.target === path ? newPath : l.target!;
    const url =
      relativePath(dirname(newPath), target) + (l.anchor ? `#${l.anchor}` : '');
    out = out.slice(0, l.start) + url + out.slice(l.end);
  }
  return out;
}
