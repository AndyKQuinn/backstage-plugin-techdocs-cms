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
import Box from '@material-ui/core/Box';
import FormControl from '@material-ui/core/FormControl';
import MenuItem from '@material-ui/core/MenuItem';
import Select from '@material-ui/core/Select';
import Tab from '@material-ui/core/Tab';
import Tabs from '@material-ui/core/Tabs';
import { FriendlyDiff } from './FriendlyDiff';
import { SourceDiff } from './SourceDiff';

/** One side of a comparison. */
export interface CompareVersion {
  id: string;
  label: string;
  content: string;
}

/**
 * A diff with a "Friendly" (rendered) and "Source" tab, and a picker for
 * which two versions to compare (e.g. draft vs. published, published vs. MR,
 * draft vs. MR).
 */
export function DiffViewer(props: {
  versions: CompareVersion[];
  /** Ids of the default before/after versions. */
  initial?: [string, string];
  markdownExtensions?: string[];
}) {
  const { versions } = props;
  const [view, setView] = useState<'friendly' | 'source'>('friendly');
  const [layout, setLayout] = useState<'split' | 'unified'>('split');
  const [beforeId, setBeforeId] = useState(
    props.initial?.[0] ?? versions[0]?.id,
  );
  const [afterId, setAfterId] = useState(
    props.initial?.[1] ?? versions[1]?.id ?? versions[0]?.id,
  );
  const before = versions.find(v => v.id === beforeId) ?? versions[0];
  const after =
    versions.find(v => v.id === afterId) ?? versions[versions.length - 1];
  if (!before || !after) return null;
  const picker = (value: string, set: (v: string) => void, label: string) => (
    <FormControl size="small">
      <Select
        value={value}
        onChange={e => set(String(e.target.value))}
        inputProps={{ 'aria-label': label }}
      >
        {versions.map(v => (
          <MenuItem key={v.id} value={v.id}>
            {v.label}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
  return (
    <Box>
      <Box
        display="flex"
        alignItems="center"
        flexWrap="wrap"
        style={{ gap: 8 }}
      >
        <Tabs
          value={view}
          onChange={(_e, v) => setView(v)}
          indicatorColor="primary"
        >
          <Tab value="friendly" label="What changed" />
          <Tab value="source" label="Markdown" />
        </Tabs>
        <Box flex={1} />
        {versions.length > 2 && (
          <>
            {picker(before.id, setBeforeId, 'Compare from')}
            <span>→</span>
            {picker(after.id, setAfterId, 'Compare to')}
          </>
        )}
        {view === 'source' && (
          <Select
            value={layout}
            onChange={e => setLayout(e.target.value as 'split')}
            inputProps={{ 'aria-label': 'Layout' }}
          >
            <MenuItem value="split">Side by side</MenuItem>
            <MenuItem value="unified">Inline</MenuItem>
          </Select>
        )}
      </Box>
      <Box mt={2}>
        {view === 'friendly' ? (
          <FriendlyDiff
            before={before.content}
            after={after.content}
            markdownExtensions={props.markdownExtensions}
          />
        ) : (
          <SourceDiff
            before={before.content}
            after={after.content}
            layout={layout}
          />
        )}
      </Box>
    </Box>
  );
}
