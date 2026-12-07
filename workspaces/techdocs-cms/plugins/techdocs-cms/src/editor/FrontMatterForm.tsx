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
import { Document, isSeq, parseDocument } from 'yaml';
import Accordion from '@material-ui/core/Accordion';
import AccordionSummary from '@material-ui/core/AccordionSummary';
import AccordionDetails from '@material-ui/core/AccordionDetails';
import Checkbox from '@material-ui/core/Checkbox';
import FormControlLabel from '@material-ui/core/FormControlLabel';
import Grid from '@material-ui/core/Grid';
import Link from '@material-ui/core/Link';
import TextField from '@material-ui/core/TextField';
import Typography from '@material-ui/core/Typography';
import ExpandMoreIcon from '@material-ui/icons/ExpandMore';

/**
 * Sets (or removes, for empty values) a top-level key while keeping the
 * rest of the YAML, including comments, as it was.
 */
export function setFrontMatterField(
  yaml: string,
  key: string,
  value: unknown,
): string {
  const doc = yaml.trim() ? parseDocument(yaml) : new Document({});
  const empty =
    value === undefined ||
    value === '' ||
    value === null ||
    (Array.isArray(value) && value.length === 0);
  if (empty) doc.delete(key);
  else doc.set(key, value);
  const out = doc.toString({ lineWidth: 0 });
  return out.trim() === '{}' ? '' : out;
}

function readFields(yaml: string) {
  try {
    const doc = parseDocument(yaml || '{}');
    if (doc.errors.length) return undefined;
    const js = (doc.toJS() ?? {}) as Record<string, unknown>;
    const hide = doc.get('hide');
    return {
      title: typeof js.title === 'string' ? js.title : '',
      description: typeof js.description === 'string' ? js.description : '',
      tags: Array.isArray(js.tags) ? js.tags.map(String) : [],
      hide: isSeq(hide) ? (hide.toJSON() as string[]) : [],
    };
  } catch {
    return undefined;
  }
}

const HIDE_OPTIONS = [
  ['navigation', 'Hide navigation'],
  ['toc', 'Hide table of contents'],
];

/** Page settings stored in the page's YAML front matter. */
export function FrontMatterForm(props: {
  yaml: string;
  readOnly?: boolean;
  onChange(yaml: string): void;
}) {
  const { yaml, onChange, readOnly } = props;
  const fields = useMemo(() => readFields(yaml), [yaml]);
  const [raw, setRaw] = useState(false);
  const set = (key: string, value: unknown) =>
    onChange(setFrontMatterField(yaml, key, value));
  const showRaw = raw || !fields;
  return (
    <Accordion variant="outlined" defaultExpanded={false}>
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Typography variant="body2">
          Page settings{fields?.title ? ` · ${fields.title}` : ''}
        </Typography>
      </AccordionSummary>
      <AccordionDetails style={{ display: 'block' }}>
        {showRaw ? (
          <TextField
            id="cms-front-matter-yaml"
            label="Front matter (YAML)"
            multiline
            fullWidth
            minRows={4}
            variant="outlined"
            value={yaml}
            disabled={readOnly}
            error={!fields}
            helperText={
              fields
                ? undefined
                : 'This YAML has errors; fix it to use the form.'
            }
            onChange={e => onChange(e.target.value)}
            InputProps={{ style: { fontFamily: 'monospace' } }}
          />
        ) : (
          <Grid container spacing={2}>
            <Grid item xs={12} md={6}>
              <TextField
                id="cms-front-matter-title"
                label="Title"
                fullWidth
                value={fields.title}
                disabled={readOnly}
                onChange={e => set('title', e.target.value)}
              />
            </Grid>
            <Grid item xs={12} md={6}>
              <TextField
                id="cms-front-matter-tags"
                label="Tags (comma separated)"
                fullWidth
                value={fields.tags.join(', ')}
                disabled={readOnly}
                onChange={e =>
                  set(
                    'tags',
                    e.target.value
                      .split(',')
                      .map(t => t.trim())
                      .filter(Boolean),
                  )
                }
              />
            </Grid>
            <Grid item xs={12}>
              <TextField
                id="cms-front-matter-description"
                label="Description"
                fullWidth
                value={fields.description}
                disabled={readOnly}
                onChange={e => set('description', e.target.value)}
              />
            </Grid>
            <Grid item xs={12}>
              {HIDE_OPTIONS.map(([key, label]) => (
                <FormControlLabel
                  key={key}
                  label={label}
                  control={
                    <Checkbox
                      checked={fields.hide.includes(key)}
                      disabled={readOnly}
                      onChange={e =>
                        set(
                          'hide',
                          e.target.checked
                            ? [...fields.hide, key]
                            : fields.hide.filter(h => h !== key),
                        )
                      }
                    />
                  }
                />
              ))}
            </Grid>
          </Grid>
        )}
        {fields && (
          <Link
            component="button"
            variant="caption"
            onClick={() => setRaw(!raw)}
          >
            {showRaw ? 'Use form' : 'Edit YAML'}
          </Link>
        )}
      </AccordionDetails>
    </Accordion>
  );
}
