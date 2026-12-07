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
import type { Node as PMNode } from '@tiptap/pm/model';
import { headingAnchors, resolveLink } from '../util/links';
import type { Problem } from './lint';

/** What the link checker knows about the site. */
export interface LinkContext {
  /** Repo path of the page being edited. */
  path: string;
  /** Repo paths that exist (published + new drafts − deleted). */
  files: Set<string>;
  /** Page sources, when loaded, for anchor checks. */
  pages: Record<string, string>;
  /** The current page's own Markdown, for same-page anchors. */
  current: string;
}

/** Finds internal links and images that point nowhere. */
export function checkLinks(doc: PMNode, ctx: LinkContext): Problem[] {
  const problems: Problem[] = [];
  const anchorCache = new Map<string, Set<string>>();
  const anchorsOf = (path: string) => {
    if (!anchorCache.has(path)) {
      const src = path === ctx.path ? ctx.current : ctx.pages[path];
      anchorCache.set(
        path,
        src === undefined ? new Set(['*']) : headingAnchors(src),
      );
    }
    return anchorCache.get(path)!;
  };
  const check = (url: string, from: number, to: number, label: string) => {
    const { target, anchor } = resolveLink(ctx.path, url);
    if (!target) return;
    if (!ctx.files.has(target)) {
      problems.push({
        kind: 'link',
        message: `Link to a missing page or file: ${url}`,
        from,
        to,
        context: label,
      });
      return;
    }
    if (anchor) {
      const anchors = anchorsOf(target);
      if (!anchors.has('*') && !anchors.has(anchor)) {
        problems.push({
          kind: 'link',
          message: `No heading “#${anchor}” on ${target}`,
          from,
          to,
          context: label,
        });
      }
    }
  };
  doc.descendants((node, pos) => {
    if (node.type.name === 'image' && node.attrs.src) {
      check(
        String(node.attrs.src),
        pos,
        pos + node.nodeSize,
        node.attrs.alt ?? '',
      );
      return false;
    }
    if (node.isText) {
      const link = node.marks.find(m => m.type.name === 'link');
      if (link?.attrs.href)
        check(
          String(link.attrs.href),
          pos,
          pos + node.nodeSize,
          node.text ?? '',
        );
    }
    return true;
  });
  return problems;
}
