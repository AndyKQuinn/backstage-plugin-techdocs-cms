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
import { resolve } from 'node:path';
import {
  coreServices,
  createBackendModule,
} from '@backstage/backend-plugin-api';
import { techdocsCmsScmProviderExtensionPoint } from '@backstage-community/plugin-techdocs-cms-node';
import { LocalGitScmProvider } from './LocalGitScmProvider';

/**
 * Development only: lets the TechDocs CMS save docs that live in local
 * folders (catalog `file:` locations) to sandbox git repos. Don't install
 * this in a deployed Backstage.
 */
export const techdocsCmsModuleLocalGit = createBackendModule({
  pluginId: 'techdocs-cms',
  moduleId: 'local-git',
  register(reg) {
    reg.registerInit({
      deps: {
        config: coreServices.rootConfig,
        logger: coreServices.logger,
        scm: techdocsCmsScmProviderExtensionPoint,
      },
      async init({ config, logger, scm }) {
        const dataDir = resolve(
          config.getOptionalString('techdocsCms.localGit.dataDir') ??
            '.techdocs-cms-local',
        );
        const appUrl = config.getString('app.baseUrl').replace(/\/$/, '');
        scm.addScmProvider(
          new LocalGitScmProvider({
            dataDir,
            reviewUrl: `${appUrl}/techdocs-cms`,
          }),
        );
        logger.info(
          `TechDocs CMS local docs save to sandbox repos in ${dataDir}`,
        );
      },
    });
  },
});
