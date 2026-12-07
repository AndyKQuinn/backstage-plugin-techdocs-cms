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
import { useMemo, useState } from 'react';
import useAsyncRetry from 'react-use/esm/useAsyncRetry';
import { useApi, useRouteRef } from '@backstage/core-plugin-api';
import {
  Content,
  ContentHeader,
  Header,
  Link,
  Page,
  ResponseErrorPanel,
  Table,
  TableColumn,
} from '@backstage/core-components';
import { parseEntityRef } from '@backstage/catalog-model';
import Button from '@material-ui/core/Button';
import Chip from '@material-ui/core/Chip';
import Dialog from '@material-ui/core/Dialog';
import DialogActions from '@material-ui/core/DialogActions';
import DialogContent from '@material-ui/core/DialogContent';
import DialogContentText from '@material-ui/core/DialogContentText';
import DialogTitle from '@material-ui/core/DialogTitle';
import Tab from '@material-ui/core/Tab';
import Tabs from '@material-ui/core/Tabs';
import type { ChangeSetSummary } from '@backstage-community/plugin-techdocs-cms-common';
import {
  ScmSignInRequiredError,
  techdocsCmsApiRef,
} from '../../api/TechDocsCmsClient';
import { editorRouteRef } from '../../routes';
import { changeSetStatus } from '../Save/ChangeSetControls';
import { reviewTermsForUrl } from '../../util/terms';

type Filter = 'open' | 'published' | 'closed';

const matches = (cs: ChangeSetSummary, f: Filter) => {
  if (f === 'open') return cs.status === 'active' || cs.status === 'forking';
  if (f === 'published') return cs.status === 'merged';
  return cs.status === 'closed' || cs.status === 'abandoned';
};

const EMPTY_MESSAGES: Record<Filter, string> = {
  open: 'You have no open doc changes. To start one, open any docs page and click “Edit this page”.',
  published: 'None of your changes have been published yet.',
  closed: 'No closed or discarded changes.',
};

/** The signed-in user's docs changes across all sites. */
export function MyChangesPage() {
  const api = useApi(techdocsCmsApiRef);
  const editorRoute = useRouteRef(editorRouteRef);
  const { value, loading, error, retry } = useAsyncRetry(
    () => api.listMyChangeSets(),
    [api],
  );
  const [filter, setFilter] = useState<Filter>('open');
  const [discarding, setDiscarding] = useState<ChangeSetSummary>();
  const [discardError, setDiscardError] = useState<string>();

  const rows = useMemo(
    () =>
      (value ?? [])
        .filter(cs => matches(cs, filter))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [value, filter],
  );

  const editorLink = (cs: ChangeSetSummary, extra = '') => {
    const { kind, namespace, name } = parseEntityRef(cs.entityRef);
    const page = cs.paths.find(p => p.endsWith('.md'));
    return `${editorRoute({ kind, namespace, name })}${
      page ? `?path=${encodeURIComponent(page)}${extra}` : ''
    }`;
  };

  const discard = async () => {
    if (!discarding) return;
    try {
      await api.discardChangeSet(discarding.id);
      setDiscarding(undefined);
      setDiscardError(undefined);
      retry();
    } catch (e) {
      setDiscardError(
        e instanceof ScmSignInRequiredError
          ? `Sign in to ${e.host} and try again.`
          : (e as Error).message,
      );
    }
  };

  const columns: TableColumn<ChangeSetSummary>[] = [
    {
      title: 'Change',
      render: cs => (
        <>
          <Link to={editorLink(cs)}>{cs.title ?? 'Untitled change'}</Link>
          <div style={{ fontSize: 12, opacity: 0.7 }}>
            {cs.entityRef} · {cs.paths.length} file(s)
          </div>
        </>
      ),
    },
    {
      title: 'Status',
      render: cs => {
        const s = changeSetStatus(cs, cs.unsaved);
        return <Chip size="small" label={s.label} color={s.color} />;
      },
    },
    {
      title: 'Review',
      render: cs =>
        cs.mergeRequest ? (
          <Link to={cs.mergeRequest.url} target="_blank">
            {reviewTermsForUrl(cs.mergeRequest.url).ref(cs.mergeRequest.iid)}
          </Link>
        ) : (
          '—'
        ),
    },
    { title: 'Updated', render: cs => new Date(cs.updatedAt).toLocaleString() },
    {
      title: '',
      render: cs =>
        matches(cs, 'open') ? (
          <>
            {cs.outOfDate && (
              <Button size="small" component={Link as any} to={editorLink(cs)}>
                Review and update
              </Button>
            )}
            <Button size="small" onClick={() => setDiscarding(cs)}>
              Discard
            </Button>
          </>
        ) : null,
    },
  ];

  return (
    <Page themeId="documentation">
      <Header
        title="My doc changes"
        subtitle="Edits you made with the docs editor"
      />
      <Content>
        <ContentHeader title="">
          <Tabs
            value={filter}
            onChange={(_e, v) => setFilter(v)}
            indicatorColor="primary"
          >
            <Tab value="open" label="Open" />
            <Tab value="published" label="Published" />
            <Tab value="closed" label="Closed" />
          </Tabs>
        </ContentHeader>
        {error ? (
          <ResponseErrorPanel error={error} />
        ) : (
          <Table
            isLoading={loading}
            options={{
              paging: rows.length > 20,
              search: true,
              padding: 'dense',
            }}
            columns={columns}
            data={rows}
            emptyContent={
              <div style={{ padding: 16 }}>{EMPTY_MESSAGES[filter]}</div>
            }
          />
        )}
        <Dialog
          open={Boolean(discarding)}
          onClose={() => setDiscarding(undefined)}
        >
          <DialogTitle>
            Discard “{discarding?.title ?? 'this change'}”?
          </DialogTitle>
          <DialogContent>
            <DialogContentText>
              Its edits are thrown away, its{' '}
              {reviewTermsForUrl(discarding?.mergeRequest?.url).name} is closed
              and its branch deleted.
            </DialogContentText>
            {discardError && (
              <DialogContentText color="error">
                {discardError}
              </DialogContentText>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDiscarding(undefined)}>Cancel</Button>
            <Button color="secondary" variant="contained" onClick={discard}>
              Discard
            </Button>
          </DialogActions>
        </Dialog>
      </Content>
    </Page>
  );
}
