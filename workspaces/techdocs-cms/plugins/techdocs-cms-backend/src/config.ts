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
import { Config, readDurationFromConfig } from '@backstage/config';
import { durationToMilliseconds, HumanDuration } from '@backstage/types';

/** Settings of the CMS backend, with defaults applied. */
export interface CmsSettings {
  strategy: 'auto' | 'fork' | 'branch';
  branchPrefix: string;
  reconcileInterval: HumanDuration;
  activeRepoDays: number;
  inflightTtlMs: number;
  hideDraftsAfterDays: number;
  presenceTtlSeconds: number;
  maxAssetBytes: number;
  assetDirectory?: string;
}

export function readCmsSettings(config: Config): CmsSettings {
  const c = config.getOptionalConfig('techdocsCms');
  const strategy = c?.getOptionalString('submission.strategy') ?? 'auto';
  if (!['auto', 'fork', 'branch'].includes(strategy)) {
    throw new Error(
      `techdocsCms.submission.strategy must be auto, fork or branch, got "${strategy}"`,
    );
  }
  const ttl = c?.has('inflight.ttl')
    ? durationToMilliseconds(readDurationFromConfig(c, { key: 'inflight.ttl' }))
    : 5 * 60_000;
  return {
    strategy: strategy as CmsSettings['strategy'],
    branchPrefix:
      c?.getOptionalString('submission.branchPrefix') ?? 'techdocs-cms',
    reconcileInterval: c?.has('inflight.reconcileInterval')
      ? readDurationFromConfig(c, { key: 'inflight.reconcileInterval' })
      : { minutes: 30 },
    activeRepoDays: c?.getOptionalNumber('inflight.activeRepoDays') ?? 14,
    inflightTtlMs: ttl,
    hideDraftsAfterDays:
      c?.getOptionalNumber('inflight.hideDraftsAfterDays') ?? 30,
    presenceTtlSeconds: c?.getOptionalNumber('presence.ttlSeconds') ?? 90,
    maxAssetBytes: c?.getOptionalNumber('assets.maxBytes') ?? 5 * 1024 * 1024,
    ...(c?.getOptionalString('assets.directory')
      ? { assetDirectory: c.getString('assets.directory') }
      : {}),
  };
}
