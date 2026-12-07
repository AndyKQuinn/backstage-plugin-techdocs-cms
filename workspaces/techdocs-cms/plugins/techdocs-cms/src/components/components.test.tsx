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
import { screen } from '@testing-library/react';
import {
  MockPermissionApi,
  renderInTestApp,
  TestApiProvider,
} from '@backstage/test-utils';
import { permissionApiRef } from '@backstage/plugin-permission-react';
import { AuthorizeResult } from '@backstage/plugin-permission-common';
import { FriendlyDiff } from './Diff/FriendlyDiff';
import { changeSetStatus } from './Save/ChangeSetControls';
import { EditAddon } from '../addons/EditAddon';
import { rootRouteRef } from '../routes';

// usePermission caches by resource, so each test uses its own entity name.
let entityName = 'docs';
jest.mock('@backstage/plugin-techdocs-react', () => ({
  useTechDocsReaderPage: () => ({
    entityRef: { kind: 'Component', namespace: 'default', name: entityName },
  }),
}));

const permission = (result: AuthorizeResult.ALLOW | AuthorizeResult.DENY) =>
  new MockPermissionApi(() => result);

describe('FriendlyDiff', () => {
  it('shows changed words and collapses unchanged blocks', async () => {
    const before =
      '# Title\n\nOne.\n\nTwo.\n\nThree.\n\nFour.\n\nHello world.\n';
    const after = before.replace('Hello world.', 'Hello there world.');
    const { container } = await renderInTestApp(
      <FriendlyDiff before={before} after={after} context={1} />,
    );
    expect(container.querySelector('ins')?.textContent).toContain('there');
    expect(screen.queryByText('Title')).not.toBeInTheDocument();
    expect(screen.getByText(/unchanged/i)).toBeInTheDocument();
  });
});

describe('EditAddon', () => {
  const mount = { mountedRoutes: { '/techdocs-cms': rootRouteRef } };

  it('is hidden without the edit permission', async () => {
    entityName = 'secret-docs';
    await renderInTestApp(
      <TestApiProvider
        apis={[[permissionApiRef, permission(AuthorizeResult.DENY)]]}
      >
        <EditAddon />
      </TestApiProvider>,
      mount,
    );
    expect(screen.queryByText(/edit this page/i)).not.toBeInTheDocument();
  });

  it('links to the editor for the open page when allowed', async () => {
    entityName = 'docs';
    await renderInTestApp(
      <TestApiProvider
        apis={[[permissionApiRef, permission(AuthorizeResult.ALLOW)]]}
      >
        <EditAddon />
      </TestApiProvider>,
      {
        ...mount,
        routeEntries: ['/docs/default/component/docs/guides/setup/'],
      },
    );
    const label = await screen.findByText(/edit this page/i);
    expect(label.closest('a')!.getAttribute('href')).toBe(
      '/techdocs-cms/edit/default/Component/docs?page=guides%2Fsetup%2F',
    );
  });
});

describe('changeSetStatus', () => {
  const base = { status: 'active' as const, draft: true, outOfDate: false };
  it('describes each state plainly', () => {
    expect(changeSetStatus(undefined, false).label).toBe('No changes');
    expect(changeSetStatus({ ...base }, true).label).toBe('Unsaved changes');
    expect(
      changeSetStatus({ ...base, mergeRequest: { iid: 4, url: '' } }, false)
        .label,
    ).toBe('Draft !4');
    expect(
      changeSetStatus(
        { ...base, draft: false, mergeRequest: { iid: 4, url: '' } },
        false,
      ).label,
    ).toBe('In review !4');
    expect(changeSetStatus({ ...base, outOfDate: true }, false).label).toBe(
      'Out of date',
    );
    expect(changeSetStatus({ ...base, status: 'merged' }, false).label).toBe(
      'Published',
    );
  });
});
