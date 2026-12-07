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
import { useRouteRef } from '@backstage/core-plugin-api';
import { Link } from '@backstage/core-components';
import { usePermission } from '@backstage/plugin-permission-react';
import Button from '@material-ui/core/Button';
import EditIcon from '@material-ui/icons/Edit';
import { techdocsCmsEditPermission } from '@backstage-community/plugin-techdocs-cms-common';
import { editorRouteRef } from '../routes';
import { useReaderPage } from './useReaderPage';

/** "Edit this page" in the TechDocs reader header. */
export function EditAddon() {
  const { entityRef, compound, page } = useReaderPage();
  const editorRoute = useRouteRef(editorRouteRef);
  const { allowed, loading } = usePermission({
    permission: techdocsCmsEditPermission,
    resourceRef: entityRef,
  });
  if (loading || !allowed) return null;
  const to = `${editorRoute({
    namespace: compound.namespace,
    kind: compound.kind,
    name: compound.name,
  })}?page=${encodeURIComponent(page)}`;
  return (
    <Button
      component={Link as any}
      to={to}
      size="small"
      variant="outlined"
      startIcon={<EditIcon />}
    >
      Edit this page
    </Button>
  );
}
