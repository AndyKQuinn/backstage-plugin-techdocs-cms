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
import { useMemo } from 'react';
import List from '@material-ui/core/List';
import ListItem from '@material-ui/core/ListItem';
import ListItemText from '@material-ui/core/ListItemText';
import Typography from '@material-ui/core/Typography';
import {
  diffNavTrees,
  NavChange,
  NavTree,
} from '@backstage-community/plugin-techdocs-cms-common';

const where = (path: string[]) =>
  path.length ? path.join(' › ') : 'top level';

/** Describes a navigation change in plain words. */
export function describeNavChange(c: NavChange): string {
  const name = ('title' in c && c.title) || c.key;
  switch (c.op) {
    case 'added':
      return `Added “${name}” to ${where(c.parent)}`;
    case 'removed':
      return `Removed “${name}” from ${where(c.parent)}`;
    case 'moved':
      return `Moved “${name}” from ${where(c.from)} to ${where(c.to)}`;
    case 'renamed':
      return `Renamed “${c.from ?? c.key}” to “${c.to ?? c.key}”`;
    default:
      return `Reordered “${name}” in ${where(c.parent)}`;
  }
}

/** Plain-language list of navigation changes. */
export function NavDiff(props: { before: NavTree; after: NavTree }) {
  const changes = useMemo(
    () => diffNavTrees(props.before, props.after),
    [props.before, props.after],
  );
  if (!changes.length)
    return (
      <Typography color="textSecondary">No navigation changes.</Typography>
    );
  return (
    <List dense>
      {changes.map((c, i) => (
        <ListItem key={i}>
          <ListItemText primary={describeNavChange(c)} />
        </ListItem>
      ))}
    </List>
  );
}
