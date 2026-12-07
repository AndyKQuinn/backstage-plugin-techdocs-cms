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
import {
  coreServices,
  createBackendPlugin,
} from '@backstage/backend-plugin-api';
import { ScmIntegrations } from '@backstage/integration';
import { catalogServiceRef } from '@backstage/plugin-catalog-node';
import { eventsServiceRef } from '@backstage/plugin-events-node';
import {
  FeatureDetector,
  techdocsCmsPermissions,
} from '@backstage-community/plugin-techdocs-cms-common';
import {
  ScmProvider,
  techdocsCmsFeatureDetectorExtensionPoint,
  techdocsCmsScmProviderExtensionPoint,
} from '@backstage-community/plugin-techdocs-cms-node';
import { readCmsSettings } from './config';
import { CmsStore } from './database/CmsStore';
import { createRouter } from './router';
import { ChangeSetService } from './service/ChangeSetService';
import { DocsProjectService } from './service/DocsProjectService';
import { InflightService } from './service/InflightService';
import { ScmRegistry } from './service/ScmRegistry';

/**
 * The TechDocs CMS backend plugin.
 *
 * @public
 */
export const techdocsCmsPlugin = createBackendPlugin({
  pluginId: 'techdocs-cms',
  register(env) {
    const providers: ScmProvider[] = [];
    const detectors: FeatureDetector[] = [];

    env.registerExtensionPoint(techdocsCmsScmProviderExtensionPoint, {
      addScmProvider(...p) {
        providers.push(...p);
      },
    });
    env.registerExtensionPoint(techdocsCmsFeatureDetectorExtensionPoint, {
      addFeatureDetector(...d) {
        detectors.push(...d);
      },
    });

    env.registerInit({
      deps: {
        config: coreServices.rootConfig,
        logger: coreServices.logger,
        httpAuth: coreServices.httpAuth,
        httpRouter: coreServices.httpRouter,
        userInfo: coreServices.userInfo,
        permissions: coreServices.permissions,
        permissionsRegistry: coreServices.permissionsRegistry,
        database: coreServices.database,
        scheduler: coreServices.scheduler,
        cache: coreServices.cache,
        catalog: catalogServiceRef,
        events: eventsServiceRef,
      },
      async init(deps) {
        const settings = readCmsSettings(deps.config);
        const store = await CmsStore.create(deps.database);
        const registry = new ScmRegistry(providers);
        if (!providers.length) {
          deps.logger.warn(
            'No SCM provider registered; all docs will be read-only. ' +
              'Add @backstage-community/plugin-techdocs-cms-backend-module-github ' +
              'or -gitlab.',
          );
        }
        deps.permissionsRegistry.addPermissions(techdocsCmsPermissions);

        const projects = new DocsProjectService({
          catalog: deps.catalog,
          integrations: ScmIntegrations.fromConfig(deps.config),
          registry,
          cache: deps.cache,
          store,
          permissions: deps.permissions,
          logger: deps.logger,
          detectors: () => detectors,
        });
        const inflight = new InflightService({
          store,
          registry,
          projects,
          settings,
          logger: deps.logger,
        });
        const changeSets = new ChangeSetService({
          store,
          projects,
          inflight,
          settings,
          permissions: deps.permissions,
          logger: deps.logger,
        });

        await inflight.start({
          scheduler: deps.scheduler,
          events: deps.events,
        });

        deps.httpRouter.use(
          await createRouter({
            httpAuth: deps.httpAuth,
            userInfo: deps.userInfo,
            permissions: deps.permissions,
            projects,
            changeSets,
            inflight,
            settings,
          }),
        );
      },
    });
  },
});
