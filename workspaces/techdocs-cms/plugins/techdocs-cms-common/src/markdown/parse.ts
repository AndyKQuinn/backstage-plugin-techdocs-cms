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
import type { Nodes, RootContent } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import type {
  AdmonitionBlock,
  DocBlock,
  FrontMatter,
  MarkdownStyle,
  MdDocument,
  OpaqueReason,
  ParseOptions,
  Tab,
  TabsBlock,
} from './types';

/*
 * How parsing works
 *
 * A page is split into consecutive blocks that together cover the whole
 * source: each block keeps its exact original text (`raw`) and the whitespace
 * after it (`trailing`). Writing a document back out concatenates those
 * strings for every unchanged block, so an unedited page round-trips
 * byte-for-byte and an edit only touches the blocks that changed.
 *
 * MkDocs containers (admonitions, details, content tabs) are found line by
 * line, the way Python-Markdown does: a header line at column 0 after a blank
 * line, followed by lines indented by four spaces. Everything between
 * containers is parsed by mdast-util-from-markdown with GFM.
 */

const ADMONITION_RE =
  /^(!!!|\?\?\?\+?)[ \t]+([\w-]+)((?:[ \t]+[\w-]+)*)(?:[ \t]+"(.*)")?[ \t]*$/;
const TAB_RE = /^===([+!]{0,2})[ \t]+"(.*)"[ \t]*$/;
const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})/;

interface Line {
  text: string;
  start: number;
  /** End of the line's text, before the line ending. */
  end: number;
}

function splitLines(text: string): Line[] {
  const lines: Line[] = [];
  let start = 0;
  while (start < text.length) {
    const nl = text.indexOf('\n', start);
    const next = nl === -1 ? text.length : nl + 1;
    let end = nl === -1 ? text.length : nl;
    if (end > start && text[end - 1] === '\r') end -= 1;
    lines.push({ text: text.slice(start, end), start, end });
    start = next;
  }
  return lines;
}

const isBlank = (s: string) => s.trim() === '';
const isIndented = (s: string) => s.startsWith('    ') || s.startsWith('\t');

function dedent(text: string): string {
  return text
    .split('\n')
    .map(line => {
      if (line.startsWith('\t')) return line.slice(1);
      let i = 0;
      while (i < 4 && line[i] === ' ') i++;
      return line.slice(i);
    })
    .join('\n');
}

function extensionEnabled(options: ParseOptions, name: string) {
  return (
    !options.markdownExtensions || options.markdownExtensions.includes(name)
  );
}

interface StyleHints {
  bullet?: MarkdownStyle['bullet'];
  emphasis?: MarkdownStyle['emphasis'];
  strong?: MarkdownStyle['strong'];
  fence?: MarkdownStyle['fence'];
  listItemIndent?: MarkdownStyle['listItemIndent'];
  rule?: MarkdownStyle['rule'];
}

type Ranged = { block: DocBlock; start: number; end: number };

type Segment =
  | { kind: 'markdown'; start: number; end: number }
  | {
      kind: 'container';
      start: number;
      end: number;
      header: string;
      bodyStart: number;
    };

/** Finds MkDocs containers; everything else is a markdown segment. */
function segment(text: string): Segment[] {
  const lines = splitLines(text);
  const segments: Segment[] = [];
  let mdStart = 0;
  let prevBlank = true;
  let openFence: string | undefined;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].text;
    if (openFence) {
      const close = line.trim();
      if (
        close.startsWith(openFence[0].repeat(openFence.length)) &&
        /^(`+|~+)$/.test(close)
      ) {
        openFence = undefined;
      }
      prevBlank = false;
      continue;
    }
    const fence = FENCE_OPEN_RE.exec(line);
    if (fence) {
      openFence = fence[1];
      prevBlank = false;
      continue;
    }
    if (prevBlank && (ADMONITION_RE.test(line) || TAB_RE.test(line))) {
      let last = i;
      let j = i + 1;
      while (j < lines.length) {
        const l = lines[j].text;
        if (isBlank(l)) {
          j++;
          continue;
        }
        if (!isIndented(l)) break;
        last = j;
        j++;
      }
      if (lines[i].start > mdStart) {
        segments.push({
          kind: 'markdown',
          start: mdStart,
          end: lines[i].start,
        });
      }
      const bodyStart =
        i + 1 < lines.length ? lines[i + 1].start : lines[i].end;
      segments.push({
        kind: 'container',
        start: lines[i].start,
        end: lines[last].end,
        header: line,
        bodyStart: Math.min(bodyStart, lines[last].end),
      });
      mdStart = lines[last].end;
      i = last;
      prevBlank = false;
      continue;
    }
    prevBlank = isBlank(line);
  }
  if (mdStart < text.length) {
    segments.push({ kind: 'markdown', start: mdStart, end: text.length });
  }
  return segments;
}

function classifyOpaque(
  node: RootContent,
  raw: string,
  options: ParseOptions,
): OpaqueReason | undefined {
  if (node.type === 'html') return 'html';
  if (node.type === 'code') return undefined;
  if (/^[ \t]*;?-{2,}8<-{2,}/m.test(raw)) return 'snippet';
  if (/\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}/.test(raw)) return 'macro';
  if (node.type === 'paragraph') {
    if (/^\*\[[^\]]+\]:/m.test(raw)) return 'abbreviation';
    if (/^:[ \t]{1,3}\S/m.test(raw)) return 'definition-list';
    if (
      /^\$\$/m.test(raw) &&
      extensionEnabled(options, 'pymdownx.arithmatex')
    ) {
      return 'math';
    }
  }
  return undefined;
}

function collectStyle(node: Nodes, text: string, hints: StyleHints) {
  const pos = node.position;
  const at = (offset: number | undefined) =>
    offset === undefined ? undefined : text[offset];
  switch (node.type) {
    case 'list': {
      if (!node.ordered && pos && !hints.bullet) {
        const raw = text.slice(pos.start.offset, pos.end.offset);
        const m = /^[ \t]*([-*+])( +)/.exec(raw);
        if (m) {
          hints.bullet = m[1] as MarkdownStyle['bullet'];
          hints.listItemIndent = m[2].length >= 3 ? 'tab' : 'one';
        }
      }
      break;
    }
    case 'emphasis': {
      const c = at(pos?.start.offset);
      if (!hints.emphasis && (c === '*' || c === '_')) hints.emphasis = c;
      break;
    }
    case 'strong': {
      const c = at(pos?.start.offset);
      if (!hints.strong && (c === '*' || c === '_')) hints.strong = c;
      break;
    }
    case 'code': {
      const raw = pos
        ? text.slice(pos.start.offset, pos.end.offset).trimStart()
        : '';
      const f = raw[0];
      if (!hints.fence && (f === '`' || f === '~')) hints.fence = f;
      break;
    }
    case 'thematicBreak': {
      const raw = pos
        ? text.slice(pos.start.offset, pos.end.offset).trim()
        : '';
      const r = raw[0];
      if (!hints.rule && (r === '-' || r === '*' || r === '_')) hints.rule = r;
      break;
    }
    default:
      break;
  }
  if ('children' in node) {
    for (const child of node.children as Nodes[])
      collectStyle(child, text, hints);
  }
}

function parseMarkdownSegment(
  text: string,
  start: number,
  end: number,
  options: ParseOptions,
  hints: StyleHints,
): Ranged[] {
  const segText = text.slice(start, end);
  const tree = fromMarkdown(segText, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
  collectStyle(tree, segText, hints);
  const out: Ranged[] = [];
  for (const node of tree.children) {
    const s = node.position?.start.offset;
    const e = node.position?.end.offset;
    if (s === undefined || e === undefined) continue;
    const raw = segText.slice(s, e);
    const reason = classifyOpaque(node, raw, options);
    const block: DocBlock = reason
      ? { type: 'opaque', reason, source: raw }
      : { type: 'markdown', node };
    out.push({ block, start: start + s, end: start + e });
  }
  return out;
}

function parseContainer(
  text: string,
  seg: Extract<Segment, { kind: 'container' }>,
  options: ParseOptions,
  hints: StyleHints,
): DocBlock {
  const raw = text.slice(seg.start, seg.end);
  const body = dedent(
    text.slice(seg.bodyStart, seg.end).replace(/\r\n/g, '\n'),
  );
  const admonition = ADMONITION_RE.exec(seg.header);
  if (admonition) {
    const marker = admonition[1] as AdmonitionBlock['marker'];
    const ext = marker === '!!!' ? 'admonition' : 'pymdownx.details';
    if (!extensionEnabled(options, ext)) {
      return { type: 'opaque', reason: 'disabled-extension', source: raw };
    }
    const inner = parseBlocks(body, options, hints);
    return {
      type: 'admonition',
      marker,
      kind: admonition[2],
      classes: admonition[3].trim() ? admonition[3].trim().split(/[ \t]+/) : [],
      title: admonition[4],
      children: inner.blocks,
      leading: inner.leading,
    };
  }
  const tab = TAB_RE.exec(seg.header)!;
  if (!extensionEnabled(options, 'pymdownx.tabbed')) {
    return { type: 'opaque', reason: 'disabled-extension', source: raw };
  }
  const inner = parseBlocks(body, options, hints);
  const t: Tab = {
    label: tab[2],
    children: inner.blocks,
    ...(tab[1].includes('+') ? { active: true } : {}),
    leading: inner.leading,
  };
  return {
    type: 'tabs',
    tabs: [t],
    ...(tab[1].includes('!') ? { newGroup: true } : {}),
  };
}

/** Merges consecutive single-tab blocks into one tab group. */
function groupTabs(text: string, ranged: Ranged[]): Ranged[] {
  const out: Ranged[] = [];
  for (const r of ranged) {
    const prev = out[out.length - 1];
    if (
      prev &&
      prev.block.type === 'tabs' &&
      r.block.type === 'tabs' &&
      !r.block.newGroup &&
      text.slice(prev.end, r.start).trim() === ''
    ) {
      const group = prev.block as TabsBlock;
      group.tabs[group.tabs.length - 1].trailing = text.slice(
        prev.end,
        r.start,
      );
      group.tabs.push(...r.block.tabs);
      prev.end = r.end;
      continue;
    }
    out.push({ ...r });
  }
  return out;
}

/**
 * Parses a run of blocks. Exposed for nested containers and tests.
 *
 * @internal
 */
export function parseBlocks(
  text: string,
  options: ParseOptions,
  hints: StyleHints = {},
): { leading: string; blocks: DocBlock[] } {
  let ranged: Ranged[] = [];
  for (const seg of segment(text)) {
    if (seg.kind === 'markdown') {
      ranged.push(
        ...parseMarkdownSegment(text, seg.start, seg.end, options, hints),
      );
    } else {
      ranged.push({
        block: parseContainer(text, seg, options, hints),
        start: seg.start,
        end: seg.end,
      });
    }
  }
  ranged = groupTabs(text, ranged);

  // Anything non-whitespace between blocks would be lost: keep it as opaque.
  const complete: Ranged[] = [];
  let cursor = ranged.length ? ranged[0].start : text.length;
  const leadingEnd = cursor;
  for (let i = 0; i < ranged.length; i++) {
    const r = ranged[i];
    if (r.start > cursor && text.slice(cursor, r.start).trim() !== '') {
      const gap = text.slice(cursor, r.start);
      const s = cursor + (gap.length - gap.trimStart().length);
      const e = r.start - (gap.length - gap.trimEnd().length);
      complete.push({
        block: { type: 'opaque', reason: 'unknown', source: text.slice(s, e) },
        start: s,
        end: e,
      });
    }
    complete.push(r);
    cursor = r.end;
  }

  const blocks = complete.map((r, i) => {
    const next = complete[i + 1]?.start ?? text.length;
    r.block.raw = text.slice(r.start, r.end);
    r.block.trailing = text.slice(r.end, next);
    return r.block;
  });
  return { leading: text.slice(0, leadingEnd), blocks };
}

function parseFrontMatter(
  text: string,
): { frontMatter: FrontMatter; rest: number } | undefined {
  const m = /^---[ \t]*\r?\n/.exec(text);
  if (!m) return undefined;
  const lines = splitLines(text);
  for (let i = 1; i < lines.length; i++) {
    if (/^(---|\.\.\.)[ \t]*$/.test(lines[i].text)) {
      const end = lines[i].end;
      const yaml = text.slice(lines[1].start, lines[i].start);
      let rest = end;
      while (
        rest < text.length &&
        (text[rest] === '\n' || text[rest] === '\r')
      ) {
        rest++;
      }
      // Keep only blank lines as trailing; stop at the first content line.
      const trailingRaw = text.slice(end, rest);
      return {
        frontMatter: {
          raw: text.slice(0, end),
          yaml: yaml.replace(/\r\n/g, '\n'),
          trailing: trailingRaw,
        },
        rest,
      };
    }
  }
  return undefined;
}

function defaultStyle(
  hints: StyleHints,
  eol: MarkdownStyle['eol'],
  options: ParseOptions,
): MarkdownStyle {
  const saneLists =
    !options.markdownExtensions ||
    options.markdownExtensions.includes('mdx_truly_sane_lists');
  return {
    bullet: hints.bullet ?? '-',
    emphasis: hints.emphasis ?? '*',
    strong: hints.strong ?? '*',
    fence: hints.fence ?? '`',
    // Without truly-sane-lists, Python-Markdown needs 4-space nested lists.
    listItemIndent: hints.listItemIndent ?? (saneLists ? 'one' : 'tab'),
    rule: hints.rule ?? '-',
    eol,
  };
}

/**
 * Parses a Markdown page into blocks that keep their original source.
 *
 * @public
 */
export function parseDocument(
  source: string,
  options: ParseOptions = {},
): MdDocument {
  const eol: MarkdownStyle['eol'] = source.includes('\r\n') ? '\r\n' : '\n';
  const fm = parseFrontMatter(source);
  const bodyStart = fm?.rest ?? 0;
  const hints: StyleHints = {};
  const { leading, blocks } = parseBlocks(
    source.slice(bodyStart),
    options,
    hints,
  );
  return {
    leading,
    ...(fm ? { frontMatter: fm.frontMatter } : {}),
    blocks,
    style: defaultStyle(hints, eol, options),
  };
}
