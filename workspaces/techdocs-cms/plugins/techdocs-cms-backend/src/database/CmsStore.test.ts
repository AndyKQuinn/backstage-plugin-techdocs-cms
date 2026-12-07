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
import { TestDatabases, mockServices } from '@backstage/backend-test-utils';
import { CmsStore } from './CmsStore';

jest.setTimeout(60_000);

describe('CmsStore', () => {
  const databases = TestDatabases.create({ ids: ['SQLITE_3'] });

  async function makeStore() {
    const knex = await databases.init('SQLITE_3');
    const store = await CmsStore.create(
      mockServices.database({ knex, migrations: { skip: false } }),
    );
    return store;
  }

  const base = {
    userRef: 'user:default/alice',
    host: 'gitlab.example.com',
    repo: 'group/docs',
    mkdocsPath: 'mkdocs.yml',
    entityRef: 'component:default/docs',
    strategy: 'fork' as const,
    branch: 'techdocs-cms/alice/update',
    baseSha: 'abc',
  };

  it('creates, stages and reads change sets', async () => {
    const store = await makeStore();
    const cs = await store.createChangeSet(base);
    expect(cs).toMatchObject({
      status: 'active',
      revision: 0,
      draft: true,
      files: [],
    });

    await store.stageFiles(cs.id, [
      { action: 'upsert', path: 'docs/index.md', content: '# Hi' },
      { action: 'delete', path: 'docs/old.md' },
      { action: 'move', path: 'docs/b.md', previousPath: 'docs/a.md' },
    ]);
    await store.stageFiles(cs.id, [
      { action: 'upsert', path: 'docs/index.md', content: '# Hello' },
    ]);
    const read = await store.getChangeSet(cs.id);
    expect(read?.files).toEqual([
      { action: 'move', path: 'docs/b.md', previousPath: 'docs/a.md' },
      { action: 'upsert', path: 'docs/index.md', content: '# Hello' },
      { action: 'delete', path: 'docs/old.md' },
    ]);

    const list = await store.listChangeSets({ userRef: base.userRef });
    expect(list[0].paths).toEqual([
      'docs/b.md',
      'docs/index.md',
      'docs/old.md',
    ]);
  });

  it('claims revisions once', async () => {
    const store = await makeStore();
    const cs = await store.createChangeSet(base);
    expect(await store.claimRevision(cs.id, 0)).toBe(true);
    expect(await store.claimRevision(cs.id, 0)).toBe(false);
    await store.releaseRevision(cs.id, 0);
    expect(await store.claimRevision(cs.id, 0)).toBe(true);
  });

  it('finds change sets touching paths and marks them out of date', async () => {
    const store = await makeStore();
    const a = await store.createChangeSet(base);
    const b = await store.createChangeSet({
      ...base,
      userRef: 'user:default/bob',
    });
    await store.stageFiles(a.id, [
      { action: 'upsert', path: 'docs/a.md', content: 'x' },
    ]);
    await store.stageFiles(b.id, [
      { action: 'upsert', path: 'docs/b.md', content: 'x' },
    ]);
    const ids = await store.findActiveChangeSetsTouching(base.host, base.repo, [
      'docs/a.md',
    ]);
    expect(ids).toEqual([a.id]);
    await store.markOutOfDate(ids);
    expect((await store.getChangeSet(a.id))?.outOfDate).toBe(true);
    expect((await store.getChangeSet(b.id))?.outOfDate).toBe(false);
  });

  it('stores merge requests per repo', async () => {
    const store = await makeStore();
    const mr = {
      id: 'gitlab.example.com/group/docs!1',
      iid: 1,
      title: 'Fix typo',
      author: { username: 'bob' },
      url: 'https://gitlab.example.com/group/docs/-/merge_requests/1',
      draft: false,
      updatedAt: new Date('2026-12-01').toISOString(),
      paths: ['docs/index.md'],
      fromCms: false,
    };
    await store.replaceRepoMergeRequests(base.host, base.repo, [mr]);
    expect(await store.listMergeRequests(base.host, base.repo)).toEqual([mr]);
    expect(
      (await store.getIndexState(base.host, base.repo))?.lastIndexedAt,
    ).toBeDefined();
    await store.removeMergeRequest(mr.id);
    expect(await store.listMergeRequests(base.host, base.repo)).toEqual([]);
  });

  it('tracks presence with expiry', async () => {
    const store = await makeStore();
    await store.heartbeat({
      userRef: 'user:default/a',
      entityRef: 'e',
      path: 'docs/x.md',
    });
    await store.heartbeat({
      userRef: 'user:default/a',
      entityRef: 'e',
      path: 'docs/x.md',
    });
    expect(
      await store.listPresence('e', new Date(Date.now() - 1000)),
    ).toHaveLength(1);
    expect(
      await store.listPresence('e', new Date(Date.now() + 1000)),
    ).toHaveLength(0);
    await store.leave('user:default/a', 'e', 'docs/x.md');
    expect(await store.listPresence('e', new Date(0))).toHaveLength(0);
  });
});
