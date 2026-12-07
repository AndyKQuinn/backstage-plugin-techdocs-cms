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
import { makeStyles } from '@material-ui/core/styles';
import Box from '@material-ui/core/Box';
import FormControlLabel from '@material-ui/core/FormControlLabel';
import Paper from '@material-ui/core/Paper';
import Radio from '@material-ui/core/Radio';
import RadioGroup from '@material-ui/core/RadioGroup';
import TextField from '@material-ui/core/TextField';
import Typography from '@material-ui/core/Typography';
import type {
  ConflictChoice,
  MergeChunk,
} from '@backstage-community/plugin-techdocs-cms-common';

const useStyles = makeStyles(theme => ({
  hunk: { padding: theme.spacing(2), margin: theme.spacing(2, 0) },
  side: {
    flex: 1,
    fontFamily: 'monospace',
    fontSize: '0.8rem',
    whiteSpace: 'pre-wrap',
    padding: theme.spacing(1),
    borderRadius: 4,
    minHeight: 40,
  },
  theirs: {
    background: 'rgba(56, 139, 253, 0.1)',
    border: '1px solid rgba(56,139,253,0.4)',
  },
  mine: {
    background: 'rgba(46, 160, 67, 0.1)',
    border: '1px solid rgba(46,160,67,0.4)',
  },
  context: {
    color: theme.palette.text.secondary,
    fontFamily: 'monospace',
    fontSize: '0.75rem',
    whiteSpace: 'pre-wrap',
  },
}));

export type ChoiceState = ConflictChoice | undefined;

type Option = 'mine' | 'theirs' | 'both' | 'custom';
const optionOf = (c: ChoiceState): Option | '' => {
  if (!c) return '';
  return typeof c === 'string' ? c : 'custom';
};

/** Lists each conflicting part with "keep mine / theirs / both / edit". */
export function ConflictResolver(props: {
  chunks: MergeChunk[];
  choices: ChoiceState[];
  onChange(choices: ChoiceState[]): void;
}) {
  const classes = useStyles();
  const conflicts = props.chunks.filter(c => c.kind === 'conflict');
  const set = (i: number, c: ChoiceState) => {
    const next = [...props.choices];
    next[i] = c;
    props.onChange(next);
  };
  let ci = -1;
  return (
    <div>
      <Typography variant="body2" gutterBottom>
        {conflicts.length} part{conflicts.length > 1 ? 's' : ''} changed both in
        the published docs and in your draft. Choose what to keep for each.
      </Typography>
      {props.chunks.map((chunk, k) => {
        if (chunk.kind === 'ok') {
          const lines = chunk.lines;
          if (!lines.length) return null;
          const shown =
            lines.length > 4
              ? [...lines.slice(0, 2), '…', ...lines.slice(-2)]
              : lines;
          return (
            <div key={k} className={classes.context}>
              {shown.join('\n')}
            </div>
          );
        }
        ci++;
        const i = ci;
        const choice = props.choices[i];
        const mine = chunk.mine.join('\n');
        const theirs = chunk.theirs.join('\n');
        return (
          <Paper key={k} variant="outlined" className={classes.hunk}>
            <Typography variant="subtitle2">
              Change {i + 1} of {conflicts.length}
            </Typography>
            <Box display="flex" style={{ gap: 12 }} my={1}>
              <Box flex={1}>
                <Typography variant="caption">Published now</Typography>
                <div className={`${classes.side} ${classes.theirs}`}>
                  {theirs || '(removed)'}
                </div>
              </Box>
              <Box flex={1}>
                <Typography variant="caption">Your version</Typography>
                <div className={`${classes.side} ${classes.mine}`}>
                  {mine || '(removed)'}
                </div>
              </Box>
            </Box>
            <RadioGroup
              row
              aria-label={`Resolution for change ${i + 1}`}
              value={optionOf(choice)}
              onChange={e => {
                const v = e.target.value as Option;
                set(i, v === 'custom' ? { custom: mine } : v);
              }}
            >
              <FormControlLabel
                value="mine"
                control={<Radio />}
                label="Keep mine"
              />
              <FormControlLabel
                value="theirs"
                control={<Radio />}
                label="Keep published"
              />
              <FormControlLabel
                value="both"
                control={<Radio />}
                label="Keep both"
              />
              <FormControlLabel
                value="custom"
                control={<Radio />}
                label="Edit"
              />
            </RadioGroup>
            {typeof choice === 'object' && choice && (
              <TextField
                multiline
                fullWidth
                variant="outlined"
                minRows={3}
                value={choice.custom}
                onChange={e => set(i, { custom: e.target.value })}
                InputProps={{
                  style: { fontFamily: 'monospace', fontSize: '0.8rem' },
                }}
                inputProps={{ 'aria-label': `Edited text for change ${i + 1}` }}
              />
            )}
          </Paper>
        );
      })}
    </div>
  );
}
