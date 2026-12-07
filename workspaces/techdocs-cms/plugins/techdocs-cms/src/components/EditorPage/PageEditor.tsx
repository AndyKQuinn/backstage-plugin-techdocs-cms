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
import type { Editor } from '@tiptap/core';
import { useApi } from '@backstage/core-plugin-api';
import { Progress } from '@backstage/core-components';
import { techdocsStorageApiRef } from '@backstage/plugin-techdocs-react';
import { parseEntityRef } from '@backstage/catalog-model';
import Button from '@material-ui/core/Button';
import Link from '@material-ui/core/Link';
import Alert from '@material-ui/lab/Alert';
import type { InflightInfo } from '@backstage-community/plugin-techdocs-cms-common';
import { techdocsCmsApiRef } from '../../api/TechDocsCmsClient';
import { AssistDecorations } from '../../assist/decorations';
import {
  addToDictionaryFile,
  repoDictionaryPath,
} from '../../assist/dictionary';
import type { Problem } from '../../assist/lint';
import { LinkPicker } from '../../assist/LinkPicker';
import { SpellMenu } from '../../assist/SpellMenu';
import { useAssist } from '../../assist/useAssist';
import { techdocsCmsEditorExtensionsApiRef } from '../../editor/blocks';
import { CmsEditor } from '../../editor/CmsEditor';
import { fileToBase64, imagePreviews } from '../../editor/imagePreviews';
import { usePageIndex } from '../../hooks/usePageIndex';
import { usePresence } from '../../hooks/usePresence';
import { autosave } from '../../session/autosave';
import { PageDraft, useEditorSession } from '../../session/EditorSession';
import { resolveLink } from '../../util/links';
import { docsRelative } from '../../util/paths';
import { ReviewAndUpdateDialog } from '../Review/ReviewAndUpdateDialog';
import { navPaths } from '../Nav/treeOps';

const ASSIST = [AssistDecorations];

/** The page being edited, with its banners, assistance and dialogs. */
export function PageEditor(props: {
  inflight?: InflightInfo;
  readOnly?: boolean;
  onEditor(editor: Editor | null): void;
  onProblems(problems: Problem[], note?: string): void;
  onSave(): void;
}) {
  const api = useApi(techdocsCmsApiRef);
  const storage = useApi(techdocsStorageApiRef);
  const custom = useApi(techdocsCmsEditorExtensionsApiRef);
  const session = useEditorSession();
  const {
    project,
    currentPath: path,
    entityRef,
    changeSet,
    drafts,
    nav,
  } = session;
  const [draft, setDraft] = useState<PageDraft>();
  const [loadError, setLoadError] = useState<Error>();
  const [restore, setRestore] = useState<{
    content: string;
    savedAt: number;
  }>();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [review, setReview] = useState(false);
  const [overlapDismissed, setOverlapDismissed] = useState(false);
  const [linkRequest, setLinkRequest] = useState<{
    current?: string;
    resolve(href?: string): void;
  }>();
  const [storageUrl, setStorageUrl] = useState<string>();
  const index = usePageIndex();
  const markdown = session.drafts[path]?.content ?? draft?.content ?? '';

  usePresence(entityRef, path, !props.readOnly);

  useEffect(() => {
    storage.getStorageUrl().then(setStorageUrl, () => {});
  }, [storage]);

  // Load the page (draft if staged) and offer to restore unstaged local edits.
  useEffect(() => {
    let cancelled = false;
    setDraft(undefined);
    setLoadError(undefined);
    setRestore(undefined);
    setOverlapDismissed(false);
    (async () => {
      const d = await session.loadPage(path);
      if (cancelled) return;
      setDraft(d);
      const local = await autosave.load(entityRef, path);
      if (
        !cancelled &&
        local &&
        local.content !== d.content &&
        local.content !== d.base
      ) {
        setRestore(local);
      }
    })().catch(e => !cancelled && setLoadError(e));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, session.version]);

  const assist = useAssist({
    editor,
    path,
    markdown,
    pages: index.pages,
    enabled: !props.readOnly,
  });
  const { onProblems } = props;
  useEffect(() => {
    onProblems(assist.problems, assist.spellError);
  }, [assist.problems, assist.spellError, onProblems]);

  const onEditor = useCallback(
    (e: Editor | null) => {
      setEditor(e);
      props.onEditor(e);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const uploadImage = useCallback(
    async (file: File) => {
      const cs = await session.ensureChangeSet();
      const res = await api.uploadAsset(cs.id, {
        pagePath: path,
        fileName: file.name || 'image.png',
        contentType: file.type,
        data: await fileToBase64(file),
      });
      imagePreviews.set(res.path, file);
      return { src: res.markdownPath };
    },
    [api, path, session],
  );

  const { name, kind, namespace } = parseEntityRef(entityRef);
  const resolveImageSrc = useCallback(
    (src: string) => {
      const { target } = resolveLink(path, src);
      if (!target) return src;
      const preview = imagePreviews.get(target);
      if (preview) return preview;
      return storageUrl
        ? `${storageUrl}/${namespace}/${kind}/${name}/${docsRelative(
            project,
            target,
          )}`
        : src;
    },
    [path, storageUrl, namespace, kind, name, project],
  );

  const pickLink = useCallback(
    (current?: string) =>
      new Promise<string | undefined>(resolve =>
        setLinkRequest({ current, resolve }),
      ),
    [],
  );

  const pickerPages = useMemo(() => {
    const titles = new Map<string, string>();
    const walk = (items: typeof nav) =>
      items.forEach(n => {
        if (n.kind === 'page' && n.title) titles.set(n.path, n.title);
        if (n.kind === 'section') walk(n.children);
      });
    walk(nav);
    const all = new Set([
      ...project.files.filter(f => f.type === 'markdown').map(f => f.path),
      ...Object.keys(drafts).filter(p => p.endsWith('.md')),
      ...navPaths(nav).map(p =>
        project.profile.docsDir ? `${project.profile.docsDir}/${p}` : p,
      ),
    ]);
    return [...all].map(p => ({
      path: p,
      title: titles.get(docsRelative(project, p)) ?? docsRelative(project, p),
    }));
  }, [project, drafts, nav]);

  const addToRepoDictionary = async (word: string) => {
    const dictPath = repoDictionaryPath(project);
    const d = await session.loadPage(dictPath);
    session.updateDraft(dictPath, addToDictionaryFile(d.content, word));
    assist.ignoreWord(word);
  };

  const othersHere = (props.inflight?.presence ?? []).filter(
    p => p.path === path && p.userRef !== changeSet?.userRef,
  );
  const overlapping = props.inflight?.byPath[path] ?? [];
  const outOfDate =
    changeSet?.outOfDate && changeSet.files.some(f => f.path === path);

  if (loadError)
    return (
      <Alert severity="error">
        Couldn’t open {path}: {loadError.message}
      </Alert>
    );
  // Right after switching pages, `draft` still holds the previous page until
  // the load effect runs. Never mount the editor with it: it would show the
  // old page and could write its content into the new page's draft.
  if (!draft || draft.path !== path) return <Progress />;

  return (
    <div>
      {restore && (
        <Alert
          severity="info"
          action={
            <>
              <Button
                color="inherit"
                size="small"
                onClick={() => {
                  session.updateDraft(path, restore.content);
                  setRestore(undefined);
                  setDraft({ ...draft, content: restore.content });
                }}
              >
                Restore
              </Button>
              <Button
                color="inherit"
                size="small"
                onClick={() => {
                  autosave.clear(entityRef, path);
                  setRestore(undefined);
                }}
              >
                Dismiss
              </Button>
            </>
          }
        >
          You have edits to this page from{' '}
          {new Date(restore.savedAt).toLocaleString()} that weren’t saved.
        </Alert>
      )}
      {outOfDate && (
        <Alert
          severity="warning"
          action={
            <Button
              color="inherit"
              size="small"
              onClick={() => setReview(true)}
            >
              Review and update
            </Button>
          }
        >
          This page was changed in the published docs after you started editing.
        </Alert>
      )}
      {!overlapDismissed && overlapping.length > 0 && (
        <Alert severity="info" onClose={() => setOverlapDismissed(true)}>
          {overlapping.length === 1
            ? 'Someone has'
            : `${overlapping.length} people have`}{' '}
          open changes to this page:{' '}
          {overlapping.map((mr, i) => (
            <span key={mr.id}>
              {i > 0 && ', '}
              <Link href={mr.url} target="_blank" rel="noopener">
                {mr.title}
              </Link>{' '}
              by {mr.author.name ?? mr.author.username}
            </span>
          ))}
          . You can still edit; see “Changes” on the right to compare.
        </Alert>
      )}
      {othersHere.length > 0 && (
        <Alert severity="info">
          {othersHere.map(p => p.displayName ?? p.userRef).join(', ')}{' '}
          {othersHere.length === 1 ? 'is' : 'are'} editing this page right now.
        </Alert>
      )}
      <CmsEditor
        key={`${path}:${session.version}`}
        path={path}
        content={draft.content}
        profile={project.profile}
        readOnly={props.readOnly}
        onChange={md => session.updateDraft(path, md)}
        onSave={props.onSave}
        onEditor={onEditor}
        pickLink={pickLink}
        uploadImage={props.readOnly ? undefined : uploadImage}
        resolveImageSrc={resolveImageSrc}
        assistExtensions={ASSIST}
        customExtensions={custom.extensions}
        customItems={custom.insertItems}
      />
      <SpellMenu
        editor={editor}
        spell={assist.spell}
        onIgnore={assist.ignoreWord}
        onAddToRepo={props.readOnly ? undefined : addToRepoDictionary}
      />
      <LinkPicker
        open={Boolean(linkRequest)}
        currentPath={path}
        initial={linkRequest?.current}
        pages={pickerPages}
        sources={index.pages}
        onLoadSources={() => index.load()}
        onClose={href => {
          linkRequest?.resolve(href);
          setLinkRequest(undefined);
        }}
      />
      <ReviewAndUpdateDialog
        path={path}
        open={review}
        onClose={() => setReview(false)}
      />
    </div>
  );
}
