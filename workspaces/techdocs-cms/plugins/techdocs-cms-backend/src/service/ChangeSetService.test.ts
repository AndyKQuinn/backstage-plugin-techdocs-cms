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
import { AuthorizeResult } from '@backstage/plugin-permission-common';
import { createTestEnv, ENTITY_REF, REPO } from '../__testUtils__/testEnv';
import { CmsSettings } from '../config';
import {
  ChangeSetService,
  CMS_MARKER,
  SaveConflictError,
} from './ChangeSetService';

jest.setTimeout(60_000);

const alice = mockCredentials.user('user:default/alice');
const bob = mockCredentials.user('user:default/bob');
const aliceScm = { kind: 'user' as const, token: 'alice' };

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

async function setup(
  opts: {
    access?: Record<string, 'read' | 'write'>;
    strategy?: CmsSettings['strategy'];
  } = {},
) {
  const env = await createTestEnv({ access: opts.access });
  const recordCmsMergeRequest = jest.fn();
  const service = new ChangeSetService({
    store: env.store,
    projects: env.projects,
    inflight: { recordCmsMergeRequest },
    settings: { ...settings, strategy: opts.strategy ?? 'auto' },
    permissions: env.permissions,
    logger: mockServices.logger.mock(),
    appBaseUrl: 'https://backstage.example.com',
  });
  return { ...env, service, recordCmsMergeRequest };
}

const save = (rev = 0) => ({
  revision: rev,
  commitMessage: 'docs: update Overview',
  title: 'Update Overview',
});

describe('ChangeSetService', () => {
  it('reuses the active change set unless a separate one is requested', async () => {
    const { service } = await setup();
    const a = await service.create(ENTITY_REF, alice);
    const again = await service.create(ENTITY_REF, alice);
    expect(again.id).toBe(a.id);
    expect(a.branch).toMatch(/^techdocs-cms\/alice\/docs-update-[0-9a-f]{6}$/);
    const separate = await service.create(ENTITY_REF, alice, {
      separate: true,
      title: 'Typo fix',
    });
    expect(separate.id).not.toBe(a.id);
    expect(separate.branch).toMatch(/typo-fix/);
  });

  it("hides other users' change sets from non-admins", async () => {
    const { service, permissions } = await setup();
    const a = await service.create(ENTITY_REF, alice);
    (permissions as any).authorize = jest.fn(async (reqs: any[]) =>
      reqs.map(r => ({
        result:
          r.permission.name === 'techdocs.cms.admin'
            ? AuthorizeResult.DENY
            : AuthorizeResult.ALLOW,
      })),
    );
    await expect(service.get(a.id, bob)).rejects.toThrow(/not found/);
    await expect(service.stage(a.id, bob, { files: [] })).rejects.toThrow(
      /not found/,
    );
  });

  it("lets admins view, but not change, other users' change sets", async () => {
    const { service } = await setup();
    const a = await service.create(ENTITY_REF, alice);
    expect((await service.get(a.id, bob)).id).toBe(a.id);
    await expect(service.stage(a.id, bob, { files: [] })).rejects.toThrow(
      /not found/,
    );
  });

  it('forks for a Reporter-level user and opens a Draft MR', async () => {
    const { service, scm, recordCmsMergeRequest } = await setup();
    const cs = await service.create(ENTITY_REF, alice);
    await service.stage(cs.id, alice, {
      files: [
        {
          action: 'upsert',
          path: 'docs/index.md',
          content: '# Home\n\nHello.\n',
        },
      ],
    });
    expect((await service.get(cs.id, alice)).unsaved).toBe(true);
    const { changeSet } = await service.save(cs.id, alice, aliceScm, save());
    expect(changeSet.unsaved).toBe(false);

    expect(scm.calls).toContain('createFork:alice');
    expect(changeSet).toMatchObject({
      strategy: 'fork',
      targetRepo: 'alice/docs',
      status: 'active',
      revision: 1,
      draft: true,
      mergeRequest: { iid: 1 },
    });
    expect(scm.filesAt('alice/docs', cs.branch)['docs/index.md']).toBe(
      '# Home\n\nHello.\n',
    );
    const mr = scm.mrs[0];
    expect(mr).toMatchObject({
      draft: true,
      target: REPO,
      title: 'Update Overview',
    });
    expect(mr.description).toContain('Owner: group:default/payments');
    expect(mr.description).toContain(
      'https://backstage.example.com/docs/default/component/docs',
    );
    expect(mr.description).toContain(CMS_MARKER);
    expect(recordCmsMergeRequest).toHaveBeenCalled();
  });

  it('uses a branch in upstream for Developer-level users', async () => {
    const { service, scm } = await setup({ access: { alice: 'write' } });
    const cs = await service.create(ENTITY_REF, alice);
    await service.stage(cs.id, alice, {
      files: [{ action: 'upsert', path: 'docs/new.md', content: '# New\n' }],
    });
    const { changeSet } = await service.save(cs.id, alice, aliceScm, save());
    expect(changeSet).toMatchObject({ strategy: 'branch', targetRepo: REPO });
    expect(scm.calls).not.toContain('createFork:alice');
  });

  it('reports forking until the fork is ready', async () => {
    const { service, scm } = await setup();
    scm.forksReadyImmediately = false;
    const cs = await service.create(ENTITY_REF, alice);
    await service.stage(cs.id, alice, {
      files: [{ action: 'upsert', path: 'docs/index.md', content: 'x' }],
    });
    const first = await service.save(cs.id, alice, aliceScm, save());
    expect(first.changeSet.status).toBe('forking');
    expect(first.changeSet.revision).toBe(0);

    scm.repos.get('alice/docs')!.ready = true;
    const second = await service.save(cs.id, alice, aliceScm, save());
    expect(second.changeSet.status).toBe('active');
    expect(scm.mrs).toHaveLength(1);
  });

  it('bases the branch on the upstream head, not a stale fork', async () => {
    const { service, scm } = await setup();
    const cs = await service.create(ENTITY_REF, alice);
    await service.stage(cs.id, alice, {
      files: [
        {
          action: 'upsert',
          path: 'docs/guides/faq.md',
          content: '# FAQ\n\nMine.\n',
        },
      ],
    });
    await service.save(cs.id, alice, aliceScm, save());
    // Upstream moves on; the fork's main stays behind.
    scm.push(REPO, 'main', { 'docs/other.md': 'upstream' });
    await service.save(cs.id, alice, aliceScm, save(1));
    const files = scm.filesAt('alice/docs', cs.branch);
    expect(files['docs/other.md']).toBe('upstream');
    expect(files['docs/guides/faq.md']).toBe('# FAQ\n\nMine.\n');
    expect(scm.mrs).toHaveLength(1);
  });

  it('merges non-conflicting upstream changes to the same page', async () => {
    const { service, scm } = await setup();
    const cs = await service.create(ENTITY_REF, alice);
    await service.stage(cs.id, alice, {
      files: [
        {
          action: 'upsert',
          path: 'docs/index.md',
          content: '# Home\n\nWelcome.\n\nSecond paragraph, edited.\n',
        },
      ],
    });
    scm.push(REPO, 'main', {
      'docs/index.md': '# Home page\n\nWelcome.\n\nSecond paragraph.\n',
    });
    const result = await service.save(cs.id, alice, aliceScm, save());
    expect(result.includedUpstreamChanges).toBe(true);
    expect(scm.filesAt('alice/docs', cs.branch)['docs/index.md']).toBe(
      '# Home page\n\nWelcome.\n\nSecond paragraph, edited.\n',
    );
  });

  it('returns conflicts when upstream changed the same paragraph', async () => {
    const { service, scm, store } = await setup();
    const cs = await service.create(ENTITY_REF, alice);
    await service.stage(cs.id, alice, {
      files: [
        {
          action: 'upsert',
          path: 'docs/index.md',
          content: '# Home\n\nWelcome, friend.\n\nSecond paragraph.\n',
        },
      ],
    });
    scm.push(REPO, 'main', {
      'docs/index.md': '# Home\n\nWelcome, everyone.\n\nSecond paragraph.\n',
    });
    const err = await service
      .save(cs.id, alice, aliceScm, save())
      .catch(e => e);
    expect(err).toBeInstanceOf(SaveConflictError);
    expect(err.body.error).toBe('conflict');
    expect(err.body.conflicts[0].path).toBe('docs/index.md');
    // The claimed revision is released so the user can retry.
    expect((await store.getChangeSet(cs.id))!.revision).toBe(0);
  });

  it('saves a conflict the user resolved against the newer upstream', async () => {
    const { service, scm } = await setup();
    const cs = await service.create(ENTITY_REF, alice);
    const mine = '# Home\n\nWelcome, friend.\n\nSecond paragraph.\n';
    await service.stage(cs.id, alice, {
      files: [{ action: 'upsert', path: 'docs/index.md', content: mine }],
    });
    const head = scm.push(REPO, 'main', {
      'docs/index.md': '# Home\n\nWelcome, everyone.\n\nSecond paragraph.\n',
    });
    const err = await service
      .save(cs.id, alice, aliceScm, save())
      .catch(e => e);
    expect(err.body.conflicts[0].theirsSha).toBe(head);
    // The user keeps their own wording, written against the new head.
    await service.stage(cs.id, alice, {
      files: [
        {
          action: 'upsert',
          path: 'docs/index.md',
          content: mine,
          baseSha: head,
        },
      ],
    });
    await service.save(cs.id, alice, aliceScm, save());
    expect(scm.filesAt('alice/docs', cs.branch)['docs/index.md']).toBe(mine);
  });

  it('rejects stale revisions', async () => {
    const { service } = await setup();
    const cs = await service.create(ENTITY_REF, alice);
    await service.stage(cs.id, alice, {
      files: [{ action: 'upsert', path: 'docs/index.md', content: 'x' }],
    });
    await service.save(cs.id, alice, aliceScm, save(0));
    const err = await service
      .save(cs.id, alice, aliceScm, save(0))
      .catch(e => e);
    expect(err.body).toEqual({ error: 'stale-revision', revision: 1 });
    const stageErr = await service
      .stage(cs.id, alice, { revision: 0, files: [] })
      .catch(e => e);
    expect(stageErr.body.error).toBe('stale-revision');
  });

  it('refuses to overwrite a branch changed outside the CMS', async () => {
    const { service, scm } = await setup();
    const cs = await service.create(ENTITY_REF, alice);
    await service.stage(cs.id, alice, {
      files: [{ action: 'upsert', path: 'docs/index.md', content: 'x' }],
    });
    await service.save(cs.id, alice, aliceScm, save());
    scm.push('alice/docs', cs.branch, { 'docs/index.md': 'pushed by hand' });
    const err = await service
      .save(cs.id, alice, aliceScm, save(1))
      .catch(e => e);
    expect(err.body).toEqual({ error: 'branch-modified' });
  });

  it('refuses paths outside the docs site', async () => {
    const { service } = await setup();
    const cs = await service.create(ENTITY_REF, alice);
    await expect(
      service.stage(cs.id, alice, {
        files: [{ action: 'upsert', path: 'src/app.ts', content: 'hack' }],
      }),
    ).rejects.toThrow(/not part of the docs site/);
  });

  it('checks page create permission for new files', async () => {
    const { service, permissions } = await setup();
    const cs = await service.create(ENTITY_REF, alice);
    (permissions as any).authorize = jest.fn(async (reqs: any[]) =>
      reqs.map(r => ({
        result:
          r.permission.name === 'techdocs.cms.page.create'
            ? AuthorizeResult.DENY
            : AuthorizeResult.ALLOW,
      })),
    );
    await expect(
      service.stage(cs.id, alice, {
        files: [
          { action: 'upsert', path: 'docs/brand-new.md', content: '# New' },
        ],
      }),
    ).rejects.toThrow(/techdocs.cms.page.create/);
    await service.stage(cs.id, alice, {
      files: [{ action: 'upsert', path: 'docs/index.md', content: '# Edited' }],
    });
  });

  it('marks ready and discards', async () => {
    const { service, scm, store } = await setup();
    const cs = await service.create(ENTITY_REF, alice);
    await service.stage(cs.id, alice, {
      files: [{ action: 'upsert', path: 'docs/index.md', content: 'x' }],
    });
    await service.save(cs.id, alice, aliceScm, save());
    const ready = await service.markReady(cs.id, alice, aliceScm);
    expect(ready.draft).toBe(false);
    expect(scm.mrs[0].draft).toBe(false);

    await service.discard(cs.id, alice, aliceScm);
    expect(scm.mrs[0].state).toBe('closed');
    expect(scm.repos.get('alice/docs')!.branches.has(cs.branch)).toBe(false);
    expect((await store.getChangeSet(cs.id))!.status).toBe('abandoned');
  });

  it('stages uploaded images next to the page', async () => {
    const { service } = await setup();
    const cs = await service.create(ENTITY_REF, alice);
    const res = await service.uploadAsset(cs.id, alice, {
      pagePath: 'docs/guides/faq.md',
      fileName: 'screenshot.PNG',
      contentType: 'image/png',
      data: 'iVBORw0KGgo=',
    });
    expect(res).toEqual({
      path: 'docs/guides/images/faq-1.png',
      markdownPath: 'images/faq-1.png',
    });
    await expect(
      service.uploadAsset(cs.id, alice, {
        pagePath: 'docs/index.md',
        fileName: 'big.png',
        contentType: 'image/png',
        data: 'A'.repeat(4000),
      }),
    ).rejects.toThrow(/too large/);
  });
});
