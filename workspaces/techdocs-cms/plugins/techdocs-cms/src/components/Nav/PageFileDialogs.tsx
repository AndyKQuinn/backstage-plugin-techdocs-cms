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
import { useEffect, useState } from 'react';
import Button from '@material-ui/core/Button';
import Checkbox from '@material-ui/core/Checkbox';
import Dialog from '@material-ui/core/Dialog';
import DialogActions from '@material-ui/core/DialogActions';
import DialogContent from '@material-ui/core/DialogContent';
import DialogTitle from '@material-ui/core/DialogTitle';
import FormControlLabel from '@material-ui/core/FormControlLabel';
import Link from '@material-ui/core/Link';
import List from '@material-ui/core/List';
import ListItem from '@material-ui/core/ListItem';
import ListItemText from '@material-ui/core/ListItemText';
import TextField from '@material-ui/core/TextField';
import Typography from '@material-ui/core/Typography';
import Alert from '@material-ui/lab/Alert';
import { Progress } from '@backstage/core-components';
import {
  implicitNav,
  InflightMrSummary,
  removeNavPath,
  renameNavPath,
} from '@backstage-community/plugin-techdocs-cms-common';
import { usePageIndex } from '../../hooks/usePageIndex';
import { useEditorSession } from '../../session/EditorSession';
import {
  inboundLinks,
  PageLink,
  relocateLinks,
  rewriteLinks,
} from '../../util/links';
import { docsRelative } from '../../util/paths';

function useInbound(path: string) {
  const index = usePageIndex();
  const [inbound, setInbound] =
    useState<Array<{ path: string; links: PageLink[] }>>();
  const [pages, setPages] = useState<Record<string, string>>({});
  useEffect(() => {
    index.ensure().then(all => {
      setPages(all);
      setInbound(inboundLinks(all, path));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);
  return { inbound, pages };
}

function InboundList({
  inbound,
}: {
  inbound: Array<{ path: string; links: PageLink[] }>;
}) {
  if (!inbound.length) {
    return (
      <Typography variant="body2" color="textSecondary">
        No other pages link here.
      </Typography>
    );
  }
  return (
    <List dense>
      {inbound.map(i => (
        <ListItem key={i.path}>
          <ListItemText
            primary={i.path}
            secondary={`${i.links.length} link(s), line ${i.links
              .map(l => l.line)
              .join(', ')}`}
          />
        </ListItem>
      ))}
    </List>
  );
}

function recomputeImplicit(
  session: ReturnType<typeof useEditorSession>,
  add: string[],
  remove: string[],
) {
  const { project } = session;
  const rel = project.files
    .filter(f => f.type === 'markdown')
    .map(f => docsRelative(project, f.path))
    .filter(p => !remove.includes(p));
  return implicitNav([...rel, ...add]);
}

/** Renames or moves a page file, optionally fixing links to it. */
export function RenamePageDialog(props: { path: string; onClose(): void }) {
  const session = useEditorSession();
  const { project } = session;
  const { inbound, pages } = useInbound(props.path);
  const [newPath, setNewPath] = useState(props.path);
  const [fixLinks, setFixLinks] = useState(true);
  const docsPrefix = project.profile.docsDir
    ? `${project.profile.docsDir}/`
    : '';
  const exists =
    project.files.some(f => f.path === newPath) && newPath !== props.path;
  const invalid =
    !newPath.startsWith(docsPrefix) ||
    !newPath.endsWith('.md') ||
    newPath.split('/').includes('..');

  const apply = async () => {
    const draft = await session.loadPage(props.path);
    const content = relocateLinks(props.path, draft.content, newPath);
    session.addStructural({
      action: 'move',
      path: newPath,
      previousPath: props.path,
      content,
    });
    session.forgetDraft(props.path);
    if (fixLinks && inbound) {
      for (const { path } of inbound) {
        const before = session.drafts[path]?.content ?? pages[path];
        const after = rewriteLinks(path, before, props.path, newPath);
        if (after !== before) {
          await session.loadPage(path);
          session.updateDraft(path, after);
        }
      }
    }
    const from = docsRelative(project, props.path);
    const to = docsRelative(project, newPath);
    await session.setNav(
      session.navFilePath
        ? renameNavPath(session.nav, from, to)
        : recomputeImplicit(session, [to], [from]),
    );
    if (session.currentPath === props.path) session.openPage(newPath);
    props.onClose();
  };

  return (
    <Dialog open onClose={props.onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Rename or move page</DialogTitle>
      <DialogContent>
        <TextField
          id="cms-move-page-path"
          fullWidth
          margin="normal"
          label="New file path"
          value={newPath}
          onChange={e => setNewPath(e.target.value)}
          error={invalid || exists}
          helperText={
            exists
              ? 'A file with this path already exists'
              : `Must be under ${
                  docsPrefix || 'the docs folder'
                } and end in .md`
          }
        />
        <Typography variant="subtitle2">Pages linking here</Typography>
        {inbound ? <InboundList inbound={inbound} /> : <Progress />}
        {inbound && inbound.length > 0 && (
          <FormControlLabel
            control={
              <Checkbox
                checked={fixLinks}
                onChange={e => setFixLinks(e.target.checked)}
              />
            }
            label={`Update links in ${inbound.length} page(s)`}
          />
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={props.onClose}>Cancel</Button>
        <Button
          color="primary"
          variant="contained"
          disabled={invalid || exists || newPath === props.path || !inbound}
          onClick={apply}
        >
          Move
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** Deletes a page after showing what links to it and who else is changing it. */
export function DeletePageDialog(props: {
  path: string;
  inflight: InflightMrSummary[];
  onClose(): void;
}) {
  const session = useEditorSession();
  const { project } = session;
  const { inbound } = useInbound(props.path);
  const isNew = !project.files.some(f => f.path === props.path);

  const apply = async () => {
    if (!isNew) session.addStructural({ action: 'delete', path: props.path });
    session.forgetDraft(props.path);
    const rel = docsRelative(project, props.path);
    await session.setNav(
      session.navFilePath
        ? removeNavPath(session.nav, rel)
        : recomputeImplicit(session, [], [rel]),
    );
    if (session.currentPath === props.path) {
      session.openPage(
        `${
          project.profile.docsDir ? `${project.profile.docsDir}/` : ''
        }index.md`,
      );
    }
    props.onClose();
  };

  return (
    <Dialog open onClose={props.onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Delete {props.path}?</DialogTitle>
      <DialogContent>
        {props.inflight.length > 0 && (
          <Alert severity="warning" style={{ marginBottom: 12 }}>
            {props.inflight.length} open change(s) by others edit this page:{' '}
            {props.inflight.map((mr, i) => (
              <span key={mr.id}>
                {i > 0 && ', '}
                <Link href={mr.url} target="_blank" rel="noopener">
                  {mr.title}
                </Link>{' '}
                ({mr.author.name ?? mr.author.username})
              </span>
            ))}
          </Alert>
        )}
        <Typography variant="subtitle2">
          Pages linking here (their links will break)
        </Typography>
        {inbound ? <InboundList inbound={inbound} /> : <Progress />}
      </DialogContent>
      <DialogActions>
        <Button onClick={props.onClose}>Cancel</Button>
        <Button
          variant="contained"
          style={{ background: '#d32f2f', color: '#fff' }}
          disabled={!inbound}
          onClick={apply}
        >
          Delete page
        </Button>
      </DialogActions>
    </Dialog>
  );
}
