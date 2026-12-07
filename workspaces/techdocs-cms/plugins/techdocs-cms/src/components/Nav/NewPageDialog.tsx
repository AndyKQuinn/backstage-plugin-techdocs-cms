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
import { useMemo, useState } from 'react';
import Button from '@material-ui/core/Button';
import Dialog from '@material-ui/core/Dialog';
import DialogActions from '@material-ui/core/DialogActions';
import DialogContent from '@material-ui/core/DialogContent';
import DialogTitle from '@material-ui/core/DialogTitle';
import TextField from '@material-ui/core/TextField';
import Alert from '@material-ui/lab/Alert';
import {
  dirname,
  implicitNav,
  NavNode,
} from '@backstage-community/plugin-techdocs-cms-common';
import { useEditorSession } from '../../session/EditorSession';
import { docsAbsolute, docsRelative } from '../../util/paths';
import { getAt, insertAt, navPaths, TreePath } from './treeOps';

export const slugify = (title: string) =>
  title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-') || 'new-page';

/** Folder a new page in a nav section should go to: next to its pages. */
function folderFor(section: NavNode | undefined): string {
  if (section?.kind !== 'section') return '';
  const pages = navPaths(section.children);
  return pages.length ? dirname(pages[0]) : '';
}

/** Creates a page: title -> file name -> place in the navigation. */
export function NewPageDialog(props: { parent?: TreePath; onClose(): void }) {
  const session = useEditorSession();
  const { project, nav } = session;
  const section = props.parent ? getAt(nav, props.parent) : undefined;
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<string>();
  const folder = folderFor(section);
  const suggested = `${folder ? `${folder}/` : ''}${slugify(title)}.md`;
  const rel = file ?? suggested;
  const repoPath = docsAbsolute(project, rel);
  const exists = useMemo(
    () =>
      project.files.some(f => f.path === repoPath) ||
      Boolean(session.drafts[repoPath]),
    [project.files, repoPath, session.drafts],
  );
  const invalid = !/^[\w./-]+\.md$/.test(rel) || rel.split('/').includes('..');

  const create = async () => {
    await session.loadPage(repoPath);
    session.updateDraft(repoPath, `# ${title.trim()}\n\n`);
    const node: NavNode = { kind: 'page', title: title.trim(), path: rel };
    if (session.navFilePath) {
      const target = props.parent
        ? [
            ...props.parent,
            (section as { children: NavNode[] }).children.length,
          ]
        : [nav.length];
      await session.setNav(insertAt(nav, target, node));
    } else {
      const all = project.files
        .filter(f => f.type === 'markdown')
        .map(f => docsRelative(project, f.path));
      await session.setNav(implicitNav([...all, rel]));
    }
    session.openPage(repoPath);
    props.onClose();
  };

  return (
    <Dialog open onClose={props.onClose} maxWidth="sm" fullWidth>
      <DialogTitle>New page</DialogTitle>
      <DialogContent>
        <TextField
          id="cms-new-page-title"
          fullWidth
          margin="normal"
          label="Page title"
          value={title}
          onChange={e => setTitle(e.target.value)}
        />
        <TextField
          id="cms-new-page-file"
          fullWidth
          margin="normal"
          label="File"
          value={rel}
          onChange={e => setFile(e.target.value)}
          helperText={`Saved as ${repoPath}${
            section ? ` · in “${section.title}”` : ''
          }`}
          error={invalid}
        />
        {exists && (
          <Alert severity="warning">
            A page with this file name already exists.
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={props.onClose}>Cancel</Button>
        <Button
          color="primary"
          variant="contained"
          disabled={!title.trim() || exists || invalid}
          onClick={create}
        >
          Create page
        </Button>
      </DialogActions>
    </Dialog>
  );
}
