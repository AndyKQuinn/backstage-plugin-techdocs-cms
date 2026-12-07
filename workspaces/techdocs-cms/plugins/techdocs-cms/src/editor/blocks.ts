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
import type { AnyExtension, Editor } from '@tiptap/core';
import { createApiRef } from '@backstage/core-plugin-api';
import type { FeatureProfile } from '@backstage-community/plugin-techdocs-cms-common';

/**
 * Something a user can insert from the toolbar or the `/` menu.
 *
 * @public
 */
export interface CmsInsertItem {
  id: string;
  label: string;
  group: 'text' | 'lists' | 'blocks' | 'mkdocs' | 'custom';
  keywords?: string[];
  /** Whether the site's MkDocs config supports this block. */
  isAvailable?(profile: FeatureProfile): boolean;
  run(editor: Editor): void;
}

/**
 * Custom blocks and editor extensions an app adds to the CMS editor.
 *
 * @public
 */
export interface TechDocsCmsEditorExtensions {
  /**
   * Extra Tiptap extensions for behaviour (shortcuts, input rules, plugins).
   * New node types are not supported: they can't be written back to Markdown.
   */
  extensions?: AnyExtension[];
  /** Extra items for the toolbar's insert menu and the `/` menu. */
  insertItems?: CmsInsertItem[];
}

/**
 * Register custom editor blocks by providing this API in your app.
 *
 * @public
 */
export const techdocsCmsEditorExtensionsApiRef =
  createApiRef<TechDocsCmsEditorExtensions>({
    id: 'plugin.techdocs-cms.editor-extensions',
  });

const has = (ext: string) => (p: FeatureProfile) =>
  p.markdownExtensions.includes(ext);

const para = (text = '') =>
  text
    ? { type: 'paragraph', content: [{ type: 'text', text }] }
    : { type: 'paragraph' };

/** Built-in insertable blocks. */
export const BUILTIN_INSERT_ITEMS: CmsInsertItem[] = [
  {
    id: 'paragraph',
    label: 'Text',
    group: 'text',
    keywords: ['paragraph', 'p'],
    run: e => e.chain().focus().setParagraph().run(),
  },
  ...[1, 2, 3].map(
    (level): CmsInsertItem => ({
      id: `h${level}`,
      label: `Heading ${level}`,
      group: 'text',
      keywords: ['heading', 'title', `h${level}`],
      run: e =>
        e
          .chain()
          .focus()
          .toggleHeading({ level: level as 1 | 2 | 3 })
          .run(),
    }),
  ),
  {
    id: 'bulletList',
    label: 'Bulleted list',
    group: 'lists',
    keywords: ['ul', 'bullet'],
    run: e => e.chain().focus().toggleBulletList().run(),
  },
  {
    id: 'orderedList',
    label: 'Numbered list',
    group: 'lists',
    keywords: ['ol', 'numbered'],
    run: e => e.chain().focus().toggleOrderedList().run(),
  },
  {
    id: 'taskList',
    label: 'Checklist',
    group: 'lists',
    keywords: ['todo', 'task', 'checkbox'],
    isAvailable: has('pymdownx.tasklist'),
    run: e => e.chain().focus().toggleTaskList().run(),
  },
  {
    id: 'blockquote',
    label: 'Quote',
    group: 'blocks',
    keywords: ['blockquote'],
    run: e => e.chain().focus().toggleBlockquote().run(),
  },
  {
    id: 'codeBlock',
    label: 'Code block',
    group: 'blocks',
    keywords: ['code', 'snippet', 'pre'],
    run: e => e.chain().focus().toggleCodeBlock().run(),
  },
  {
    id: 'table',
    label: 'Table',
    group: 'blocks',
    keywords: ['grid'],
    isAvailable: has('tables'),
    run: e =>
      e
        .chain()
        .focus()
        .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
        .run(),
  },
  {
    id: 'horizontalRule',
    label: 'Divider',
    group: 'blocks',
    keywords: ['hr', 'rule', 'line'],
    run: e => e.chain().focus().setHorizontalRule().run(),
  },
  {
    id: 'admonition',
    label: 'Callout (note, tip, warning…)',
    group: 'mkdocs',
    keywords: ['admonition', 'note', 'tip', 'warning', 'callout'],
    isAvailable: has('admonition'),
    run: e =>
      e
        .chain()
        .focus()
        .insertContent({
          type: 'admonition',
          attrs: { kind: 'note' },
          content: [para()],
        })
        .run(),
  },
  {
    id: 'details',
    label: 'Collapsible section',
    group: 'mkdocs',
    keywords: ['details', 'collapse', 'expand', 'spoiler'],
    isAvailable: has('pymdownx.details'),
    run: e =>
      e
        .chain()
        .focus()
        .insertContent({
          type: 'admonition',
          attrs: { kind: 'note', marker: '???', title: 'More details' },
          content: [para()],
        })
        .run(),
  },
  {
    id: 'tabs',
    label: 'Tabs',
    group: 'mkdocs',
    keywords: ['tabbed', 'tab'],
    isAvailable: has('pymdownx.tabbed'),
    run: e =>
      e
        .chain()
        .focus()
        .insertContent({
          type: 'tabs',
          content: [
            { type: 'tab', attrs: { label: 'Tab 1' }, content: [para()] },
            { type: 'tab', attrs: { label: 'Tab 2' }, content: [para()] },
          ],
        })
        .run(),
  },
  {
    id: 'mermaid',
    label: 'Diagram (Mermaid)',
    group: 'mkdocs',
    keywords: ['mermaid', 'diagram', 'chart', 'flow'],
    isAvailable: has('pymdownx.superfences'),
    run: e =>
      e
        .chain()
        .focus()
        .insertContent({
          type: 'mermaid',
          attrs: { source: 'graph TD\n  A[Start] --> B[End]' },
        })
        .run(),
  },
  {
    id: 'rawBlock',
    label: 'Raw Markdown / HTML',
    group: 'blocks',
    keywords: ['html', 'markdown', 'raw', 'source'],
    run: e =>
      e
        .chain()
        .focus()
        .insertContent({
          type: 'rawBlock',
          attrs: { source: '', reason: 'unknown' },
        })
        .run(),
  },
];

/** The insert items available for a site. */
export function availableItems(
  profile: FeatureProfile,
  custom: CmsInsertItem[] = [],
): CmsInsertItem[] {
  return [...BUILTIN_INSERT_ITEMS, ...custom].filter(
    i => !i.isAvailable || i.isAvailable(profile),
  );
}

/** Filters items for a `/` query. */
export function matchItems(
  items: CmsInsertItem[],
  query: string,
): CmsInsertItem[] {
  const q = query.toLowerCase().trim();
  if (!q) return items;
  return items.filter(
    i =>
      i.label.toLowerCase().includes(q) ||
      i.keywords?.some(k => k.startsWith(q)),
  );
}
