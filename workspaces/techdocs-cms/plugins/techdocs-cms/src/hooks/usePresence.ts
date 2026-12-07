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
import { useEffect } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import { techdocsCmsApiRef } from '../api/TechDocsCmsClient';

/** How often to say "I'm still editing this page". The backend TTL is 90s. */
export const PRESENCE_INTERVAL_MS = 30_000;

/**
 * Tells others this user is editing a page: every 30s while the tab is
 * visible, right away when it becomes visible again, and "leaving" when the
 * page closes.
 */
export function usePresence(
  entityRef: string,
  path: string | undefined,
  enabled = true,
) {
  const api = useApi(techdocsCmsApiRef);
  useEffect(() => {
    if (!enabled || !path) return undefined;
    const beat = () => {
      if (document.visibilityState === 'visible') {
        api.heartbeat({ entityRef, path }).catch(() => {});
      }
    };
    const leave = () => {
      api.heartbeat({ entityRef, path, leaving: true }).catch(() => {});
    };
    beat();
    const timer = setInterval(beat, PRESENCE_INTERVAL_MS);
    document.addEventListener('visibilitychange', beat);
    window.addEventListener('pagehide', leave);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', beat);
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, [api, entityRef, path, enabled]);
}
