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
import { mockCredentials, mockServices } from '@backstage/backend-test-utils';
import {
  createTestEnv,
  ENTITY_REF,
  HOST,
  REPO,
} from '../__testUtils__/testEnv';
import { CmsSettings } from '../config';
import { InflightService } from './InflightService';

jest.setTimeout(60_000);

const alice = mockCredentials.user('user:default/alice');
const repo = { host: HOST, repo: REPO };

const settings: CmsSettings = {
  strategy: 'auto',
  branchPrefix: 'techdocs-cms',
  reconcileInterval: { minutes: 30 },
  activeRepoDays: 14,
  inflightTtlMs: 300_000,
  hideDraftsAfterDays: 30,
  presenceTtlSeconds: 90,
  maxAssetBytes: 1024,
};

async function setup() {
  const env = await createTestEnv();
  let clock = Date.now();
  const inflight = new InflightService({
    store: env.store,
    registry: env.registry,
    projects: env.projects,
    settings,
    logger: mockServices.logger.mock(),
    now: () => clock,
  });
  const advance = (ms: number) => {
    clock += ms;
  };
  return { ...env, inflight, advance };
}

/** Opens an MR from a branch with the given file changes. */
async function openMr(
  env: Awaited<ReturnType<typeof setup>>,
  author: string,
  branch: string,
  changes: Record<string, string>,
  draft = false,
) {
  const r = env.scm.repos.get(REPO)!;
  r.branches.set(branch, r.branches.get('main')!);
  env.scm.push(REPO, branch, changes);
  return env.scm.createMergeRequest(
    {
      source: repo,
      sourceBranch: branch,
      target: repo,
      targetBranch: 'main',
      title: `Change by ${author}`,
      description: '',
      draft,
    },
    { kind: 'user', token: author },
  );
}

describe('InflightService', () => {
  it('indexes MRs on first open and reports them per path', async () => {
    const env = await setup();
    await openMr(env, 'bob', 'bob-edit', { 'docs/index.md': '# changed' });
    await openMr(env, 'carol', 'code-only', { 'src/app.ts': 'changed' });
    const info = await env.inflight.getInflight(
      ENTITY_REF,
      ['docs/index.md', 'docs/guides/faq.md'],
      alice,
    );
    expect(info.byPath['docs/index.md'].map(m => m.author.username)).toEqual([
      'bob',
    ]);
    expect(info.byPath['docs/guides/faq.md']).toEqual([]);
    expect(info.refreshing).toBe(false);
  });

  it('reports MRs touching the nav file', async () => {
    const env = await setup();
    await openMr(env, 'bob', 'nav', {
      'docs/SUMMARY.md': '* [Home](index.md)\n',
    });
    const info = await env.inflight.getInflight(ENTITY_REF, [], alice);
    expect(info.nav).toHaveLength(1);
  });

  it('refreshes in the background once the index is stale', async () => {
    const env = await setup();
    await env.inflight.getInflight(ENTITY_REF, ['docs/index.md'], alice);
    await openMr(env, 'bob', 'later', { 'docs/index.md': '# x' });
    let info = await env.inflight.getInflight(
      ENTITY_REF,
      ['docs/index.md'],
      alice,
    );
    expect(info.byPath['docs/index.md']).toHaveLength(0);
    env.advance(settings.inflightTtlMs + 60_000);
    info = await env.inflight.getInflight(ENTITY_REF, ['docs/index.md'], alice);
    expect(info.refreshing).toBe(true);
    await new Promise(r => setTimeout(r, 50));
    info = await env.inflight.getInflight(ENTITY_REF, ['docs/index.md'], alice);
    expect(info.byPath['docs/index.md']).toHaveLength(1);
  });

  it('hides Draft MRs idle for longer than the limit', async () => {
    const env = await setup();
    const mr = await openMr(
      env,
      'bob',
      'old-draft',
      { 'docs/index.md': '# x' },
      true,
    );
    mr.updatedAt = new Date(Date.now() - 45 * 24 * 3600_000).toISOString();
    await openMr(env, 'carol', 'old-ready', { 'docs/index.md': '# y' }, false);
    env.scm.mrs[1].updatedAt = mr.updatedAt;
    const info = await env.inflight.getInflight(
      ENTITY_REF,
      ['docs/index.md'],
      alice,
    );
    expect(info.byPath['docs/index.md'].map(m => m.author.username)).toEqual([
      'carol',
    ]);
  });

  it('updates from merge request webhooks and reconciles change sets', async () => {
    const env = await setup();
    await env.inflight.getInflight(ENTITY_REF, [], alice);
    const mr = await openMr(env, 'bob', 'hook', { 'docs/index.md': '# x' });
    await env.inflight.handleWebhook(env.scm, {
      type: 'merge-request',
      repo,
      iid: mr.iid,
      action: 'open',
    });
    let info = await env.inflight.getInflight(
      ENTITY_REF,
      ['docs/index.md'],
      alice,
    );
    expect(info.byPath['docs/index.md']).toHaveLength(1);

    const cs = await env.store.createChangeSet({
      userRef: 'user:default/bob',
      host: HOST,
      repo: REPO,
      mkdocsPath: 'mkdocs.yml',
      entityRef: ENTITY_REF,
      strategy: 'branch',
      branch: 'hook',
      baseSha: 'x',
    });
    await env.store.updateChangeSet(cs.id, {
      mergeRequest: { iid: mr.iid, url: mr.webUrl },
    });
    await env.inflight.handleWebhook(env.scm, {
      type: 'merge-request',
      repo,
      iid: mr.iid,
      action: 'merge',
    });
    info = await env.inflight.getInflight(ENTITY_REF, ['docs/index.md'], alice);
    expect(info.byPath['docs/index.md']).toHaveLength(0);
    expect((await env.store.getChangeSet(cs.id))!.status).toBe('merged');
  });

  it('marks change sets out of date when the default branch changes their files', async () => {
    const env = await setup();
    const cs = await env.store.createChangeSet({
      userRef: 'user:default/alice',
      host: HOST,
      repo: REPO,
      mkdocsPath: 'mkdocs.yml',
      entityRef: ENTITY_REF,
      strategy: 'fork',
      branch: 'b',
      baseSha: 'x',
    });
    await env.store.stageFiles(cs.id, [
      { action: 'upsert', path: 'docs/index.md', content: 'x' },
    ]);
    await env.inflight.handleWebhook(env.scm, {
      type: 'push',
      repo,
      branch: 'feature',
      afterSha: 'y',
      paths: ['docs/index.md'],
    });
    expect((await env.store.getChangeSet(cs.id))!.outOfDate).toBe(false);
    await env.inflight.handleWebhook(env.scm, {
      type: 'push',
      repo,
      branch: 'main',
      afterSha: 'y',
      paths: ['docs/index.md'],
    });
    expect((await env.store.getChangeSet(cs.id))!.outOfDate).toBe(true);
  });

  it('catches merges missed by webhooks during reconciliation', async () => {
    const env = await setup();
    const mr = await openMr(env, 'bob', 'missed', { 'docs/index.md': '# x' });
    await env.inflight.getInflight(ENTITY_REF, ['docs/index.md'], alice);
    (mr as { state: string }).state = 'merged';
    await env.inflight.reconcileActiveRepos();
    const info = await env.inflight.getInflight(
      ENTITY_REF,
      ['docs/index.md'],
      alice,
    );
    expect(info.byPath['docs/index.md']).toHaveLength(0);
  });

  it('reads MR content only with the viewer token, mapping denial to 403', async () => {
    const env = await setup();
    const mr = await openMr(env, 'bob', 'content', {
      'docs/index.md': '# From MR',
    });
    const page = await env.inflight.getInflightPage(
      ENTITY_REF,
      mr.id,
      'docs/index.md',
      alice,
      {
        kind: 'user',
        token: 'alice',
      },
    );
    expect(page.content).toBe('# From MR');
    await expect(
      env.inflight.getInflightPage(ENTITY_REF, mr.id, 'docs/index.md', alice, {
        kind: 'user',
        token: 'outsider',
      }),
    ).rejects.toThrow(/don't have access/);
    await expect(
      env.inflight.getInflightPage(
        ENTITY_REF,
        'other.host/x!1',
        'docs/index.md',
        alice,
        {
          kind: 'user',
          token: 'alice',
        },
      ),
    ).rejects.toThrow(/does not belong/);
  });

  it('tracks presence with a TTL', async () => {
    const env = await setup();
    await env.inflight.heartbeat(
      alice,
      { entityRef: 'Component:default/docs', path: 'docs/index.md' },
      'alice',
    );
    let info = await env.inflight.getInflight(ENTITY_REF, [], alice);
    expect(info.presence).toEqual([
      expect.objectContaining({
        userRef: 'user:default/alice',
        path: 'docs/index.md',
        displayName: 'alice',
      }),
    ]);
    env.advance(91_000);
    info = await env.inflight.getInflight(ENTITY_REF, [], alice);
    expect(info.presence).toEqual([]);
  });
});
