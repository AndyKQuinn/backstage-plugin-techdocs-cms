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
import { createBackend } from '@backstage/backend-defaults';
import { mockServices } from '@backstage/backend-test-utils';
import { catalogServiceMock } from '@backstage/plugin-catalog-node/testUtils';

// Standalone backend for working on the CMS API with `yarn start` in this
// package. Auth is mocked; add a GitLab integration and the GitLab module in
// app-config.local.yaml to talk to a real GitLab.
const backend = createBackend();

backend.add(mockServices.auth.factory());
backend.add(mockServices.httpAuth.factory());
backend.add(
  catalogServiceMock.factory({
    entities: [
      {
        apiVersion: 'backstage.io/v1alpha1',
        kind: 'Component',
        metadata: {
          name: 'sample',
          annotations: {
            'backstage.io/techdocs-ref': 'dir:.',
            'backstage.io/managed-by-location':
              'url:https://gitlab.example.com/group/docs/-/blob/main/catalog-info.yaml',
          },
        },
        spec: { type: 'service', owner: 'guests' },
      },
    ],
  }),
);
backend.add(import('@backstage/plugin-events-backend'));
backend.add(import('../src'));
backend.add(
  import('@backstage-community/plugin-techdocs-cms-backend-module-gitlab'),
);

backend.start();
