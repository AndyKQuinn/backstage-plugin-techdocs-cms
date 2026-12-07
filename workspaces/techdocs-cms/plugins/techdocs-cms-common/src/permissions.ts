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
import { createPermission } from '@backstage/plugin-permission-common';
import { RESOURCE_TYPE_CATALOG_ENTITY } from '@backstage/plugin-catalog-common/alpha';

/**
 * Open the CMS editor and save changes for an entity's docs.
 *
 * The recommended default policy allows this for anyone who can read the
 * entity: every change still goes through a merge request review.
 *
 * @public
 */
export const techdocsCmsEditPermission = createPermission({
  name: 'techdocs.cms.edit',
  attributes: { action: 'update' },
  resourceType: RESOURCE_TYPE_CATALOG_ENTITY,
});

/**
 * Create new pages in an entity's docs.
 *
 * @public
 */
export const techdocsCmsPageCreatePermission = createPermission({
  name: 'techdocs.cms.page.create',
  attributes: { action: 'create' },
  resourceType: RESOURCE_TYPE_CATALOG_ENTITY,
});

/**
 * View every user's change sets (read-only).
 *
 * @public
 */
export const techdocsCmsAdminPermission = createPermission({
  name: 'techdocs.cms.admin',
  attributes: { action: 'read' },
});

/**
 * All permissions defined by the TechDocs CMS.
 *
 * @public
 */
export const techdocsCmsPermissions = [
  techdocsCmsEditPermission,
  techdocsCmsPageCreatePermission,
  techdocsCmsAdminPermission,
];
