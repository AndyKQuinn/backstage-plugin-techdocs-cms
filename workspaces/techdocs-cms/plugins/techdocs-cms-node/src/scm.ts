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
 * A repository on an SCM host.
 *
 * @public
 */
export interface ScmRepoRef {
  host: string;
  /** Full path of the project, e.g. `group/subgroup/project`. */
  repo: string;
}

/**
 * Which credentials an SCM call runs with.
 *
 * - `user`: the signed-in user's own token, passed per request. Required for
 *   every write and for reading MR content.
 * - `service`: the integration token from `integrations.*` config, for
 *   background reads such as MR indexing.
 *
 * @public
 */
export type ScmCredentials =
  | { kind: 'user'; token: string }
  | { kind: 'service' };

/**
 * Repository metadata.
 *
 * @public
 */
export interface ScmRepository extends ScmRepoRef {
  /** Provider's numeric or string project id. */
  id: string;
  defaultBranch: string;
  webUrl: string;
}

/**
 * A file or directory in a tree listing.
 *
 * @public
 */
export interface ScmTreeEntry {
  path: string;
  type: 'blob' | 'tree';
}

/**
 * A file read from the repository.
 *
 * @public
 */
export interface ScmFile {
  path: string;
  /** UTF-8 content. */
  content: string;
  blobSha: string;
}

/**
 * The user's access to a repository, simplified across providers.
 *
 * @public
 */
export interface ScmUserAccess {
  username: string;
  /** `write`: can push branches (GitLab Developer or higher). */
  level: 'none' | 'read' | 'write';
}

/**
 * One file action in a commit.
 *
 * @public
 */
export type ScmCommitAction =
  | {
      action: 'create' | 'update';
      path: string;
      content: string;
      encoding?: 'text' | 'base64';
    }
  | { action: 'delete'; path: string }
  | {
      action: 'move';
      path: string;
      previousPath: string;
      content?: string;
      encoding?: 'text' | 'base64';
    };

/**
 * Writes exactly one commit on top of `startSha` and points `branch` at it,
 * replacing whatever the branch held before.
 *
 * @public
 */
export interface ScmWriteBranchRequest {
  /** Project the branch lives in (a fork or upstream). */
  target: ScmRepoRef;
  branch: string;
  /** Project `startSha` comes from, when it differs from `target` (forks). */
  startProject?: ScmRepoRef;
  startSha: string;
  message: string;
  actions: ScmCommitAction[];
}

/**
 * Merge request state, simplified across providers.
 *
 * @public
 */
export interface ScmMergeRequest {
  /** Stable id unique on the host. */
  id: string;
  iid: number;
  title: string;
  description: string;
  state: 'open' | 'merged' | 'closed';
  draft: boolean;
  webUrl: string;
  author: { username: string; name?: string; avatarUrl?: string };
  sourceRepo?: ScmRepoRef;
  sourceBranch: string;
  targetBranch: string;
  headSha?: string;
  hasConflicts?: boolean;
  updatedAt: string;
}

/**
 * Request to open a merge request.
 *
 * @public
 */
export interface ScmCreateMergeRequest {
  source: ScmRepoRef;
  sourceBranch: string;
  target: ScmRepoRef;
  targetBranch: string;
  title: string;
  description: string;
  draft: boolean;
}

/**
 * A webhook event reduced to what the CMS needs.
 *
 * @public
 */
export type ScmWebhookEvent =
  | {
      type: 'merge-request';
      repo: ScmRepoRef;
      iid: number;
      action: 'open' | 'update' | 'merge' | 'close' | 'reopen';
    }
  | {
      type: 'push';
      repo: ScmRepoRef;
      branch: string;
      afterSha: string;
      /** Paths changed by the pushed commits, when the payload includes them. */
      paths?: string[];
    };

/**
 * SCM operations the TechDocs CMS needs. One implementation per provider
 * type, registered through `techdocsCmsScmProviderExtensionPoint`.
 *
 * @public
 */
export interface ScmProvider {
  /** Integration type, e.g. `gitlab`. */
  readonly type: string;
  /** Whether this provider handles the given host. */
  supportsHost(host: string): boolean;
  /**
   * Splits a web URL (e.g. a catalog location or `techdocs-ref` URL) into
   * repository, ref and repo-relative path. Undefined if it isn't a repo URL.
   */
  parseUrl(
    url: string,
  ): { repo: ScmRepoRef; ref?: string; path: string } | undefined;

  getRepository(
    repo: ScmRepoRef,
    creds: ScmCredentials,
  ): Promise<ScmRepository>;
  getBranchHead(
    repo: ScmRepoRef,
    branch: string,
    creds: ScmCredentials,
  ): Promise<string | undefined>;
  listTree(
    repo: ScmRepoRef,
    ref: string,
    path: string,
    creds: ScmCredentials,
  ): Promise<ScmTreeEntry[]>;
  readFile(
    repo: ScmRepoRef,
    path: string,
    ref: string,
    creds: ScmCredentials,
  ): Promise<ScmFile | undefined>;
  /** Paths changed between two commits of the same repo. */
  compare(
    repo: ScmRepoRef,
    from: string,
    to: string,
    creds: ScmCredentials,
  ): Promise<string[]>;

  getUserAccess(
    repo: ScmRepoRef,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<ScmUserAccess>;
  /** The user's fork of `upstream`, if they have one. */
  findFork(
    upstream: ScmRepoRef,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<ScmRepoRef | undefined>;
  /** Starts a fork into the user's personal namespace. */
  createFork(
    upstream: ScmRepoRef,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<{ fork: ScmRepoRef; ready: boolean }>;
  isForkReady(
    fork: ScmRepoRef,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<boolean>;

  /** Writes one commit and force-points the branch at it. Returns the commit SHA. */
  writeBranch(
    request: ScmWriteBranchRequest,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<string>;
  deleteBranch(
    repo: ScmRepoRef,
    branch: string,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<void>;

  createMergeRequest(
    request: ScmCreateMergeRequest,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<ScmMergeRequest>;
  updateMergeRequest(
    target: ScmRepoRef,
    iid: number,
    update: {
      title?: string;
      description?: string;
      draft?: boolean;
      state?: 'close';
    },
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<ScmMergeRequest>;
  getMergeRequest(
    target: ScmRepoRef,
    iid: number,
    creds: ScmCredentials,
  ): Promise<ScmMergeRequest | undefined>;
  listOpenMergeRequests(
    target: ScmRepoRef,
    creds: ScmCredentials,
  ): Promise<ScmMergeRequest[]>;
  /** Repo-relative paths changed by a merge request. */
  getMergeRequestPaths(
    target: ScmRepoRef,
    iid: number,
    creds: ScmCredentials,
  ): Promise<string[]>;

  /**
   * Normalizes a webhook payload received through the Backstage events
   * system. Returns undefined for events the CMS doesn't care about.
   */
  parseWebhook?(topic: string, payload: unknown): ScmWebhookEvent | undefined;
  /** Events topics this provider wants to subscribe to, e.g. `gitlab`. */
  readonly webhookTopics?: string[];
}

/**
 * Thrown by providers when the SCM denies access.
 *
 * @public
 */
export class ScmAccessDeniedError extends Error {
  readonly name = 'ScmAccessDeniedError';
}
