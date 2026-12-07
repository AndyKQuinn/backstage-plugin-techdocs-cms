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
import { diffLines, diffWordsWithSpace } from 'diff';
import { toString } from 'mdast-util-to-string';
import { parseDocument } from '../markdown/parse';
import { serializeBlock } from '../markdown/serialize';
import type {
  DocBlock,
  MarkdownStyle,
  MdDocument,
  ParseOptions,
} from '../markdown/types';

/**
 * A run of text in a diff.
 *
 * @public
 */
export interface DiffPart {
  value: string;
  added?: boolean;
  removed?: boolean;
}

/**
 * One entry of a block-level diff between two versions of a page.
 *
 * @public
 */
export type BlockDiff =
  | { op: 'equal'; block: DocBlock }
  | { op: 'insert'; block: DocBlock }
  | { op: 'delete'; block: DocBlock }
  | {
      op: 'change';
      before: DocBlock;
      after: DocBlock;
      /**
       * Word-level changes of the block's plain text, for prose blocks
       * (paragraphs and headings of the same kind).
       */
      text?: DiffPart[];
      /** Line-level changes of the block's Markdown source. */
      source: DiffPart[];
      /** For admonitions: the diff of their contents. */
      children?: BlockDiff[];
    };

const PROSE = new Set(['paragraph', 'heading']);

function blockSource(block: DocBlock, style: MarkdownStyle): string {
  return serializeBlock(block, style).replace(/\r\n/g, '\n');
}

/** Longest common subsequence over block keys. */
function lcs(a: string[], b: string[]): Array<[number, number]> {
  const dp: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i][j] =
        a[i] === b[j]
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const pairs: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

function sameKind(a: DocBlock, b: DocBlock) {
  if (a.type !== b.type) return false;
  if (a.type === 'markdown' && b.type === 'markdown') {
    return a.node.type === b.node.type;
  }
  return true;
}

function changeEntry(
  before: DocBlock,
  after: DocBlock,
  beforeSrc: string,
  afterSrc: string,
  styles: [MarkdownStyle, MarkdownStyle],
): BlockDiff {
  const entry: BlockDiff = {
    op: 'change',
    before,
    after,
    source: diffLines(beforeSrc, afterSrc),
  };
  if (
    before.type === 'markdown' &&
    after.type === 'markdown' &&
    PROSE.has(before.node.type)
  ) {
    entry.text = diffWordsWithSpace(
      toString(before.node),
      toString(after.node),
    );
  }
  if (before.type === 'admonition' && after.type === 'admonition') {
    entry.children = diffBlockLists(before.children, after.children, styles);
  }
  return entry;
}

/**
 * Diffs two versions of a page block by block. Unchanged blocks are `equal`;
 * a removed block followed by an added block of the same kind becomes a
 * `change` with word-level detail.
 *
 * @public
 */
export function diffDocuments(
  before: MdDocument,
  after: MdDocument,
): BlockDiff[] {
  return diffBlockLists(before.blocks, after.blocks, [
    before.style,
    after.style,
  ]);
}

function diffBlockLists(
  beforeBlocks: DocBlock[],
  afterBlocks: DocBlock[],
  styles: [MarkdownStyle, MarkdownStyle],
): BlockDiff[] {
  const aSrc = beforeBlocks.map(b => blockSource(b, styles[0]));
  const bSrc = afterBlocks.map(b => blockSource(b, styles[1]));
  const pairs = lcs(aSrc, bSrc);

  const out: BlockDiff[] = [];
  let i = 0;
  let j = 0;
  const flush = (untilI: number, untilJ: number) => {
    const removed = beforeBlocks
      .slice(i, untilI)
      .map((block, k) => ({ block, src: aSrc[i + k] }));
    const added = afterBlocks
      .slice(j, untilJ)
      .map((block, k) => ({ block, src: bSrc[j + k] }));
    while (removed.length || added.length) {
      const r = removed[0];
      const a = added[0];
      if (r && a && sameKind(r.block, a.block)) {
        out.push(changeEntry(r.block, a.block, r.src, a.src, styles));
        removed.shift();
        added.shift();
      } else if (r && (!a || removed.length >= added.length)) {
        out.push({ op: 'delete', block: r.block });
        removed.shift();
      } else if (a) {
        out.push({ op: 'insert', block: a.block });
        added.shift();
      }
    }
  };
  for (const [pi, pj] of pairs) {
    flush(pi, pj);
    out.push({ op: 'equal', block: afterBlocks[pj] });
    i = pi + 1;
    j = pj + 1;
  }
  flush(beforeBlocks.length, afterBlocks.length);
  return out;
}

/**
 * Parses and diffs two versions of a page's source.
 *
 * @public
 */
export function diffPageSources(
  before: string,
  after: string,
  options?: ParseOptions,
): { blocks: BlockDiff[]; frontMatter?: DiffPart[] } {
  const a = parseDocument(before, options);
  const b = parseDocument(after, options);
  const fmA = a.frontMatter?.yaml ?? '';
  const fmB = b.frontMatter?.yaml ?? '';
  return {
    blocks: diffDocuments(a, b),
    ...(fmA !== fmB ? { frontMatter: diffLines(fmA, fmB) } : {}),
  };
}
