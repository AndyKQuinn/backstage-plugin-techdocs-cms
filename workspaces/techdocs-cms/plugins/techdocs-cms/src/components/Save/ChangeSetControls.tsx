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
import { useState } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import Button from '@material-ui/core/Button';
import Chip from '@material-ui/core/Chip';
import Dialog from '@material-ui/core/Dialog';
import DialogActions from '@material-ui/core/DialogActions';
import DialogContent from '@material-ui/core/DialogContent';
import DialogContentText from '@material-ui/core/DialogContentText';
import DialogTitle from '@material-ui/core/DialogTitle';
import IconButton from '@material-ui/core/IconButton';
import Menu from '@material-ui/core/Menu';
import MenuItem from '@material-ui/core/MenuItem';
import Tooltip from '@material-ui/core/Tooltip';
import MoreVertIcon from '@material-ui/icons/MoreVert';
import type { ChangeSetSummary } from '@backstage-community/plugin-techdocs-cms-common';
import {
  ScmSignInRequiredError,
  techdocsCmsApiRef,
} from '../../api/TechDocsCmsClient';
import { useEditorSession } from '../../session/EditorSession';
import { autosave } from '../../session/autosave';
import { reviewTerms, reviewTermsForUrl } from '../../util/terms';

/** Short status of a change set, in the words users see everywhere. */
export function changeSetStatus(
  cs:
    | Pick<ChangeSetSummary, 'status' | 'draft' | 'outOfDate' | 'mergeRequest'>
    | undefined,
  unsaved: boolean,
): {
  label: string;
  color: 'default' | 'primary' | 'secondary';
} {
  if (!cs)
    return {
      label: unsaved ? 'Unsaved changes' : 'No changes',
      color: 'default',
    };
  if (cs.status === 'forking')
    return { label: 'Setting up…', color: 'default' };
  if (cs.status === 'merged') return { label: 'Published', color: 'primary' };
  if (cs.status === 'closed' || cs.status === 'abandoned')
    return { label: 'Closed', color: 'default' };
  if (cs.outOfDate) return { label: 'Out of date', color: 'secondary' };
  if (!cs.mergeRequest)
    return {
      label: unsaved ? 'Unsaved changes' : 'Not saved yet',
      color: 'default',
    };
  const ref = reviewTermsForUrl(cs.mergeRequest.url).ref(cs.mergeRequest.iid);
  if (unsaved)
    return {
      label: `Draft ${ref} · unsaved changes`,
      color: 'default',
    };
  return cs.draft
    ? { label: `Draft ${ref}`, color: 'default' }
    : { label: `In review ${ref}`, color: 'primary' };
}

/** Save, Ready for review, and the change set menu. */
export function ChangeSetControls(props: {
  readOnly?: boolean;
  onSave(): void;
}) {
  const api = useApi(techdocsCmsApiRef);
  const session = useEditorSession();
  const { changeSet, dirtyPaths, entityRef } = session;
  const terms = reviewTerms(session.project.source?.provider);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [confirm, setConfirm] = useState<'discard' | 'separate'>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  // Edits not yet in the merge request: staged since the last save, or
  // typed but not staged yet.
  const unsaved =
    session.staging ||
    Boolean(changeSet?.unsaved) ||
    Object.values(session.drafts).some(d => {
      const f = changeSet?.files.find(x => x.path === d.path);
      const staged = f && f.action !== 'delete' ? f.content : undefined;
      return d.content !== (staged ?? d.base);
    });
  const status = changeSetStatus(changeSet, unsaved);

  const ready = async () => {
    if (!changeSet) return;
    setBusy(true);
    try {
      await session.flush();
      session.adoptChangeSet(await api.markReady(changeSet.id));
      setError(undefined);
    } catch (e) {
      setError(
        e instanceof ScmSignInRequiredError
          ? `Sign in to ${e.host} and try again.`
          : (e as Error).message,
      );
    } finally {
      setBusy(false);
    }
  };

  const discard = async () => {
    if (!changeSet) {
      session.reset();
    } else {
      await api.discardChangeSet(changeSet.id);
      session.reset();
    }
    await autosave.clear(entityRef);
    await session.reloadProject();
  };

  const separate = async () => {
    await session.flush().catch(() => {});
    session.reset(await api.createChangeSet(entityRef, { separate: true }));
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      setConfirm(undefined);
      setError(undefined);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Tooltip title={error ?? (session.staging ? 'Saving your draft…' : '')}>
        <Chip
          size="small"
          label={status.label}
          color={status.color}
          variant={status.color === 'default' ? 'outlined' : 'default'}
        />
      </Tooltip>
      {!props.readOnly && (
        <>
          <Button
            variant="contained"
            color="primary"
            size="small"
            disabled={!dirtyPaths.length || busy}
            onClick={props.onSave}
          >
            Save
          </Button>
          {changeSet?.mergeRequest && changeSet.draft && (
            <Button
              size="small"
              variant="outlined"
              disabled={busy || unsaved}
              onClick={ready}
            >
              Ready for review
            </Button>
          )}
          <IconButton
            size="small"
            aria-label="More actions"
            onClick={e => setMenu(e.currentTarget)}
          >
            <MoreVertIcon />
          </IconButton>
          <Menu
            anchorEl={menu}
            open={Boolean(menu)}
            onClose={() => setMenu(null)}
          >
            {changeSet?.mergeRequest && (
              <MenuItem
                component="a"
                href={changeSet.mergeRequest.url}
                target="_blank"
                rel="noopener"
                onClick={() => setMenu(null)}
              >
                Open {terms.name}
              </MenuItem>
            )}
            <MenuItem
              onClick={() => {
                setConfirm('separate');
                setMenu(null);
              }}
            >
              Start separate change
            </MenuItem>
            <MenuItem
              disabled={!changeSet && !dirtyPaths.length}
              onClick={() => {
                setConfirm('discard');
                setMenu(null);
              }}
            >
              Discard change…
            </MenuItem>
          </Menu>
        </>
      )}
      <Dialog open={Boolean(confirm)} onClose={() => setConfirm(undefined)}>
        <DialogTitle>
          {confirm === 'discard'
            ? 'Discard this change?'
            : 'Start a separate change?'}
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            {confirm === 'discard'
              ? `All edits in this change are thrown away. Its ${terms.name} is closed and its branch deleted.`
              : `Your current change stays as it is (and stays open). New edits go into a new, separate ${terms.name}.`}
          </DialogContentText>
          {error && (
            <DialogContentText color="error">{error}</DialogContentText>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(undefined)}>Cancel</Button>
          <Button
            color={confirm === 'discard' ? 'secondary' : 'primary'}
            variant="contained"
            disabled={busy}
            onClick={() => run(confirm === 'discard' ? discard : separate)}
          >
            {confirm === 'discard' ? 'Discard' : 'Start separate change'}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
