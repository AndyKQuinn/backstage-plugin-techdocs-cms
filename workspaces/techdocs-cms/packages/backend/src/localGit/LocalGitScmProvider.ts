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
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, promises as fs } from 'node:fs';
import { basename, join } from 'node:path';
import { userInfo } from 'node:os';
import { LOCAL_SCM_HOST } from '@backstage-community/plugin-techdocs-cms-common';
import type {
  ScmCommitAction,
  ScmCreateMergeRequest,
  ScmFile,
  ScmMergeRequest,
  ScmProvider,
  ScmRepoRef,
  ScmRepository,
  ScmTreeEntry,
  ScmUserAccess,
  ScmWriteBranchRequest,
} from '@backstage-community/plugin-techdocs-cms-node';

const MAIN = 'main';

/** A review stored next to the sandbox repo, standing in for a pull request. */
interface StoredReview {
  iid: number;
  title: string;
  description: string;
  closed: boolean;
  draft: boolean;
  sourceBranch: string;
  updatedAt: string;
}

/**
 * Development-only SCM provider for docs in local folders.
 *
 * Each docs folder gets its own sandbox git repo under `dataDir`. Its `main`
 * branch is a snapshot of the folder on disk, refreshed whenever it's read.
 * Saving writes branches in the sandbox and records "reviews" in a JSON file
 * there, so the folder itself and any repo around it are never touched.
 *
 * A review counts as merged once the folder on disk holds the same content
 * as the review's branch for every file it changes.
 */
export class LocalGitScmProvider implements ScmProvider {
  readonly type = 'local';
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(
    private readonly options: {
      /** Where the sandbox repos live. */
      dataDir: string;
      /** Where a review's "View" link points, e.g. the My changes page. */
      reviewUrl: string;
    },
  ) {}

  supportsHost(host: string): boolean {
    return host === LOCAL_SCM_HOST;
  }

  parseUrl(url: string) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return undefined;
    }
    if (parsed.protocol !== 'file:' || parsed.host !== LOCAL_SCM_HOST) {
      return undefined;
    }
    const dir = decodeURIComponent(parsed.pathname).replace(/\/+$/, '');
    // The repo is the docs folder itself, so docs live at its root.
    return { repo: { host: LOCAL_SCM_HOST, repo: dir.slice(1) }, path: '' };
  }

  /** The docs folder on disk. */
  folderOf(repo: ScmRepoRef): string {
    return `/${repo.repo}`;
  }

  /** The sandbox repo for a docs folder. */
  gitDirOf(repo: ScmRepoRef): string {
    const folder = this.folderOf(repo);
    const hash = createHash('sha1').update(folder).digest('hex').slice(0, 8);
    return join(this.options.dataDir, `${basename(folder)}-${hash}.git`);
  }

  private async git(
    repo: ScmRepoRef,
    args: string[],
    opts: { input?: string | Buffer; env?: Record<string, string> } = {},
  ): Promise<string> {
    const gitDir = this.gitDirOf(repo);
    return new Promise((resolve, reject) => {
      const child = execFile(
        'git',
        [`--git-dir=${gitDir}`, ...args],
        {
          env: {
            ...process.env,
            GIT_AUTHOR_NAME: 'TechDocs CMS',
            GIT_AUTHOR_EMAIL: 'techdocs-cms@localhost',
            GIT_COMMITTER_NAME: 'TechDocs CMS',
            GIT_COMMITTER_EMAIL: 'techdocs-cms@localhost',
            ...opts.env,
          },
          maxBuffer: 64 * 1024 * 1024,
          encoding: 'buffer',
        },
        (error, stdout, stderr) => {
          if (error) {
            reject(
              new Error(`git ${args[0]} failed: ${stderr.toString().trim()}`),
            );
          } else {
            resolve(stdout.toString());
          }
        },
      );
      child.stdin?.end(opts.input ?? '');
    });
  }

  /** Runs one change at a time per sandbox. */
  private serialize<T>(repo: ScmRepoRef, fn: () => Promise<T>): Promise<T> {
    const key = this.gitDirOf(repo);
    const prev = this.locks.get(key) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    this.locks.set(
      key,
      next.catch(() => {}),
    );
    return next;
  }

  private async revParse(
    repo: ScmRepoRef,
    rev: string,
  ): Promise<string | undefined> {
    try {
      return (
        await this.git(repo, ['rev-parse', '--verify', '--quiet', rev])
      ).trim();
    } catch {
      return undefined;
    }
  }

  /** Creates the sandbox if needed and commits the folder's current state. */
  private syncMain(repo: ScmRepoRef): Promise<string> {
    return this.serialize(repo, async () => {
      const folder = this.folderOf(repo);
      if (!existsSync(folder)) {
        throw new Error(`Docs folder ${folder} does not exist`);
      }
      const gitDir = this.gitDirOf(repo);
      if (!existsSync(gitDir)) {
        await fs.mkdir(this.options.dataDir, { recursive: true });
        await this.git(repo, ['init', '--bare', '--initial-branch', MAIN]);
        // Don't snapshot MkDocs build output.
        await fs.writeFile(join(gitDir, 'info', 'exclude'), 'site/\n');
      }
      const env = {
        GIT_WORK_TREE: folder,
        GIT_INDEX_FILE: join(gitDir, 'disk-index'),
      };
      await this.git(repo, ['add', '--all', '.'], { env });
      const tree = (await this.git(repo, ['write-tree'], { env })).trim();
      const head = await this.revParse(repo, `refs/heads/${MAIN}`);
      if (head && (await this.revParse(repo, `${head}^{tree}`)) === tree) {
        return head;
      }
      const commit = (
        await this.git(repo, [
          'commit-tree',
          tree,
          ...(head ? ['-p', head] : []),
          '-m',
          'Sync from disk',
        ])
      ).trim();
      await this.git(repo, ['update-ref', `refs/heads/${MAIN}`, commit]);
      return commit;
    });
  }

  async getRepository(repo: ScmRepoRef): Promise<ScmRepository> {
    await this.syncMain(repo);
    return {
      ...repo,
      id: repo.repo,
      defaultBranch: MAIN,
      webUrl: this.options.reviewUrl,
    };
  }

  async getBranchHead(
    repo: ScmRepoRef,
    branch: string,
  ): Promise<string | undefined> {
    if (branch === MAIN) return this.syncMain(repo);
    if (!existsSync(this.gitDirOf(repo))) return undefined;
    return this.revParse(repo, `refs/heads/${branch}`);
  }

  async listTree(
    repo: ScmRepoRef,
    ref: string,
    path: string,
  ): Promise<ScmTreeEntry[]> {
    const out = await this.git(repo, ['ls-tree', '-r', '-t', '-z', ref]);
    const prefix = path ? `${path.replace(/\/+$/, '')}/` : '';
    return out
      .split('\0')
      .filter(Boolean)
      .map(line => {
        const [meta, p] = line.split('\t');
        return { path: p, type: meta.split(' ')[1] as string };
      })
      .filter(
        (e): e is ScmTreeEntry =>
          (e.type === 'blob' || e.type === 'tree') && e.path.startsWith(prefix),
      );
  }

  async readFile(
    repo: ScmRepoRef,
    path: string,
    ref: string,
  ): Promise<ScmFile | undefined> {
    const blobSha = await this.revParse(repo, `${ref}:${path}`);
    if (!blobSha) return undefined;
    const content = await this.git(repo, ['cat-file', 'blob', blobSha]);
    return { path, content, blobSha };
  }

  async compare(repo: ScmRepoRef, from: string, to: string): Promise<string[]> {
    const out = await this.git(repo, ['diff', '--name-only', '-z', from, to]);
    return out.split('\0').filter(Boolean);
  }

  async getUserAccess(): Promise<ScmUserAccess> {
    return { username: userInfo().username, level: 'write' };
  }

  async findFork(): Promise<ScmRepoRef | undefined> {
    return undefined;
  }

  async createFork(): Promise<{ fork: ScmRepoRef; ready: boolean }> {
    throw new Error('Local docs folders have no forks');
  }

  async isForkReady(): Promise<boolean> {
    return false;
  }

  async writeBranch(request: ScmWriteBranchRequest): Promise<string> {
    const repo = request.target;
    return this.serialize(repo, async () => {
      const env = {
        GIT_INDEX_FILE: join(
          this.gitDirOf(repo),
          `index-${process.pid}-${Date.now()}`,
        ),
      };
      try {
        await this.git(repo, ['read-tree', request.startSha], { env });
        for (const action of request.actions) {
          await this.applyAction(repo, request.startSha, action, env);
        }
        const tree = (await this.git(repo, ['write-tree'], { env })).trim();
        const commit = (
          await this.git(repo, [
            'commit-tree',
            tree,
            '-p',
            request.startSha,
            '-m',
            request.message,
          ])
        ).trim();
        await this.git(repo, [
          'update-ref',
          `refs/heads/${request.branch}`,
          commit,
        ]);
        return commit;
      } finally {
        await fs.rm(env.GIT_INDEX_FILE, { force: true });
      }
    });
  }

  private async applyAction(
    repo: ScmRepoRef,
    startSha: string,
    action: ScmCommitAction,
    env: Record<string, string>,
  ) {
    const add = async (path: string, blob: string) =>
      this.git(
        repo,
        ['update-index', '--add', '--cacheinfo', `100644,${blob},${path}`],
        {
          env,
        },
      );
    const write = async (content: string, encoding?: 'text' | 'base64') =>
      (
        await this.git(repo, ['hash-object', '-w', '--stdin'], {
          input:
            encoding === 'base64' ? Buffer.from(content, 'base64') : content,
        })
      ).trim();

    // A bare repo has no work tree, so remove entries via --index-info.
    const remove = async (path: string) =>
      this.git(repo, ['update-index', '-z', '--index-info'], {
        env,
        input: `0 ${'0'.repeat(40)}\t${path}\0`,
      });

    if (action.action === 'delete') {
      await remove(action.path);
    } else if (action.action === 'move') {
      const blob =
        action.content !== undefined
          ? await write(action.content, action.encoding)
          : await this.revParse(repo, `${startSha}:${action.previousPath}`);
      if (!blob) throw new Error(`${action.previousPath} does not exist`);
      await remove(action.previousPath);
      await add(action.path, blob);
    } else {
      await add(action.path, await write(action.content, action.encoding));
    }
  }

  async deleteBranch(repo: ScmRepoRef, branch: string): Promise<void> {
    if (await this.revParse(repo, `refs/heads/${branch}`)) {
      await this.git(repo, ['update-ref', '-d', `refs/heads/${branch}`]);
    }
  }

  private reviewsFile(repo: ScmRepoRef) {
    return join(this.gitDirOf(repo), 'techdocs-cms-reviews.json');
  }

  private async loadReviews(repo: ScmRepoRef): Promise<StoredReview[]> {
    try {
      return JSON.parse(await fs.readFile(this.reviewsFile(repo), 'utf8'));
    } catch {
      return [];
    }
  }

  private async saveReviews(repo: ScmRepoRef, reviews: StoredReview[]) {
    await fs.writeFile(
      this.reviewsFile(repo),
      `${JSON.stringify(reviews, null, 2)}\n`,
    );
  }

  /** Whether the folder on disk already has everything the branch changes. */
  private async isMerged(repo: ScmRepoRef, branch: string, head?: string) {
    if (!head) return false;
    const main = await this.syncMain(repo);
    const changed = await this.branchPaths(repo, branch);
    if (changed.length === 0) return false;
    const diff = await this.git(repo, [
      'diff',
      '--name-only',
      main,
      head,
      '--',
      ...changed,
    ]);
    return diff.trim() === '';
  }

  private async branchPaths(repo: ScmRepoRef, branch: string) {
    // The branch is one commit on top of where it started.
    const head = await this.revParse(repo, `refs/heads/${branch}`);
    if (!head) return [];
    const out = await this.git(repo, [
      'diff',
      '--name-only',
      '-z',
      `${head}~1`,
      head,
    ]);
    return out.split('\0').filter(Boolean);
  }

  private async toMergeRequest(
    repo: ScmRepoRef,
    r: StoredReview,
  ): Promise<ScmMergeRequest> {
    const headSha = await this.revParse(repo, `refs/heads/${r.sourceBranch}`);
    let state: ScmMergeRequest['state'] = 'open';
    if (r.closed) state = 'closed';
    else if (await this.isMerged(repo, r.sourceBranch, headSha)) {
      state = 'merged';
    }
    return {
      id: `${repo.host}/${repo.repo}!${r.iid}`,
      iid: r.iid,
      title: r.title,
      description: r.description,
      state,
      draft: r.draft,
      webUrl: this.options.reviewUrl,
      author: { username: userInfo().username },
      sourceRepo: repo,
      sourceBranch: r.sourceBranch,
      targetBranch: MAIN,
      headSha,
      hasConflicts: false,
      updatedAt: r.updatedAt,
    };
  }

  async createMergeRequest(
    request: ScmCreateMergeRequest,
  ): Promise<ScmMergeRequest> {
    const repo = request.target;
    const review = await this.serialize(repo, async () => {
      const reviews = await this.loadReviews(repo);
      const r: StoredReview = {
        iid: Math.max(0, ...reviews.map(x => x.iid)) + 1,
        title: request.title,
        description: request.description,
        closed: false,
        draft: request.draft,
        sourceBranch: request.sourceBranch,
        updatedAt: new Date().toISOString(),
      };
      await this.saveReviews(repo, [...reviews, r]);
      return r;
    });
    return this.toMergeRequest(repo, review);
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
  ): Promise<ScmMergeRequest> {
    const review = await this.serialize(target, async () => {
      const reviews = await this.loadReviews(target);
      const r = reviews.find(x => x.iid === iid);
      if (!r) throw new Error(`Review ${iid} not found`);
      if (update.title !== undefined) r.title = update.title;
      if (update.description !== undefined) r.description = update.description;
      if (update.draft !== undefined) r.draft = update.draft;
      if (update.state === 'close') r.closed = true;
      r.updatedAt = new Date().toISOString();
      await this.saveReviews(target, reviews);
      return r;
    });
    return this.toMergeRequest(target, review);
  }

  async getMergeRequest(
    target: ScmRepoRef,
    iid: number,
  ): Promise<ScmMergeRequest | undefined> {
    const r = (await this.loadReviews(target)).find(x => x.iid === iid);
    return r ? this.toMergeRequest(target, r) : undefined;
  }

  async listOpenMergeRequests(target: ScmRepoRef): Promise<ScmMergeRequest[]> {
    const all = await Promise.all(
      (await this.loadReviews(target))
        .filter(r => !r.closed)
        .map(r => this.toMergeRequest(target, r)),
    );
    return all.filter(mr => mr.state === 'open');
  }

  async getMergeRequestPaths(
    target: ScmRepoRef,
    iid: number,
  ): Promise<string[]> {
    const r = (await this.loadReviews(target)).find(x => x.iid === iid);
    return r ? this.branchPaths(target, r.sourceBranch) : [];
  }
}
