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
import { useEffect, useMemo, useState } from 'react';
import Button from '@material-ui/core/Button';
import Dialog from '@material-ui/core/Dialog';
import DialogActions from '@material-ui/core/DialogActions';
import DialogContent from '@material-ui/core/DialogContent';
import DialogTitle from '@material-ui/core/DialogTitle';
import List from '@material-ui/core/List';
import ListItem from '@material-ui/core/ListItem';
import ListItemText from '@material-ui/core/ListItemText';
import Tab from '@material-ui/core/Tab';
import Tabs from '@material-ui/core/Tabs';
import TextField from '@material-ui/core/TextField';
import {
  dirname,
  relativePath,
} from '@backstage-community/plugin-techdocs-cms-common';
import { headingAnchors } from '../util/links';

export interface LinkPickerPage {
  path: string;
  title: string;
}

/**
 * Picks a link target: a page of this site (and optionally a heading on it),
 * or an external URL. Resolves to a href relative to the current page.
 */
export function LinkPicker(props: {
  open: boolean;
  currentPath: string;
  initial?: string;
  pages: LinkPickerPage[];
  sources: Record<string, string>;
  onLoadSources(): void;
  onClose(href?: string): void;
}) {
  const [tab, setTab] = useState<'page' | 'url'>('page');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState<string>();
  const [url, setUrl] = useState('');
  const { open, onLoadSources } = props;

  useEffect(() => {
    if (!open) return;
    const initial = props.initial ?? '';
    const external = /^[a-z][a-z0-9+.-]*:/i.test(initial);
    setTab(external ? 'url' : 'page');
    setUrl(external ? initial : '');
    setQuery('');
    setPage(undefined);
    onLoadSources();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const matches = useMemo(() => {
    const q = query.toLowerCase();
    return props.pages
      .filter(
        p =>
          !q ||
          p.title.toLowerCase().includes(q) ||
          p.path.toLowerCase().includes(q),
      )
      .slice(0, 50);
  }, [props.pages, query]);

  const anchors = useMemo(
    () =>
      page && props.sources[page]
        ? [...headingAnchors(props.sources[page])]
        : [],
    [page, props.sources],
  );

  const hrefFor = (path: string, anchor?: string) => {
    const rel =
      path === props.currentPath
        ? ''
        : relativePath(dirname(props.currentPath), path);
    return `${rel}${anchor ? `#${anchor}` : ''}` || '#';
  };

  return (
    <Dialog
      open={open}
      onClose={() => props.onClose(undefined)}
      maxWidth="sm"
      fullWidth
    >
      <DialogTitle>Insert link</DialogTitle>
      <Tabs
        value={tab}
        onChange={(_e, v) => setTab(v)}
        indicatorColor="primary"
        style={{ padding: '0 24px' }}
      >
        <Tab value="page" label="Page in these docs" />
        <Tab value="url" label="Web address" />
      </Tabs>
      <DialogContent>
        {tab === 'page' ? (
          <>
            <TextField
              fullWidth
              placeholder="Search pages"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
            <List dense style={{ maxHeight: 260, overflowY: 'auto' }}>
              {matches.map(p => (
                <ListItem
                  key={p.path}
                  button
                  selected={p.path === page}
                  onClick={() => setPage(p.path)}
                >
                  <ListItemText primary={p.title} secondary={p.path} />
                </ListItem>
              ))}
            </List>
            {page && anchors.length > 0 && (
              <List
                dense
                subheader={
                  <li style={{ fontSize: 12, opacity: 0.7 }}>
                    Link to a heading (optional)
                  </li>
                }
              >
                {anchors.slice(0, 30).map(a => (
                  <ListItem
                    key={a}
                    button
                    onClick={() => props.onClose(hrefFor(page, a))}
                  >
                    <ListItemText primary={`#${a}`} />
                  </ListItem>
                ))}
              </List>
            )}
          </>
        ) : (
          <TextField
            id="cms-link-url"
            fullWidth
            label="URL"
            placeholder="https://"
            value={url}
            onChange={e => setUrl(e.target.value)}
          />
        )}
      </DialogContent>
      <DialogActions>
        {props.initial && (
          <Button onClick={() => props.onClose('')}>Remove link</Button>
        )}
        <Button onClick={() => props.onClose(undefined)}>Cancel</Button>
        <Button
          color="primary"
          variant="contained"
          disabled={tab === 'page' ? !page : !/^(https?:|mailto:)/.test(url)}
          onClick={() => props.onClose(tab === 'page' ? hrefFor(page!) : url)}
        >
          Insert
        </Button>
      </DialogActions>
    </Dialog>
  );
}
