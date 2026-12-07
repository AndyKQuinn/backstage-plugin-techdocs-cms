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
import type { GitLabIntegrationConfig } from '@backstage/integration';
import {
  createScmFetch,
  ScmAccessDeniedError,
  ScmCreateMergeRequest,
  ScmCredentials,
  ScmFetch,
  ScmFile,
  ScmHttpError,
  ScmMergeRequest,
  ScmProvider,
  ScmRepoRef,
  ScmRepository,
  ScmTreeEntry,
  ScmUserAccess,
  ScmWebhookEvent,
  ScmWriteBranchRequest,
} from '@backstage-community/plugin-techdocs-cms-node';

/** GitLab access level of the Developer role: can push branches. */
const DEVELOPER = 30;
const DRAFT_PREFIX =
  /^(?:\[draft\]|\(draft\)|draft:|draft\s-\s|draft\s|wip:)\s*/i;
const MAX_PAGES = 50;

interface GlProject {
  id: number;
  path_with_namespace: string;
  default_branch?: string;
  web_url: string;
  import_status?: string;
  empty_repo?: boolean;
  namespace?: { kind?: string; path?: string };
  permissions?: {
    project_access?: { access_level: number } | null;
    group_access?: { access_level: number } | null;
  };
}

interface GlMergeRequest {
  id: number;
  iid: number;
  project_id: number;
  source_project_id: number;
  title: string;
  description: string | null;
  state: 'opened' | 'merged' | 'closed' | 'locked';
  draft?: boolean;
  work_in_progress?: boolean;
  web_url: string;
  author: { username: string; name?: string; avatar_url?: string | null };
  source_branch: string;
  target_branch: string;
  sha?: string;
  has_conflicts?: boolean;
  updated_at: string;
}

interface GitlabHookPayload {
  object_kind?: string;
  project?: { path_with_namespace?: string; web_url?: string };
  object_attributes?: { iid: number; action?: string };
  ref?: string;
  after?: string;
  total_commits_count?: number;
  commits?: Array<{
    added?: string[];
    modified?: string[];
    removed?: string[];
  }>;
}

const MR_ACTIONS: Record<
  string,
  Extract<ScmWebhookEvent, { type: 'merge-request' }>['action']
> = {
  open: 'open',
  reopen: 'reopen',
  update: 'update',
  merge: 'merge',
  close: 'close',
};

function hostOf(url: string | undefined): string | undefined {
  try {
    return url ? new URL(url).host : undefined;
  } catch {
    return undefined;
  }
}

function isImportDone(status: string | undefined): boolean {
  return status === undefined || status === 'finished' || status === 'none';
}

function setParam(url: string, key: string, value: string): string {
  const u = new URL(url);
  u.searchParams.set(key, value);
  return u.toString();
}

const enc = encodeURIComponent;

const isNotFound = (e: unknown) =>
  e instanceof ScmHttpError && e.status === 404;

/**
 * Talks to the GitLab REST API (v4) for one configured GitLab integration.
 *
 * @public
 */
export class GitlabScmProvider implements ScmProvider {
  readonly type = 'gitlab';
  readonly webhookTopics = ['gitlab'];
  private readonly http: ScmFetch;
  private readonly apiBaseUrl: string;
  private readonly webBaseUrl: string;
  private readonly projectPaths = new Map<number, string>();

  constructor(
    private readonly config: GitLabIntegrationConfig,
    options: { fetch?: ScmFetch } = {},
  ) {
    this.http = options.fetch ?? createScmFetch();
    this.apiBaseUrl = config.apiBaseUrl.replace(/\/+$/, '');
    this.webBaseUrl = (config.baseUrl ?? `https://${config.host}`).replace(
      /\/+$/,
      '',
    );
  }

  supportsHost(host: string): boolean {
    return host === this.config.host;
  }

  parseUrl(url: string) {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return undefined;
    }
    if (u.host !== this.config.host) return undefined;
    const basePath = new URL(this.webBaseUrl).pathname.replace(/\/+$/, '');
    let pathname = decodeURIComponent(u.pathname);
    if (basePath && pathname.startsWith(basePath))
      pathname = pathname.slice(basePath.length);
    const [repoPath, rest] = pathname.replace(/^\/+/, '').split('/-/');
    if (!repoPath) return undefined;
    const repo = { host: this.config.host, repo: repoPath.replace(/\/+$/, '') };
    if (!rest) return { repo, path: '' };
    // rest: (blob|tree)/<ref>/<path...>
    const [kind, ref, ...pathParts] = rest.split('/');
    let path = pathParts.join('/').replace(/\/+$/, '');
    const last = pathParts.filter(Boolean).pop() ?? '';
    if (kind === 'blob' && /\.[a-z0-9]+$/i.test(last)) {
      path = path.split('/').slice(0, -1).join('/');
    }
    return { repo, ...(ref ? { ref } : {}), path };
  }

  private headers(creds: ScmCredentials): Record<string, string> {
    const token = creds.kind === 'user' ? creds.token : this.config.token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  private async request<T>(
    method: string,
    path: string,
    creds: ScmCredentials,
    body?: unknown,
  ): Promise<T> {
    try {
      const res = await this.http(`${this.apiBaseUrl}${path}`, {
        method,
        headers: {
          ...this.headers(creds),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        cache: method === 'GET' && creds.kind === 'service',
      });
      return (res.text ? JSON.parse(res.text) : undefined) as T;
    } catch (e) {
      if (e instanceof ScmHttpError && (e.status === 401 || e.status === 403)) {
        throw new ScmAccessDeniedError(e.message);
      }
      throw e;
    }
  }

  private async get<T>(path: string, creds: ScmCredentials): Promise<T> {
    return this.request<T>('GET', path, creds);
  }

  private async getOptional<T>(
    path: string,
    creds: ScmCredentials,
  ): Promise<T | undefined> {
    try {
      return await this.get<T>(path, creds);
    } catch (e) {
      if (isNotFound(e)) return undefined;
      throw e;
    }
  }

  /** Follows `Link: rel="next"` headers (works for offset and keyset pagination). */
  private async getAll<T>(path: string, creds: ScmCredentials): Promise<T[]> {
    const out: T[] = [];
    let url: string | undefined = `${this.apiBaseUrl}${path}${
      path.includes('?') ? '&' : '?'
    }per_page=100`;
    for (let page = 0; url && page < MAX_PAGES; page++) {
      let res;
      try {
        res = await this.http(url, {
          headers: this.headers(creds),
          cache: creds.kind === 'service',
        });
      } catch (e) {
        if (
          e instanceof ScmHttpError &&
          (e.status === 401 || e.status === 403)
        ) {
          throw new ScmAccessDeniedError(e.message);
        }
        throw e;
      }
      out.push(...(JSON.parse(res.text) as T[]));
      const next = /<([^>]+)>;\s*rel="next"/.exec(
        res.headers.get('link') ?? '',
      )?.[1];
      if (next) url = next;
      else {
        const nextPage = res.headers.get('x-next-page');
        url = nextPage ? setParam(url, 'page', nextPage) : undefined;
      }
    }
    return out;
  }

  private project(repo: ScmRepoRef) {
    return `/projects/${enc(repo.repo)}`;
  }

  async getRepository(
    repo: ScmRepoRef,
    creds: ScmCredentials,
  ): Promise<ScmRepository> {
    const p = await this.get<GlProject>(this.project(repo), creds);
    this.projectPaths.set(p.id, p.path_with_namespace);
    return {
      host: repo.host,
      repo: p.path_with_namespace,
      id: String(p.id),
      defaultBranch: p.default_branch ?? 'main',
      webUrl: p.web_url,
    };
  }

  async getBranchHead(
    repo: ScmRepoRef,
    branch: string,
    creds: ScmCredentials,
  ): Promise<string | undefined> {
    const b = await this.getOptional<{ commit: { id: string } }>(
      `${this.project(repo)}/repository/branches/${enc(branch)}`,
      creds,
    );
    return b?.commit.id;
  }

  async listTree(
    repo: ScmRepoRef,
    ref: string,
    path: string,
    creds: ScmCredentials,
  ): Promise<ScmTreeEntry[]> {
    const q = new URLSearchParams({
      ref,
      recursive: 'true',
      pagination: 'keyset',
    });
    if (path) q.set('path', path);
    try {
      const entries = await this.getAll<{
        path: string;
        type: 'blob' | 'tree' | 'commit';
      }>(`${this.project(repo)}/repository/tree?${q}`, creds);
      return entries
        .filter(e => e.type === 'blob' || e.type === 'tree')
        .map(e => ({ path: e.path, type: e.type as 'blob' | 'tree' }));
    } catch (e) {
      if (isNotFound(e)) return [];
      throw e;
    }
  }

  async readFile(
    repo: ScmRepoRef,
    path: string,
    ref: string,
    creds: ScmCredentials,
  ): Promise<ScmFile | undefined> {
    const f = await this.getOptional<{
      content: string;
      encoding: string;
      blob_id: string;
    }>(
      `${this.project(repo)}/repository/files/${enc(path)}?ref=${enc(ref)}`,
      creds,
    );
    if (!f) return undefined;
    const content =
      f.encoding === 'base64'
        ? Buffer.from(f.content, 'base64').toString('utf8')
        : f.content;
    return { path, content, blobSha: f.blob_id };
  }

  async compare(
    repo: ScmRepoRef,
    from: string,
    to: string,
    creds: ScmCredentials,
  ): Promise<string[]> {
    const res = await this.get<{
      diffs: Array<{ old_path: string; new_path: string }>;
    }>(
      `${this.project(repo)}/repository/compare?from=${enc(from)}&to=${enc(
        to,
      )}`,
      creds,
    );
    return [...new Set(res.diffs.flatMap(d => [d.old_path, d.new_path]))];
  }

  async getUserAccess(
    repo: ScmRepoRef,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<ScmUserAccess> {
    const user = await this.get<{ username: string }>('/user', creds);
    const p = await this.getOptional<GlProject>(
      this.project(repo),
      creds,
    ).catch(e => {
      if (e instanceof ScmAccessDeniedError) return undefined;
      throw e;
    });
    if (!p) return { username: user.username, level: 'none' };
    const level = Math.max(
      p.permissions?.project_access?.access_level ?? 0,
      p.permissions?.group_access?.access_level ?? 0,
    );
    return {
      username: user.username,
      level: level >= DEVELOPER ? 'write' : 'read',
    };
  }

  async findFork(
    upstream: ScmRepoRef,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<ScmRepoRef | undefined> {
    const user = await this.get<{ username: string }>('/user', creds);
    const forks = await this.getAll<GlProject>(
      `${this.project(upstream)}/forks?owned=true`,
      creds,
    );
    const personal =
      forks.find(
        f => f.namespace?.kind === 'user' && f.namespace.path === user.username,
      ) ?? forks.find(f => f.namespace?.kind === 'user');
    return personal
      ? { host: upstream.host, repo: personal.path_with_namespace }
      : undefined;
  }

  async createFork(
    upstream: ScmRepoRef,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<{ fork: ScmRepoRef; ready: boolean }> {
    const p = await this.request<GlProject>(
      'POST',
      `${this.project(upstream)}/fork`,
      creds,
      {},
    );
    return {
      fork: { host: upstream.host, repo: p.path_with_namespace },
      ready: isImportDone(p.import_status),
    };
  }

  async isForkReady(
    fork: ScmRepoRef,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<boolean> {
    const p = await this.getOptional<GlProject>(this.project(fork), creds);
    if (!p) return false;
    if (p.import_status !== undefined) return isImportDone(p.import_status);
    const status = await this.getOptional<{ import_status?: string }>(
      `${this.project(fork)}/import`,
      creds,
    );
    return isImportDone(status?.import_status);
  }

  async writeBranch(
    request: ScmWriteBranchRequest,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<string> {
    const body: Record<string, unknown> = {
      branch: request.branch,
      commit_message: request.message,
      start_sha: request.startSha,
      force: true,
      actions: request.actions.map(a => {
        const action: Record<string, unknown> = {
          action: a.action,
          file_path: a.path,
        };
        if (a.action === 'move') action.previous_path = a.previousPath;
        if (a.action !== 'delete' && a.content !== undefined) {
          action.content = a.content;
          action.encoding = a.encoding ?? 'text';
        }
        return action;
      }),
    };
    if (
      request.startProject &&
      request.startProject.repo !== request.target.repo
    ) {
      body.start_project = request.startProject.repo;
    }
    const commit = await this.request<{ id: string }>(
      'POST',
      `${this.project(request.target)}/repository/commits`,
      creds,
      body,
    );
    return commit.id;
  }

  async deleteBranch(
    repo: ScmRepoRef,
    branch: string,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<void> {
    try {
      await this.request(
        'DELETE',
        `${this.project(repo)}/repository/branches/${enc(branch)}`,
        creds,
      );
    } catch (e) {
      if (!isNotFound(e)) throw e;
    }
  }

  private async toMergeRequest(
    target: ScmRepoRef,
    mr: GlMergeRequest,
    creds: ScmCredentials,
    resolveSource: boolean,
  ): Promise<ScmMergeRequest> {
    let sourceRepo: ScmRepoRef | undefined;
    if (mr.source_project_id === mr.project_id) {
      sourceRepo = target;
    } else if (resolveSource) {
      let path = this.projectPaths.get(mr.source_project_id);
      if (!path) {
        const p = await this.getOptional<GlProject>(
          `/projects/${mr.source_project_id}`,
          creds,
        );
        if (p) {
          path = p.path_with_namespace;
          this.projectPaths.set(p.id, path);
        }
      }
      if (path) sourceRepo = { host: target.host, repo: path };
    }
    let state: ScmMergeRequest['state'] = 'closed';
    if (mr.state === 'opened') state = 'open';
    else if (mr.state === 'merged') state = 'merged';
    return {
      id: `${target.host}/${target.repo}!${mr.iid}`,
      iid: mr.iid,
      title: mr.title.replace(DRAFT_PREFIX, ''),
      description: mr.description ?? '',
      state,
      draft: mr.draft ?? mr.work_in_progress ?? DRAFT_PREFIX.test(mr.title),
      webUrl: mr.web_url,
      author: {
        username: mr.author.username,
        ...(mr.author.name ? { name: mr.author.name } : {}),
        ...(mr.author.avatar_url ? { avatarUrl: mr.author.avatar_url } : {}),
      },
      ...(sourceRepo ? { sourceRepo } : {}),
      sourceBranch: mr.source_branch,
      targetBranch: mr.target_branch,
      ...(mr.sha ? { headSha: mr.sha } : {}),
      ...(mr.has_conflicts !== undefined
        ? { hasConflicts: mr.has_conflicts }
        : {}),
      updatedAt: mr.updated_at,
    };
  }

  async createMergeRequest(
    request: ScmCreateMergeRequest,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<ScmMergeRequest> {
    const target = await this.getRepository(request.target, creds);
    const title = request.title.replace(DRAFT_PREFIX, '');
    const mr = await this.request<GlMergeRequest>(
      'POST',
      `${this.project(request.source)}/merge_requests`,
      creds,
      {
        source_branch: request.sourceBranch,
        target_branch: request.targetBranch,
        target_project_id: Number(target.id),
        title: request.draft ? `Draft: ${title}` : title,
        description: request.description,
        remove_source_branch: true,
      },
    );
    return this.toMergeRequest(request.target, mr, creds, true);
  }

  async updateMergeRequest(
    target: ScmRepoRef,
    iid: number,
    update: {
      title?: string;
      description?: string;
      draft?: boolean;
      state?: 'close';
    },
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<ScmMergeRequest> {
    const path = `${this.project(target)}/merge_requests/${iid}`;
    const body: Record<string, unknown> = {};
    if (update.title !== undefined || update.draft !== undefined) {
      const current = await this.get<GlMergeRequest>(path, creds);
      const draft =
        update.draft ?? current.draft ?? DRAFT_PREFIX.test(current.title);
      const title = (update.title ?? current.title).replace(DRAFT_PREFIX, '');
      body.title = draft ? `Draft: ${title}` : title;
    }
    if (update.description !== undefined) body.description = update.description;
    if (update.state === 'close') body.state_event = 'close';
    const mr = await this.request<GlMergeRequest>('PUT', path, creds, body);
    return this.toMergeRequest(target, mr, creds, true);
  }

  async getMergeRequest(
    target: ScmRepoRef,
    iid: number,
    creds: ScmCredentials,
  ): Promise<ScmMergeRequest | undefined> {
    const mr = await this.getOptional<GlMergeRequest>(
      `${this.project(target)}/merge_requests/${iid}`,
      creds,
    );
    return mr ? this.toMergeRequest(target, mr, creds, true) : undefined;
  }

  async listOpenMergeRequests(
    target: ScmRepoRef,
    creds: ScmCredentials,
  ): Promise<ScmMergeRequest[]> {
    const mrs = await this.getAll<GlMergeRequest>(
      `${this.project(target)}/merge_requests?state=opened&order_by=updated_at`,
      creds,
    );
    return Promise.all(
      mrs.map(mr => this.toMergeRequest(target, mr, creds, false)),
    );
  }

  async getMergeRequestPaths(
    target: ScmRepoRef,
    iid: number,
    creds: ScmCredentials,
  ): Promise<string[]> {
    const diffs = await this.getAll<{ old_path: string; new_path: string }>(
      `${this.project(target)}/merge_requests/${iid}/diffs`,
      creds,
    );
    return [...new Set(diffs.flatMap(d => [d.old_path, d.new_path]))];
  }

  parseWebhook(_topic: string, payload: unknown): ScmWebhookEvent | undefined {
    const p = payload as GitlabHookPayload | undefined;
    if (!p || typeof p !== 'object' || !p.project?.path_with_namespace)
      return undefined;
    const host = hostOf(p.project.web_url);
    if (host && host !== this.config.host) return undefined;
    const repo = {
      host: this.config.host,
      repo: p.project.path_with_namespace,
    };

    if (p.object_kind === 'merge_request' && p.object_attributes) {
      const action = MR_ACTIONS[p.object_attributes.action ?? ''] ?? 'update';
      return {
        type: 'merge-request',
        repo,
        iid: p.object_attributes.iid,
        action,
      };
    }
    if (
      p.object_kind === 'push' &&
      p.ref?.startsWith('refs/heads/') &&
      p.after
    ) {
      const commits = p.commits ?? [];
      // GitLab sends at most 20 commits; without all of them we can't know every path.
      const complete =
        (p.total_commits_count ?? commits.length) <= commits.length;
      const paths = complete
        ? [
            ...new Set(
              commits.flatMap(c => [
                ...(c.added ?? []),
                ...(c.modified ?? []),
                ...(c.removed ?? []),
              ]),
            ),
          ]
        : undefined;
      return {
        type: 'push',
        repo,
        branch: p.ref.slice('refs/heads/'.length),
        afterSha: p.after,
        ...(paths ? { paths } : {}),
      };
    }
    return undefined;
  }
}
