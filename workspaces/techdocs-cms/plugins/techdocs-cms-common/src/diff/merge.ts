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
import { diff3Merge } from 'node-diff3';
import type { MergeChunk } from '../types';

/**
 * Result of a three-way text merge.
 *
 * @public
 */
export type MergeResult =
  | { clean: true; content: string }
  | { clean: false; chunks: MergeChunk[] };

const toLines = (text: string) => text.split('\n');

/**
 * Three-way merges the user's version of a file with upstream changes.
 * Line-based: edits to the same or adjacent lines conflict.
 *
 * @param base - The file the user started from.
 * @param theirs - The file as it is upstream now.
 * @param mine - The user's version.
 * @public
 */
export function mergeText(
  base: string,
  theirs: string,
  mine: string,
): MergeResult {
  if (theirs === base || theirs === mine) return { clean: true, content: mine };
  if (mine === base) return { clean: true, content: theirs };

  const regions = diff3Merge(toLines(mine), toLines(base), toLines(theirs), {
    excludeFalseConflicts: true,
  });
  const chunks: MergeChunk[] = regions.map(r =>
    r.ok
      ? { kind: 'ok', lines: r.ok }
      : {
          kind: 'conflict',
          base: r.conflict!.o,
          theirs: r.conflict!.b,
          mine: r.conflict!.a,
        },
  );
  if (chunks.every(c => c.kind === 'ok')) {
    return {
      clean: true,
      content: chunks.flatMap(c => (c.kind === 'ok' ? c.lines : [])).join('\n'),
    };
  }
  return { clean: false, chunks };
}

/**
 * How the user resolved one conflict.
 *
 * @public
 */
export type ConflictChoice = 'mine' | 'theirs' | 'both' | { custom: string };

/**
 * Builds the final file from merge chunks and one choice per conflict.
 *
 * @public
 */
export function resolveConflicts(
  chunks: MergeChunk[],
  choices: ConflictChoice[],
): string {
  let conflictIndex = 0;
  const lines: string[] = [];
  for (const chunk of chunks) {
    if (chunk.kind === 'ok') {
      lines.push(...chunk.lines);
      continue;
    }
    const choice = choices[conflictIndex++];
    if (choice === undefined) {
      throw new Error(`Conflict ${conflictIndex} has no resolution`);
    }
    if (choice === 'mine') lines.push(...chunk.mine);
    else if (choice === 'theirs') lines.push(...chunk.theirs);
    else if (choice === 'both') lines.push(...chunk.theirs, ...chunk.mine);
    else lines.push(...choice.custom.split('\n'));
  }
  if (conflictIndex !== choices.length) {
    throw new Error('More resolutions than conflicts');
  }
  return lines.join('\n');
}
