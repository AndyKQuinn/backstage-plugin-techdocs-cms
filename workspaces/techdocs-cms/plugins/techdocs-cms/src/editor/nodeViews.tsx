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
import { ComponentType, useEffect, useState } from 'react';
import {
  NodeViewContent,
  NodeViewProps,
  NodeViewWrapper,
  ReactNodeViewRenderer,
} from '@tiptap/react';
import type { Node } from '@tiptap/core';
import MuiLink from '@material-ui/core/Link';
import { makeStyles } from '@material-ui/core/styles';
import IconButton from '@material-ui/core/IconButton';
import InputBase from '@material-ui/core/InputBase';
import Tooltip from '@material-ui/core/Tooltip';
import ExpandMoreIcon from '@material-ui/icons/ExpandMore';
import ChevronRightIcon from '@material-ui/icons/ChevronRight';
import AddIcon from '@material-ui/icons/Add';
import type { NodeViewOverrides } from './schema';

/** Material for MkDocs admonition colours. */
export const ADMONITION_COLORS: Record<string, string> = {
  note: '#448aff',
  abstract: '#00b0ff',
  info: '#00b8d4',
  tip: '#00bfa5',
  success: '#00c853',
  question: '#64dd17',
  warning: '#ff9100',
  failure: '#ff5252',
  danger: '#ff1744',
  bug: '#f50057',
  example: '#7c4dff',
  quote: '#9e9e9e',
};
export const ADMONITION_KINDS = Object.keys(ADMONITION_COLORS);

const useStyles = makeStyles(theme => ({
  admonition: {
    margin: theme.spacing(2, 0),
    borderLeft: '4px solid',
    borderRadius: 4,
    boxShadow: theme.shadows[1],
    background: theme.palette.background.paper,
  },
  admonitionHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    padding: theme.spacing(0.5, 1),
    fontWeight: 700,
  },
  kindSelect: {
    font: 'inherit',
    fontWeight: 700,
    border: 'none',
    background: 'transparent',
    textTransform: 'capitalize',
    cursor: 'pointer',
  },
  title: { flex: 1, fontWeight: 700 },
  body: { padding: theme.spacing(0, 2, 1) },
  tabs: {
    margin: theme.spacing(2, 0),
    border: `1px solid ${theme.palette.divider}`,
    borderRadius: 4,
  },
  tabsBar: {
    display: 'flex',
    alignItems: 'center',
    borderBottom: `1px solid ${theme.palette.divider}`,
    padding: theme.spacing(0, 1),
    fontSize: '0.75rem',
    color: theme.palette.text.secondary,
  },
  tab: { padding: theme.spacing(1, 2) },
  tabLabel: {
    fontWeight: 700,
    fontSize: '0.85rem',
    borderBottom: `2px solid ${theme.palette.primary.main}`,
    marginBottom: theme.spacing(1),
  },
  raw: {
    margin: theme.spacing(2, 0),
    background: theme.palette.type === 'dark' ? '#2a2a2a' : '#f3f3f3',
    border: `1px dashed ${theme.palette.divider}`,
    borderRadius: 4,
  },
  rawLabel: {
    fontSize: '0.75rem',
    color: theme.palette.text.secondary,
    padding: theme.spacing(0.5, 1),
  },
  rawSource: {
    display: 'block',
    width: '100%',
    fontFamily: 'monospace',
    fontSize: '0.85rem',
    padding: theme.spacing(1),
    border: 'none',
    background: 'transparent',
    resize: 'vertical',
    color: theme.palette.text.primary,
  },
  code: {
    margin: theme.spacing(2, 0),
    borderRadius: 4,
    background: theme.palette.type === 'dark' ? '#1e1e1e' : '#f5f5f5',
    '& pre': { margin: 0, padding: theme.spacing(1.5), overflowX: 'auto' },
  },
  codeHeader: {
    display: 'flex',
    gap: theme.spacing(1),
    padding: theme.spacing(0.5, 1),
    borderBottom: `1px solid ${theme.palette.divider}`,
    fontSize: '0.75rem',
  },
  mermaidPreview: { padding: theme.spacing(1), textAlign: 'center' },
  rawInline: {
    fontFamily: 'monospace',
    fontSize: '0.85em',
    background: theme.palette.action.hover,
    borderRadius: 3,
    padding: '0 3px',
    cursor: 'pointer',
  },
}));

const REASON_LABELS: Record<string, string> = {
  html: 'HTML',
  macro: 'Macro',
  snippet: 'Snippet include',
  abbreviation: 'Abbreviations',
  'definition-list': 'Definition list',
  math: 'Math',
  'disabled-extension': 'Not enabled for this site',
  unknown: 'Markdown',
};

function AdmonitionView({ node, updateAttributes, editor }: NodeViewProps) {
  const classes = useStyles();
  const { kind, title, marker } = node.attrs;
  const color = ADMONITION_COLORS[kind] ?? ADMONITION_COLORS.note;
  const collapsible = marker !== '!!!';
  const [open, setOpen] = useState(marker !== '???');
  const canCollapse = editor.isEditable;
  return (
    <NodeViewWrapper
      className={classes.admonition}
      style={{ borderLeftColor: color }}
    >
      <div
        className={classes.admonitionHeader}
        style={{ background: `${color}1a` }}
        contentEditable={false}
      >
        {collapsible && (
          <IconButton
            size="small"
            onClick={() => setOpen(!open)}
            aria-label="Toggle"
          >
            {open ? (
              <ExpandMoreIcon fontSize="small" />
            ) : (
              <ChevronRightIcon fontSize="small" />
            )}
          </IconButton>
        )}
        <select
          aria-label="Admonition type"
          className={classes.kindSelect}
          style={{ color }}
          value={kind}
          disabled={!canCollapse}
          onChange={e => updateAttributes({ kind: e.target.value })}
        >
          {[...new Set([...ADMONITION_KINDS, kind])].map(k => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
        <InputBase
          className={classes.title}
          placeholder={kind.replace(/^./, (c: string) => c.toUpperCase())}
          value={title ?? ''}
          readOnly={!canCollapse}
          inputProps={{ 'aria-label': 'Admonition title' }}
          onChange={e => updateAttributes({ title: e.target.value || null })}
        />
        <Tooltip title={collapsible ? 'Make always open' : 'Make collapsible'}>
          <select
            aria-label="Admonition style"
            className={classes.kindSelect}
            value={marker}
            disabled={!canCollapse}
            onChange={e => updateAttributes({ marker: e.target.value })}
          >
            <option value="!!!">Box</option>
            <option value="???">Collapsed</option>
            <option value="???+">Expandable</option>
          </select>
        </Tooltip>
      </div>
      <NodeViewContent
        className={classes.body}
        style={open ? undefined : { display: 'none' }}
      />
    </NodeViewWrapper>
  );
}

function TabsView({ node, editor, getPos }: NodeViewProps) {
  const classes = useStyles();
  const addTab = () => {
    const pos = (getPos() ?? 0) + node.nodeSize - 1;
    editor
      .chain()
      .insertContentAt(pos, {
        type: 'tab',
        attrs: { label: `Tab ${node.childCount + 1}` },
        content: [{ type: 'paragraph' }],
      })
      .run();
  };
  return (
    <NodeViewWrapper className={classes.tabs}>
      <div className={classes.tabsBar} contentEditable={false}>
        <span style={{ flex: 1 }}>Tabs ({node.childCount})</span>
        {editor.isEditable && (
          <Tooltip title="Add tab">
            <IconButton size="small" onClick={addTab} aria-label="Add tab">
              <AddIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
      </div>
      <NodeViewContent />
    </NodeViewWrapper>
  );
}

function TabView({ node, updateAttributes, editor }: NodeViewProps) {
  const classes = useStyles();
  return (
    <NodeViewWrapper className={classes.tab}>
      <div contentEditable={false}>
        <InputBase
          className={classes.tabLabel}
          value={node.attrs.label}
          readOnly={!editor.isEditable}
          inputProps={{ 'aria-label': 'Tab label' }}
          onChange={e => updateAttributes({ label: e.target.value })}
        />
      </div>
      <NodeViewContent />
    </NodeViewWrapper>
  );
}

function RawBlockView({ node, updateAttributes, editor }: NodeViewProps) {
  const classes = useStyles();
  const reason = REASON_LABELS[node.attrs.reason] ?? 'Markdown';
  return (
    <NodeViewWrapper className={classes.raw} data-testid="raw-block">
      <div className={classes.rawLabel} contentEditable={false}>
        {reason} · rendered when published
      </div>
      <textarea
        className={classes.rawSource}
        aria-label={`${reason} source`}
        value={node.attrs.source}
        readOnly={!editor.isEditable}
        rows={Math.min(20, String(node.attrs.source).split('\n').length)}
        onChange={e => updateAttributes({ source: e.target.value })}
      />
    </NodeViewWrapper>
  );
}

let mermaidCounter = 0;

function MermaidView({ node, updateAttributes, editor }: NodeViewProps) {
  const classes = useStyles();
  const source: string = node.attrs.source;
  const [svg, setSvg] = useState<string>();
  const [error, setError] = useState<string>();
  const [showSource, setShowSource] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      import('mermaid')
        .then(async ({ default: mermaid }) => {
          mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });
          const out = await mermaid.render(
            `cms-mermaid-${++mermaidCounter}`,
            source,
          );
          if (!cancelled) {
            setSvg(out.svg);
            setError(undefined);
          }
        })
        .catch(e => !cancelled && setError(String(e?.message ?? e)));
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [source]);
  return (
    <NodeViewWrapper className={classes.raw}>
      <div className={classes.rawLabel} contentEditable={false}>
        Mermaid diagram ·{' '}
        <MuiLink
          component="button"
          type="button"
          onClick={() => setShowSource(!showSource)}
        >
          {showSource ? 'hide source' : 'edit source'}
        </MuiLink>
      </div>
      {(showSource || error) && (
        <textarea
          className={classes.rawSource}
          aria-label="Mermaid source"
          value={source}
          readOnly={!editor.isEditable}
          rows={Math.min(20, source.split('\n').length + 1)}
          onChange={e => updateAttributes({ source: e.target.value })}
        />
      )}
      <div className={classes.mermaidPreview} contentEditable={false}>
        {error ? (
          <span style={{ color: 'red' }}>{error}</span>
        ) : (
          // eslint-disable-next-line react/no-danger
          <div dangerouslySetInnerHTML={{ __html: svg ?? '' }} />
        )}
      </div>
    </NodeViewWrapper>
  );
}

function CodeBlockView({ node, updateAttributes, editor }: NodeViewProps) {
  const classes = useStyles();
  const title = /title="([^"]*)"/.exec(node.attrs.meta ?? '')?.[1] ?? '';
  const setTitle = (value: string) => {
    const meta: string = node.attrs.meta ?? '';
    const rest = meta.replace(/\s*title="[^"]*"/, '').trim();
    const next = [value ? `title="${value.replace(/"/g, '')}"` : '', rest]
      .filter(Boolean)
      .join(' ');
    updateAttributes({ meta: next || null });
  };
  return (
    <NodeViewWrapper className={classes.code}>
      <div className={classes.codeHeader} contentEditable={false}>
        <InputBase
          placeholder="language"
          value={node.attrs.language ?? ''}
          readOnly={!editor.isEditable}
          inputProps={{ 'aria-label': 'Code language', style: { width: 100 } }}
          onChange={e => updateAttributes({ language: e.target.value || null })}
        />
        <InputBase
          placeholder="title (optional)"
          value={title}
          readOnly={!editor.isEditable}
          inputProps={{ 'aria-label': 'Code title' }}
          onChange={e => setTitle(e.target.value)}
        />
      </div>
      <pre>
        <NodeViewContent as={'code' as any} />
      </pre>
    </NodeViewWrapper>
  );
}

function RawInlineView({ node, updateAttributes, editor }: NodeViewProps) {
  const classes = useStyles();
  return (
    <NodeViewWrapper
      as="span"
      className={classes.rawInline}
      title="Rendered when published. Double-click to edit."
      onDoubleClick={() => {
        if (!editor.isEditable) return;
        // eslint-disable-next-line no-alert
        const next = window.prompt('Edit source', node.attrs.source);
        if (next !== null) updateAttributes({ source: next });
      }}
    >
      {node.attrs.source}
    </NodeViewWrapper>
  );
}

const view = (component: ComponentType<NodeViewProps>) => (ext: Node) =>
  ext.extend({
    // eslint-disable-next-line new-cap
    addNodeView: () => ReactNodeViewRenderer(component as ComponentType<any>),
  });

/** React node views for the CMS schema. */
export const nodeViews: NodeViewOverrides = {
  admonition: view(AdmonitionView),
  tabs: view(TabsView),
  rawBlock: view(RawBlockView),
  mermaid: view(MermaidView),
  codeBlock: view(CodeBlockView),
  tab: view(TabView),
  rawInline: view(RawInlineView),
};
