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
import type { GithubIntegrationConfig } from '@backstage/integration';
import {
  createScmFetch,
  ScmAccessDeniedError,
  ScmCommitAction,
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

const MAX_PAGES = 50;
/** GitHub push webhooks list at most 20 commits. */
const MAX_PUSH_COMMITS = 20;

interface GhRepo {
  id: number;
  full_name: string;
  default_branch?: string;
  html_url: string;
  fork?: boolean;
  parent?: { full_name: string };
  source?: { full_name: string };
  permissions?: { admin?: boolean; maintain?: boolean; push?: boolean };
}

interface GhPull {
  id: number;
  node_id: string;
  number: number;
  title: string;
  body: string | null;
  state: 'open' | 'closed';
  merged_at?: string | null;
  draft?: boolean;
  html_url: string;
  user: { login: string; avatar_url?: string } | null;
  head: { ref: string; sha: string; repo: { full_name: string } | null };
  base: { ref: string };
  mergeable?: boolean | null;
  updated_at: string;
}

interface GhHookPayload {
  action?: string;
  repository?: { full_name?: string; html_url?: string };
  pull_request?: { number: number; merged?: boolean };
  ref?: string;
  after?: string;
  deleted?: boolean;
  commits?: Array<{
    added?: string[];
    modified?: string[];
    removed?: string[];
  }>;
}

const PR_ACTIONS: Record<
  string,
  Extract<ScmWebhookEvent, { type: 'merge-request' }>['action']
> = {
  opened: 'open',
  reopened: 'reopen',
  synchronize: 'update',
  edited: 'update',
  ready_for_review: 'update',
  converted_to_draft: 'update',
};

const isStatus = (e: unknown, ...codes: number[]) =>
  e instanceof ScmHttpError && codes.includes(e.status);

function hostOf(url: string | undefined): string | undefined {
  try {
    return url ? new URL(url).host : undefined;
  } catch {
    return undefined;
  }
}

/** `owner/name` with each part encoded for a URL path. */
const repoPath = (repo: ScmRepoRef) =>
  `/repos/${repo.repo.split('/').map(encodeURIComponent).join('/')}`;

/** A ref or path with slashes kept but every part encoded. */
const encPath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

/**
 * Talks to the GitHub REST API (plus one GraphQL call for draft state) for
 * one configured GitHub integration.
 *
 * Merge requests are GitHub pull requests. Their ids follow the CMS
 * convention `<host>/<owner>/<repo>!<number>`.
 *
 * @public
 */
export class GithubScmProvider implements ScmProvider {
  readonly type = 'github';
  readonly webhookTopics = ['github'];
  private readonly http: ScmFetch;
  private readonly apiBaseUrl: string;
  private readonly graphqlUrl: string;
  private readonly getServiceToken: (
    repo: ScmRepoRef,
  ) => Promise<string | undefined>;

  constructor(
    private readonly config: GithubIntegrationConfig,
    options: {
      fetch?: ScmFetch;
      /** Token for background reads; defaults to `config.token`. Use it for GitHub Apps. */
      getServiceToken?: (repo: ScmRepoRef) => Promise<string | undefined>;
    } = {},
  ) {
    this.http = options.fetch ?? createScmFetch();
    this.apiBaseUrl = (
      config.apiBaseUrl ??
      (config.host === 'github.com'
        ? 'https://api.github.com'
        : `https://${config.host}/api/v3`)
    ).replace(/\/+$/, '');
    this.graphqlUrl = `${this.apiBaseUrl.replace(/\/v3$/, '')}/graphql`;
    this.getServiceToken =
      options.getServiceToken ?? (async () => config.token);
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
    const [owner, name, kind, ref, ...rest] = decodeURIComponent(u.pathname)
      .replace(/^\/+/, '')
      .split('/');
    if (!owner || !name) return undefined;
    const repo = {
      host: this.config.host,
      repo: `${owner}/${name.replace(/\.git$/, '')}`,
    };
    if ((kind !== 'tree' && kind !== 'blob') || !ref) return { repo, path: '' };
    let path = rest.join('/').replace(/\/+$/, '');
    if (kind === 'blob' && /\.[a-z0-9]+$/i.test(rest[rest.length - 1] ?? '')) {
      path = rest.slice(0, -1).join('/');
    }
    return { repo, ref, path };
  }

  private async headers(
    creds: ScmCredentials,
    repo?: ScmRepoRef,
  ): Promise<Record<string, string>> {
    const token =
      creds.kind === 'user'
        ? creds.token
        : await this.getServiceToken(
            repo ?? { host: this.config.host, repo: '' },
          );
    return {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }

  private async request<T>(
    method: string,
    path: string,
    creds: ScmCredentials,
    options: { body?: unknown; repo?: ScmRepoRef; absolute?: boolean } = {},
  ): Promise<T> {
    const { body } = options;
    try {
      const res = await this.http(
        options.absolute ? path : `${this.apiBaseUrl}${path}`,
        {
          method,
          headers: {
            ...(await this.headers(creds, options.repo)),
            ...(body !== undefined
              ? { 'Content-Type': 'application/json' }
              : {}),
          },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
          cache: method === 'GET' && creds.kind === 'service',
        },
      );
      return (res.text ? JSON.parse(res.text) : undefined) as T;
    } catch (e) {
      if (isStatus(e, 401, 403))
        throw new ScmAccessDeniedError((e as Error).message);
      throw e;
    }
  }

  private get<T>(path: string, creds: ScmCredentials, repo?: ScmRepoRef) {
    return this.request<T>('GET', path, creds, { repo });
  }

  private async getOptional<T>(
    path: string,
    creds: ScmCredentials,
    repo?: ScmRepoRef,
  ): Promise<T | undefined> {
    try {
      return await this.get<T>(path, creds, repo);
    } catch (e) {
      if (isStatus(e, 404)) return undefined;
      throw e;
    }
  }

  /** Follows `Link: rel="next"` headers. */
  private async getAll<T>(
    path: string,
    creds: ScmCredentials,
    repo: ScmRepoRef,
  ): Promise<T[]> {
    const out: T[] = [];
    let url: string | undefined = `${this.apiBaseUrl}${path}${
      path.includes('?') ? '&' : '?'
    }per_page=100`;
    for (let page = 0; url && page < MAX_PAGES; page++) {
      let res;
      try {
        res = await this.http(url, {
          headers: await this.headers(creds, repo),
          cache: creds.kind === 'service',
        });
      } catch (e) {
        if (isStatus(e, 401, 403))
          throw new ScmAccessDeniedError((e as Error).message);
        throw e;
      }
      out.push(...(JSON.parse(res.text) as T[]));
      url = /<([^>]+)>;\s*rel="next"/.exec(res.headers.get('link') ?? '')?.[1];
    }
    return out;
  }

  async getRepository(
    repo: ScmRepoRef,
    creds: ScmCredentials,
  ): Promise<ScmRepository> {
    const r = await this.get<GhRepo>(repoPath(repo), creds, repo);
    return {
      host: repo.host,
      repo: r.full_name,
      id: String(r.id),
      defaultBranch: r.default_branch ?? 'main',
      webUrl: r.html_url,
    };
  }

  async getBranchHead(
    repo: ScmRepoRef,
    branch: string,
    creds: ScmCredentials,
  ): Promise<string | undefined> {
    const ref = await this.getOptional<{ object: { sha: string } }>(
      `${repoPath(repo)}/git/ref/heads/${encPath(branch)}`,
      creds,
      repo,
    );
    return ref?.object.sha;
  }

  async listTree(
    repo: ScmRepoRef,
    ref: string,
    path: string,
    creds: ScmCredentials,
  ): Promise<ScmTreeEntry[]> {
    const res = await this.getOptional<{
      tree: Array<{ path: string; type: string }>;
      truncated?: boolean;
    }>(
      `${repoPath(repo)}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
      creds,
      repo,
    );
    if (!res) return [];
    const prefix = path ? `${path.replace(/\/+$/, '')}/` : '';
    return res.tree
      .filter(
        e =>
          (e.type === 'blob' || e.type === 'tree') && e.path.startsWith(prefix),
      )
      .map(e => ({ path: e.path, type: e.type as 'blob' | 'tree' }));
  }

  async readFile(
    repo: ScmRepoRef,
    path: string,
    ref: string,
    creds: ScmCredentials,
  ): Promise<ScmFile | undefined> {
    const f = await this.getOptional<
      | { type: string; content?: string; encoding?: string; sha: string }
      | unknown[]
    >(
      `${repoPath(repo)}/contents/${encPath(path)}?ref=${encodeURIComponent(
        ref,
      )}`,
      creds,
      repo,
    );
    if (!f || Array.isArray(f) || f.type !== 'file') return undefined;
    let content = f.content ?? '';
    let encoding = f.encoding;
    // Files over 1 MB come back without content: read the blob instead.
    if (encoding === 'none' || (!content && encoding !== 'base64')) {
      const blob = await this.get<{ content: string; encoding: string }>(
        `${repoPath(repo)}/git/blobs/${f.sha}`,
        creds,
        repo,
      );
      content = blob.content;
      encoding = blob.encoding;
    }
    return {
      path,
      content:
        encoding === 'base64'
          ? Buffer.from(content, 'base64').toString('utf8')
          : content,
      blobSha: f.sha,
    };
  }

  async compare(
    repo: ScmRepoRef,
    from: string,
    to: string,
    creds: ScmCredentials,
  ): Promise<string[]> {
    const res = await this.get<{
      files?: Array<{ filename: string; previous_filename?: string }>;
    }>(
      `${repoPath(repo)}/compare/${encodeURIComponent(
        from,
      )}...${encodeURIComponent(to)}`,
      creds,
      repo,
    );
    return [
      ...new Set(
        (res.files ?? []).flatMap(f =>
          f.previous_filename
            ? [f.previous_filename, f.filename]
            : [f.filename],
        ),
      ),
    ];
  }

  async getUserAccess(
    repo: ScmRepoRef,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<ScmUserAccess> {
    const user = await this.get<{ login: string }>('/user', creds);
    const r = await this.getOptional<GhRepo>(repoPath(repo), creds).catch(e => {
      if (e instanceof ScmAccessDeniedError) return undefined;
      throw e;
    });
    if (!r) return { username: user.login, level: 'none' };
    const p = r.permissions ?? {};
    return {
      username: user.login,
      level: p.push || p.maintain || p.admin ? 'write' : 'read',
    };
  }

  private isForkOf(r: GhRepo | undefined, upstream: ScmRepoRef) {
    const want = upstream.repo.toLowerCase();
    return Boolean(
      r?.fork &&
        (r.parent?.full_name.toLowerCase() === want ||
          r.source?.full_name.toLowerCase() === want),
    );
  }

  async findFork(
    upstream: ScmRepoRef,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<ScmRepoRef | undefined> {
    const user = await this.get<{ login: string }>('/user', creds);
    const name = upstream.repo.split('/').pop()!;
    // Forks keep the upstream name unless renamed, so check there first.
    const guess = await this.getOptional<GhRepo>(
      repoPath({ host: upstream.host, repo: `${user.login}/${name}` }),
      creds,
    );
    if (this.isForkOf(guess, upstream)) {
      return { host: upstream.host, repo: guess!.full_name };
    }
    return undefined;
  }

  async createFork(
    upstream: ScmRepoRef,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<{ fork: ScmRepoRef; ready: boolean }> {
    const r = await this.request<GhRepo>(
      'POST',
      `${repoPath(upstream)}/forks`,
      creds,
      {
        body: { default_branch_only: true },
      },
    );
    const fork = { host: upstream.host, repo: r.full_name };
    // GitHub creates forks in the background.
    return { fork, ready: await this.isForkReady(fork, creds) };
  }

  async isForkReady(
    fork: ScmRepoRef,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<boolean> {
    const r = await this.getOptional<GhRepo>(repoPath(fork), creds);
    if (!r) return false;
    const head = await this.getBranchHead(
      fork,
      r.default_branch ?? 'main',
      creds,
    ).catch(() => undefined);
    return Boolean(head);
  }

  /** A tree entry for one commit action (a move becomes delete + create). */
  private async treeEntries(
    request: ScmWriteBranchRequest,
    a: ScmCommitAction,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<Array<Record<string, unknown>>> {
    const { target } = request;
    const blob = async (
      content: string,
      encoding: 'text' | 'base64' = 'text',
    ) => {
      if (encoding === 'text') return { content };
      const b = await this.request<{ sha: string }>(
        'POST',
        `${repoPath(target)}/git/blobs`,
        creds,
        { body: { content, encoding: 'base64' } },
      );
      return { sha: b.sha };
    };
    const file = (path: string, body: Record<string, unknown>) => ({
      path,
      mode: '100644',
      type: 'blob',
      ...body,
    });
    switch (a.action) {
      case 'delete':
        return [file(a.path, { sha: null })];
      case 'move': {
        let body: Record<string, unknown>;
        if (a.content !== undefined) {
          body = await blob(a.content, a.encoding);
        } else {
          const from = request.startProject ?? target;
          const old = await this.readFile(
            from,
            a.previousPath,
            request.startSha,
            creds,
          );
          if (!old)
            throw new Error(`Cannot move missing file ${a.previousPath}`);
          body = { sha: old.blobSha };
        }
        return [file(a.previousPath, { sha: null }), file(a.path, body)];
      }
      default:
        return [file(a.path, await blob(a.content, a.encoding))];
    }
  }

  async writeBranch(
    request: ScmWriteBranchRequest,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<string> {
    const { target, branch, startSha } = request;
    const repo = repoPath(target);
    // Forks share objects with upstream, so the upstream commit is usable here.
    const base = await this.get<{ tree: { sha: string } }>(
      `${repo}/git/commits/${startSha}`,
      creds,
    );
    const entries = (
      await Promise.all(
        request.actions.map(a => this.treeEntries(request, a, creds)),
      )
    ).flat();
    const tree = await this.request<{ sha: string }>(
      'POST',
      `${repo}/git/trees`,
      creds,
      {
        body: { base_tree: base.tree.sha, tree: entries },
      },
    );
    const commit = await this.request<{ sha: string }>(
      'POST',
      `${repo}/git/commits`,
      creds,
      {
        body: { message: request.message, tree: tree.sha, parents: [startSha] },
      },
    );
    try {
      await this.request(
        'PATCH',
        `${repo}/git/refs/heads/${encPath(branch)}`,
        creds,
        {
          body: { sha: commit.sha, force: true },
        },
      );
    } catch (e) {
      // 422 "Reference does not exist": create the branch.
      if (!isStatus(e, 404, 422)) throw e;
      await this.request('POST', `${repo}/git/refs`, creds, {
        body: { ref: `refs/heads/${branch}`, sha: commit.sha },
      });
    }
    return commit.sha;
  }

  async deleteBranch(
    repo: ScmRepoRef,
    branch: string,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<void> {
    try {
      await this.request(
        'DELETE',
        `${repoPath(repo)}/git/refs/heads/${encPath(branch)}`,
        creds,
      );
    } catch (e) {
      if (!isStatus(e, 404, 422)) throw e;
    }
  }

  private toMergeRequest(target: ScmRepoRef, pr: GhPull): ScmMergeRequest {
    let state: ScmMergeRequest['state'] = 'closed';
    if (pr.state === 'open') state = 'open';
    else if (pr.merged_at) state = 'merged';
    const author = pr.user ?? { login: 'ghost' };
    return {
      id: `${target.host}/${target.repo}!${pr.number}`,
      iid: pr.number,
      title: pr.title,
      description: pr.body ?? '',
      state,
      draft: Boolean(pr.draft),
      webUrl: pr.html_url,
      author: {
        username: author.login,
        ...(author.avatar_url ? { avatarUrl: author.avatar_url } : {}),
      },
      ...(pr.head.repo
        ? { sourceRepo: { host: target.host, repo: pr.head.repo.full_name } }
        : {}),
      sourceBranch: pr.head.ref,
      targetBranch: pr.base.ref,
      headSha: pr.head.sha,
      ...(typeof pr.mergeable === 'boolean'
        ? { hasConflicts: !pr.mergeable }
        : {}),
      updatedAt: pr.updated_at,
    };
  }

  async createMergeRequest(
    request: ScmCreateMergeRequest,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<ScmMergeRequest> {
    const sameRepo =
      request.source.repo.toLowerCase() === request.target.repo.toLowerCase();
    const head = sameRepo
      ? request.sourceBranch
      : `${request.source.repo.split('/')[0]}:${request.sourceBranch}`;
    const body = {
      title: request.title,
      body: request.description,
      head,
      base: request.targetBranch,
      draft: request.draft,
      maintainer_can_modify: true,
    };
    const path = `${repoPath(request.target)}/pulls`;
    try {
      const pr = await this.request<GhPull>('POST', path, creds, { body });
      return this.toMergeRequest(request.target, pr);
    } catch (e) {
      // Some plans don't allow draft pull requests on private repos.
      if (
        !request.draft ||
        !isStatus(e, 422) ||
        !/draft/i.test((e as Error).message)
      ) {
        throw e;
      }
      const pr = await this.request<GhPull>('POST', path, creds, {
        body: { ...body, draft: false },
      });
      return this.toMergeRequest(request.target, pr);
    }
  }

  /** Draft state can only be changed through GraphQL. */
  private async setDraft(
    nodeId: string,
    draft: boolean,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ) {
    const mutation = draft
      ? 'mutation(: ID!) { convertPullRequestToDraft(input: {pullRequestId: }) { clientMutationId } }'
      : 'mutation(: ID!) { markPullRequestReadyForReview(input: {pullRequestId: }) { clientMutationId } }';
    const res = await this.request<{ errors?: Array<{ message: string }> }>(
      'POST',
      this.graphqlUrl,
      creds,
      { body: { query: mutation, variables: { id: nodeId } }, absolute: true },
    );
    if (res?.errors?.length) {
      throw new Error(
        `GitHub GraphQL error: ${res.errors.map(x => x.message).join('; ')}`,
      );
    }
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
    const path = `${repoPath(target)}/pulls/${iid}`;
    const body: Record<string, unknown> = {};
    if (update.title !== undefined) body.title = update.title;
    if (update.description !== undefined) body.body = update.description;
    if (update.state === 'close') body.state = 'closed';
    let pr = Object.keys(body).length
      ? await this.request<GhPull>('PATCH', path, creds, { body })
      : await this.get<GhPull>(path, creds);
    if (
      update.draft !== undefined &&
      Boolean(pr.draft) !== update.draft &&
      pr.state === 'open'
    ) {
      await this.setDraft(pr.node_id, update.draft, creds);
      pr = await this.get<GhPull>(path, creds);
    }
    return this.toMergeRequest(target, pr);
  }

  async getMergeRequest(
    target: ScmRepoRef,
    iid: number,
    creds: ScmCredentials,
  ): Promise<ScmMergeRequest | undefined> {
    const pr = await this.getOptional<GhPull>(
      `${repoPath(target)}/pulls/${iid}`,
      creds,
      target,
    );
    return pr ? this.toMergeRequest(target, pr) : undefined;
  }

  async listOpenMergeRequests(
    target: ScmRepoRef,
    creds: ScmCredentials,
  ): Promise<ScmMergeRequest[]> {
    const prs = await this.getAll<GhPull>(
      `${repoPath(target)}/pulls?state=open&sort=updated&direction=desc`,
      creds,
      target,
    );
    return prs.map(pr => this.toMergeRequest(target, pr));
  }

  async getMergeRequestPaths(
    target: ScmRepoRef,
    iid: number,
    creds: ScmCredentials,
  ): Promise<string[]> {
    const files = await this.getAll<{
      filename: string;
      previous_filename?: string;
    }>(`${repoPath(target)}/pulls/${iid}/files`, creds, target);
    return [
      ...new Set(
        files.flatMap(f =>
          f.previous_filename
            ? [f.previous_filename, f.filename]
            : [f.filename],
        ),
      ),
    ];
  }

  parseWebhook(_topic: string, payload: unknown): ScmWebhookEvent | undefined {
    const p = payload as GhHookPayload | undefined;
    if (!p || typeof p !== 'object' || !p.repository?.full_name)
      return undefined;
    const host = hostOf(p.repository.html_url);
    if (host && host !== this.config.host) return undefined;
    const repo = { host: this.config.host, repo: p.repository.full_name };

    if (p.pull_request && p.action) {
      let action = PR_ACTIONS[p.action];
      if (p.action === 'closed')
        action = p.pull_request.merged ? 'merge' : 'close';
      if (!action) return undefined;
      return {
        type: 'merge-request',
        repo,
        iid: p.pull_request.number,
        action,
      };
    }
    if (p.ref?.startsWith('refs/heads/') && p.after && !p.deleted) {
      const commits = p.commits ?? [];
      const paths =
        commits.length < MAX_PUSH_COMMITS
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
