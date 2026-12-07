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
import type {
  ScmCreateMergeRequest,
  ScmCredentials,
  ScmMergeRequest,
  ScmProvider,
  ScmRepoRef,
  ScmWebhookEvent,
  ScmWriteBranchRequest,
} from '@backstage-community/plugin-techdocs-cms-node';
import { ScmAccessDeniedError } from '@backstage-community/plugin-techdocs-cms-node';
import { createHash } from 'crypto';

interface Commit {
  sha: string;
  files: Map<string, string>;
}

interface Repo {
  defaultBranch: string;
  branches: Map<string, string>;
  /** username -> access */
  access: Map<string, 'read' | 'write'>;
  owner?: string;
  forkOf?: string;
  ready: boolean;
}

const sha = (s: string) => createHash('sha1').update(s).digest('hex');

/**
 * An in-memory SCM with repos, commits, forks and merge requests. Tokens are
 * usernames: `{ kind: 'user', token: 'alice' }` acts as alice.
 */
export class FakeScmProvider implements ScmProvider {
  readonly type = 'gitlab';
  readonly host: string;
  readonly repos = new Map<string, Repo>();
  readonly commits = new Map<string, Commit>();
  readonly mrs: Array<ScmMergeRequest & { target: string }> = [];
  readonly calls: string[] = [];
  forksReadyImmediately = true;
  readonly webhookTopics = ['gitlab'];

  constructor(host = 'gitlab.example.com') {
    this.host = host;
  }

  private key(repo: ScmRepoRef) {
    return repo.repo;
  }

  private getRepo(repo: ScmRepoRef): Repo {
    const r = this.repos.get(this.key(repo));
    if (!r) throw new Error(`No repo ${repo.repo}`);
    return r;
  }

  private commit(files: Map<string, string>): string {
    const id = sha(JSON.stringify([...files.entries()]) + Math.random());
    this.commits.set(id, { sha: id, files: new Map(files) });
    return id;
  }

  /** Test helper: create a repo with files on its default branch. */
  addRepo(
    repo: string,
    files: Record<string, string>,
    access: Record<string, 'read' | 'write'> = {},
  ) {
    const head = this.commit(new Map(Object.entries(files)));
    this.repos.set(repo, {
      defaultBranch: 'main',
      branches: new Map([['main', head]]),
      access: new Map(Object.entries(access)),
      ready: true,
    });
    return head;
  }

  /** Test helper: push a commit to a branch, changing some files. */
  push(repo: string, branch: string, changes: Record<string, string | null>) {
    const r = this.repos.get(repo)!;
    const base = this.commits.get(r.branches.get(branch)!)!;
    const files = new Map(base.files);
    for (const [p, c] of Object.entries(changes)) {
      if (c === null) files.delete(p);
      else files.set(p, c);
    }
    const id = this.commit(files);
    r.branches.set(branch, id);
    return id;
  }

  filesAt(repo: string, branch: string): Record<string, string> {
    const r = this.repos.get(repo)!;
    return Object.fromEntries(this.commits.get(r.branches.get(branch)!)!.files);
  }

  supportsHost(host: string) {
    return host === this.host;
  }

  parseUrl(url: string) {
    const u = new URL(url);
    if (u.host !== this.host) return undefined;
    const [repoPath, rest = ''] = u.pathname.replace(/^\//, '').split('/-/');
    const parts = rest.split('/');
    const ref = parts[1];
    let path = parts.slice(2).join('/');
    if (/\.[a-z]+$/i.test(path)) path = path.split('/').slice(0, -1).join('/');
    return { repo: { host: this.host, repo: repoPath }, ref, path };
  }

  private user(creds: ScmCredentials) {
    return creds.kind === 'user' ? creds.token : 'service';
  }

  async getRepository(repo: ScmRepoRef, _creds: ScmCredentials) {
    const r = this.getRepo(repo);
    return {
      ...repo,
      id: repo.repo,
      defaultBranch: r.defaultBranch,
      webUrl: `https://${this.host}/${repo.repo}`,
    };
  }

  async getBranchHead(repo: ScmRepoRef, branch: string) {
    return this.getRepo(repo).branches.get(branch);
  }

  async listTree(repo: ScmRepoRef, ref: string, path: string) {
    const c =
      this.commits.get(ref) ??
      this.commits.get(this.getRepo(repo).branches.get(ref)!)!;
    return [...c.files.keys()]
      .filter(p => !path || p.startsWith(`${path}/`))
      .map(p => ({ path: p, type: 'blob' as const }));
  }

  async readFile(
    repo: ScmRepoRef,
    path: string,
    ref: string,
    creds: ScmCredentials,
  ) {
    this.calls.push(`readFile:${this.user(creds)}:${path}@${ref.slice(0, 7)}`);
    const c =
      this.commits.get(ref) ??
      this.commits.get(this.getRepo(repo).branches.get(ref) ?? '');
    const content = c?.files.get(path);
    return content === undefined
      ? undefined
      : { path, content, blobSha: sha(content) };
  }

  async compare(_repo: ScmRepoRef, from: string, to: string) {
    const a = this.commits.get(from)!.files;
    const b = this.commits.get(to)!.files;
    const paths = new Set([...a.keys(), ...b.keys()]);
    return [...paths].filter(p => a.get(p) !== b.get(p));
  }

  async getUserAccess(
    repo: ScmRepoRef,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ) {
    const level = this.getRepo(repo).access.get(creds.token) ?? 'read';
    return { username: creds.token, level };
  }

  async findFork(
    upstream: ScmRepoRef,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ) {
    const name = `${creds.token}/${upstream.repo.split('/').pop()}`;
    return this.repos.has(name) ? { host: this.host, repo: name } : undefined;
  }

  async createFork(
    upstream: ScmRepoRef,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ) {
    this.calls.push(`createFork:${creds.token}`);
    const up = this.getRepo(upstream);
    const name = `${creds.token}/${upstream.repo.split('/').pop()}`;
    this.repos.set(name, {
      defaultBranch: up.defaultBranch,
      branches: new Map([
        [up.defaultBranch, up.branches.get(up.defaultBranch)!],
      ]),
      access: new Map([[creds.token, 'write']]),
      owner: creds.token,
      forkOf: upstream.repo,
      ready: this.forksReadyImmediately,
    });
    return {
      fork: { host: this.host, repo: name },
      ready: this.forksReadyImmediately,
    };
  }

  async isForkReady(fork: ScmRepoRef) {
    return this.getRepo(fork).ready;
  }

  async writeBranch(
    req: ScmWriteBranchRequest,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ) {
    const target = this.getRepo(req.target);
    if (target.access.get(creds.token) !== 'write') {
      throw new ScmAccessDeniedError(
        `${creds.token} cannot push to ${req.target.repo}`,
      );
    }
    this.calls.push(`writeBranch:${req.target.repo}:${req.branch}`);
    const start = this.commits.get(req.startSha);
    if (!start) throw new Error('unknown start sha');
    const files = new Map(start.files);
    for (const a of req.actions) {
      if (a.action === 'delete') files.delete(a.path);
      else if (a.action === 'move') {
        const content = a.content ?? files.get(a.previousPath)!;
        files.delete(a.previousPath);
        files.set(a.path, content);
      } else files.set(a.path, a.content);
    }
    const id = this.commit(files);
    target.branches.set(req.branch, id);
    return id;
  }

  async deleteBranch(repo: ScmRepoRef, branch: string) {
    this.getRepo(repo).branches.delete(branch);
  }

  async createMergeRequest(
    req: ScmCreateMergeRequest,
    creds: Extract<ScmCredentials, { kind: 'user' }>,
  ) {
    const iid = this.mrs.filter(m => m.target === req.target.repo).length + 1;
    const mr = {
      target: req.target.repo,
      id: `${this.host}/${req.target.repo}!${iid}`,
      iid,
      title: req.title,
      description: req.description,
      state: 'open' as const,
      draft: req.draft,
      webUrl: `https://${this.host}/${req.target.repo}/-/merge_requests/${iid}`,
      author: { username: creds.token },
      sourceRepo: req.source,
      sourceBranch: req.sourceBranch,
      targetBranch: req.targetBranch,
      updatedAt: new Date().toISOString(),
    };
    this.mrs.push(mr);
    return mr;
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
  ) {
    const mr = this.mrs.find(m => m.target === target.repo && m.iid === iid)!;
    if (update.title !== undefined) mr.title = update.title;
    if (update.description !== undefined) mr.description = update.description;
    if (update.draft !== undefined) mr.draft = update.draft;
    if (update.state === 'close') mr.state = 'closed';
    mr.updatedAt = new Date().toISOString();
    return mr;
  }

  async getMergeRequest(
    target: ScmRepoRef,
    iid: number,
    creds: ScmCredentials,
  ) {
    if (creds.kind === 'user' && creds.token === 'outsider') {
      throw new ScmAccessDeniedError('no access');
    }
    return this.mrs.find(m => m.target === target.repo && m.iid === iid);
  }

  async listOpenMergeRequests(target: ScmRepoRef) {
    return this.mrs.filter(m => m.target === target.repo && m.state === 'open');
  }

  async getMergeRequestPaths(target: ScmRepoRef, iid: number) {
    const mr = this.mrs.find(m => m.target === target.repo && m.iid === iid)!;
    const src = this.getRepo(mr.sourceRepo ?? target);
    const head = src.branches.get(mr.sourceBranch);
    const base = this.getRepo(target).branches.get(mr.targetBranch)!;
    if (!head) return [];
    return this.compare(target, base, head);
  }

  parseWebhook(_topic: string, payload: unknown): ScmWebhookEvent | undefined {
    return payload as ScmWebhookEvent;
  }
}
