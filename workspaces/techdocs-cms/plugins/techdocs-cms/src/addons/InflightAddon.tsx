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
import { useState } from 'react';
import useAsync from 'react-use/esm/useAsync';
import { useApi, useRouteRef } from '@backstage/core-plugin-api';
import { Link } from '@backstage/core-components';
import Chip from '@material-ui/core/Chip';
import List from '@material-ui/core/List';
import ListItem from '@material-ui/core/ListItem';
import ListItemText from '@material-ui/core/ListItemText';
import Popover from '@material-ui/core/Popover';
import Typography from '@material-ui/core/Typography';
import { techdocsCmsApiRef } from '../api/TechDocsCmsClient';
import { editorRouteRef } from '../routes';
import { readerPathToSource } from '../util/paths';
import { useReaderPage } from './useReaderPage';
import { reviewTerms } from '../util/terms';

/** A "N pending changes" badge for the open TechDocs page, with details. */
export function InflightAddon() {
  const api = useApi(techdocsCmsApiRef);
  const editorRoute = useRouteRef(editorRouteRef);
  const { entityRef, compound, page } = useReaderPage();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const project = useAsync(() => api.getProject(entityRef), [api, entityRef]);
  const source =
    project.value && project.value.source
      ? readerPathToSource(project.value, page)
      : undefined;
  const inflight = useAsync(
    async () => (source ? api.getInflight(entityRef, [source]) : undefined),
    [api, entityRef, source],
  );
  const mrs = source ? inflight.value?.byPath[source] ?? [] : [];
  const mine = project.value?.changeSets.filter(
    cs => cs.status === 'active' && cs.paths.includes(source ?? ''),
  );
  const count = mrs.length + (mine?.length ?? 0);
  if (!source || !count) return null;
  const editorTo = `${editorRoute({
    namespace: compound.namespace,
    kind: compound.kind,
    name: compound.name,
  })}?path=${encodeURIComponent(source)}`;
  return (
    <>
      <Chip
        size="small"
        color="secondary"
        clickable
        onClick={e => setAnchor(e.currentTarget)}
        label={`${count} pending change${count > 1 ? 's' : ''} to this page`}
      />
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      >
        <List dense style={{ maxWidth: 420 }}>
          {mine?.map(cs => (
            <ListItem key={cs.id}>
              <ListItemText
                primary={`Your change: ${cs.title ?? 'draft'}`}
                secondary={
                  cs.mergeRequest
                    ? reviewTerms(project.value?.source?.provider).ref(
                        cs.mergeRequest.iid,
                      )
                    : 'not saved yet'
                }
              />
            </ListItem>
          ))}
          {mrs.map(mr => (
            <ListItem key={mr.id}>
              <ListItemText
                primary={
                  <Link to={mr.url} target="_blank">
                    {mr.title}
                  </Link>
                }
                secondary={`${mr.author.name ?? mr.author.username}${
                  mr.draft ? ' · draft' : ''
                } · ${new Date(mr.updatedAt).toLocaleDateString()}`}
              />
            </ListItem>
          ))}
        </List>
        <Typography variant="body2" style={{ padding: '0 16px 12px' }}>
          <Link to={editorTo}>Open the editor to compare</Link>
        </Typography>
      </Popover>
    </>
  );
}
