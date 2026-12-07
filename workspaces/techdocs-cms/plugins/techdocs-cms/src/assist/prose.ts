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

/** A word in the document with its ProseMirror range. */
export interface WordRange {
  word: string;
  from: number;
  to: number;
}

/** Nodes whose text is not prose: never spellchecked. */
const SKIP_NODES = new Set([
  'codeBlock',
  'rawBlock',
  'rawInline',
  'mermaid',
  'image',
]);
const SKIP_MARKS = new Set(['code']);

const WORD = /[\p{L}][\p{L}\p{M}'’]*/gu;

/** Words that aren't worth checking: acronyms, camelCase, words with digits. */
export function isCheckable(word: string): boolean {
  if (word.length < 2) return false;
  if (/^[\p{Lu}\d]+$/u.test(word)) return false; // API, HTTP2
  if (/\p{Ll}\p{Lu}/u.test(word)) return false; // camelCase, iOS
  return true;
}

/** Prose words of a document, skipping code, raw source and URLs. */
export function proseWords(doc: PMNode): WordRange[] {
  const out: WordRange[] = [];
  doc.descendants((node, pos) => {
    if (SKIP_NODES.has(node.type.name)) return false;
    if (!node.isText || !node.text) return true;
    if (node.marks.some(m => SKIP_MARKS.has(m.type.name))) return false;
    const text = node.text;
    // Blank out URLs and emails so their parts aren't checked.
    const cleaned = text.replace(
      /\b(?:https?:\/\/|www\.)\S+|\S+@\S+\.\S+/g,
      m => ' '.repeat(m.length),
    );
    for (const match of cleaned.matchAll(WORD)) {
      const word = match[0].replace(/['’]+$/, '');
      if (!isCheckable(word)) continue;
      const from = pos + match.index!;
      out.push({ word, from, to: from + word.length });
    }
    return false;
  });
  return out;
}

/** Finds the first occurrence of some text in the document (for jumps). */
export function findText(
  doc: PMNode,
  needle: string,
): { from: number; to: number } | undefined {
  const target = needle.trim();
  if (!target) return undefined;
  let found: { from: number; to: number } | undefined;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (node.isTextblock) {
      const text = node.textContent;
      const i = text.indexOf(target);
      if (i >= 0) {
        found = { from: pos + 1 + i, to: pos + 1 + i + target.length };
        return false;
      }
    }
    return true;
  });
  return found;
}
