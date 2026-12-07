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
import { registerMswTestHooks } from '@backstage/backend-test-utils';
import { ScmAccessDeniedError } from '@backstage-community/plugin-techdocs-cms-node';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { GithubScmProvider } from './GithubScmProvider';

const API = 'https://api.github.com';
const REPO = `${API}/repos/acme/docs`;
const repo = { host: 'github.com', repo: 'acme/docs' };
const fork = { host: 'github.com', repo: 'alice/docs' };
const user = { kind: 'user' as const, token: 'user-token' };
const service = { kind: 'service' as const };

const server = setupServer();
registerMswTestHooks(server);

const provider = () =>
  new GithubScmProvider({ host: 'github.com', token: 'service-token' });

const ghPull = (over: Record<string, unknown> = {}) => ({
  id: 991,
  node_id: 'PR_node',
  number: 7,
  title: 'Update Overview',
  body: 'desc',
  state: 'open',
  merged_at: null,
  draft: true,
  html_url: 'https://github.com/acme/docs/pull/7',
  user: { login: 'alice', avatar_url: 'https://a/av.png' },
  head: {
    ref: 'techdocs-cms/alice/x',
    sha: 'abc123',
    repo: { full_name: 'alice/docs' },
  },
  base: { ref: 'main' },
  mergeable: true,
  updated_at: '2026-12-01T00:00:00Z',
  ...over,
});

describe('GithubScmProvider', () => {
  it('parses GitHub web URLs', () => {
    const p = provider();
    expect(
      p.parseUrl('https://github.com/acme/docs/blob/main/catalog-info.yaml'),
    ).toEqual({
      repo,
      ref: 'main',
      path: '',
    });
    expect(p.parseUrl('https://github.com/acme/docs/tree/main/site/')).toEqual({
      repo,
      ref: 'main',
      path: 'site',
    });
    expect(p.parseUrl('https://github.com/acme/docs.git')).toEqual({
      repo,
      path: '',
    });
    expect(p.parseUrl('https://gitlab.com/acme/docs')).toBeUndefined();
  });

  it('uses the user token for user calls and the integration token otherwise', async () => {
    const seen: string[] = [];
    server.use(
      http.get(REPO, ({ request }) => {
        seen.push(request.headers.get('authorization')!);
        return HttpResponse.json({
          id: 1,
          full_name: 'acme/docs',
          default_branch: 'main',
          html_url: 'https://github.com/acme/docs',
        });
      }),
    );
    const r = await provider().getRepository(repo, service);
    await provider().getRepository(repo, user);
    expect(r).toEqual({
      ...repo,
      id: '1',
      defaultBranch: 'main',
      webUrl: 'https://github.com/acme/docs',
    });
    expect(seen).toEqual(['Bearer service-token', 'Bearer user-token']);
  });

  it('defaults the API URL for GitHub Enterprise hosts', async () => {
    server.use(
      http.get(
        'https://ghe.example.com/api/v3/repos/acme/docs/git/ref/heads/main',
        () => HttpResponse.json({ object: { sha: 'abc' } }),
      ),
    );
    const p = new GithubScmProvider({ host: 'ghe.example.com' });
    expect(
      await p.getBranchHead(
        { host: 'ghe.example.com', repo: 'acme/docs' },
        'main',
        service,
      ),
    ).toBe('abc');
  });

  it('returns undefined for missing branches and files', async () => {
    server.use(
      http.get(
        `${REPO}/git/ref/heads/*`,
        () => new HttpResponse('{}', { status: 404 }),
      ),
      http.get(
        `${REPO}/contents/*`,
        () => new HttpResponse('{}', { status: 404 }),
      ),
    );
    expect(
      await provider().getBranchHead(repo, 'nope', service),
    ).toBeUndefined();
    expect(
      await provider().readFile(repo, 'docs/x.md', 'main', service),
    ).toBeUndefined();
  });

  it('reads files, falling back to the blob for large ones', async () => {
    server.use(
      http.get(`${REPO}/contents/docs/index.md`, () =>
        HttpResponse.json({
          type: 'file',
          encoding: 'base64',
          content: Buffer.from('# Hi\n').toString('base64'),
          sha: 's1',
        }),
      ),
      http.get(`${REPO}/contents/docs/big.md`, () =>
        HttpResponse.json({
          type: 'file',
          encoding: 'none',
          content: '',
          sha: 's2',
        }),
      ),
      http.get(`${REPO}/git/blobs/s2`, () =>
        HttpResponse.json({
          encoding: 'base64',
          content: Buffer.from('big').toString('base64'),
        }),
      ),
    );
    expect(
      await provider().readFile(repo, 'docs/index.md', 'main', service),
    ).toEqual({
      path: 'docs/index.md',
      content: '# Hi\n',
      blobSha: 's1',
    });
    expect(
      (await provider().readFile(repo, 'docs/big.md', 'main', service))!
        .content,
    ).toBe('big');
  });

  it('lists the tree under a path', async () => {
    server.use(
      http.get(`${REPO}/git/trees/main`, ({ request }) => {
        expect(new URL(request.url).searchParams.get('recursive')).toBe('1');
        return HttpResponse.json({
          tree: [
            { path: 'README.md', type: 'blob' },
            { path: 'docs', type: 'tree' },
            { path: 'docs/index.md', type: 'blob' },
            { path: 'docs/sub', type: 'commit' },
          ],
        });
      }),
    );
    expect(await provider().listTree(repo, 'main', 'docs', service)).toEqual([
      { path: 'docs/index.md', type: 'blob' },
    ]);
  });

  it('maps permissions: push, maintain or admin can write', async () => {
    let permissions: Record<string, boolean> = { pull: true };
    server.use(
      http.get(`${API}/user`, () => HttpResponse.json({ login: 'alice' })),
      http.get(REPO, () =>
        HttpResponse.json({
          id: 1,
          full_name: 'acme/docs',
          html_url: '',
          permissions,
        }),
      ),
    );
    expect(await provider().getUserAccess(repo, user)).toEqual({
      username: 'alice',
      level: 'read',
    });
    permissions = { pull: true, push: true };
    expect((await provider().getUserAccess(repo, user)).level).toBe('write');
  });

  it('finds an existing fork and creates one', async () => {
    let forkReady = false;
    server.use(
      http.get(`${API}/user`, () => HttpResponse.json({ login: 'alice' })),
      http.get(`${API}/repos/alice/docs`, () =>
        forkReady
          ? HttpResponse.json({
              id: 2,
              full_name: 'alice/docs',
              fork: true,
              parent: { full_name: 'acme/docs' },
              default_branch: 'main',
              html_url: '',
            })
          : new HttpResponse('{}', { status: 404 }),
      ),
      http.get(`${API}/repos/alice/docs/git/ref/heads/main`, () =>
        HttpResponse.json({ object: { sha: 'abc' } }),
      ),
      http.post(`${REPO}/forks`, async ({ request }) => {
        expect(await request.json()).toEqual({ default_branch_only: true });
        return HttpResponse.json(
          { id: 2, full_name: 'alice/docs', html_url: '' },
          { status: 202 },
        );
      }),
    );
    expect(await provider().findFork(repo, user)).toBeUndefined();
    expect(await provider().createFork(repo, user)).toEqual({
      fork,
      ready: false,
    });
    forkReady = true;
    expect(await provider().findFork(repo, user)).toEqual(fork);
    expect(await provider().isForkReady(fork, user)).toBe(true);
  });

  it('writes the branch as one commit on the upstream sha and creates the ref', async () => {
    const FORK = `${API}/repos/alice/docs`;
    const calls: Array<{ path: string; body: any }> = [];
    server.use(
      http.get(`${FORK}/git/commits/base1`, () =>
        HttpResponse.json({ tree: { sha: 'tree0' } }),
      ),
      http.get(`${API}/repos/acme/docs/contents/docs/old.md`, () =>
        HttpResponse.json({
          type: 'file',
          encoding: 'base64',
          content: '',
          sha: 'oldblob',
        }),
      ),
      http.post(`${FORK}/git/blobs`, async ({ request }) => {
        calls.push({ path: 'blobs', body: await request.json() });
        return HttpResponse.json({ sha: 'imgblob' });
      }),
      http.post(`${FORK}/git/trees`, async ({ request }) => {
        calls.push({ path: 'trees', body: await request.json() });
        return HttpResponse.json({ sha: 'tree1' });
      }),
      http.post(`${FORK}/git/commits`, async ({ request }) => {
        calls.push({ path: 'commits', body: await request.json() });
        return HttpResponse.json({ sha: 'commit1' });
      }),
      http.patch(`${FORK}/git/refs/heads/techdocs-cms/alice/x`, () =>
        HttpResponse.json(
          { message: 'Reference does not exist' },
          { status: 422 },
        ),
      ),
      http.post(`${FORK}/git/refs`, async ({ request }) => {
        calls.push({ path: 'refs', body: await request.json() });
        return HttpResponse.json({});
      }),
    );
    const sha = await provider().writeBranch(
      {
        target: fork,
        startProject: repo,
        branch: 'techdocs-cms/alice/x',
        startSha: 'base1',
        message: 'docs: update',
        actions: [
          { action: 'update', path: 'docs/index.md', content: '# New\n' },
          {
            action: 'create',
            path: 'docs/img.png',
            content: 'aGk=',
            encoding: 'base64',
          },
          { action: 'delete', path: 'docs/gone.md' },
          { action: 'move', path: 'docs/new.md', previousPath: 'docs/old.md' },
        ],
      },
      user,
    );
    expect(sha).toBe('commit1');
    const tree = calls.find(c => c.path === 'trees')!.body;
    expect(tree.base_tree).toBe('tree0');
    expect(tree.tree).toEqual([
      {
        path: 'docs/index.md',
        mode: '100644',
        type: 'blob',
        content: '# New\n',
      },
      { path: 'docs/img.png', mode: '100644', type: 'blob', sha: 'imgblob' },
      { path: 'docs/gone.md', mode: '100644', type: 'blob', sha: null },
      { path: 'docs/old.md', mode: '100644', type: 'blob', sha: null },
      { path: 'docs/new.md', mode: '100644', type: 'blob', sha: 'oldblob' },
    ]);
    expect(calls.find(c => c.path === 'commits')!.body).toEqual({
      message: 'docs: update',
      tree: 'tree1',
      parents: ['base1'],
    });
    expect(calls.find(c => c.path === 'refs')!.body).toEqual({
      ref: 'refs/heads/techdocs-cms/alice/x',
      sha: 'commit1',
    });
  });

  it('opens draft pull requests from a fork, and falls back when drafts are unavailable', async () => {
    const bodies: any[] = [];
    server.use(
      http.post(`${REPO}/pulls`, async ({ request }) => {
        const body = (await request.json()) as any;
        bodies.push(body);
        if (body.draft) {
          return HttpResponse.json(
            {
              message:
                'Draft pull requests are not supported in this repository.',
            },
            { status: 422 },
          );
        }
        return HttpResponse.json(ghPull({ draft: false }));
      }),
    );
    const mr = await provider().createMergeRequest(
      {
        source: fork,
        sourceBranch: 'techdocs-cms/alice/x',
        target: repo,
        targetBranch: 'main',
        title: 'Update',
        description: 'd',
        draft: true,
      },
      user,
    );
    expect(bodies[0]).toMatchObject({
      head: 'alice:techdocs-cms/alice/x',
      base: 'main',
      draft: true,
    });
    expect(bodies[1].draft).toBe(false);
    expect(mr).toMatchObject({
      id: 'github.com/acme/docs!7',
      iid: 7,
      draft: false,
      sourceRepo: fork,
      state: 'open',
    });
  });

  it('marks ready for review through GraphQL', async () => {
    let draft = true;
    let query = '';
    server.use(
      http.get(`${REPO}/pulls/7`, () => HttpResponse.json(ghPull({ draft }))),
      http.post(`${API}/graphql`, async ({ request }) => {
        const body = (await request.json()) as any;
        query = body.query;
        expect(body.variables).toEqual({ id: 'PR_node' });
        draft = false;
        return HttpResponse.json({ data: {} });
      }),
    );
    const mr = await provider().updateMergeRequest(
      repo,
      7,
      { draft: false },
      user,
    );
    expect(query).toContain('markPullRequestReadyForReview');
    expect(mr.draft).toBe(false);
  });

  it('closes pull requests and reports merged ones', async () => {
    server.use(
      http.patch(`${REPO}/pulls/7`, async ({ request }) => {
        expect(await request.json()).toEqual({ state: 'closed' });
        return HttpResponse.json(ghPull({ state: 'closed' }));
      }),
      http.get(`${REPO}/pulls/8`, () =>
        HttpResponse.json(
          ghPull({
            number: 8,
            state: 'closed',
            merged_at: '2026-12-02T00:00:00Z',
          }),
        ),
      ),
    );
    expect(
      (await provider().updateMergeRequest(repo, 7, { state: 'close' }, user))
        .state,
    ).toBe('closed');
    expect((await provider().getMergeRequest(repo, 8, service))!.state).toBe(
      'merged',
    );
  });

  it('maps 403 to ScmAccessDeniedError', async () => {
    server.use(
      http.get(
        `${REPO}/pulls/7`,
        () => new HttpResponse('{}', { status: 403 }),
      ),
    );
    await expect(
      provider().getMergeRequest(repo, 7, user),
    ).rejects.toBeInstanceOf(ScmAccessDeniedError);
  });

  it('lists open pull requests and their changed paths across pages', async () => {
    server.use(
      http.get(`${REPO}/pulls`, () => HttpResponse.json([ghPull()])),
      http.get(`${REPO}/pulls/7/files`, ({ request }) => {
        if (new URL(request.url).searchParams.get('page') === '2') {
          return HttpResponse.json([
            { filename: 'docs/b.md', previous_filename: 'docs/a.md' },
          ]);
        }
        return HttpResponse.json([{ filename: 'docs/index.md' }], {
          headers: {
            link: `<${REPO}/pulls/7/files?per_page=100&page=2>; rel="next"`,
          },
        });
      }),
    );
    const prs = await provider().listOpenMergeRequests(repo, service);
    expect(prs.map(p => p.id)).toEqual(['github.com/acme/docs!7']);
    expect(await provider().getMergeRequestPaths(repo, 7, service)).toEqual([
      'docs/index.md',
      'docs/a.md',
      'docs/b.md',
    ]);
  });

  it('normalizes webhook payloads', () => {
    const p = provider();
    const repository = {
      full_name: 'acme/docs',
      html_url: 'https://github.com/acme/docs',
    };
    expect(
      p.parseWebhook('github', {
        action: 'closed',
        repository,
        pull_request: { number: 7, merged: true },
      }),
    ).toEqual({
      type: 'merge-request',
      repo,
      iid: 7,
      action: 'merge',
    });
    expect(
      p.parseWebhook('github', {
        action: 'synchronize',
        repository,
        pull_request: { number: 7 },
      }),
    ).toMatchObject({ action: 'update' });
    expect(
      p.parseWebhook('github', {
        action: 'labeled',
        repository,
        pull_request: { number: 7 },
      }),
    ).toBeUndefined();
    expect(
      p.parseWebhook('github', {
        ref: 'refs/heads/main',
        after: 'def',
        repository,
        commits: [{ added: ['a.md'], modified: ['b.md'] }],
      }),
    ).toEqual({
      type: 'push',
      repo,
      branch: 'main',
      afterSha: 'def',
      paths: ['a.md', 'b.md'],
    });
    const many = Array.from({ length: 20 }, () => ({ modified: ['x.md'] }));
    expect(
      p.parseWebhook('github', {
        ref: 'refs/heads/main',
        after: 'def',
        repository,
        commits: many,
      }),
    ).not.toHaveProperty('paths');
    expect(
      p.parseWebhook('github', {
        ref: 'refs/heads/x',
        after: '000',
        deleted: true,
        repository,
      }),
    ).toBeUndefined();
    expect(
      p.parseWebhook('github', {
        action: 'opened',
        repository: {
          full_name: 'a/b',
          html_url: 'https://ghe.example.com/a/b',
        },
        pull_request: { number: 1 },
      }),
    ).toBeUndefined();
  });
});
