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
import { mockCredentials } from '@backstage/backend-test-utils';
import { AuthorizeResult } from '@backstage/plugin-permission-common';
import {
  createTestEnv,
  docsEntity,
  ENTITY_REF,
  HOST,
  REPO,
} from '../__testUtils__/testEnv';

jest.setTimeout(60_000);

const creds = mockCredentials.user('user:default/alice');

describe('DocsProjectService', () => {
  it('resolves a dir:. entity to its GitLab repo and builds the project', async () => {
    const { projects } = await createTestEnv();
    const project = await projects.getProject(ENTITY_REF, creds);
    expect(project.source).toEqual({
      provider: 'gitlab',
      host: HOST,
      repo: REPO,
      defaultBranch: 'main',
      rootDir: '',
    });
    expect(project.readOnly).toBe(false);
    expect(project.owner).toBe('group:default/payments');
    expect(project.profile.navStrategy).toBe('literate-nav');
    expect(project.files.map(f => [f.path, f.type])).toEqual([
      ['docs/SUMMARY.md', 'markdown'],
      ['docs/index.md', 'markdown'],
      ['docs/guides/faq.md', 'markdown'],
      ['docs/images/logo.png', 'asset'],
    ]);
    expect(project.nav.items[1]).toMatchObject({
      kind: 'section',
      title: 'Guides',
    });
  });

  it('serves the second request from cache', async () => {
    const { projects, scm } = await createTestEnv();
    await projects.getProject(ENTITY_REF, creds);
    const reads = scm.calls.length;
    await projects.getProject(ENTITY_REF, creds);
    expect(scm.calls.length).toBe(reads);
  });

  it('is read-only for file-based sources', async () => {
    const entity = docsEntity({
      annotations: {
        'backstage.io/techdocs-ref': 'dir:.',
        'backstage.io/managed-by-location': 'file:/tmp/catalog-info.yaml',
      },
    });
    const { projects } = await createTestEnv({ entities: [entity] });
    const project = await projects.getProject(ENTITY_REF, creds);
    expect(project).toMatchObject({
      readOnly: true,
      readOnlyReason: 'unsupported-source',
    });
  });

  it('is read-only for hosts without a provider', async () => {
    const entity = docsEntity({
      annotations: {
        'backstage.io/techdocs-ref':
          'url:https://github.com/org/repo/tree/main',
      },
    });
    const { projects } = await createTestEnv({ entities: [entity] });
    const project = await projects.getProject(ENTITY_REF, creds);
    expect(project.readOnlyReason).toBe('no-scm-provider');
  });

  it('is read-only without edit permission', async () => {
    const { projects } = await createTestEnv({
      permission: AuthorizeResult.DENY,
    });
    const project = await projects.getProject(ENTITY_REF, creds);
    expect(project).toMatchObject({
      readOnly: true,
      readOnlyReason: 'no-permission',
    });
    expect(project.files.length).toBeGreaterThan(0);
  });

  it('reads pages, refusing non-docs paths', async () => {
    const { projects } = await createTestEnv();
    const page = await projects.getPage(ENTITY_REF, 'docs/index.md', creds, {});
    expect(page.content).toContain('# Home');
    await expect(
      projects.getPage(ENTITY_REF, 'src/app.ts', creds, {}),
    ).rejects.toThrow(/not part of the docs site/);
  });

  it('reads other refs only with the user token', async () => {
    const { projects, scm } = await createTestEnv();
    const sha = scm.push(REPO, 'main', { 'docs/index.md': '# New' });
    scm.push(REPO, 'main', { 'docs/other.md': 'x' });
    await expect(
      projects.getPage(ENTITY_REF, 'docs/index.md', creds, { ref: sha }),
    ).rejects.toThrow(/SCM token/);
    const page = await projects.getPage(ENTITY_REF, 'docs/index.md', creds, {
      ref: sha,
      userCreds: { kind: 'user', token: 'alice' },
    });
    expect(page.content).toBe('# New');
  });

  it('flags change sets as out of date when their pages changed upstream', async () => {
    const { projects, store, scm } = await createTestEnv();
    const project = await projects.getProject(ENTITY_REF, creds);
    const cs = await store.createChangeSet({
      userRef: 'user:default/alice',
      host: HOST,
      repo: REPO,
      mkdocsPath: 'mkdocs.yml',
      entityRef: ENTITY_REF,
      strategy: 'fork',
      branch: 'b',
      baseSha: project.headSha!,
    });
    await store.stageFiles(cs.id, [
      { action: 'upsert', path: 'docs/index.md', content: 'x' },
    ]);
    scm.push(REPO, 'main', { 'docs/guides/faq.md': 'other page' });
    expect(
      (await projects.getProject(ENTITY_REF, creds)).changeSets[0].outOfDate,
    ).toBe(false);
    scm.push(REPO, 'main', { 'docs/index.md': 'same page' });
    expect(
      (await projects.getProject(ENTITY_REF, creds)).changeSets[0].outOfDate,
    ).toBe(true);
  });
});
