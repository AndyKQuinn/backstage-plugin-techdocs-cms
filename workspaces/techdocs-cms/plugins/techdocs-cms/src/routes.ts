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
  createExternalRouteRef,
  createRouteRef,
  createSubRouteRef,
} from '@backstage/core-plugin-api';

export const rootRouteRef = createRouteRef({ id: 'techdocs-cms' });

/** The editor for one entity's docs. Query: `path` (source file) or `page` (reader path). */
export const editorRouteRef = createSubRouteRef({
  id: 'techdocs-cms/editor',
  parent: rootRouteRef,
  path: '/edit/:namespace/:kind/:name',
});

export const myChangesRouteRef = createRouteRef({
  id: 'techdocs-cms/my-changes',
});

/** The TechDocs reader; bind to `techdocsPlugin.routes.docRoot`. */
export const docsReaderRouteRef = createExternalRouteRef({
  id: 'techdocs-reader',
  params: ['namespace', 'kind', 'name'],
  optional: true,
});
