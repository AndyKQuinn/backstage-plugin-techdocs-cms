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
import type { RootContent } from 'mdast';

/**
 * Formatting conventions detected in a document, used when writing changed
 * blocks so they match the rest of the file.
 *
 * @public
 */
export interface MarkdownStyle {
  bullet: '-' | '*' | '+';
  emphasis: '*' | '_';
  strong: '*' | '_';
  fence: '`' | '~';
  /** Spaces between a list marker and its content: `one` (1) or `tab` (to column 4). */
  listItemIndent: 'one' | 'tab';
  rule: '-' | '*' | '_';
  eol: '\n' | '\r\n';
}

/**
 * Fields every block has. `raw` and `trailing` come from the original source.
 *
 * @public
 */
export interface DocBlockBase {
  /** Exact original source of the block. Absent for blocks created in the editor. */
  raw?: string;
  /** Whitespace after the block up to the next block (or end of file). */
  trailing?: string;
  /** Set when the block was changed and must be re-serialized. */
  dirty?: boolean;
}

/**
 * A standard Markdown block, as one top-level mdast node.
 *
 * @public
 */
export interface MarkdownBlock extends DocBlockBase {
  type: 'markdown';
  node: RootContent;
}

/**
 * Admonition (`!!!`) or collapsible details (`???`, `???+`).
 *
 * @public
 */
export interface AdmonitionBlock extends DocBlockBase {
  type: 'admonition';
  marker: '!!!' | '???' | '???+';
  /** Admonition type, e.g. `note`, `warning`. */
  kind: string;
  /** Extra classes after the type, e.g. `inline end`. */
  classes: string[];
  /** Undefined: default title. Empty string: no title bar. */
  title?: string;
  /** Blank lines between the header and the first child. */
  leading?: string;
  children: DocBlock[];
}

/**
 * One tab of a content-tabs group.
 *
 * @public
 */
export interface Tab {
  label: string;
  /** `===+`: the tab that is open by default. */
  active?: boolean;
  /** Blank lines between the tab header and its first child. */
  leading?: string;
  children: DocBlock[];
  /** Whitespace between this tab and the next one. */
  trailing?: string;
}

/**
 * A group of content tabs (`=== "Label"`).
 *
 * @public
 */
export interface TabsBlock extends DocBlockBase {
  type: 'tabs';
  /** True when the group starts with `===!` (forces a new group). */
  newGroup?: boolean;
  tabs: Tab[];
}

/**
 * Why a block is kept as raw source instead of being edited visually.
 *
 * @public
 */
export type OpaqueReason =
  | 'html'
  | 'macro'
  | 'snippet'
  | 'abbreviation'
  | 'definition-list'
  | 'math'
  | 'disabled-extension'
  | 'unknown';

/**
 * Syntax the editor can't show visually. Kept verbatim, editable as text.
 *
 * @public
 */
export interface OpaqueBlock extends DocBlockBase {
  type: 'opaque';
  reason: OpaqueReason;
  /** Current source of the block. Equals `raw` until edited. */
  source: string;
}

/**
 * A top-level (or container child) block of a page.
 *
 * @public
 */
export type DocBlock =
  | MarkdownBlock
  | AdmonitionBlock
  | TabsBlock
  | OpaqueBlock;

/**
 * YAML front matter at the top of a page.
 *
 * @public
 */
export interface FrontMatter {
  /** Original source including the `---` fences. */
  raw?: string;
  /** The YAML between the fences. */
  yaml: string;
  trailing?: string;
  dirty?: boolean;
}

/**
 * A parsed page.
 *
 * @public
 */
export interface MdDocument {
  /** Whitespace before the first block. */
  leading: string;
  frontMatter?: FrontMatter;
  blocks: DocBlock[];
  style: MarkdownStyle;
}

/**
 * Options for parsing.
 *
 * @public
 */
export interface ParseOptions {
  /**
   * Enabled markdown extensions (from the feature profile). When given,
   * MkDocs containers whose extension is disabled are kept as opaque blocks.
   * When omitted, every supported extension is treated as enabled.
   */
  markdownExtensions?: readonly string[];
}
