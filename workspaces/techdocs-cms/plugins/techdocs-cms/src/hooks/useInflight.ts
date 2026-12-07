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
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import type { InflightInfo } from '@backstage-community/plugin-techdocs-cms-common';
import { techdocsCmsApiRef } from '../api/TechDocsCmsClient';

export const INFLIGHT_POLL_MS = 60_000;

/** Open merge requests and active editors for some pages, kept fresh by polling. */
export function useInflight(entityRef: string | undefined, paths: string[]) {
  const api = useApi(techdocsCmsApiRef);
  const [info, setInfo] = useState<InflightInfo>();
  const [error, setError] = useState<Error>();
  const key = paths.join('\n');
  const keyRef = useRef(key);
  keyRef.current = key;

  const refresh = useCallback(async () => {
    if (!entityRef) return;
    try {
      const next = await api.getInflight(
        entityRef,
        keyRef.current ? keyRef.current.split('\n') : [],
      );
      setInfo(next);
      setError(undefined);
    } catch (e) {
      setError(e as Error);
    }
  }, [api, entityRef]);

  useEffect(() => {
    if (!entityRef) return undefined;
    refresh();
    let timer: ReturnType<typeof setTimeout>;
    const schedule = (ms: number) => {
      timer = setTimeout(async () => {
        await refresh();
        schedule(INFLIGHT_POLL_MS);
      }, ms);
    };
    schedule(INFLIGHT_POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [entityRef, key, refresh]);

  // While the backend is indexing, check back sooner.
  useEffect(() => {
    if (!info?.refreshing) return undefined;
    const t = setTimeout(refresh, 5000);
    return () => clearTimeout(t);
  }, [info, refresh]);

  return { info, error, refresh };
}
