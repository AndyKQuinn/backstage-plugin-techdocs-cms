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

export interface Config {
  /** Settings for the TechDocs CMS plugin. */
  techdocsCms?: {
    submission?: {
      /**
       * Where change set branches live.
       * - auto (default): a branch in upstream for users with write access, otherwise a fork.
       * - fork: always the user's fork.
       * - branch: always a branch in upstream.
       * @visibility frontend
       */
      strategy?: 'auto' | 'fork' | 'branch';
      /** Prefix for branch names. Default `techdocs-cms`. */
      branchPrefix?: string;
    };
    inflight?: {
      /** How often to reconcile the MR index with the SCM. Default 30 minutes. */
      reconcileInterval?: { minutes?: number; hours?: number };
      /** Only repos with CMS activity within this many days are reconciled. Default 14. */
      activeRepoDays?: number;
      /** Refresh a repo's index on page open when older than this. Default 5 minutes. */
      ttl?: { minutes?: number; seconds?: number };
      /**
       * Hide Draft MRs idle for longer than this many days. Default 30.
       * @visibility frontend
       */
      hideDraftsAfterDays?: number;
    };
    presence?: {
      /** Seconds without a heartbeat before an editor is dropped. Default 90. */
      ttlSeconds?: number;
    };
    spellcheck?: {
      /**
       * Turn spellcheck off. Default true.
       * @visibility frontend
       */
      enabled?: boolean;
      /**
       * Org-wide words that are never flagged.
       * @visibility frontend
       */
      words?: string[];
      /**
       * Dictionary language. Only `en` ships today. Default `en`.
       * @visibility frontend
       */
      language?: string;
    };
    lint?: {
      /**
       * Turn markdownlint off. Default true.
       * @visibility frontend
       */
      enabled?: boolean;
    };
    assets?: {
      /**
       * Largest image upload in bytes. Default 5 MiB.
       * @visibility frontend
       */
      maxBytes?: number;
      /**
       * Folder for images, relative to the page. Default `images`, or the
       * docs `assets` folder when one exists.
       */
      directory?: string;
    };
  };
}
