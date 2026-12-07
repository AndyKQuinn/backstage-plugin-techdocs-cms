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
import { Fragment, useMemo, useState } from 'react';
import { makeStyles } from '@material-ui/core/styles';
import Link from '@material-ui/core/Link';
import Typography from '@material-ui/core/Typography';
import {
  BlockDiff,
  DiffPart,
  diffPageSources,
  DocBlock,
} from '@backstage-community/plugin-techdocs-cms-common';
import { ADMONITION_COLORS } from '../../editor/nodeViews';
import { BlockPreview } from './BlockPreview';

export const useDiffStyles = makeStyles(theme => ({
  root: {
    fontSize: '0.9rem',
    lineHeight: 1.6,
    '& ins': { background: 'rgba(46, 160, 67, 0.25)', textDecoration: 'none' },
    '& del': { background: 'rgba(248, 81, 73, 0.25)' },
    '& table': { borderCollapse: 'collapse' },
    '& th, & td': {
      border: `1px solid ${theme.palette.divider}`,
      padding: '2px 8px',
    },
  },
  insert: {
    borderLeft: '3px solid #2ea043',
    paddingLeft: theme.spacing(1.5),
    background: 'rgba(46,160,67,0.06)',
  },
  remove: {
    borderLeft: '3px solid #f85149',
    paddingLeft: theme.spacing(1.5),
    background: 'rgba(248,81,73,0.06)',
    '& *': { textDecoration: 'line-through' },
  },
  change: { borderLeft: '3px solid #d29922', paddingLeft: theme.spacing(1.5) },
  equal: { opacity: 0.75 },
  source: {
    fontFamily: 'monospace',
    fontSize: '0.8rem',
    whiteSpace: 'pre-wrap',
    margin: 0,
  },
  collapsed: {
    color: theme.palette.text.secondary,
    fontStyle: 'italic',
    margin: theme.spacing(1, 0),
  },
}));

function Parts({ parts }: { parts: DiffPart[] }) {
  return (
    <>
      {parts.map((p, i) => {
        if (p.added) return <ins key={i}>{p.value}</ins>;
        if (p.removed) return <del key={i}>{p.value}</del>;
        return <Fragment key={i}>{p.value}</Fragment>;
      })}
    </>
  );
}

function TextChange({ after, parts }: { after: DocBlock; parts: DiffPart[] }) {
  if (after.type === 'markdown' && after.node.type === 'heading') {
    const H = `h${Math.min(after.node.depth + 1, 6)}` as 'h2';
    return (
      <H>
        <Parts parts={parts} />
      </H>
    );
  }
  return (
    <p>
      <Parts parts={parts} />
    </p>
  );
}

function DiffList({ diffs, context }: { diffs: BlockDiff[]; context: number }) {
  const classes = useDiffStyles();
  const [expanded, setExpanded] = useState(false);
  // Hide long runs of unchanged blocks, keeping `context` around changes.
  const visible = diffs.map((d, i) => {
    if (d.op !== 'equal' || expanded) return true;
    for (
      let k = Math.max(0, i - context);
      k <= Math.min(diffs.length - 1, i + context);
      k++
    ) {
      if (diffs[k].op !== 'equal') return true;
    }
    return false;
  });
  const out: JSX.Element[] = [];
  let hidden = 0;
  const flush = (key: string) => {
    if (hidden) {
      out.push(
        <Typography key={key} className={classes.collapsed} variant="body2">
          {hidden} unchanged block{hidden > 1 ? 's' : ''} ·{' '}
          <Link
            component="button"
            variant="body2"
            onClick={() => setExpanded(true)}
          >
            show
          </Link>
        </Typography>,
      );
      hidden = 0;
    }
  };
  diffs.forEach((d, i) => {
    if (!visible[i]) {
      hidden++;
      return;
    }
    flush(`gap-${i}`);
    out.push(<BlockDiffView key={i} diff={d} context={context} />);
  });
  flush('gap-end');
  return <>{out}</>;
}

function BlockDiffView({
  diff,
  context,
}: {
  diff: BlockDiff;
  context: number;
}) {
  const classes = useDiffStyles();
  switch (diff.op) {
    case 'equal':
      return (
        <div className={classes.equal}>
          <BlockPreview block={diff.block} />
        </div>
      );
    case 'insert':
      return (
        <div className={classes.insert} aria-label="Added">
          <BlockPreview block={diff.block} />
        </div>
      );
    case 'delete':
      return (
        <div className={classes.remove} aria-label="Removed">
          <BlockPreview block={diff.block} />
        </div>
      );
    default: {
      const { after } = diff;
      let body: JSX.Element;
      if (diff.children && after.type === 'admonition') {
        const color = ADMONITION_COLORS[after.kind] ?? ADMONITION_COLORS.note;
        body = (
          <div style={{ borderLeft: `4px solid ${color}`, paddingLeft: 12 }}>
            <strong style={{ color }}>{after.title ?? after.kind}</strong>
            <DiffList diffs={diff.children} context={context} />
          </div>
        );
      } else if (diff.text) {
        body = <TextChange after={after} parts={diff.text} />;
      } else if (after.type === 'opaque' || diff.before.type === 'opaque') {
        body = (
          <pre className={classes.source}>
            <Parts parts={diff.source} />
          </pre>
        );
      } else {
        body = (
          <>
            <div className={classes.remove}>
              <BlockPreview block={diff.before} />
            </div>
            <div className={classes.insert}>
              <BlockPreview block={after} />
            </div>
          </>
        );
      }
      return (
        <div className={classes.change} aria-label="Changed">
          {body}
        </div>
      );
    }
  }
}

/**
 * A rendered, word-level view of what changed on a page: for people who
 * don't read Markdown.
 */
export function FriendlyDiff(props: {
  before: string;
  after: string;
  markdownExtensions?: string[];
  context?: number;
}) {
  const classes = useDiffStyles();
  const result = useMemo(() => {
    try {
      return diffPageSources(props.before, props.after, {
        markdownExtensions: props.markdownExtensions,
      });
    } catch {
      return undefined;
    }
  }, [props.before, props.after, props.markdownExtensions]);
  if (!result) {
    return (
      <Typography color="error">
        Couldn’t compare these versions visually; use the source view.
      </Typography>
    );
  }
  const changed =
    result.blocks.some(b => b.op !== 'equal') ||
    result.frontMatter?.some(p => p.added || p.removed);
  if (!changed)
    return <Typography color="textSecondary">No changes.</Typography>;
  return (
    <div className={classes.root}>
      {result.frontMatter?.some(p => p.added || p.removed) && (
        <div className={classes.change}>
          <Typography variant="caption">Page settings</Typography>
          <pre className={classes.source}>
            <Parts parts={result.frontMatter} />
          </pre>
        </div>
      )}
      <DiffList diffs={result.blocks} context={props.context ?? 1} />
    </div>
  );
}
