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
import { useCallback, useMemo, useRef, useState } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import { techdocsCmsApiRef } from '../api/TechDocsCmsClient';
import { useEditorSession } from '../session/EditorSession';

const MAX_PAGES = 300;
const CONCURRENCY = 4;

/**
 * Contents of every Markdown page of the site (drafts win over published),
 * loaded on demand for link checks, link rewrites and the link picker.
 */
export function usePageIndex() {
  const api = useApi(techdocsCmsApiRef);
  const session = useEditorSession();
  const [published, setPublished] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const started = useRef<Promise<Record<string, string>>>();

  const load = useCallback(() => {
    if (started.current) return started.current;
    setLoading(true);
    const paths = session.project.files
      .filter(f => f.type === 'markdown')
      .map(f => f.path)
      .slice(0, MAX_PAGES);
    const out: Record<string, string> = {};
    let next = 0;
    const worker = async () => {
      while (next < paths.length) {
        const p = paths[next++];
        try {
          out[p] = (await api.getPage(session.entityRef, p)).content;
        } catch {
          // Skip pages that can't be read.
        }
      }
    };
    started.current = Promise.all(
      Array.from({ length: CONCURRENCY }, worker),
    ).then(() => {
      setPublished(out);
      setLoading(false);
      return out;
    });
    return started.current;
  }, [api, session.entityRef, session.project.files]);

  const pages = useMemo(() => {
    const merged = { ...published };
    for (const d of Object.values(session.drafts)) merged[d.path] = d.content;
    for (const s of session.structural)
      if (s.action === 'delete') delete merged[s.path];
    return merged;
  }, [published, session.drafts, session.structural]);

  /** Loads everything, then returns the merged pages. */
  const ensure = useCallback(async () => {
    const base = await load();
    const merged = { ...base };
    for (const d of Object.values(session.drafts)) merged[d.path] = d.content;
    return merged;
  }, [load, session.drafts]);

  return { pages, loading, load, ensure };
}
