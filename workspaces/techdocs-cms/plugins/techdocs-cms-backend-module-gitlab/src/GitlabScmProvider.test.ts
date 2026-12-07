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
import { GitlabScmProvider } from './GitlabScmProvider';

const API = 'https://gitlab.example.com/api/v4';
const PROJECT = `${API}/projects/group%2Fdocs`;
const repo = { host: 'gitlab.example.com', repo: 'group/docs' };
const user = { kind: 'user' as const, token: 'user-token' };
const service = { kind: 'service' as const };

const server = setupServer();
registerMswTestHooks(server);

const provider = () =>
  new GitlabScmProvider({
    host: 'gitlab.example.com',
    apiBaseUrl: API,
    baseUrl: 'https://gitlab.example.com',
    token: 'service-token',
  });

const glMr = (over: Record<string, unknown> = {}) => ({
  id: 991,
  iid: 7,
  project_id: 1,
  source_project_id: 2,
  title: 'Draft: Update Overview',
  description: 'desc',
  state: 'opened',
  draft: true,
  web_url: 'https://gitlab.example.com/group/docs/-/merge_requests/7',
  author: { username: 'alice', name: 'Alice', avatar_url: 'https://a/av.png' },
  source_branch: 'techdocs-cms/alice/x',
  target_branch: 'main',
  sha: 'abc123',
  has_conflicts: false,
  updated_at: '2026-12-01T00:00:00Z',
  ...over,
});

describe('GitlabScmProvider', () => {
  it('parses GitLab web URLs', () => {
    const p = provider();
    expect(
      p.parseUrl(
        'https://gitlab.example.com/group/sub/docs/-/blob/main/catalog-info.yaml',
      ),
    ).toEqual({
      repo: { host: 'gitlab.example.com', repo: 'group/sub/docs' },
      ref: 'main',
      path: '',
    });
    expect(
      p.parseUrl('https://gitlab.example.com/group/docs/-/tree/main/site/'),
    ).toEqual({
      repo,
      ref: 'main',
      path: 'site',
    });
    expect(p.parseUrl('https://gitlab.example.com/group/docs')).toEqual({
      repo,
      path: '',
    });
    expect(p.parseUrl('https://github.com/a/b')).toBeUndefined();
  });

  it('uses the user token for user calls and the integration token otherwise', async () => {
    const seen: string[] = [];
    server.use(
      http.get(`${PROJECT}/repository/branches/main`, ({ request }) => {
        seen.push(request.headers.get('authorization')!);
        return HttpResponse.json({ commit: { id: 'sha1' } });
      }),
    );
    const p = provider();
    expect(await p.getBranchHead(repo, 'main', user)).toBe('sha1');
    expect(await p.getBranchHead(repo, 'main', service)).toBe('sha1');
    expect(seen).toEqual(['Bearer user-token', 'Bearer service-token']);
  });

  it('returns undefined for missing branches and files', async () => {
    server.use(
      http.get(`${PROJECT}/repository/branches/nope`, () =>
        HttpResponse.json({ message: '404 Branch Not Found' }, { status: 404 }),
      ),
      http.get(`${PROJECT}/repository/files/:path`, () =>
        HttpResponse.json({ message: '404 File Not Found' }, { status: 404 }),
      ),
    );
    const p = provider();
    expect(await p.getBranchHead(repo, 'nope', service)).toBeUndefined();
    expect(
      await p.readFile(repo, 'docs/x.md', 'main', service),
    ).toBeUndefined();
  });

  it('reads base64 files', async () => {
    server.use(
      http.get(`${PROJECT}/repository/files/docs%2Findex.md`, ({ request }) => {
        expect(new URL(request.url).searchParams.get('ref')).toBe('main');
        return HttpResponse.json({
          content: Buffer.from('# Héllo\n').toString('base64'),
          encoding: 'base64',
          blob_id: 'blob1',
        });
      }),
    );
    expect(
      await provider().readFile(repo, 'docs/index.md', 'main', service),
    ).toEqual({
      path: 'docs/index.md',
      content: '# Héllo\n',
      blobSha: 'blob1',
    });
  });

  it('follows pagination when listing the tree', async () => {
    server.use(
      http.get(`${PROJECT}/repository/tree`, ({ request }) => {
        const url = new URL(request.url);
        expect(url.searchParams.get('recursive')).toBe('true');
        if (url.searchParams.get('page_token') === 'p2') {
          return HttpResponse.json([{ path: 'docs/b.md', type: 'blob' }]);
        }
        return HttpResponse.json(
          [
            { path: 'docs', type: 'tree' },
            { path: 'docs/a.md', type: 'blob' },
            { path: 'sub', type: 'commit' },
          ],
          {
            headers: {
              link: `<${PROJECT}/repository/tree?page_token=p2&recursive=true>; rel="next"`,
            },
          },
        );
      }),
    );
    expect(await provider().listTree(repo, 'main', '', service)).toEqual([
      { path: 'docs', type: 'tree' },
      { path: 'docs/a.md', type: 'blob' },
      { path: 'docs/b.md', type: 'blob' },
    ]);
  });

  it('maps access levels: Developer and above can write', async () => {
    let level = 30;
    server.use(
      http.get(`${API}/user`, () => HttpResponse.json({ username: 'alice' })),
      http.get(PROJECT, () =>
        HttpResponse.json({
          id: 1,
          path_with_namespace: 'group/docs',
          web_url: '',
          permissions: {
            project_access: null,
            group_access: { access_level: level },
          },
        }),
      ),
    );
    const p = provider();
    expect(await p.getUserAccess(repo, user)).toEqual({
      username: 'alice',
      level: 'write',
    });
    level = 20;
    expect(await p.getUserAccess(repo, user)).toEqual({
      username: 'alice',
      level: 'read',
    });
  });

  it('finds and creates personal forks', async () => {
    server.use(
      http.get(`${API}/user`, () => HttpResponse.json({ username: 'alice' })),
      http.get(`${PROJECT}/forks`, () =>
        HttpResponse.json([
          {
            id: 3,
            path_with_namespace: 'team/docs',
            namespace: { kind: 'group', path: 'team' },
          },
          {
            id: 2,
            path_with_namespace: 'alice/docs',
            namespace: { kind: 'user', path: 'alice' },
          },
        ]),
      ),
      http.post(`${PROJECT}/fork`, () =>
        HttpResponse.json({
          id: 2,
          path_with_namespace: 'alice/docs',
          import_status: 'scheduled',
        }),
      ),
      http.get(`${API}/projects/alice%2Fdocs`, () =>
        HttpResponse.json({
          id: 2,
          path_with_namespace: 'alice/docs',
          import_status: 'finished',
        }),
      ),
    );
    const p = provider();
    expect(await p.findFork(repo, user)).toEqual({
      host: repo.host,
      repo: 'alice/docs',
    });
    const created = await p.createFork(repo, user);
    expect(created).toEqual({
      fork: { host: repo.host, repo: 'alice/docs' },
      ready: false,
    });
    expect(await p.isForkReady(created.fork, user)).toBe(true);
  });

  it('writes the branch as one forced commit on the upstream sha', async () => {
    let body: any;
    server.use(
      http.post(
        `${API}/projects/alice%2Fdocs/repository/commits`,
        async ({ request }) => {
          body = await request.json();
          return HttpResponse.json({ id: 'newsha' }, { status: 201 });
        },
      ),
    );
    const sha = await provider().writeBranch(
      {
        target: { host: repo.host, repo: 'alice/docs' },
        branch: 'techdocs-cms/alice/x',
        startProject: repo,
        startSha: 'upstream-head',
        message: 'docs: update',
        actions: [
          { action: 'update', path: 'docs/index.md', content: '# Hi' },
          {
            action: 'create',
            path: 'docs/img.png',
            content: 'iVBO',
            encoding: 'base64',
          },
          { action: 'move', path: 'docs/b.md', previousPath: 'docs/a.md' },
          { action: 'delete', path: 'docs/old.md' },
        ],
      },
      user,
    );
    expect(sha).toBe('newsha');
    expect(body).toEqual({
      branch: 'techdocs-cms/alice/x',
      commit_message: 'docs: update',
      start_sha: 'upstream-head',
      start_project: 'group/docs',
      force: true,
      actions: [
        {
          action: 'update',
          file_path: 'docs/index.md',
          content: '# Hi',
          encoding: 'text',
        },
        {
          action: 'create',
          file_path: 'docs/img.png',
          content: 'iVBO',
          encoding: 'base64',
        },
        { action: 'move', file_path: 'docs/b.md', previous_path: 'docs/a.md' },
        { action: 'delete', file_path: 'docs/old.md' },
      ],
    });
  });

  it('opens Draft MRs from the fork into upstream', async () => {
    let body: any;
    server.use(
      http.get(PROJECT, () =>
        HttpResponse.json({
          id: 1,
          path_with_namespace: 'group/docs',
          default_branch: 'main',
          web_url: '',
        }),
      ),
      http.get(`${API}/projects/2`, () =>
        HttpResponse.json({
          id: 2,
          path_with_namespace: 'alice/docs',
          web_url: '',
        }),
      ),
      http.post(
        `${API}/projects/alice%2Fdocs/merge_requests`,
        async ({ request }) => {
          body = await request.json();
          return HttpResponse.json(glMr(), { status: 201 });
        },
      ),
    );
    const mr = await provider().createMergeRequest(
      {
        source: { host: repo.host, repo: 'alice/docs' },
        sourceBranch: 'techdocs-cms/alice/x',
        target: repo,
        targetBranch: 'main',
        title: 'Update Overview',
        description: 'desc',
        draft: true,
      },
      user,
    );
    expect(body).toMatchObject({
      target_project_id: 1,
      title: 'Draft: Update Overview',
    });
    expect(mr).toEqual({
      id: 'gitlab.example.com/group/docs!7',
      iid: 7,
      title: 'Update Overview',
      description: 'desc',
      state: 'open',
      draft: true,
      webUrl: 'https://gitlab.example.com/group/docs/-/merge_requests/7',
      author: {
        username: 'alice',
        name: 'Alice',
        avatarUrl: 'https://a/av.png',
      },
      sourceRepo: { host: repo.host, repo: 'alice/docs' },
      sourceBranch: 'techdocs-cms/alice/x',
      targetBranch: 'main',
      headSha: 'abc123',
      hasConflicts: false,
      updatedAt: '2026-12-01T00:00:00Z',
    });
  });

  it('marks ready by removing the Draft prefix, keeping the title', async () => {
    let body: any;
    server.use(
      http.get(`${PROJECT}/merge_requests/7`, () => HttpResponse.json(glMr())),
      http.put(`${PROJECT}/merge_requests/7`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(glMr({ title: body.title, draft: false }));
      }),
      http.get(`${API}/projects/2`, () =>
        HttpResponse.json({
          id: 2,
          path_with_namespace: 'alice/docs',
          web_url: '',
        }),
      ),
    );
    const mr = await provider().updateMergeRequest(
      repo,
      7,
      { draft: false },
      user,
    );
    expect(body).toEqual({ title: 'Update Overview' });
    expect(mr.draft).toBe(false);
  });

  it('maps 403 on MR reads to ScmAccessDeniedError', async () => {
    server.use(
      http.get(`${PROJECT}/merge_requests/7`, () =>
        HttpResponse.json({ message: '403 Forbidden' }, { status: 403 }),
      ),
    );
    await expect(
      provider().getMergeRequest(repo, 7, user),
    ).rejects.toBeInstanceOf(ScmAccessDeniedError);
  });

  it('lists open MRs and their changed paths', async () => {
    server.use(
      http.get(`${PROJECT}/merge_requests`, ({ request }) => {
        expect(new URL(request.url).searchParams.get('state')).toBe('opened');
        return HttpResponse.json([
          glMr(),
          glMr({ iid: 8, source_project_id: 1, draft: false, title: 'Fix' }),
        ]);
      }),
      http.get(`${PROJECT}/merge_requests/7/diffs`, () =>
        HttpResponse.json([
          { old_path: 'docs/a.md', new_path: 'docs/b.md' },
          { old_path: 'docs/index.md', new_path: 'docs/index.md' },
        ]),
      ),
    );
    const p = provider();
    const mrs = await p.listOpenMergeRequests(repo, service);
    expect(mrs.map(m => [m.iid, m.draft, m.sourceRepo?.repo])).toEqual([
      [7, true, undefined],
      [8, false, 'group/docs'],
    ]);
    expect(await p.getMergeRequestPaths(repo, 7, service)).toEqual([
      'docs/a.md',
      'docs/b.md',
      'docs/index.md',
    ]);
  });

  it('normalizes webhook payloads', () => {
    const p = provider();
    const project = {
      path_with_namespace: 'group/docs',
      web_url: 'https://gitlab.example.com/group/docs',
    };
    expect(
      p.parseWebhook('gitlab', {
        object_kind: 'merge_request',
        project,
        object_attributes: { iid: 7, action: 'merge' },
      }),
    ).toEqual({ type: 'merge-request', repo, iid: 7, action: 'merge' });
    expect(
      p.parseWebhook('gitlab', {
        object_kind: 'merge_request',
        project,
        object_attributes: { iid: 7, action: 'approved' },
      }),
    ).toMatchObject({ action: 'update' });
    expect(
      p.parseWebhook('gitlab', {
        object_kind: 'push',
        project,
        ref: 'refs/heads/main',
        after: 'sha2',
        total_commits_count: 2,
        commits: [
          { added: ['docs/new.md'], modified: [], removed: [] },
          { added: [], modified: ['docs/index.md'], removed: ['docs/old.md'] },
        ],
      }),
    ).toEqual({
      type: 'push',
      repo,
      branch: 'main',
      afterSha: 'sha2',
      paths: ['docs/new.md', 'docs/index.md', 'docs/old.md'],
    });
    // Truncated commit list: paths unknown.
    expect(
      p.parseWebhook('gitlab', {
        object_kind: 'push',
        project,
        ref: 'refs/heads/main',
        after: 'sha3',
        total_commits_count: 40,
        commits: [{ modified: ['docs/index.md'] }],
      }),
    ).toEqual({ type: 'push', repo, branch: 'main', afterSha: 'sha3' });
    expect(
      p.parseWebhook('gitlab', { object_kind: 'pipeline', project }),
    ).toBeUndefined();
    expect(
      p.parseWebhook('gitlab', {
        object_kind: 'push',
        project: {
          ...project,
          web_url: 'https://other.example.com/group/docs',
        },
        ref: 'refs/heads/main',
        after: 'x',
      }),
    ).toBeUndefined();
  });
});
