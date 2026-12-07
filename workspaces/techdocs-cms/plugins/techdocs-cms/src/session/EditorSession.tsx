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
import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useApi } from '@backstage/core-plugin-api';
import {
  ChangeSet,
  DocsProject,
  NavNode,
  StagedFileChange,
  writeNavFile,
} from '@backstage-community/plugin-techdocs-cms-common';
import { techdocsCmsApiRef } from '../api/TechDocsCmsClient';
import { autosave } from './autosave';

/** A page's edit state in this session. */
export interface PageDraft {
  path: string;
  /** Upstream content the draft started from ('' for new pages). */
  base: string;
  /** Current content. */
  content: string;
  /** Upstream commit `content` was written against. */
  baseSha?: string;
  isNew?: boolean;
}

export interface EditorSessionValue {
  entityRef: string;
  project: DocsProject;
  reloadProject(): Promise<void>;
  changeSet?: ChangeSet;
  setChangeSet(cs: ChangeSet | undefined): void;
  /** Starts (or resumes) a change set, e.g. before the first edit. */
  ensureChangeSet(options?: { separate?: boolean }): Promise<ChangeSet>;
  drafts: Record<string, PageDraft>;
  /** Staged deletes and moves not represented by drafts. */
  structural: StagedFileChange[];
  currentPath: string;
  openPage(path: string): void;
  /** Loads a page's content: staged draft if any, else upstream. */
  loadPage(path: string): Promise<PageDraft>;
  updateDraft(path: string, content: string): void;
  /** Replaces a draft after reviewing newer upstream changes. */
  rebaseDraft(
    path: string,
    draft: { base: string; content: string; baseSha: string },
  ): void;
  addStructural(change: StagedFileChange): void;
  /** Drops a page's draft (after it was deleted or moved). */
  forgetDraft(path: string): void;
  /** The site navigation as edited in this session. */
  nav: NavNode[];
  /** Updates the navigation and stages the nav file. */
  setNav(items: NavNode[]): Promise<void>;
  /** Repo path of the file that holds the nav, when it is editable. */
  navFilePath?: string;
  /** Paths with unsaved (unstaged or unpublished) changes. */
  dirtyPaths: string[];
  /**
   * Takes the change set returned by a save: drafts adopt any upstream
   * changes the backend merged in. Bumps `version` when content changed.
   */
  adoptChangeSet(cs: ChangeSet): void;
  /** Clears all drafts and switches to another change set (or none). */
  reset(cs?: ChangeSet): void;
  /** Changes when drafts were replaced from outside the editor. */
  version: number;
  /** Pushes pending drafts to the backend now. */
  flush(): Promise<ChangeSet | undefined>;
  staging: boolean;
  error?: Error;
}

const Ctx = createContext<EditorSessionValue | undefined>(undefined);

/** Access the editor session. */
export function useEditorSession(): EditorSessionValue {
  const v = useContext(Ctx);
  if (!v)
    throw new Error(
      'useEditorSession must be used inside EditorSessionProvider',
    );
  return v;
}

const STAGE_DELAY_MS = 1500;

function staged(
  cs: ChangeSet | undefined,
  path: string,
): { content: string; baseSha: string } | undefined {
  const f = cs?.files.find(x => x.path === path);
  if (!cs || !f || f.action === 'delete') return undefined;
  if (f.action === 'upsert' && f.encoding === 'base64') return undefined;
  if (f.content === undefined) return undefined;
  return { content: f.content, baseSha: f.baseSha ?? cs.baseSha };
}

export function EditorSessionProvider(props: {
  entityRef: string;
  project: DocsProject;
  initialPath: string;
  reloadProject(): Promise<void>;
  children: ReactNode;
}) {
  const api = useApi(techdocsCmsApiRef);
  const { entityRef, project } = props;
  const [changeSet, setChangeSet] = useState<ChangeSet | undefined>();
  const [drafts, setDrafts] = useState<Record<string, PageDraft>>({});
  const [structural, setStructural] = useState<StagedFileChange[]>([]);
  const [nav, setNavState] = useState<NavNode[]>(project.nav.items);
  const [version, setVersion] = useState(0);
  const [currentPath, setCurrentPath] = useState(props.initialPath);
  const [staging, setStaging] = useState(false);
  const [error, setError] = useState<Error | undefined>();
  const pending = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const csRef = useRef<ChangeSet | undefined>();
  csRef.current = changeSet;
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const structuralRef = useRef(structural);
  structuralRef.current = structural;

  // Resume the user's active change set for this site.
  useEffect(() => {
    const active = project.changeSets.find(
      cs => cs.status === 'active' || cs.status === 'forking',
    );
    if (active && !csRef.current) {
      api.getChangeSet(active.id).then(setChangeSet, setError);
    }
  }, [api, project.changeSets]);

  const ensureChangeSet = useCallback(
    async (options: { separate?: boolean } = {}) => {
      if (csRef.current && !options.separate) return csRef.current;
      const cs = await api.createChangeSet(entityRef, options);
      setChangeSet(cs);
      csRef.current = cs;
      return cs;
    },
    [api, entityRef],
  );

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const paths = [...pending.current];
    if (!paths.length) return csRef.current;
    pending.current.clear();
    setStaging(true);
    try {
      const cs = await ensureChangeSet();
      const files: StagedFileChange[] = paths
        .map(p => draftsRef.current[p])
        .filter(Boolean)
        .map((d): StagedFileChange => {
          const base = d.baseSha ? { baseSha: d.baseSha } : {};
          // Edits to a moved page keep it a move, so the old file still goes.
          const move = structuralRef.current.find(
            c => c.action === 'move' && c.path === d.path,
          );
          if (move?.action === 'move') {
            return { ...move, content: d.content, ...base };
          }
          return {
            action: 'upsert',
            path: d.path,
            content: d.content,
            ...base,
          };
        });
      const updated = await api.stageFiles(cs.id, { files });
      setChangeSet(updated);
      csRef.current = updated;
      setError(undefined);
      return updated;
    } catch (e) {
      paths.forEach(p => pending.current.add(p));
      setError(e as Error);
      throw e;
    } finally {
      setStaging(false);
    }
  }, [api, ensureChangeSet]);

  const updateDraft = useCallback(
    (path: string, content: string) => {
      // Nothing changed (e.g. the editor re-rendered): don't stage anything.
      if (draftsRef.current[path]?.content === content) return;
      setDrafts(prev => {
        const d = prev[path];
        if (!d || d.content === content) return prev;
        return { ...prev, [path]: { ...d, content } };
      });
      pending.current.add(path);
      autosave.save(entityRef, path, content);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        flush().catch(() => {});
      }, STAGE_DELAY_MS);
    },
    [entityRef, flush],
  );

  const loadPage = useCallback(
    async (path: string): Promise<PageDraft> => {
      const existing = draftsRef.current[path];
      if (existing) return existing;
      const exists = project.files.some(f => f.path === path);
      const prior = staged(csRef.current, path);
      const baseSha = prior?.baseSha ?? project.headSha;
      let base = '';
      if (exists) {
        // A draft from an earlier session was written against an older
        // commit; diff and merge from that version, not today's.
        const older = prior && baseSha && baseSha !== project.headSha;
        base = older
          ? await api
              .getPage(entityRef, path, { ref: baseSha })
              .then(p => p.content)
              .catch(async () => (await api.getPage(entityRef, path)).content)
          : (await api.getPage(entityRef, path)).content;
      }
      const draft: PageDraft = {
        path,
        base,
        content: prior?.content ?? base,
        ...(baseSha ? { baseSha } : {}),
        ...(exists ? {} : { isNew: true }),
      };
      setDrafts(prev => (prev[path] ? prev : { ...prev, [path]: draft }));
      return draft;
    },
    [api, entityRef, project.files, project.headSha],
  );

  const rebaseDraft = useCallback(
    (
      path: string,
      next: { base: string; content: string; baseSha: string },
    ) => {
      setDrafts(prev => ({
        ...prev,
        [path]: { ...prev[path], path, ...next },
      }));
      setVersion(v => v + 1);
      draftsRef.current = {
        ...draftsRef.current,
        [path]: { ...draftsRef.current[path], path, ...next },
      };
      pending.current.add(path);
      flush().catch(() => {});
    },
    [flush],
  );

  const adoptChangeSet = useCallback((cs: ChangeSet) => {
    setChangeSet(cs);
    csRef.current = cs;
    let changed = false;
    const next = { ...draftsRef.current };
    for (const f of cs.files) {
      if (f.action === 'delete') continue;
      const d = next[f.path];
      const content = f.content;
      if (!d || content === undefined || pending.current.has(f.path)) continue;
      if (d.content !== content || d.baseSha !== f.baseSha) {
        if (d.content !== content) changed = true;
        next[f.path] = {
          ...d,
          content,
          ...(f.baseSha ? { baseSha: f.baseSha } : {}),
        };
      }
    }
    draftsRef.current = next;
    setDrafts(next);
    if (changed) setVersion(v => v + 1);
  }, []);

  const reset = useCallback(
    (cs?: ChangeSet) => {
      clearTimeout(timer.current);
      pending.current.clear();
      draftsRef.current = {};
      setDrafts({});
      setStructural([]);
      setNavState(project.nav.items);
      setChangeSet(cs);
      csRef.current = cs;
      setVersion(v => v + 1);
    },
    [project.nav.items],
  );

  const forgetDraft = useCallback(
    (path: string) => {
      pending.current.delete(path);
      setDrafts(prev => {
        const { [path]: _gone, ...rest } = prev;
        return rest;
      });
      autosave.clear(entityRef, path).catch(() => {});
    },
    [entityRef],
  );

  const addStructural = useCallback(
    (change: StagedFileChange) => {
      setStructural(prev => [
        ...prev.filter(c => c.path !== change.path),
        change,
      ]);
      (async () => {
        const cs = await ensureChangeSet();
        setChangeSet(await api.stageFiles(cs.id, { files: [change] }));
      })().catch(setError);
    },
    [api, ensureChangeSet],
  );

  const { profile } = project;
  let navFilePath: string | undefined;
  if (profile.navEditable && profile.navStrategy === 'mkdocs-nav')
    navFilePath = profile.mkdocsPath;
  else if (profile.navEditable && profile.navStrategy === 'literate-nav')
    navFilePath = profile.navFile;

  const setNav = useCallback(
    async (items: NavNode[]) => {
      setNavState(items);
      if (!navFilePath) return;
      const draft = await loadPage(navFilePath);
      const current = draftsRef.current[navFilePath]?.content ?? draft.content;
      const written = writeNavFile(profile, current, items);
      if (written) updateDraft(navFilePath, written.content);
    },
    [loadPage, navFilePath, profile, updateDraft],
  );

  const dirtyPaths = useMemo(() => {
    const paths = new Set(changeSet?.files.map(f => f.path) ?? []);
    Object.values(drafts).forEach(d => {
      if (d.content !== d.base) paths.add(d.path);
    });
    return [...paths];
  }, [changeSet, drafts]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const value: EditorSessionValue = {
    entityRef,
    project,
    reloadProject: props.reloadProject,
    changeSet,
    setChangeSet,
    ensureChangeSet,
    drafts,
    structural,
    currentPath,
    openPage: setCurrentPath,
    loadPage,
    updateDraft,
    rebaseDraft,
    addStructural,
    forgetDraft,
    adoptChangeSet,
    reset,
    version,
    nav,
    setNav,
    navFilePath,
    dirtyPaths,
    flush,
    staging,
    error,
  };
  return <Ctx.Provider value={value}>{props.children}</Ctx.Provider>;
}
