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

/**
 * How a docs site defines its navigation.
 *
 * @public
 */
export type NavStrategy =
  | 'mkdocs-nav'
  | 'literate-nav'
  | 'awesome-pages'
  | 'implicit';

/**
 * Editor and navigation features enabled for a docs site, derived from its
 * `mkdocs.yml`.
 *
 * @public
 */
export interface FeatureProfile {
  /** Markdown extension names, including ones implied by `techdocs-core`. */
  markdownExtensions: string[];
  /** MkDocs plugin names in the order they are configured. */
  plugins: string[];
  navStrategy: NavStrategy;
  /** False for strategies the CMS can show but not edit (awesome-pages, monorepo). */
  navEditable: boolean;
  /** Repo-relative path of the nav file, when there is one. */
  navFile?: string;
  /** Repo-relative path of the docs directory. */
  docsDir: string;
  /** Repo-relative path of the `mkdocs.yml` file. */
  mkdocsPath: string;
  siteName?: string;
  /** True when no `mkdocs.yml` was found and defaults were used. */
  configMissing: boolean;
  /** Flags added by custom feature detectors. */
  custom: Record<string, unknown>;
}

/**
 * One node in a docs site's navigation tree.
 *
 * @public
 */
export type NavNode =
  | {
      kind: 'page';
      title?: string;
      /** Path relative to `docsDir`. */
      path: string;
    }
  | {
      kind: 'section';
      title: string;
      /** Optional index page of the section, relative to `docsDir`. */
      path?: string;
      children: NavNode[];
    }
  | {
      kind: 'link';
      title: string;
      url: string;
    };

/**
 * The navigation tree of a docs site.
 *
 * @public
 */
export interface NavTree {
  strategy: NavStrategy;
  editable: boolean;
  items: NavNode[];
}

/**
 * A file under the docs directory.
 *
 * @public
 */
export interface DocsFile {
  /** Repo-relative path. */
  path: string;
  type: 'markdown' | 'asset' | 'other';
}

/**
 * Why a docs site can't be edited, when it can't.
 *
 * @public
 */
export type ReadOnlyReason =
  | 'unsupported-source'
  | 'no-scm-provider'
  | 'no-permission';

/**
 * The docs repository a catalog entity points at.
 *
 * @public
 */
export interface DocsSource {
  /** SCM integration type, e.g. `gitlab`. */
  provider: string;
  host: string;
  /** Provider-specific project identifier, e.g. `group/project`. */
  repo: string;
  defaultBranch: string;
  /** Repo-relative directory that holds `mkdocs.yml`. Empty string for the root. */
  rootDir: string;
}

/**
 * Everything the editor needs to start: source, features, files and nav.
 *
 * @public
 */
export interface DocsProject {
  entityRef: string;
  /** Catalog owner of the entity, e.g. `group:default/payments`. */
  owner?: string;
  source?: DocsSource;
  readOnly: boolean;
  readOnlyReason?: ReadOnlyReason;
  /** Upstream default-branch head SHA the data was read at. */
  headSha?: string;
  profile: FeatureProfile;
  files: DocsFile[];
  nav: NavTree;
  /**
   * Spellcheck and lint config found next to `mkdocs.yml`
   * (`.techdocs-cms/dictionary.txt`, `cspell.json`, `.markdownlint.*`).
   */
  configFiles: Array<{ path: string; content: string }>;
  /** The current user's active change sets for this docs site. */
  changeSets: ChangeSetSummary[];
}

/**
 * Raw source of one page.
 *
 * @public
 */
export interface PageSource {
  path: string;
  content: string;
  /** Git blob SHA of the content at `ref`. */
  blobSha: string;
  ref: string;
}

/**
 * How a change set's branch is hosted.
 *
 * @public
 */
export type SubmissionStrategy = 'fork' | 'branch';

/**
 * Lifecycle state of a change set.
 *
 * @public
 */
export type ChangeSetStatus =
  | 'active'
  | 'forking'
  | 'merged'
  | 'closed'
  | 'abandoned';

/**
 * A staged change to one file.
 *
 * @public
 */
export type StagedFileChange =
  | {
      action: 'upsert';
      path: string;
      /** UTF-8 text, or base64 when `encoding` is `base64`. */
      content: string;
      encoding?: 'text' | 'base64';
      /**
       * Upstream commit this content was written against. Saving merges
       * upstream changes made since then. Defaults to the change set's base.
       */
      baseSha?: string;
    }
  | { action: 'delete'; path: string }
  | {
      action: 'move';
      path: string;
      previousPath: string;
      content?: string;
      baseSha?: string;
    };

/**
 * A user's rolling set of edits to one docs site, mapped to one branch and at
 * most one merge request.
 *
 * @public
 */
export interface ChangeSet {
  id: string;
  userRef: string;
  /** SCM host of the upstream repository. */
  host: string;
  /** Upstream repository the change targets. */
  repo: string;
  mkdocsPath: string;
  entityRef: string;
  strategy: SubmissionStrategy;
  /** Project the branch lives in (the fork or upstream). */
  targetRepo?: string;
  branch: string;
  /** Upstream commit the branch was last rebuilt on. */
  baseSha: string;
  status: ChangeSetStatus;
  /** Increments on every successful save. */
  revision: number;
  draft: boolean;
  outOfDate: boolean;
  /** Files were staged since the last save, so the MR doesn't have them yet. */
  unsaved: boolean;
  mergeRequest?: { iid: number; url: string };
  title?: string;
  files: StagedFileChange[];
  createdAt: string;
  updatedAt: string;
}

/**
 * The parts of a change set shown in lists.
 *
 * @public
 */
export type ChangeSetSummary = Omit<ChangeSet, 'files'> & {
  paths: string[];
};

/**
 * Metadata of an open merge request that touches docs. Content is never
 * included: fetch it with the viewer's own token.
 *
 * @public
 */
export interface InflightMrSummary {
  id: string;
  iid: number;
  title: string;
  author: { username: string; name?: string; avatarUrl?: string };
  url: string;
  draft: boolean;
  updatedAt: string;
  /** Repo-relative paths changed by the MR that are relevant to docs. */
  paths: string[];
  /** True when created by the CMS. */
  fromCms: boolean;
}

/**
 * A user currently editing a page.
 *
 * @public
 */
export interface Presence {
  userRef: string;
  displayName?: string;
  path: string;
  lastSeen: string;
}

/**
 * Pending work on a set of paths.
 *
 * @public
 */
export interface InflightInfo {
  /** Keyed by repo-relative path. */
  byPath: Record<string, InflightMrSummary[]>;
  /** MRs that touch the nav file or `mkdocs.yml`. */
  nav: InflightMrSummary[];
  presence: Presence[];
  /** True while the backend refreshes stale data. */
  refreshing: boolean;
}

/**
 * One conflicting region from a three-way merge.
 *
 * @public
 */
export interface ConflictHunk {
  /** Lines in the common base. */
  base: string[];
  /** Lines published upstream now. */
  theirs: string[];
  /** Lines in the user's version. */
  mine: string[];
}

/**
 * One file's three-way merge result.
 *
 * @public
 */
export type MergeChunk =
  | { kind: 'ok'; lines: string[] }
  | ({ kind: 'conflict' } & ConflictHunk);

/**
 * Conflicts returned by a save that could not merge cleanly.
 *
 * @public
 */
export interface FileConflict {
  path: string;
  /** Upstream SHA the conflict was computed against. */
  theirsSha: string;
  chunks: MergeChunk[];
}
