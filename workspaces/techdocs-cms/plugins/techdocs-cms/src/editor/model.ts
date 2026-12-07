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
import type { JSONContent } from '@tiptap/core';
import type {
  BlockContent,
  Code,
  List,
  ListItem,
  PhrasingContent,
  RootContent,
  Table,
  TableCell,
} from 'mdast';
import {
  AdmonitionBlock,
  DocBlock,
  MarkdownStyle,
  MdDocument,
  OpaqueBlock,
  serializeBlock,
  serializeDocument,
  stringifyMarkdownNode,
  TabsBlock,
} from '@backstage-community/plugin-techdocs-cms-common';

/**
 * Converts between the Markdown block model (`MdDocument`) and Tiptap JSON.
 *
 * Every block-level JSON node created from a source block carries a
 * `cmsId`. When converting back, a node whose JSON still equals what we
 * produced keeps the block's original bytes; anything else is re-serialized.
 * That is all the dirty tracking there is: no change events, no diffing.
 */

type Original = { block: DocBlock; json: JSONContent };

/** The editor's view of a document plus what's needed to write it back. */
export interface EditorModel {
  json: JSONContent;
  originals: Map<string, Original>;
  base: MdDocument;
}

let counter = 0;
const nextId = () => `b${++counter}`;

/** Deep equality for plain JSON. */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).filter(k => (a as any)[k] !== undefined);
  const kb = Object.keys(b).filter(k => (b as any)[k] !== undefined);
  if (ka.length !== kb.length) return false;
  return ka.every(k => jsonEqual((a as any)[k], (b as any)[k]));
}

// ---------------------------------------------------------------------------
// mdast -> JSON

type Mark = { type: string; attrs?: Record<string, unknown> };

function inlineSource(node: PhrasingContent, style: MarkdownStyle): string {
  return stringifyMarkdownNode({ type: 'paragraph', children: [node] }, style);
}

function phrasingToJson(
  nodes: PhrasingContent[],
  style: MarkdownStyle,
  marks: Mark[] = [],
): JSONContent[] {
  const withMarks = (n: JSONContent) => (marks.length ? { ...n, marks } : n);
  return nodes.flatMap((node): JSONContent[] => {
    switch (node.type) {
      case 'text':
        return node.value
          ? [withMarks({ type: 'text', text: node.value })]
          : [];
      case 'strong':
        return phrasingToJson(node.children, style, [
          ...marks,
          { type: 'bold' },
        ]);
      case 'emphasis':
        return phrasingToJson(node.children, style, [
          ...marks,
          { type: 'italic' },
        ]);
      case 'delete':
        return phrasingToJson(node.children, style, [
          ...marks,
          { type: 'strike' },
        ]);
      case 'inlineCode':
        return node.value
          ? [
              {
                type: 'text',
                text: node.value,
                marks: [...marks, { type: 'code' }],
              },
            ]
          : [];
      case 'link':
        return phrasingToJson(node.children, style, [
          {
            type: 'link',
            attrs: { href: node.url, title: node.title ?? null },
          },
          ...marks,
        ]);
      case 'break':
        return [{ type: 'hardBreak' }];
      case 'image':
        return [
          withMarks({
            type: 'image',
            attrs: {
              src: node.url,
              alt: node.alt ?? null,
              title: node.title ?? null,
            },
          }),
        ];
      default:
        // html, footnote and link references, ... : keep the source as-is.
        return [
          withMarks({
            type: 'rawInline',
            attrs: { source: inlineSource(node, style) },
          }),
        ];
    }
  });
}

const paragraphJson = (
  children: PhrasingContent[],
  style: MarkdownStyle,
): JSONContent => {
  const content = phrasingToJson(children, style);
  return content.length
    ? { type: 'paragraph', content }
    : { type: 'paragraph' };
};

function listToJson(list: List, style: MarkdownStyle): JSONContent {
  const isTask =
    !list.ordered && list.children.some(i => typeof i.checked === 'boolean');
  let type = 'bulletList';
  if (list.ordered) type = 'orderedList';
  else if (isTask) type = 'taskList';
  const attrs: Record<string, unknown> = { spread: Boolean(list.spread) };
  if (list.ordered) attrs.start = list.start ?? 1;
  return {
    type,
    attrs,
    content: list.children.map((item: ListItem) => {
      const content = item.children.map(c => mdastBlockToJson(c, style));
      return {
        type: isTask ? 'taskItem' : 'listItem',
        ...(isTask ? { attrs: { checked: Boolean(item.checked) } } : {}),
        // Tiptap list items must start with a paragraph.
        content:
          content[0]?.type === 'paragraph'
            ? content
            : [{ type: 'paragraph' }, ...content],
      };
    }),
  };
}

function tableToJson(table: Table, style: MarkdownStyle): JSONContent {
  return {
    type: 'table',
    attrs: { align: table.align ?? [] },
    content: table.children.map((row, r) => ({
      type: 'tableRow',
      content: row.children.map((cell: TableCell) => ({
        type: r === 0 ? 'tableHeader' : 'tableCell',
        content: [paragraphJson(cell.children, style)],
      })),
    })),
  };
}

function codeToJson(node: Code): JSONContent {
  if (node.lang === 'mermaid') {
    return { type: 'mermaid', attrs: { source: node.value } };
  }
  return {
    type: 'codeBlock',
    attrs: { language: node.lang ?? null, meta: node.meta ?? null },
    ...(node.value ? { content: [{ type: 'text', text: node.value }] } : {}),
  };
}

function mdastBlockToJson(
  node: RootContent,
  style: MarkdownStyle,
): JSONContent {
  switch (node.type) {
    case 'paragraph':
      return paragraphJson(node.children, style);
    case 'heading': {
      const content = phrasingToJson(node.children, style);
      return {
        type: 'heading',
        attrs: { level: node.depth },
        ...(content.length ? { content } : {}),
      };
    }
    case 'blockquote':
      return {
        type: 'blockquote',
        content: node.children.length
          ? node.children.map(c => mdastBlockToJson(c, style))
          : [{ type: 'paragraph' }],
      };
    case 'list':
      return listToJson(node, style);
    case 'code':
      return codeToJson(node);
    case 'thematicBreak':
      return { type: 'horizontalRule' };
    case 'table':
      return tableToJson(node, style);
    default:
      return {
        type: 'rawBlock',
        attrs: {
          source: stringifyMarkdownNode(node, style),
          reason: 'unknown',
        },
      };
  }
}

/** Puts JSON in the exact shape the editor reports (defaults filled in, text merged). */
export type Normalize = (json: JSONContent) => JSONContent;

function blockToJson(
  block: DocBlock,
  style: MarkdownStyle,
  originals: Map<string, Original>,
  normalize: Normalize,
): JSONContent {
  let json: JSONContent;
  switch (block.type) {
    case 'markdown':
      json =
        block.node.type === 'html' && block.raw !== undefined
          ? { type: 'rawBlock', attrs: { source: block.raw, reason: 'html' } }
          : mdastBlockToJson(block.node, style);
      if (json.type === 'rawBlock' && block.raw !== undefined) {
        json = { ...json, attrs: { ...json.attrs, source: block.raw } };
      }
      break;
    case 'opaque':
      json = {
        type: 'rawBlock',
        attrs: { source: block.source, reason: block.reason },
      };
      break;
    case 'admonition':
      json = {
        type: 'admonition',
        attrs: {
          marker: block.marker,
          kind: block.kind,
          classes: block.classes,
          title: block.title ?? null,
        },
        content: block.children.length
          ? block.children.map(c => blockToJson(c, style, originals, normalize))
          : [{ type: 'paragraph' }],
      };
      break;
    case 'tabs':
      json = {
        type: 'tabs',
        attrs: { newGroup: Boolean(block.newGroup) },
        content: block.tabs.map(tab => ({
          type: 'tab',
          attrs: { label: tab.label, active: Boolean(tab.active) },
          content: tab.children.length
            ? tab.children.map(c => blockToJson(c, style, originals, normalize))
            : [{ type: 'paragraph' }],
        })),
      };
      break;
    default:
      throw new Error(`Unknown block ${(block as DocBlock).type}`);
  }
  const cmsId = nextId();
  json = normalize({ ...json, attrs: { ...json.attrs, cmsId } });
  originals.set(cmsId, { block, json });
  return json;
}

/**
 * Builds the editor model for a parsed document.
 *
 * @public
 */
export function toEditorModel(
  doc: MdDocument,
  normalize: Normalize = j => j,
): EditorModel {
  const originals = new Map<string, Original>();
  const content = doc.blocks.map(b =>
    blockToJson(b, doc.style, originals, normalize),
  );
  return {
    json: {
      type: 'doc',
      content: content.length ? content : [{ type: 'paragraph' }],
    },
    originals,
    base: doc,
  };
}

// ---------------------------------------------------------------------------
// JSON -> mdast

const MARK_ORDER = ['link', 'bold', 'italic', 'strike'];

const markKey = (m: Mark) =>
  m.type === 'link' ? `link:${m.attrs?.href}:${m.attrs?.title ?? ''}` : m.type;

function wrap(mark: Mark, children: PhrasingContent[]): PhrasingContent {
  switch (mark.type) {
    case 'bold':
      return { type: 'strong', children };
    case 'italic':
      return { type: 'emphasis', children };
    case 'strike':
      return { type: 'delete', children };
    case 'link':
      return {
        type: 'link',
        url: String(mark.attrs?.href ?? ''),
        title: (mark.attrs?.title as string | null) ?? null,
        children,
      };
    default:
      return children[0];
  }
}

function leafToMdast(node: JSONContent): PhrasingContent {
  switch (node.type) {
    case 'text':
      return node.marks?.some(m => m.type === 'code')
        ? { type: 'inlineCode', value: node.text ?? '' }
        : { type: 'text', value: node.text ?? '' };
    case 'hardBreak':
      return { type: 'break' };
    case 'image':
      return {
        type: 'image',
        url: String(node.attrs?.src ?? ''),
        alt: (node.attrs?.alt as string | null) ?? null,
        title: (node.attrs?.title as string | null) ?? null,
      };
    case 'rawInline':
      return { type: 'html', value: String(node.attrs?.source ?? '') };
    default:
      return { type: 'text', value: '' };
  }
}

/** Rebuilds nested mark structure, merging runs that share outer marks. */
function inlineToMdast(nodes: JSONContent[], depth = 0): PhrasingContent[] {
  const sorted = (n: JSONContent) =>
    ((n.marks ?? []) as Mark[])
      .filter(m => MARK_ORDER.includes(m.type))
      .sort((a, b) => MARK_ORDER.indexOf(a.type) - MARK_ORDER.indexOf(b.type));
  const out: PhrasingContent[] = [];
  let i = 0;
  while (i < nodes.length) {
    const mark = sorted(nodes[i])[depth];
    if (!mark) {
      const leaf = leafToMdast(nodes[i]);
      const prev = out[out.length - 1];
      if (leaf.type === 'text' && prev?.type === 'text')
        prev.value += leaf.value;
      else out.push(leaf);
      i++;
      continue;
    }
    let j = i + 1;
    while (j < nodes.length) {
      const m = sorted(nodes[j])[depth];
      if (!m || markKey(m) !== markKey(mark)) break;
      j++;
    }
    out.push(wrap(mark, inlineToMdast(nodes.slice(i, j), depth + 1)));
    i = j;
  }
  return out;
}

function containerChildren(
  content: JSONContent[] | undefined,
  style: MarkdownStyle,
): BlockContent[] {
  return (content ?? []).map(c => jsonToMdastBlock(c, style) as BlockContent);
}

function isEmptyParagraph(n: JSONContent) {
  return n.type === 'paragraph' && !n.content?.length;
}

function jsonToMdastBlock(
  node: JSONContent,
  style: MarkdownStyle,
): RootContent {
  const attrs = node.attrs ?? {};
  switch (node.type) {
    case 'paragraph':
      return { type: 'paragraph', children: inlineToMdast(node.content ?? []) };
    case 'heading':
      return {
        type: 'heading',
        depth: Math.min(6, Math.max(1, Number(attrs.level ?? 1))) as 1,
        children: inlineToMdast(node.content ?? []),
      };
    case 'blockquote':
      return {
        type: 'blockquote',
        children: containerChildren(node.content, style),
      };
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return {
        type: 'list',
        ordered: node.type === 'orderedList',
        ...(node.type === 'orderedList'
          ? { start: Number(attrs.start ?? 1) }
          : {}),
        spread: Boolean(attrs.spread),
        children: (node.content ?? []).map(
          (item): ListItem => ({
            type: 'listItem',
            spread: Boolean(attrs.spread),
            ...(node.type === 'taskList'
              ? { checked: Boolean(item.attrs?.checked) }
              : {}),
            children: containerChildren(
              (item.content ?? []).filter(
                (c, idx, all) =>
                  !(idx === 0 && isEmptyParagraph(c) && all.length > 1),
              ),
              style,
            ),
          }),
        ),
      };
    case 'codeBlock':
      return {
        type: 'code',
        lang: (attrs.language as string | null) ?? null,
        meta: (attrs.meta as string | null) ?? null,
        value: (node.content ?? []).map(t => t.text ?? '').join(''),
      };
    case 'mermaid':
      return {
        type: 'code',
        lang: 'mermaid',
        meta: null,
        value: String(attrs.source ?? ''),
      };
    case 'horizontalRule':
      return { type: 'thematicBreak' };
    case 'table':
      return {
        type: 'table',
        align: (attrs.align as Table['align']) ?? [],
        children: (node.content ?? []).map(row => ({
          type: 'tableRow',
          children: (row.content ?? []).map(cell => ({
            type: 'tableCell',
            children: inlineToMdast(
              (cell.content ?? []).flatMap((p, i) =>
                i === 0
                  ? p.content ?? []
                  : [{ type: 'hardBreak' }, ...(p.content ?? [])],
              ),
            ),
          })),
        })),
      };
    case 'rawBlock':
      return { type: 'html', value: String(attrs.source ?? '') };
    default: {
      // A container (admonition, tabs) nested where mdast can't hold it:
      // write it out as raw source.
      const block = jsonToBlock(node, style, new Map());
      return { type: 'html', value: serializeBlock(block, style) };
    }
  }
}

// ---------------------------------------------------------------------------
// JSON -> DocBlock

function blockOfJson(node: JSONContent, style: MarkdownStyle): DocBlock {
  const attrs = node.attrs ?? {};
  switch (node.type) {
    case 'rawBlock':
      return {
        type: 'opaque',
        reason: (attrs.reason as OpaqueBlock['reason']) ?? 'unknown',
        source: String(attrs.source ?? ''),
      };
    default:
      return { type: 'markdown', node: jsonToMdastBlock(node, style) };
  }
}

function jsonToBlock(
  node: JSONContent,
  style: MarkdownStyle,
  originals: Map<string, Original>,
  used: Set<string> = new Set(),
): DocBlock {
  const id = node.attrs?.cmsId as string | undefined;
  const original = id && !used.has(id) ? originals.get(id) : undefined;
  if (original && jsonEqual(original.json, node)) {
    used.add(id!);
    return original.block;
  }
  if (id) used.add(id);

  let block: DocBlock;
  if (node.type === 'admonition') {
    const attrs = node.attrs ?? {};
    const prev =
      original?.block.type === 'admonition' ? original.block : undefined;
    const children = (node.content ?? []).map(c =>
      jsonToBlock(c, style, originals, used),
    );
    block = {
      type: 'admonition',
      marker: (attrs.marker as AdmonitionBlock['marker']) ?? '!!!',
      kind: String(attrs.kind ?? 'note'),
      classes: (attrs.classes as string[]) ?? [],
      ...(attrs.title !== null && attrs.title !== undefined
        ? { title: String(attrs.title) }
        : {}),
      ...(prev?.leading !== undefined
        ? { leading: prev.leading }
        : { leading: style.eol }),
      children:
        children.length === 1 && isEmptyBlock(children[0]) ? [] : children,
    };
  } else if (node.type === 'tabs') {
    const prev = original?.block.type === 'tabs' ? original.block : undefined;
    block = {
      type: 'tabs',
      newGroup: Boolean(node.attrs?.newGroup),
      tabs: (node.content ?? []).map((tab, i) => ({
        label: String(tab.attrs?.label ?? `Tab ${i + 1}`),
        ...(tab.attrs?.active ? { active: true } : {}),
        leading: prev?.tabs[i]?.leading ?? style.eol,
        ...(prev?.tabs[i]?.trailing !== undefined
          ? { trailing: prev.tabs[i].trailing }
          : {}),
        children: (tab.content ?? []).map(c =>
          jsonToBlock(c, style, originals, used),
        ),
      })),
    } as TabsBlock;
  } else {
    block = blockOfJson(node, style);
  }

  if (original) {
    // Edited in place: keep its spacing, re-serialize its content.
    return {
      ...block,
      raw: original.block.raw,
      ...(original.block.trailing !== undefined
        ? { trailing: original.block.trailing }
        : {}),
      dirty: true,
    } as DocBlock;
  }
  return block;
}

function isEmptyBlock(b: DocBlock) {
  return (
    b.type === 'markdown' &&
    b.node.type === 'paragraph' &&
    b.node.children.length === 0
  );
}

/**
 * Converts editor JSON back into a document, reusing the original bytes of
 * every unchanged block.
 *
 * @public
 */
export function fromEditorJson(
  model: EditorModel,
  json: JSONContent,
): MdDocument {
  const used = new Set<string>();
  const style = model.base.style;
  let blocks = (json.content ?? []).map(n =>
    jsonToBlock(n, style, model.originals, used),
  );
  // An empty editor still holds one empty paragraph.
  if (
    blocks.length === 1 &&
    isEmptyBlock(blocks[0]) &&
    !model.base.blocks.length
  )
    blocks = [];
  // A trailing empty paragraph is an editing artifact, not content.
  while (
    blocks.length &&
    isEmptyBlock(blocks[blocks.length - 1]) &&
    blocks[blocks.length - 1].raw === undefined
  ) {
    blocks = blocks.slice(0, -1);
  }
  // A block deleted from the end may have taken the final newline with it.
  const last = blocks[blocks.length - 1];
  const baseLast = model.base.blocks[model.base.blocks.length - 1];
  if (last && baseLast && last !== baseLast && last.trailing !== undefined) {
    blocks[blocks.length - 1] = {
      ...last,
      trailing: baseLast.trailing ?? style.eol,
    };
  }
  return { ...model.base, blocks };
}

/**
 * Writes the editor's content as Markdown.
 *
 * @public
 */
export function editorJsonToMarkdown(
  model: EditorModel,
  json: JSONContent,
): string {
  return serializeDocument(fromEditorJson(model, json));
}
