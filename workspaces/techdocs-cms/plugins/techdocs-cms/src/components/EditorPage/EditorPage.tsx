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
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import useAsyncRetry from 'react-use/esm/useAsyncRetry';
import type { Editor } from '@tiptap/core';
import {
  identityApiRef,
  useApi,
  useRouteRef,
} from '@backstage/core-plugin-api';
import {
  Content,
  Page,
  Progress,
  ResponseErrorPanel,
} from '@backstage/core-components';
import { usePermission } from '@backstage/plugin-permission-react';
import { makeStyles } from '@material-ui/core/styles';
import Button from '@material-ui/core/Button';
import Dialog from '@material-ui/core/Dialog';
import DialogActions from '@material-ui/core/DialogActions';
import DialogContent from '@material-ui/core/DialogContent';
import DialogContentText from '@material-ui/core/DialogContentText';
import DialogTitle from '@material-ui/core/DialogTitle';
import Typography from '@material-ui/core/Typography';
import Alert from '@material-ui/lab/Alert';
import ArrowBackIcon from '@material-ui/icons/ArrowBack';
import {
  DocsProject,
  ReadOnlyReason,
  techdocsCmsEditPermission,
} from '@backstage-community/plugin-techdocs-cms-common';
import { techdocsCmsApiRef } from '../../api/TechDocsCmsClient';
import type { Problem } from '../../assist/lint';
import { useInflight } from '../../hooks/useInflight';
import { docsReaderRouteRef } from '../../routes';
import {
  EditorSessionProvider,
  useEditorSession,
} from '../../session/EditorSession';
import {
  entityRefFromParams,
  readerPathToSource,
  readerUrl,
  sourceToReaderPath,
} from '../../util/paths';
import { NavEditor } from '../Nav/NavEditor';
import { ChangeSetControls } from '../Save/ChangeSetControls';
import { SaveDialog } from '../Save/SaveDialog';
import { PageEditor } from './PageEditor';
import { SidePanel } from './SidePanel';
import { reviewTerms } from '../../util/terms';

const useStyles = makeStyles(theme => ({
  bar: {
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    padding: theme.spacing(1, 2),
    borderBottom: `1px solid ${theme.palette.divider}`,
    background: theme.palette.background.paper,
    position: 'sticky',
    top: 0,
    zIndex: 3,
  },
  title: {
    flex: 1,
    minWidth: 0,
    '& > *': {
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
    },
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: '260px minmax(0, 1fr) 360px',
    height: 'calc(100vh - 57px)',
    [theme.breakpoints.down('md')]: {
      gridTemplateColumns: '220px minmax(0, 1fr)',
    },
  },
  nav: {
    borderRight: `1px solid ${theme.palette.divider}`,
    overflowY: 'auto',
    padding: theme.spacing(1),
  },
  canvas: { overflowY: 'auto', background: theme.palette.background.default },
  side: {
    borderLeft: `1px solid ${theme.palette.divider}`,
    overflow: 'hidden',
    [theme.breakpoints.down('md')]: { display: 'none' },
  },
}));

const READ_ONLY_MESSAGES: Record<ReadOnlyReason, string> = {
  'unsupported-source':
    'These docs can’t be edited here: they aren’t stored in a GitHub or GitLab repository the editor can write to (local files, for example).',
  'no-scm-provider':
    'These docs can’t be edited here: the docs editor isn’t set up for the code host they live on.',
  'no-permission': 'You don’t have permission to edit these docs.',
};

function EditorLayout(props: { readOnly: boolean; readOnlyReason?: string }) {
  const classes = useStyles();
  const session = useEditorSession();
  const identityApi = useApi(identityApiRef);
  const navigate = useNavigate();
  const readerRoute = useRouteRef(docsReaderRouteRef);
  const [, setSearch] = useSearchParams();
  const { project, currentPath, entityRef } = session;
  const [editor, setEditor] = useState<Editor | null>(null);
  const [problems, setProblems] = useState<{ list: Problem[]; note?: string }>({
    list: [],
  });
  const [me, setMe] = useState<string>();
  const [leaving, setLeaving] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);

  useEffect(() => {
    identityApi.getBackstageIdentity().then(
      i => setMe(i.userEntityRef),
      () => {},
    );
  }, [identityApi]);

  // Keep the URL in step with the open page.
  useEffect(() => {
    setSearch({ path: currentPath }, { replace: true });
  }, [currentPath, setSearch]);

  const paths = useMemo(
    () => [currentPath, ...session.dirtyPaths.filter(p => p !== currentPath)],
    [currentPath, session.dirtyPaths],
  );
  const { info, error } = useInflight(entityRef, paths);
  const inflight = useMemo(
    () =>
      info
        ? { ...info, presence: info.presence.filter(p => p.userRef !== me) }
        : undefined,
    [info, me],
  );

  const unstaged = Object.values(session.drafts).some(d => {
    const f = session.changeSet?.files.find(x => x.path === d.path);
    const staged = f && f.action !== 'delete' ? f.content : undefined;
    return d.content !== (staged ?? d.base);
  });

  useEffect(() => {
    if (!unstaged && !session.staging) return undefined;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [unstaged, session.staging]);

  const readerHref = () => {
    const page = sourceToReaderPath(project, currentPath);
    const [kind, rest] = entityRef.split(':');
    const [namespace, name] = rest.split('/');
    const base = readerRoute?.({ namespace, kind, name });
    return base
      ? `${base.replace(/\/$/, '')}/${page}`
      : readerUrl(entityRef, page);
  };
  const leave = async () => {
    await session.flush().catch(() => {});
    navigate(readerHref());
  };
  const onBack = () =>
    session.changeSet?.unsaved || unstaged ? setLeaving(true) : leave();
  const onProblems = useCallback(
    (list: Problem[], note?: string) => setProblems({ list, note }),
    [],
  );

  return (
    <>
      <div className={classes.bar}>
        <Button startIcon={<ArrowBackIcon />} size="small" onClick={onBack}>
          Back to docs
        </Button>
        <div className={classes.title}>
          <Typography variant="subtitle1">
            {project.profile.siteName ?? entityRef}
          </Typography>
          <Typography variant="caption" color="textSecondary">
            {currentPath}
          </Typography>
        </div>
        <ChangeSetControls
          readOnly={props.readOnly}
          onSave={() => setSaveOpen(true)}
        />
      </div>
      {props.readOnlyReason && (
        <Alert severity="info">{props.readOnlyReason}</Alert>
      )}
      {session.error && (
        <Alert severity="error">
          Your draft couldn’t be saved to the server: {session.error.message}.
          It’s kept in this browser; we’ll retry.
        </Alert>
      )}
      <div className={classes.grid}>
        <nav className={classes.nav} aria-label="Pages">
          <NavEditor inflight={inflight} readOnly={props.readOnly} />
        </nav>
        <main className={classes.canvas}>
          <PageEditor
            inflight={inflight}
            readOnly={props.readOnly}
            onEditor={setEditor}
            onProblems={onProblems}
            onSave={() => !props.readOnly && setSaveOpen(true)}
          />
        </main>
        <aside className={classes.side}>
          <SidePanel
            inflight={inflight}
            inflightError={error}
            editor={editor}
            problems={problems.list}
            problemsNote={problems.note}
          />
        </aside>
      </div>
      <SaveDialog
        open={saveOpen}
        onClose={() => setSaveOpen(false)}
        inflight={inflight}
      />
      <Dialog open={leaving} onClose={() => setLeaving(false)}>
        <DialogTitle>Leave the editor?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Your edits are kept as a draft, so you can come back to them. They
            aren’t in a {reviewTerms(project.source?.provider).name} until you
            save.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setLeaving(false)}>Stay</Button>
          <Button
            onClick={() => {
              setLeaving(false);
              setSaveOpen(true);
            }}
          >
            Save first
          </Button>
          <Button color="primary" variant="contained" onClick={leave}>
            Keep draft and leave
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

/** Full-screen editor for one entity's docs. */
export function EditorPage() {
  const params = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const api = useApi(techdocsCmsApiRef);
  const entityRef = entityRefFromParams(params);
  const {
    value: project,
    loading,
    error,
    retry,
  } = useAsyncRetry<DocsProject>(
    () => api.getProject(entityRef),
    [api, entityRef],
  );
  const permission = usePermission({
    permission: techdocsCmsEditPermission,
    resourceRef: entityRef,
  });

  if (loading && !project) return <Progress />;
  if (error) return <ResponseErrorPanel error={error} />;
  if (!project) return null;

  // The editor can't read or save these docs at all, so explain instead of
  // opening an empty editor.
  if (
    project.readOnlyReason === 'unsupported-source' ||
    project.readOnlyReason === 'no-scm-provider'
  ) {
    return (
      <Page themeId="documentation">
        <Content>
          <Alert
            severity="info"
            action={
              <Button
                color="inherit"
                size="small"
                startIcon={<ArrowBackIcon />}
                onClick={() =>
                  navigate(readerUrl(entityRef, search.get('page') ?? ''))
                }
              >
                Back to docs
              </Button>
            }
          >
            {READ_ONLY_MESSAGES[project.readOnlyReason]}
          </Alert>
        </Content>
      </Page>
    );
  }

  const initialPath =
    search.get('path') ?? readerPathToSource(project, search.get('page') ?? '');
  let reason: string | undefined;
  if (project.readOnly)
    reason = READ_ONLY_MESSAGES[project.readOnlyReason ?? 'no-permission'];
  else if (!permission.loading && !permission.allowed)
    reason = READ_ONLY_MESSAGES['no-permission'];
  const readOnly = Boolean(reason) || permission.loading;

  return (
    <Page themeId="documentation">
      <Content noPadding>
        <EditorSessionProvider
          key={entityRef}
          entityRef={entityRef}
          project={project}
          initialPath={initialPath}
          reloadProject={async () => retry()}
        >
          <EditorLayout readOnly={readOnly} readOnlyReason={reason} />
        </EditorSessionProvider>
      </Content>
    </Page>
  );
}
