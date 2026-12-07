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
import { ReactNode } from 'react';
import type { PhrasingContent, RootContent } from 'mdast';
import { makeStyles } from '@material-ui/core/styles';
import type { DocBlock } from '@backstage-community/plugin-techdocs-cms-common';
import { ADMONITION_COLORS } from '../../editor/nodeViews';

const useStyles = makeStyles(theme => ({
  admonition: {
    borderLeft: '4px solid',
    padding: theme.spacing(0.5, 1.5),
    margin: theme.spacing(1, 0),
    background: theme.palette.background.paper,
  },
  admonitionTitle: { fontWeight: 700, textTransform: 'capitalize' },
  raw: {
    background: theme.palette.type === 'dark' ? '#2a2a2a' : '#f3f3f3',
    border: `1px dashed ${theme.palette.divider}`,
    padding: theme.spacing(1),
    fontFamily: 'monospace',
    fontSize: '0.8rem',
    whiteSpace: 'pre-wrap',
  },
  tabLabel: {
    fontWeight: 700,
    fontSize: '0.85rem',
    marginTop: theme.spacing(1),
  },
}));

function phrasing(nodes: PhrasingContent[]): ReactNode[] {
  return nodes.map((n, i) => {
    switch (n.type) {
      case 'text':
        return n.value;
      case 'strong':
        return <strong key={i}>{phrasing(n.children)}</strong>;
      case 'emphasis':
        return <em key={i}>{phrasing(n.children)}</em>;
      case 'delete':
        return <s key={i}>{phrasing(n.children)}</s>;
      case 'inlineCode':
        return <code key={i}>{n.value}</code>;
      case 'link':
        return (
          <a key={i} href={n.url} onClick={e => e.preventDefault()}>
            {phrasing(n.children)}
          </a>
        );
      case 'break':
        return <br key={i} />;
      case 'image':
        return <span key={i}>[image: {n.alt || n.url}]</span>;
      default:
        return <code key={i}>{'value' in n ? String(n.value) : n.type}</code>;
    }
  });
}

/** Renders one mdast node roughly as TechDocs would. */
export function MdastPreview({ node }: { node: RootContent }): JSX.Element {
  switch (node.type) {
    case 'paragraph':
      return <p>{phrasing(node.children)}</p>;
    case 'heading': {
      const H = `h${Math.min(node.depth + 1, 6)}` as 'h2';
      return <H>{phrasing(node.children)}</H>;
    }
    case 'blockquote':
      return (
        <blockquote>
          {node.children.map((c, i) => (
            <MdastPreview key={i} node={c} />
          ))}
        </blockquote>
      );
    case 'list': {
      const L = node.ordered ? 'ol' : 'ul';
      return (
        <L>
          {node.children.map((item, i) => (
            <li key={i}>
              {typeof item.checked === 'boolean' && (
                <input type="checkbox" checked={item.checked} readOnly />
              )}{' '}
              {item.children.map((c, j) =>
                c.type === 'paragraph' ? (
                  <span key={j}>{phrasing(c.children)}</span>
                ) : (
                  <MdastPreview key={j} node={c} />
                ),
              )}
            </li>
          ))}
        </L>
      );
    }
    case 'code':
      return (
        <pre>
          <code>{node.value}</code>
        </pre>
      );
    case 'table':
      return (
        <table>
          <tbody>
            {node.children.map((row, r) => (
              <tr key={r}>
                {row.children.map((cell, c) =>
                  r === 0 ? (
                    <th key={c}>{phrasing(cell.children)}</th>
                  ) : (
                    <td key={c}>{phrasing(cell.children)}</td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case 'thematicBreak':
      return <hr />;
    default:
      return <pre>{'value' in node ? String(node.value) : node.type}</pre>;
  }
}

/** Renders a document block for the friendly diff. */
export function BlockPreview({ block }: { block: DocBlock }) {
  const classes = useStyles();
  switch (block.type) {
    case 'markdown':
      return <MdastPreview node={block.node} />;
    case 'opaque':
      return <div className={classes.raw}>{block.source}</div>;
    case 'admonition': {
      const color = ADMONITION_COLORS[block.kind] ?? ADMONITION_COLORS.note;
      return (
        <div className={classes.admonition} style={{ borderLeftColor: color }}>
          <div className={classes.admonitionTitle} style={{ color }}>
            {block.title ?? block.kind}
          </div>
          {block.children.map((c, i) => (
            <BlockPreview key={i} block={c} />
          ))}
        </div>
      );
    }
    case 'tabs':
      return (
        <div>
          {block.tabs.map((t, i) => (
            <div key={i}>
              <div className={classes.tabLabel}>{t.label}</div>
              {t.children.map((c, j) => (
                <BlockPreview key={j} block={c} />
              ))}
            </div>
          ))}
        </div>
      );
    default:
      return null;
  }
}
