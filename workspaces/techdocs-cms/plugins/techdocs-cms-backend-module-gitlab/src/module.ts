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
  createBackendModule,
} from '@backstage/backend-plugin-api';
import { ScmIntegrations } from '@backstage/integration';
import { techdocsCmsScmProviderExtensionPoint } from '@backstage-community/plugin-techdocs-cms-node';
import { GitlabScmProvider } from './GitlabScmProvider';

/**
 * Registers a GitLab SCM provider with the TechDocs CMS for every GitLab
 * integration in `integrations.gitlab`.
 *
 * @public
 */
export const techdocsCmsModuleGitlab = createBackendModule({
  pluginId: 'techdocs-cms',
  moduleId: 'gitlab',
  register(reg) {
    reg.registerInit({
      deps: {
        config: coreServices.rootConfig,
        logger: coreServices.logger,
        scm: techdocsCmsScmProviderExtensionPoint,
      },
      async init({ config, logger, scm }) {
        const gitlab = ScmIntegrations.fromConfig(config).gitlab.list();
        for (const integration of gitlab) {
          scm.addScmProvider(new GitlabScmProvider(integration.config));
        }
        logger.info(
          `TechDocs CMS GitLab hosts: ${
            gitlab.map(i => i.config.host).join(', ') || 'none'
          }`,
        );
      },
    });
  },
});
