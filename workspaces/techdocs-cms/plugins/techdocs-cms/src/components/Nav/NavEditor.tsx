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
import { DragEvent, useState } from 'react';
import { makeStyles } from '@material-ui/core/styles';
import Badge from '@material-ui/core/Badge';
import Button from '@material-ui/core/Button';
import IconButton from '@material-ui/core/IconButton';
import InputBase from '@material-ui/core/InputBase';
import Menu from '@material-ui/core/Menu';
import MenuItem from '@material-ui/core/MenuItem';
import Tooltip from '@material-ui/core/Tooltip';
import Typography from '@material-ui/core/Typography';
import Alert from '@material-ui/lab/Alert';
import DragIndicatorIcon from '@material-ui/icons/DragIndicator';
import DescriptionOutlinedIcon from '@material-ui/icons/DescriptionOutlined';
import FolderOutlinedIcon from '@material-ui/icons/FolderOutlined';
import LinkIcon from '@material-ui/icons/Link';
import MoreVertIcon from '@material-ui/icons/MoreVert';
import AddIcon from '@material-ui/icons/Add';
import type {
  InflightInfo,
  NavNode,
} from '@backstage-community/plugin-techdocs-cms-common';
import { useEditorSession } from '../../session/EditorSession';
import { docsAbsolute } from '../../util/paths';
import {
  getAt,
  insertAt,
  moveNode,
  removeAt,
  replaceAt,
  TreePath,
} from './treeOps';
import { NewPageDialog } from './NewPageDialog';
import { DeletePageDialog, RenamePageDialog } from './PageFileDialogs';

const useStyles = makeStyles(theme => ({
  root: { fontSize: '0.85rem' },
  row: {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    padding: '2px 4px',
    borderRadius: 4,
    cursor: 'pointer',
    '&:hover ': { visibility: 'visible' },
    '&:hover': { background: theme.palette.action.hover },
  },
  current: { background: theme.palette.action.selected, fontWeight: 700 },
  dropBefore: { boxShadow: `inset 0 2px 0 ${theme.palette.primary.main}` },
  dropAfter: { boxShadow: `inset 0 -2px 0 ${theme.palette.primary.main}` },
  dropInside: { outline: `2px dashed ${theme.palette.primary.main}` },
  handle: { cursor: 'grab', color: theme.palette.text.disabled, fontSize: 16 },
  title: {
    flex: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  dirty: {
    width: 6,
    height: 6,
    borderRadius: 3,
    background: theme.palette.warning.main,
  },
  menu: { visibility: 'hidden', padding: 2 },
  icon: { fontSize: 16, color: theme.palette.text.secondary },
}));

type Drop = { path: TreePath; where: 'before' | 'after' | 'inside' };

const key = (p: TreePath) => p.join('.');

const titleOf = (n: NavNode) =>
  n.title ??
  (n.kind === 'page' ? n.path.split('/').pop()!.replace(/\.md$/, '') : '');

/**
 * The site navigation: open pages, and (where the nav plugin allows) reorder,
 * move, rename, add and remove entries.
 */
export function NavEditor(props: {
  inflight?: InflightInfo;
  readOnly?: boolean;
}) {
  const classes = useStyles();
  const session = useEditorSession();
  const { project, nav, setNav, currentPath, dirtyPaths } = session;
  const { profile } = project;
  const [drag, setDrag] = useState<TreePath>();
  const [drop, setDrop] = useState<Drop>();
  const [menu, setMenu] = useState<{ anchor: HTMLElement; path: TreePath }>();
  const [editing, setEditing] = useState<string>();
  const [newPage, setNewPage] = useState<{ parent?: TreePath } | undefined>();
  const [renaming, setRenaming] = useState<string>();
  const [deleting, setDeleting] = useState<{ path: string; tree?: TreePath }>();

  const navFile = Boolean(session.navFilePath);
  const canReorder = !props.readOnly && navFile;
  const canEditFiles = !props.readOnly && profile.navEditable;

  const onDragOver = (e: DragEvent, path: TreePath, node: NavNode) => {
    if (!drag) return;
    e.preventDefault();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const y = (e.clientY - rect.top) / rect.height;
    let where: Drop['where'] = y < 0.5 ? 'before' : 'after';
    if (node.kind === 'section' && y > 0.25 && y < 0.75) where = 'inside';
    setDrop({ path, where });
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    if (drag && drop) {
      const to = [...drop.path];
      if (drop.where === 'after') to[to.length - 1] += 1;
      setNav(moveNode(nav, drag, to, drop.where === 'inside'));
    }
    setDrag(undefined);
    setDrop(undefined);
  };

  const inflightCount = (path: string) =>
    props.inflight?.byPath[path]?.length ?? 0;

  const renderNodes = (
    items: NavNode[],
    parent: TreePath,
    depth: number,
  ): JSX.Element[] =>
    items.flatMap((node, i) => {
      const path = [...parent, i];
      const k = key(path);
      const repoPath =
        node.kind === 'page' || (node.kind === 'section' && node.path)
          ? docsAbsolute(project, (node as { path: string }).path)
          : undefined;
      const dropClass =
        drop && key(drop.path) === k
          ? {
              before: classes.dropBefore,
              after: classes.dropAfter,
              inside: classes.dropInside,
            }[drop.where]
          : '';
      let Icon = DescriptionOutlinedIcon;
      if (node.kind === 'section') Icon = FolderOutlinedIcon;
      else if (node.kind === 'link') Icon = LinkIcon;
      const row = (
        <div
          key={k}
          role="treeitem"
          aria-level={depth + 1}
          aria-selected={repoPath === currentPath}
          className={`${classes.row} ${
            repoPath === currentPath ? classes.current : ''
          } ${dropClass}`}
          style={{ paddingLeft: 4 + depth * 14 }}
          draggable={canReorder}
          onDragStart={e => {
            e.dataTransfer.effectAllowed = 'move';
            setDrag(path);
          }}
          onDragOver={e => onDragOver(e, path, node)}
          onDragLeave={() => setDrop(undefined)}
          onDrop={onDrop}
          onDragEnd={() => {
            setDrag(undefined);
            setDrop(undefined);
          }}
          tabIndex={repoPath ? 0 : -1}
          onClick={() => repoPath && session.openPage(repoPath)}
          onKeyDown={e => {
            if (repoPath && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              session.openPage(repoPath);
            }
          }}
        >
          {canReorder && <DragIndicatorIcon className={classes.handle} />}
          <Icon className={classes.icon} />
          {editing === k ? (
            <InputBase
              defaultValue={titleOf(node)}
              inputProps={{ 'aria-label': 'Title in navigation' }}
              onClick={e => e.stopPropagation()}
              onBlur={e => {
                setEditing(undefined);
                const title = e.target.value.trim();
                if (title && title !== titleOf(node))
                  setNav(replaceAt(nav, path, { ...node, title }));
              }}
              onKeyDown={e => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') setEditing(undefined);
              }}
            />
          ) : (
            <span className={classes.title}>{titleOf(node) || 'Overview'}</span>
          )}
          {repoPath && dirtyPaths.includes(repoPath) && (
            <Tooltip title="Changed in your draft">
              <span className={classes.dirty} />
            </Tooltip>
          )}
          {repoPath && inflightCount(repoPath) > 0 && (
            <Tooltip
              title={`${inflightCount(repoPath)} open change(s) by others`}
            >
              <Badge color="secondary" variant="dot" overlap="rectangular">
                <span style={{ width: 4 }} />
              </Badge>
            </Tooltip>
          )}
          {!props.readOnly && (
            <IconButton
              size="small"
              className={classes.menu}
              aria-label={`Options for ${titleOf(node)}`}
              onClick={e => {
                e.stopPropagation();
                setMenu({ anchor: e.currentTarget, path });
              }}
            >
              <MoreVertIcon fontSize="small" />
            </IconButton>
          )}
        </div>
      );
      return node.kind === 'section'
        ? [row, ...renderNodes(node.children, path, depth + 1)]
        : [row];
    });

  const menuNode = menu ? getAt(nav, menu.path) : undefined;
  const menuRepoPath =
    menuNode &&
    (menuNode.kind === 'page' || (menuNode.kind === 'section' && menuNode.path))
      ? docsAbsolute(project, (menuNode as { path: string }).path)
      : undefined;

  return (
    <div className={classes.root}>
      {!profile.navEditable && (
        <Alert severity="info" style={{ marginBottom: 8 }}>
          This site’s navigation comes from the {profile.navStrategy} plugin and
          can’t be edited here. You can still edit pages.
        </Alert>
      )}
      {profile.navEditable && !navFile && (
        <Typography
          variant="caption"
          color="textSecondary"
          component="p"
          style={{ marginBottom: 8 }}
        >
          Pages are listed in alphabetical order (no nav file), so they can’t be
          reordered.
        </Typography>
      )}
      <div role="tree" aria-label="Site navigation">
        {renderNodes(nav, [], 0)}
      </div>
      {canEditFiles && (
        <Button
          size="small"
          startIcon={<AddIcon />}
          onClick={() => setNewPage({})}
        >
          New page
        </Button>
      )}

      <Menu
        anchorEl={menu?.anchor}
        open={Boolean(menu)}
        onClose={() => setMenu(undefined)}
      >
        {navFile && (
          <MenuItem
            onClick={() => {
              setEditing(key(menu!.path));
              setMenu(undefined);
            }}
          >
            Rename in navigation
          </MenuItem>
        )}
        {menuNode?.kind === 'section' && canEditFiles && (
          <MenuItem
            onClick={() => {
              setNewPage({ parent: menu!.path });
              setMenu(undefined);
            }}
          >
            Add page here
          </MenuItem>
        )}
        {navFile && menuNode?.kind === 'section' && (
          <MenuItem
            onClick={() => {
              setNav(
                insertAt(
                  nav,
                  [
                    ...menu!.path,
                    (menuNode as { children: NavNode[] }).children.length,
                  ],
                  { kind: 'section', title: 'New section', children: [] },
                ),
              );
              setMenu(undefined);
            }}
          >
            Add section here
          </MenuItem>
        )}
        {menuRepoPath && canEditFiles && (
          <MenuItem
            onClick={() => {
              setRenaming(menuRepoPath);
              setMenu(undefined);
            }}
          >
            Rename or move file…
          </MenuItem>
        )}
        {menuRepoPath && canEditFiles && (
          <MenuItem
            onClick={() => {
              setDeleting({ path: menuRepoPath, tree: menu!.path });
              setMenu(undefined);
            }}
          >
            Delete page…
          </MenuItem>
        )}
        {navFile && menuNode && menuNode.kind !== 'page' && (
          <MenuItem
            onClick={() => {
              setNav(removeAt(nav, menu!.path));
              setMenu(undefined);
            }}
          >
            Remove from navigation
          </MenuItem>
        )}
      </Menu>

      {newPage && (
        <NewPageDialog
          parent={newPage.parent}
          onClose={() => setNewPage(undefined)}
        />
      )}
      {renaming && (
        <RenamePageDialog
          path={renaming}
          onClose={() => setRenaming(undefined)}
        />
      )}
      {deleting && (
        <DeletePageDialog
          path={deleting.path}
          inflight={props.inflight?.byPath[deleting.path] ?? []}
          onClose={() => setDeleting(undefined)}
        />
      )}
    </div>
  );
}
