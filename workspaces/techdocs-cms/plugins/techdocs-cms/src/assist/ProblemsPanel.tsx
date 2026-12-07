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
import type { Editor } from '@tiptap/core';
import List from '@material-ui/core/List';
import ListItem from '@material-ui/core/ListItem';
import ListItemIcon from '@material-ui/core/ListItemIcon';
import ListItemText from '@material-ui/core/ListItemText';
import Typography from '@material-ui/core/Typography';
import SpellcheckIcon from '@material-ui/icons/Spellcheck';
import LinkOffIcon from '@material-ui/icons/LinkOff';
import WarningIcon from '@material-ui/icons/ReportProblemOutlined';
import type { Problem } from './lint';
import { findText } from './prose';

const ICONS = {
  spelling: SpellcheckIcon,
  link: LinkOffIcon,
  lint: WarningIcon,
};

/** Spelling, link and lint problems; click one to jump to it. */
export function ProblemsPanel(props: {
  problems: Problem[];
  editor: Editor | null;
  note?: string;
}) {
  const { problems, editor } = props;
  const jump = (p: Problem) => {
    if (!editor) return;
    const range =
      p.from !== undefined
        ? { from: p.from, to: p.to! }
        : findText(editor.state.doc, p.context ?? '');
    if (!range) return;
    editor.chain().focus().setTextSelection(range).scrollIntoView().run();
  };
  return (
    <>
      {props.note && (
        <Typography variant="caption" color="textSecondary">
          {props.note}
        </Typography>
      )}
      {problems.length === 0 ? (
        <Typography variant="body2" color="textSecondary">
          No problems found.
        </Typography>
      ) : (
        <List dense>
          {problems.map((p, i) => {
            const Icon = ICONS[p.kind];
            return (
              <ListItem key={i} button onClick={() => jump(p)}>
                <ListItemIcon style={{ minWidth: 32 }}>
                  <Icon fontSize="small" />
                </ListItemIcon>
                <ListItemText
                  primary={p.message}
                  secondary={
                    [p.rule, p.line ? `line ${p.line}` : undefined]
                      .filter(Boolean)
                      .join(' · ') || undefined
                  }
                />
              </ListItem>
            );
          })}
        </List>
      )}
    </>
  );
}
