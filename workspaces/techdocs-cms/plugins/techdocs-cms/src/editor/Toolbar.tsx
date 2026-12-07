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
import { ReactNode, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { makeStyles } from '@material-ui/core/styles';
import Button from '@material-ui/core/Button';
import Divider from '@material-ui/core/Divider';
import IconButton from '@material-ui/core/IconButton';
import Menu from '@material-ui/core/Menu';
import MenuItem from '@material-ui/core/MenuItem';
import Tooltip from '@material-ui/core/Tooltip';
import ToggleButton from '@material-ui/lab/ToggleButton';
import ToggleButtonGroup from '@material-ui/lab/ToggleButtonGroup';
import FormatBoldIcon from '@material-ui/icons/FormatBold';
import FormatItalicIcon from '@material-ui/icons/FormatItalic';
import StrikethroughSIcon from '@material-ui/icons/StrikethroughS';
import CodeIcon from '@material-ui/icons/Code';
import LinkIcon from '@material-ui/icons/Link';
import ImageIcon from '@material-ui/icons/Image';
import FormatListBulletedIcon from '@material-ui/icons/FormatListBulleted';
import FormatListNumberedIcon from '@material-ui/icons/FormatListNumbered';
import AddIcon from '@material-ui/icons/Add';
import UndoIcon from '@material-ui/icons/Undo';
import RedoIcon from '@material-ui/icons/Redo';
import type { CmsInsertItem } from './blocks';

const useStyles = makeStyles(theme => ({
  bar: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: theme.spacing(0.5),
    padding: theme.spacing(0.5, 1),
    borderBottom: `1px solid ${theme.palette.divider}`,
    background: theme.palette.background.paper,
    position: 'sticky',
    top: 0,
    zIndex: 2,
  },
  spacer: { flex: 1 },
}));

export type EditorMode = 'visual' | 'source';

export function Toolbar(props: {
  editor: Editor | null;
  items: CmsInsertItem[];
  mode: EditorMode;
  onModeChange(mode: EditorMode): void;
  onInsertLink(): void;
  onInsertImage?(): void;
  readOnly?: boolean;
}) {
  const classes = useStyles();
  const { editor, items, mode, readOnly } = props;
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            bold: e.isActive('bold'),
            italic: e.isActive('italic'),
            strike: e.isActive('strike'),
            code: e.isActive('code'),
            link: e.isActive('link'),
            bullet: e.isActive('bulletList'),
            ordered: e.isActive('orderedList'),
            table: e.isActive('table'),
            heading:
              [1, 2, 3, 4].find(l => e.isActive('heading', { level: l })) ?? 0,
            canUndo: e.can().undo(),
            canRedo: e.can().redo(),
          }
        : undefined,
  });
  const visual = mode === 'visual' && editor && !readOnly;

  const mark = (
    name: string,
    active: boolean | undefined,
    icon: ReactNode,
    run: () => void,
    key: string,
  ) => (
    <Tooltip title={`${name} (${key})`} key={name}>
      <span>
        <IconButton
          size="small"
          aria-label={name}
          aria-pressed={Boolean(active)}
          color={active ? 'primary' : 'default'}
          onClick={run}
        >
          {icon}
        </IconButton>
      </span>
    </Tooltip>
  );

  return (
    <div className={classes.bar} role="toolbar" aria-label="Formatting">
      {visual && (
        <>
          <IconButton
            size="small"
            aria-label="Undo"
            disabled={!state?.canUndo}
            onClick={() => editor.chain().focus().undo().run()}
          >
            <UndoIcon fontSize="small" />
          </IconButton>
          <IconButton
            size="small"
            aria-label="Redo"
            disabled={!state?.canRedo}
            onClick={() => editor.chain().focus().redo().run()}
          >
            <RedoIcon fontSize="small" />
          </IconButton>
          <Divider orientation="vertical" flexItem />
          <select
            aria-label="Text style"
            value={state?.heading ?? 0}
            onChange={e => {
              const level = Number(e.target.value);
              if (level)
                editor
                  .chain()
                  .focus()
                  .setHeading({ level: level as 1 })
                  .run();
              else editor.chain().focus().setParagraph().run();
            }}
          >
            <option value={0}>Text</option>
            <option value={1}>Heading 1</option>
            <option value={2}>Heading 2</option>
            <option value={3}>Heading 3</option>
            <option value={4}>Heading 4</option>
          </select>
          {mark(
            'Bold',
            state?.bold,
            <FormatBoldIcon fontSize="small" />,
            () => editor.chain().focus().toggleBold().run(),
            'Ctrl+B',
          )}
          {mark(
            'Italic',
            state?.italic,
            <FormatItalicIcon fontSize="small" />,
            () => editor.chain().focus().toggleItalic().run(),
            'Ctrl+I',
          )}
          {mark(
            'Strikethrough',
            state?.strike,
            <StrikethroughSIcon fontSize="small" />,
            () => editor.chain().focus().toggleStrike().run(),
            'Ctrl+Shift+S',
          )}
          {mark(
            'Inline code',
            state?.code,
            <CodeIcon fontSize="small" />,
            () => editor.chain().focus().toggleCode().run(),
            'Ctrl+E',
          )}
          {mark(
            'Link',
            state?.link,
            <LinkIcon fontSize="small" />,
            props.onInsertLink,
            'Ctrl+K',
          )}
          {props.onInsertImage &&
            mark(
              'Image',
              false,
              <ImageIcon fontSize="small" />,
              props.onInsertImage,
              'paste or drop',
            )}
          <Divider orientation="vertical" flexItem />
          {mark(
            'Bulleted list',
            state?.bullet,
            <FormatListBulletedIcon fontSize="small" />,
            () => editor.chain().focus().toggleBulletList().run(),
            'Ctrl+Shift+8',
          )}
          {mark(
            'Numbered list',
            state?.ordered,
            <FormatListNumberedIcon fontSize="small" />,
            () => editor.chain().focus().toggleOrderedList().run(),
            'Ctrl+Shift+7',
          )}
          <Button
            size="small"
            startIcon={<AddIcon />}
            onClick={e => setAnchor(e.currentTarget)}
            aria-haspopup="menu"
          >
            Insert
          </Button>
          <Menu
            anchorEl={anchor}
            open={Boolean(anchor)}
            onClose={() => setAnchor(null)}
          >
            {items.map(item => (
              <MenuItem
                key={item.id}
                onClick={() => {
                  setAnchor(null);
                  item.run(editor);
                }}
              >
                {item.label}
              </MenuItem>
            ))}
          </Menu>
          {state?.table && (
            <>
              <Divider orientation="vertical" flexItem />
              <Button
                size="small"
                onClick={() => editor.chain().focus().addRowAfter().run()}
              >
                + Row
              </Button>
              <Button
                size="small"
                onClick={() => editor.chain().focus().addColumnAfter().run()}
              >
                + Column
              </Button>
              <Button
                size="small"
                onClick={() => editor.chain().focus().deleteRow().run()}
              >
                − Row
              </Button>
              <Button
                size="small"
                onClick={() => editor.chain().focus().deleteColumn().run()}
              >
                − Column
              </Button>
              <Button
                size="small"
                onClick={() => editor.chain().focus().deleteTable().run()}
              >
                Delete table
              </Button>
            </>
          )}
        </>
      )}
      <span className={classes.spacer} />
      <ToggleButtonGroup
        size="small"
        exclusive
        value={mode}
        onChange={(_e, v) => v && props.onModeChange(v)}
        aria-label="Editor mode"
      >
        <ToggleButton value="visual" aria-label="Visual">
          Visual
        </ToggleButton>
        <ToggleButton value="source" aria-label="Markdown source">
          Markdown
        </ToggleButton>
      </ToggleButtonGroup>
    </div>
  );
}
