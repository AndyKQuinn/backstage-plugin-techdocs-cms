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
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { useApi } from '@backstage/core-plugin-api';
import { makeStyles } from '@material-ui/core/styles';
import Avatar from '@material-ui/core/Avatar';
import Badge from '@material-ui/core/Badge';
import Button from '@material-ui/core/Button';
import Chip from '@material-ui/core/Chip';
import List from '@material-ui/core/List';
import ListItem from '@material-ui/core/ListItem';
import ListItemAvatar from '@material-ui/core/ListItemAvatar';
import ListItemText from '@material-ui/core/ListItemText';
import Tab from '@material-ui/core/Tab';
import Tabs from '@material-ui/core/Tabs';
import Typography from '@material-ui/core/Typography';
import Alert from '@material-ui/lab/Alert';
import type {
  InflightInfo,
  InflightMrSummary,
} from '@backstage-community/plugin-techdocs-cms-common';
import {
  ScmSignInRequiredError,
  techdocsCmsApiRef,
} from '../../api/TechDocsCmsClient';
import type { Problem } from '../../assist/lint';
import { ProblemsPanel } from '../../assist/ProblemsPanel';
import { useEditorSession } from '../../session/EditorSession';
import { CompareVersion, DiffViewer } from '../Diff/DiffViewer';
import { reviewTerms } from '../../util/terms';

const useStyles = makeStyles(theme => ({
  root: { height: '100%', display: 'flex', flexDirection: 'column' },
  body: { flex: 1, overflowY: 'auto', padding: theme.spacing(1.5) },
  section: { marginTop: theme.spacing(2) },
  outline: {
    display: 'block',
    width: '100%',
    textAlign: 'left',
    background: 'none',
    border: 0,
    color: 'inherit',
    font: 'inherit',
    cursor: 'pointer',
    fontSize: '0.85rem',
    padding: '2px 0',
    '&:hover': { color: theme.palette.primary.main },
  },
}));

function MrCompare({
  mr,
  onCompare,
}: {
  mr: InflightMrSummary;
  onCompare(mr: InflightMrSummary): void;
}) {
  return (
    <ListItem divider>
      <ListItemAvatar>
        <Avatar src={mr.author.avatarUrl} alt={mr.author.username}>
          {mr.author.username[0]?.toUpperCase()}
        </Avatar>
      </ListItemAvatar>
      <ListItemText
        primary={
          <a href={mr.url} target="_blank" rel="noopener">
            {mr.title}
          </a>
        }
        secondary={
          <>
            {mr.author.name ?? mr.author.username} ·{' '}
            {new Date(mr.updatedAt).toLocaleDateString()}{' '}
            {mr.draft && <Chip size="small" label="Draft" />}{' '}
            <Button size="small" onClick={() => onCompare(mr)}>
              Compare
            </Button>
          </>
        }
      />
    </ListItem>
  );
}

/** Outline of the page's headings. */
function Outline({ editor }: { editor: Editor | null }) {
  const classes = useStyles();
  const headings = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const out: Array<{ level: number; text: string; pos: number }> = [];
      e?.state.doc.descendants((node, pos) => {
        if (node.type.name === 'heading')
          out.push({ level: node.attrs.level, text: node.textContent, pos });
        return !node.isTextblock;
      });
      return out;
    },
    equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });
  if (!editor)
    return (
      <Typography variant="body2" color="textSecondary">
        Available in the visual editor.
      </Typography>
    );
  if (!headings?.length)
    return (
      <Typography variant="body2" color="textSecondary">
        No headings yet.
      </Typography>
    );
  return (
    <div>
      {headings.map((h, i) => (
        <button
          type="button"
          key={i}
          className={classes.outline}
          style={{ paddingLeft: (h.level - 1) * 12 }}
          onClick={() =>
            editor
              .chain()
              .focus()
              .setTextSelection(h.pos + 1)
              .scrollIntoView()
              .run()
          }
        >
          {h.text || '(empty heading)'}
        </button>
      ))}
    </div>
  );
}

/** Right panel: pending changes, people, problems, outline. */
export function SidePanel(props: {
  inflight?: InflightInfo;
  inflightError?: Error;
  editor: Editor | null;
  problems: Problem[];
  problemsNote?: string;
}) {
  const classes = useStyles();
  const api = useApi(techdocsCmsApiRef);
  const session = useEditorSession();
  const { currentPath: path, drafts, entityRef, project } = session;
  const [tab, setTab] = useState<'changes' | 'people' | 'problems' | 'outline'>(
    'changes',
  );
  const [compare, setCompare] = useState<InflightMrSummary>();
  const [mrContent, setMrContent] = useState<string>();
  const [compareError, setCompareError] = useState<'sign-in' | string>();

  useEffect(() => {
    setCompare(undefined);
  }, [path]);

  const loadMr = async (mr: InflightMrSummary) => {
    setCompare(mr);
    setMrContent(undefined);
    setCompareError(undefined);
    try {
      setMrContent((await api.getInflightPage(entityRef, mr.id, path)).content);
    } catch (e) {
      setCompareError(
        e instanceof ScmSignInRequiredError ? 'sign-in' : (e as Error).message,
      );
    }
  };

  const draft = drafts[path];
  const others = props.inflight?.byPath[path] ?? [];
  const versions = useMemo(() => {
    const v: CompareVersion[] = [];
    if (draft) {
      v.push({ id: 'published', label: 'Published', content: draft.base });
      v.push({ id: 'draft', label: 'Your draft', content: draft.content });
    }
    if (compare && mrContent !== undefined) {
      v.push({
        id: 'mr',
        label: `${reviewTerms(project.source?.provider).ref(compare.iid)} by ${
          compare.author.username
        }`,
        content: mrContent,
      });
    }
    return v;
  }, [draft, compare, mrContent, project.source?.provider]);

  const presence = props.inflight?.presence ?? [];
  const problemCount = props.problems.length;

  return (
    <div className={classes.root}>
      <Tabs
        value={tab}
        onChange={(_e, v) => setTab(v)}
        variant="fullWidth"
        indicatorColor="primary"
      >
        <Tab
          value="changes"
          label={
            <Badge
              color="secondary"
              badgeContent={others.length}
              overlap="rectangular"
            >
              Changes
            </Badge>
          }
        />
        <Tab
          value="people"
          label={
            <Badge
              color="primary"
              badgeContent={presence.length}
              overlap="rectangular"
            >
              People
            </Badge>
          }
        />
        <Tab
          value="problems"
          label={
            <Badge
              color="error"
              badgeContent={problemCount}
              max={99}
              overlap="rectangular"
            >
              Problems
            </Badge>
          }
        />
        <Tab value="outline" label="Outline" />
      </Tabs>
      <div className={classes.body}>
        {tab === 'changes' && (
          <>
            {props.inflightError && (
              <Alert severity="warning">
                Couldn’t load open changes: {props.inflightError.message}
              </Alert>
            )}
            {props.inflight?.refreshing && (
              <Typography variant="caption" color="textSecondary">
                Checking for open changes…
              </Typography>
            )}
            <Typography variant="subtitle2">
              Your changes to this page
            </Typography>
            {draft && draft.content !== draft.base ? (
              <DiffViewer
                versions={versions.slice(0, 2)}
                markdownExtensions={project.profile.markdownExtensions}
              />
            ) : (
              <Typography variant="body2" color="textSecondary">
                None yet.
              </Typography>
            )}
            <Typography variant="subtitle2" className={classes.section}>
              Open changes by others
            </Typography>
            {others.length ? (
              <List dense>
                {others.map(mr => (
                  <MrCompare key={mr.id} mr={mr} onCompare={loadMr} />
                ))}
              </List>
            ) : (
              <Typography variant="body2" color="textSecondary">
                Nobody else has open changes to this page.
              </Typography>
            )}
            {compare && (
              <div className={classes.section}>
                {compareError === 'sign-in' && (
                  <Alert
                    severity="info"
                    action={
                      <Button color="inherit" onClick={() => loadMr(compare)}>
                        Sign in
                      </Button>
                    }
                  >
                    Sign in to {project.source?.host ?? 'your code host'} to
                    view changes. You only see changes you have access to.
                  </Alert>
                )}
                {compareError && compareError !== 'sign-in' && (
                  <Alert severity="warning">{compareError}</Alert>
                )}
                {mrContent !== undefined && (
                  <DiffViewer
                    versions={versions}
                    initial={['published', 'mr']}
                    markdownExtensions={project.profile.markdownExtensions}
                  />
                )}
              </div>
            )}
            {(props.inflight?.nav.length ?? 0) > 0 && (
              <>
                <Typography variant="subtitle2" className={classes.section}>
                  Open changes to the navigation
                </Typography>
                <List dense>
                  {props.inflight!.nav.map(mr => (
                    <MrCompare key={mr.id} mr={mr} onCompare={loadMr} />
                  ))}
                </List>
              </>
            )}
          </>
        )}
        {tab === 'people' &&
          (presence.length ? (
            <List dense>
              {presence.map(p => (
                <ListItem
                  key={`${p.userRef}-${p.path}`}
                  button
                  onClick={() => session.openPage(p.path)}
                >
                  <ListItemAvatar>
                    <Avatar>
                      {(p.displayName ??
                        p.userRef.split('/').pop() ??
                        '?')[0].toUpperCase()}
                    </Avatar>
                  </ListItemAvatar>
                  <ListItemText
                    primary={p.displayName ?? p.userRef}
                    secondary={`Editing ${p.path}`}
                  />
                </ListItem>
              ))}
            </List>
          ) : (
            <Typography variant="body2" color="textSecondary">
              Nobody else is editing these docs right now.
            </Typography>
          ))}
        {tab === 'problems' && (
          <ProblemsPanel
            problems={props.problems}
            editor={props.editor}
            note={props.problemsNote}
          />
        )}
        {tab === 'outline' && <Outline editor={props.editor} />}
      </div>
    </div>
  );
}
