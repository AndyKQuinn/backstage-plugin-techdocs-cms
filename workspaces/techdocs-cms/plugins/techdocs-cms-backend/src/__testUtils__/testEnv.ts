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
import { CacheService } from '@backstage/backend-plugin-api';
import { mockServices, TestDatabases } from '@backstage/backend-test-utils';
import { ConfigReader } from '@backstage/config';
import { Entity } from '@backstage/catalog-model';
import { ScmIntegrations } from '@backstage/integration';
import { catalogServiceMock } from '@backstage/plugin-catalog-node/testUtils';
import { AuthorizeResult } from '@backstage/plugin-permission-common';
import { CmsStore } from '../database/CmsStore';
import { DocsProjectService } from '../service/DocsProjectService';
import { ScmRegistry } from '../service/ScmRegistry';
import { FakeScmProvider } from './FakeScmProvider';

// Created at import time so its cleanup hooks register outside tests.
const databases = TestDatabases.create({ ids: ['SQLITE_3'] });

export const HOST = 'gitlab.example.com';
export const REPO = 'group/docs';
export const ENTITY_REF = 'component:default/docs';

export function memoryCache(): CacheService {
  const data = new Map<string, unknown>();
  const cache: CacheService = {
    get: async key => data.get(key) as any,
    set: async (key, value) => {
      data.set(key, JSON.parse(JSON.stringify(value)));
    },
    delete: async key => {
      data.delete(key);
    },
    withOptions: () => cache,
  };
  return cache;
}

export function docsEntity(
  overrides: Partial<Entity['metadata']> = {},
): Entity {
  return {
    apiVersion: 'backstage.io/v1alpha1',
    kind: 'Component',
    metadata: {
      name: 'docs',
      namespace: 'default',
      annotations: {
        'backstage.io/techdocs-ref': 'dir:.',
        'backstage.io/managed-by-location': `url:https://${HOST}/${REPO}/-/blob/main/catalog-info.yaml`,
      },
      ...overrides,
    },
    spec: { type: 'service', owner: 'group:default/payments' },
    relations: [{ type: 'ownedBy', targetRef: 'group:default/payments' }],
  };
}

export const SITE_FILES: Record<string, string> = {
  'catalog-info.yaml': 'kind: Component',
  'mkdocs.yml':
    'site_name: Docs\nplugins:\n  - techdocs-core\n  - literate-nav\n',
  'docs/SUMMARY.md':
    '* [Home](index.md)\n* Guides\n    * [FAQ](guides/faq.md)\n',
  'docs/index.md': '# Home\n\nWelcome.\n\nSecond paragraph.\n',
  'docs/guides/faq.md': '# FAQ\n\nQuestions.\n',
  'docs/images/logo.png': 'png',
  'src/app.ts': 'code',
};

export async function createTestEnv(
  options: {
    entities?: Entity[];
    permission?: AuthorizeResult.ALLOW | AuthorizeResult.DENY;
    access?: Record<string, 'read' | 'write'>;
  } = {},
) {
  const knex = await databases.init('SQLITE_3');
  const store = await CmsStore.create(
    mockServices.database({ knex, migrations: { skip: false } }),
  );
  const scm = new FakeScmProvider(HOST);
  scm.addRepo(REPO, SITE_FILES, options.access ?? { maintainer: 'write' });
  const registry = new ScmRegistry([scm]);
  const integrations = ScmIntegrations.fromConfig(
    new ConfigReader({
      integrations: {
        gitlab: [{ host: HOST, apiBaseUrl: `https://${HOST}/api/v4` }],
      },
    }),
  );
  const permissions = mockServices.permissions({
    result: options.permission ?? AuthorizeResult.ALLOW,
  });
  const catalog = catalogServiceMock({
    entities: options.entities ?? [docsEntity()],
  });
  const projects = new DocsProjectService({
    catalog,
    integrations,
    registry,
    cache: memoryCache(),
    store,
    permissions,
    logger: mockServices.logger.mock(),
    detectors: () => [],
  });
  return { store, scm, registry, integrations, permissions, catalog, projects };
}
