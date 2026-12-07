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
import { AnyExtension, Extension, Node } from '@tiptap/core';
import CodeBlock from '@tiptap/extension-code-block';
import Image from '@tiptap/extension-image';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import {
  Table,
  TableCell,
  TableHeader,
  TableRow,
} from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';

/** Block node types that carry a `cmsId` back to their source block. */
const BLOCK_TYPES = [
  'paragraph',
  'heading',
  'blockquote',
  'bulletList',
  'orderedList',
  'taskList',
  'codeBlock',
  'horizontalRule',
  'table',
  'admonition',
  'tabs',
  'rawBlock',
  'mermaid',
];

const hidden = (fallback: unknown) => ({
  default: fallback,
  rendered: false,
  keepOnSplit: false,
});

/** Attributes the Markdown mapping needs that stock nodes don't have. */
const CmsAttributes = Extension.create({
  name: 'cmsAttributes',
  addGlobalAttributes() {
    return [
      { types: BLOCK_TYPES, attributes: { cmsId: hidden(null) } },
      {
        types: ['bulletList', 'orderedList', 'taskList'],
        attributes: { spread: hidden(false) },
      },
      { types: ['codeBlock'], attributes: { meta: hidden(null) } },
      { types: ['table'], attributes: { align: hidden([]) } },
      { types: ['link'], attributes: { title: { default: null } } },
    ];
  },
});

/** MkDocs admonition (`!!!`) or collapsible details (`???`, `???+`). */
export const AdmonitionNode = Node.create({
  name: 'admonition',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes() {
    return {
      marker: { default: '!!!' },
      kind: { default: 'note' },
      classes: { default: [] },
      title: { default: null },
    };
  },
  parseHTML: () => [{ tag: 'div[data-admonition]' }],
  renderHTML: ({ node }) => [
    'div',
    {
      'data-admonition': node.attrs.kind,
      class: `admonition ${node.attrs.kind}`,
    },
    0,
  ],
});

/** pymdownx.tabbed group. */
export const TabsNode = Node.create({
  name: 'tabs',
  group: 'block',
  content: 'tab+',
  defining: true,
  addAttributes: () => ({ newGroup: { default: false } }),
  parseHTML: () => [{ tag: 'div[data-tabs]' }],
  renderHTML: () => ['div', { 'data-tabs': '' }, 0],
});

export const TabNode = Node.create({
  name: 'tab',
  content: 'block+',
  defining: true,
  isolating: true,
  addAttributes: () => ({
    label: { default: 'Tab' },
    active: { default: false },
  }),
  parseHTML: () => [{ tag: 'div[data-tab]' }],
  renderHTML: ({ node }) => ['div', { 'data-tab': node.attrs.label }, 0],
});

/** Source the editor can't show visually: kept verbatim ("rendered when published"). */
export const RawBlockNode = Node.create({
  name: 'rawBlock',
  group: 'block',
  atom: true,
  addAttributes: () => ({
    source: { default: '' },
    reason: { default: 'unknown' },
  }),
  parseHTML: () => [{ tag: 'pre[data-raw-block]' }],
  renderHTML: ({ node }) => [
    'pre',
    { 'data-raw-block': '' },
    node.attrs.source,
  ],
});

export const RawInlineNode = Node.create({
  name: 'rawInline',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({ source: { default: '' } }),
  parseHTML: () => [{ tag: 'code[data-raw-inline]' }],
  renderHTML: ({ node }) => [
    'code',
    { 'data-raw-inline': '' },
    node.attrs.source,
  ],
});

export const MermaidNode = Node.create({
  name: 'mermaid',
  group: 'block',
  atom: true,
  addAttributes: () => ({ source: { default: '' } }),
  parseHTML: () => [{ tag: 'pre[data-mermaid]' }],
  renderHTML: ({ node }) => ['pre', { 'data-mermaid': '' }, node.attrs.source],
});

/**
 * Node views and extra behaviour layered onto the schema by the editor UI.
 * Keys are node names.
 */
export type NodeViewOverrides = Partial<
  Record<string, (ext: Node) => AnyExtension>
>;

/**
 * The editor schema: stock Tiptap nodes plus MkDocs blocks. The schema is the
 * same for every site; the feature profile only gates the UI that inserts
 * blocks, since the parser already turns disabled syntax into raw blocks.
 *
 * @public
 */
export function createCmsExtensions(
  options: {
    overrides?: NodeViewOverrides;
    extra?: AnyExtension[];
    /** Maps an image's Markdown src to a URL the browser can load. */
    resolveImageSrc?: (src: string) => string;
  } = {},
): AnyExtension[] {
  const resolve = options.resolveImageSrc;
  const o = options.overrides ?? {};
  const apply = (node: Node) => (o[node.name] ? o[node.name]!(node) : node);
  return [
    StarterKit.configure({
      codeBlock: false,
      underline: false,
      link: {
        openOnClick: false,
        autolink: true,
        HTMLAttributes: { target: null, rel: null },
      },
      heading: { levels: [1, 2, 3, 4, 5, 6] },
    }),
    CmsAttributes,
    apply(CodeBlock as unknown as Node),
    (resolve
      ? Image.extend({
          renderHTML({ HTMLAttributes }) {
            return [
              'img',
              {
                ...HTMLAttributes,
                src: resolve(String(HTMLAttributes.src ?? '')),
              },
            ];
          },
        })
      : Image
    ).configure({ inline: true, allowBase64: false }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Table.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    apply(AdmonitionNode),
    apply(TabsNode),
    apply(TabNode),
    apply(RawBlockNode),
    apply(RawInlineNode),
    apply(MermaidNode),
    ...(options.extra ?? []),
  ];
}
