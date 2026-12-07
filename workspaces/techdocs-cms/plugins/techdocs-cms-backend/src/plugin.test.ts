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
import { createBackendModule } from '@backstage/backend-plugin-api';
import { mockServices, startTestBackend } from '@backstage/backend-test-utils';
import type { EventsService } from '@backstage/plugin-events-node';
import { eventsServiceRef } from '@backstage/plugin-events-node';
import { catalogServiceMock } from '@backstage/plugin-catalog-node/testUtils';
import { techdocsCmsScmProviderExtensionPoint } from '@backstage-community/plugin-techdocs-cms-node';
import request from 'supertest';
import { FakeScmProvider } from './__testUtils__/FakeScmProvider';
import { docsEntity, HOST, REPO, SITE_FILES } from './__testUtils__/testEnv';
import { techdocsCmsPlugin } from './plugin';

jest.setTimeout(60_000);

const ENTITY = encodeURIComponent('component:default/docs');
const TOKEN = { 'x-techdocs-cms-scm-token': 'alice' };

async function start(options: { forksReadyImmediately?: boolean } = {}) {
  const scm = new FakeScmProvider(HOST);
  scm.addRepo(REPO, SITE_FILES);
  scm.forksReadyImmediately = options.forksReadyImmediately ?? true;
  let events: EventsService | undefined;
  const fakeGitlab = createBackendModule({
    pluginId: 'techdocs-cms',
    moduleId: 'fake-gitlab',
    register(env) {
      env.registerInit({
        deps: {
          scm: techdocsCmsScmProviderExtensionPoint,
          events: eventsServiceRef,
        },
        async init({ scm: ep, events: e }) {
          ep.addScmProvider(scm);
          events = e;
        },
      });
    },
  });
  const { server } = await startTestBackend({
    features: [
      techdocsCmsPlugin,
      fakeGitlab,
      catalogServiceMock.factory({ entities: [docsEntity()] }),
      mockServices.events.factory(),
      mockServices.rootConfig.factory({
        data: {
          app: { baseUrl: 'http://localhost:3000' },
          integrations: {
            gitlab: [{ host: HOST, apiBaseUrl: `https://${HOST}/api/v4` }],
          },
        },
      }),
    ],
  });
  return { server, scm, events: events! };
}

const SAVE = { commitMessage: 'docs: update', title: 'Update' };

async function stageAndSave(server: any, content: string) {
  const { body: cs } = await request(server)
    .post(`/api/techdocs-cms/entities/${ENTITY}/changesets`)
    .send({});
  await request(server)
    .put(`/api/techdocs-cms/changesets/${cs.id}/files`)
    .send({ files: [{ action: 'upsert', path: 'docs/index.md', content }] })
    .expect(200);
  return {
    id: cs.id as string,
    save: (revision: number) =>
      request(server)
        .post(`/api/techdocs-cms/changesets/${cs.id}/save`)
        .set(TOKEN)
        .send({ ...SAVE, revision }),
  };
}

describe('techdocs-cms backend', () => {
  it('serves the project, stages, and saves into a Draft MR', async () => {
    const { server, scm } = await start();

    const project = await request(server).get(
      `/api/techdocs-cms/entities/${ENTITY}/project`,
    );
    expect(project.status).toBe(200);
    expect(project.body.profile.navStrategy).toBe('literate-nav');

    const page = await request(server)
      .get(`/api/techdocs-cms/entities/${ENTITY}/pages`)
      .query({ path: 'docs/index.md' });
    expect(page.body.content).toContain('# Home');

    const created = await request(server)
      .post(`/api/techdocs-cms/entities/${ENTITY}/changesets`)
      .send({});
    expect(created.status).toBe(201);
    const id = created.body.id;

    const staged = await request(server)
      .put(`/api/techdocs-cms/changesets/${id}/files`)
      .send({
        files: [
          { action: 'upsert', path: 'docs/index.md', content: '# Edited\n' },
        ],
      });
    expect(staged.status).toBe(200);

    const body = {
      revision: 0,
      commitMessage: 'docs: update',
      title: 'Update',
    };
    const noToken = await request(server)
      .post(`/api/techdocs-cms/changesets/${id}/save`)
      .send(body);
    expect(noToken.status).toBe(401);
    expect(JSON.stringify(noToken.body)).toContain('scm-token-required');

    const saved = await request(server)
      .post(`/api/techdocs-cms/changesets/${id}/save`)
      .set(TOKEN)
      .send(body);
    expect(saved.status).toBe(200);
    expect(saved.body.changeSet.mergeRequest.iid).toBe(1);
    expect(scm.mrs[0].draft).toBe(true);

    const stale = await request(server)
      .post(`/api/techdocs-cms/changesets/${id}/save`)
      .set(TOKEN)
      .send(body);
    expect(stale.status).toBe(409);
    expect(stale.body).toEqual({ error: 'stale-revision', revision: 1 });

    const mine = await request(server).get('/api/techdocs-cms/me/changesets');
    expect(mine.body.map((c: any) => c.id)).toEqual([id]);
  });

  it('validates input', async () => {
    const { server } = await start();
    const bad = await request(server)
      .get(`/api/techdocs-cms/entities/${ENTITY}/pages`)
      .query({ path: '../etc/passwd' });
    expect(bad.status).toBe(400);
    const badSave = await request(server)
      .post('/api/techdocs-cms/changesets/x/save')
      .send({ revision: 'nope' });
    expect(badSave.status).toBe(400);
  });

  it('returns presence and in-flight info', async () => {
    const { server } = await start();
    await request(server)
      .post('/api/techdocs-cms/presence')
      .send({ entityRef: 'component:default/docs', path: 'docs/index.md' })
      .expect(204);
    const info = await request(server)
      .get(`/api/techdocs-cms/entities/${ENTITY}/inflight`)
      .query({ paths: 'docs/index.md' });
    expect(info.status).toBe(200);
    expect(info.body.presence).toHaveLength(1);
    expect(info.body.byPath['docs/index.md']).toEqual([]);
  });

  it('serves the spellcheck dictionary', async () => {
    const { server } = await start();
    const res = await request(server).get('/api/techdocs-cms/dictionaries/en');
    expect(res.status).toBe(200);
    expect(res.body.aff).toContain('SET');
    expect(res.body.dic.length).toBeGreaterThan(100_000);
    expect(
      (await request(server).get('/api/techdocs-cms/dictionaries/xx')).status,
    ).toBe(404);
  });
  it('forks for a read-only user, reporting progress until the fork is ready', async () => {
    const { server, scm } = await start({ forksReadyImmediately: false });
    const { save } = await stageAndSave(server, '# Edited\n');
    const first = await save(0);
    expect(first.status).toBe(200);
    expect(first.body.changeSet.status).toBe('forking');
    for (const repo of scm.repos.values()) repo.ready = true;
    const second = await save(0);
    expect(second.body.changeSet.status).toBe('active');
    expect(second.body.changeSet.strategy).toBe('fork');
    expect(scm.mrs).toHaveLength(1);
  });

  it('returns 409 conflict when upstream changed the same paragraph', async () => {
    const { server, scm } = await start();
    const original = scm.filesAt(REPO, 'main')['docs/index.md'];
    const { save } = await stageAndSave(
      server,
      original.replace('# Home', '# Home, edited'),
    );
    scm.push(REPO, 'main', {
      'docs/index.md': original.replace('# Home', '# Home, upstream'),
    });
    const res = await save(0);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('conflict');
    expect(res.body.conflicts[0].path).toBe('docs/index.md');
  });

  it('refuses to overwrite a branch pushed to outside the CMS', async () => {
    const { server, scm } = await start();
    const { save } = await stageAndSave(server, '# Edited\n');
    const saved = await save(0);
    const { targetRepo, branch } = saved.body.changeSet;
    scm.push(targetRepo, branch, { 'docs/index.md': 'pushed by hand' });
    const res = await save(1);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'branch-modified' });
  });

  it('marks a change set merged from a webhook event', async () => {
    const { server, events } = await start();
    const { id, save } = await stageAndSave(server, '# Edited\n');
    const saved = await save(0);
    const mr = saved.body.changeSet.mergeRequest;
    await events.publish({
      topic: 'gitlab',
      eventPayload: {
        type: 'merge-request',
        repo: { host: HOST, repo: REPO },
        iid: mr.iid,
        action: 'merge',
      },
    });
    const res = await request(server).get(`/api/techdocs-cms/changesets/${id}`);
    expect(res.body.status).toBe('merged');
  });
});
