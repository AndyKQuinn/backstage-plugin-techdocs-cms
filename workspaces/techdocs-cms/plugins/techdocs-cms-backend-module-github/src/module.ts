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
import {
  DefaultGithubCredentialsProvider,
  ScmIntegrations,
} from '@backstage/integration';
import { techdocsCmsScmProviderExtensionPoint } from '@backstage-community/plugin-techdocs-cms-node';
import { GithubScmProvider } from './GithubScmProvider';

/**
 * Registers a GitHub SCM provider with the TechDocs CMS for every GitHub
 * integration in `integrations.github`.
 *
 * @public
 */
export const techdocsCmsModuleGithub = createBackendModule({
  pluginId: 'techdocs-cms',
  moduleId: 'github',
  register(reg) {
    reg.registerInit({
      deps: {
        config: coreServices.rootConfig,
        logger: coreServices.logger,
        scm: techdocsCmsScmProviderExtensionPoint,
      },
      async init({ config, logger, scm }) {
        const integrations = ScmIntegrations.fromConfig(config);
        // Handles both personal access tokens and GitHub Apps.
        const credentials =
          DefaultGithubCredentialsProvider.fromIntegrations(integrations);
        const github = integrations.github.list();
        for (const integration of github) {
          scm.addScmProvider(
            new GithubScmProvider(integration.config, {
              getServiceToken: async repo => {
                const { token } = await credentials.getCredentials({
                  url: `https://${integration.config.host}/${repo.repo}`,
                });
                return token;
              },
            }),
          );
        }
        logger.info(
          `TechDocs CMS GitHub hosts: ${
            github.map(i => i.config.host).join(', ') || 'none'
          }`,
        );
      },
    });
  },
});
