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
import { useEffect, useMemo, useState } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import Accordion from '@material-ui/core/Accordion';
import AccordionDetails from '@material-ui/core/AccordionDetails';
import AccordionSummary from '@material-ui/core/AccordionSummary';
import Button from '@material-ui/core/Button';
import Dialog from '@material-ui/core/Dialog';
import DialogActions from '@material-ui/core/DialogActions';
import DialogContent from '@material-ui/core/DialogContent';
import DialogTitle from '@material-ui/core/DialogTitle';
import FormControl from '@material-ui/core/FormControl';
import InputLabel from '@material-ui/core/InputLabel';
import LinearProgress from '@material-ui/core/LinearProgress';
import Link from '@material-ui/core/Link';
import MenuItem from '@material-ui/core/MenuItem';
import Select from '@material-ui/core/Select';
import TextField from '@material-ui/core/TextField';
import Typography from '@material-ui/core/Typography';
import Alert from '@material-ui/lab/Alert';
import ExpandMoreIcon from '@material-ui/icons/ExpandMore';
import type {
  FileConflict,
  InflightInfo,
  SaveChangeSetResponse,
} from '@backstage-community/plugin-techdocs-cms-common';
import {
  SaveConflictError,
  ScmSignInRequiredError,
  techdocsCmsApiRef,
} from '../../api/TechDocsCmsClient';
import { useEditorSession } from '../../session/EditorSession';
import { DiffViewer } from '../Diff/DiffViewer';
import { NavDiff } from '../Diff/NavDiff';
import { ReviewAndUpdateDialog } from '../Review/ReviewAndUpdateDialog';
import { reviewTerms } from '../../util/terms';

const pageName = (path: string) =>
  path
    .split('/')
    .pop()!
    .replace(/\.md$/, '')
    .replace(/^index$/, 'Overview')
    .replace(/[-_]/g, ' ')
    .replace(/^./, c => c.toUpperCase());

/** "docs: update Setup, FAQ" */
export function defaultCommitMessage(paths: string[]): string {
  const pages = paths.filter(p => p.endsWith('.md')).map(pageName);
  return pages.length ? `docs: update ${pages.join(', ')}` : 'docs: update';
}

type Phase =
  | { kind: 'idle' }
  | { kind: 'working'; label: string }
  | { kind: 'done'; result: SaveChangeSetResponse }
  | { kind: 'conflict'; conflicts: FileConflict[] }
  | { kind: 'branch-modified' }
  | { kind: 'sign-in'; host: string }
  | { kind: 'error'; message: string };

const FORK_POLL_MS = 3000;
const FORK_MAX_POLLS = 40;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/**
 * Save: stage drafts, then rebuild the branch on the latest docs and open
 * (or update) a Draft merge or pull request.
 */
export function SaveDialog(props: {
  open: boolean;
  onClose(): void;
  inflight?: InflightInfo;
}) {
  const api = useApi(techdocsCmsApiRef);
  const session = useEditorSession();
  const { project, changeSet, dirtyPaths, drafts } = session;
  const terms = reviewTerms(project.source?.provider);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [message, setMessage] = useState('');
  const [title, setTitle] = useState('');
  const [reviewPath, setReviewPath] = useState<string>();

  const active = project.changeSets.filter(
    cs => cs.status === 'active' || cs.status === 'forking',
  );
  useEffect(() => {
    if (!props.open) return;
    setPhase({ kind: 'idle' });
    const msg = defaultCommitMessage(dirtyPaths);
    setMessage(msg);
    setTitle(changeSet?.title ?? msg.replace(/^docs: u/, 'U'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open]);

  const overlaps = useMemo(() => {
    const byPath = props.inflight?.byPath ?? {};
    return dirtyPaths.flatMap(p =>
      (byPath[p] ?? []).map(mr => ({ path: p, mr })),
    );
  }, [dirtyPaths, props.inflight]);

  const save = async () => {
    try {
      setPhase({ kind: 'working', label: 'Saving your draft…' });
      const cs = (await session.flush()) ?? (await session.ensureChangeSet());
      let revision = cs.revision;
      for (let i = 0; i < FORK_MAX_POLLS; i++) {
        setPhase({
          kind: 'working',
          label:
            i === 0
              ? 'Updating your branch with the latest docs…'
              : 'Creating your copy (fork) of the docs repository…',
        });
        const result = await api.saveChangeSet(cs.id, {
          revision,
          commitMessage: message,
          title,
        });
        if (result.changeSet.status !== 'forking') {
          session.adoptChangeSet(result.changeSet);
          setPhase({ kind: 'done', result });
          return;
        }
        revision = result.changeSet.revision;
        await sleep(FORK_POLL_MS);
      }
      setPhase({
        kind: 'error',
        message:
          'The fork is taking a long time. Try saving again in a minute.',
      });
    } catch (e) {
      if (e instanceof SaveConflictError) {
        const body = e.body;
        if (body.error === 'conflict')
          setPhase({ kind: 'conflict', conflicts: body.conflicts ?? [] });
        else if (body.error === 'branch-modified')
          setPhase({ kind: 'branch-modified' });
        else {
          if (changeSet)
            session.adoptChangeSet(await api.getChangeSet(changeSet.id));
          setPhase({
            kind: 'error',
            message:
              'This change was saved from another tab. Its latest state is loaded; save again.',
          });
        }
      } else if (e instanceof ScmSignInRequiredError) {
        setPhase({ kind: 'sign-in', host: e.host });
      } else {
        setPhase({ kind: 'error', message: (e as Error).message });
      }
    }
  };

  const switchChangeSet = async (id: string) => {
    await session.flush();
    session.adoptChangeSet(await api.getChangeSet(id));
  };

  const working = phase.kind === 'working';
  const navChanged =
    session.navFilePath && dirtyPaths.includes(session.navFilePath);

  return (
    <Dialog
      open={props.open}
      onClose={working ? undefined : props.onClose}
      maxWidth="md"
      fullWidth
    >
      <DialogTitle>
        {changeSet?.mergeRequest ? 'Save changes' : 'Save and propose changes'}
      </DialogTitle>
      {working && <LinearProgress />}
      <DialogContent dividers>
        {phase.kind === 'done' && (
          <Alert severity="success">
            Saved.{' '}
            {phase.result.changeSet.mergeRequest && (
              <Link
                href={phase.result.changeSet.mergeRequest.url}
                target="_blank"
                rel="noopener"
              >
                {phase.result.changeSet.draft
                  ? `View your Draft ${terms.name}`
                  : `View your ${terms.name}`}
              </Link>
            )}
            {phase.result.includedUpstreamChanges && (
              <Typography variant="body2">
                Included newer changes from the docs that were published while
                you were editing.
              </Typography>
            )}
            {phase.result.changeSet.draft && (
              <Typography variant="body2">
                It stays a draft until you choose “Ready for review”.
              </Typography>
            )}
          </Alert>
        )}
        {phase.kind === 'conflict' && (
          <Alert severity="warning">
            Someone published changes to the same parts of these pages. Review
            them and choose what to keep, then save again.
            <ul>
              {phase.conflicts.map(c => (
                <li key={c.path}>
                  {c.path} ·{' '}
                  <Link
                    component="button"
                    onClick={() => setReviewPath(c.path)}
                  >
                    Review and update
                  </Link>
                </li>
              ))}
            </ul>
          </Alert>
        )}
        {phase.kind === 'branch-modified' && (
          <Alert severity="error">
            Your branch was changed outside the docs editor, so saving would
            overwrite those commits. Open the {terms.name} in the code host to
            sort it out, or start a separate change.
          </Alert>
        )}
        {phase.kind === 'sign-in' && (
          <Alert
            severity="info"
            action={
              <Button color="inherit" onClick={save}>
                Sign in and save
              </Button>
            }
          >
            Saving needs permission to create a branch and {terms.name} on{' '}
            {phase.host} as you.
          </Alert>
        )}
        {phase.kind === 'error' && (
          <Alert severity="error">{phase.message}</Alert>
        )}

        {phase.kind !== 'done' && (
          <>
            {active.length > 1 && (
              <FormControl fullWidth margin="normal">
                <InputLabel id="cs-picker">Save into</InputLabel>
                <Select
                  labelId="cs-picker"
                  value={changeSet?.id ?? ''}
                  onChange={e => switchChangeSet(String(e.target.value))}
                >
                  {active.map(cs => (
                    <MenuItem key={cs.id} value={cs.id}>
                      {cs.title ?? cs.branch}{' '}
                      {cs.mergeRequest
                        ? `(${terms.ref(cs.mergeRequest.iid)})`
                        : ''}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            )}
            <TextField
              id="cms-save-title"
              fullWidth
              margin="normal"
              label="Title of the change"
              value={title}
              onChange={e => setTitle(e.target.value)}
            />
            <TextField
              id="cms-save-message"
              fullWidth
              margin="normal"
              label="Describe the change (commit message)"
              value={message}
              multiline
              onChange={e => setMessage(e.target.value)}
            />
            {overlaps.length > 0 && (
              <Alert severity="warning" style={{ margin: '12px 0' }}>
                Others have open changes to{' '}
                {[...new Set(overlaps.map(o => o.path))].length} of these
                page(s):{' '}
                {overlaps.map(({ mr }, i) => (
                  <span key={`${mr.id}-${i}`}>
                    {i > 0 && ', '}
                    <Link href={mr.url} target="_blank" rel="noopener">
                      {mr.title}
                    </Link>
                  </span>
                ))}
                . Saving is fine; reviewers will merge one after the other.
              </Alert>
            )}
            <Typography variant="subtitle2" style={{ marginTop: 12 }}>
              Review changes
            </Typography>
            {dirtyPaths.map(path => {
              const d = drafts[path];
              const staged = changeSet?.files.find(f => f.path === path);
              let label = 'edited';
              if (staged?.action === 'delete') label = 'deleted';
              else if (staged?.action === 'move')
                label = `moved from ${staged.previousPath}`;
              else if (d?.isNew) label = 'new page';
              return (
                <Accordion
                  key={path}
                  variant="outlined"
                  TransitionProps={{ unmountOnExit: true }}
                >
                  <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                    <Typography variant="body2">
                      {path} · {label}
                    </Typography>
                  </AccordionSummary>
                  <AccordionDetails style={{ display: 'block' }}>
                    {path === session.navFilePath && navChanged ? (
                      <NavDiff
                        before={project.nav}
                        after={{ ...project.nav, items: session.nav }}
                      />
                    ) : null}
                    {d ? (
                      <DiffViewer
                        markdownExtensions={project.profile.markdownExtensions}
                        versions={[
                          {
                            id: 'published',
                            label: 'Published',
                            content: d.base,
                          },
                          {
                            id: 'draft',
                            label: 'Your draft',
                            content: d.content,
                          },
                        ]}
                      />
                    ) : (
                      <Typography variant="body2" color="textSecondary">
                        Saved in an earlier session.
                      </Typography>
                    )}
                  </AccordionDetails>
                </Accordion>
              );
            })}
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={props.onClose} disabled={working}>
          {phase.kind === 'done' ? 'Close' : 'Cancel'}
        </Button>
        {phase.kind !== 'done' && (
          <Button
            color="primary"
            variant="contained"
            onClick={save}
            disabled={
              working || !title.trim() || !message.trim() || !dirtyPaths.length
            }
          >
            {changeSet?.mergeRequest ? 'Save' : `Save as Draft ${terms.name}`}
          </Button>
        )}
      </DialogActions>
      {reviewPath && (
        <ReviewAndUpdateDialog
          path={reviewPath}
          open
          onClose={updated => {
            setReviewPath(undefined);
            if (updated && phase.kind === 'conflict') {
              const rest = phase.conflicts.filter(c => c.path !== reviewPath);
              setPhase(
                rest.length
                  ? { kind: 'conflict', conflicts: rest }
                  : { kind: 'idle' },
              );
            }
          }}
        />
      )}
    </Dialog>
  );
}
