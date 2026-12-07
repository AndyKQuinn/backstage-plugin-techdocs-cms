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
  createApiFactory,
  createPlugin,
  createRoutableExtension,
  discoveryApiRef,
  fetchApiRef,
} from '@backstage/core-plugin-api';
import { scmAuthApiRef } from '@backstage/integration-react';
import {
  createTechDocsAddonExtension,
  TechDocsAddonLocations,
} from '@backstage/plugin-techdocs-react';
import { techdocsCmsApiRef, TechDocsCmsClient } from './api/TechDocsCmsClient';
import { techdocsCmsEditorExtensionsApiRef } from './editor/blocks';
import { EditAddon } from './addons/EditAddon';
import { InflightAddon } from './addons/InflightAddon';
import {
  docsReaderRouteRef,
  editorRouteRef,
  myChangesRouteRef,
  rootRouteRef,
} from './routes';

/**
 * The TechDocs CMS frontend plugin.
 *
 * @public
 */
export const techdocsCmsPlugin = createPlugin({
  id: 'techdocs-cms',
  apis: [
    createApiFactory({
      api: techdocsCmsApiRef,
      deps: {
        discoveryApi: discoveryApiRef,
        fetchApi: fetchApiRef,
        scmAuthApi: scmAuthApiRef,
      },
      factory: deps => new TechDocsCmsClient(deps),
    }),
    createApiFactory({
      api: techdocsCmsEditorExtensionsApiRef,
      deps: {},
      factory: () => ({}),
    }),
  ],
  routes: {
    root: rootRouteRef,
    editor: editorRouteRef,
    myChanges: myChangesRouteRef,
  },
  externalRoutes: { docs: docsReaderRouteRef },
});

/**
 * The CMS: "My doc changes" at its root and the editor at
 * `edit/:namespace/:kind/:name`. Mount it at `/techdocs-cms`.
 *
 * @public
 */
export const TechDocsCmsPage: () => JSX.Element = techdocsCmsPlugin.provide(
  createRoutableExtension({
    name: 'TechDocsCmsPage',
    component: () => import('./components/Router').then(m => m.Router),
    mountPoint: rootRouteRef,
  }),
);

/**
 * Stand-alone "My doc changes" page, e.g. for a sidebar item.
 *
 * @public
 */
export const TechDocsCmsMyChangesPage: () => JSX.Element =
  techdocsCmsPlugin.provide(
    createRoutableExtension({
      name: 'TechDocsCmsMyChangesPage',
      component: () =>
        import('./components/MyChanges/MyChangesPage').then(
          m => m.MyChangesPage,
        ),
      mountPoint: myChangesRouteRef,
    }),
  );

/**
 * TechDocs reader addon: "Edit this page".
 *
 * @public
 */
export const TechDocsCmsEditAddon = techdocsCmsPlugin.provide(
  createTechDocsAddonExtension({
    name: 'TechDocsCmsEditAddon',
    location: TechDocsAddonLocations.Header,
    component: EditAddon,
  }),
);

/**
 * TechDocs reader addon: pending changes to the open page.
 *
 * @public
 */
export const TechDocsCmsInflightAddon = techdocsCmsPlugin.provide(
  createTechDocsAddonExtension({
    name: 'TechDocsCmsInflightAddon',
    location: TechDocsAddonLocations.Subheader,
    component: InflightAddon,
  }),
);
