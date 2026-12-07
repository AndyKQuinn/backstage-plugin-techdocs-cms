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
import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import { Extension } from '@tiptap/core';
import { ReactRenderer } from '@tiptap/react';
import Suggestion, { SuggestionProps } from '@tiptap/suggestion';
import Paper from '@material-ui/core/Paper';
import List from '@material-ui/core/List';
import ListItem from '@material-ui/core/ListItem';
import ListItemText from '@material-ui/core/ListItemText';
import { CmsInsertItem, matchItems } from './blocks';

type MenuHandle = { onKeyDown(e: KeyboardEvent): boolean };

const SlashMenuList = forwardRef<MenuHandle, SuggestionProps<CmsInsertItem>>(
  (props, ref) => {
    const [index, setIndex] = useState(0);
    useEffect(() => setIndex(0), [props.items]);
    useImperativeHandle(ref, () => ({
      onKeyDown(e) {
        if (!props.items.length) return false;
        if (e.key === 'ArrowDown') {
          setIndex(i => (i + 1) % props.items.length);
          return true;
        }
        if (e.key === 'ArrowUp') {
          setIndex(i => (i + props.items.length - 1) % props.items.length);
          return true;
        }
        if (e.key === 'Enter') {
          props.command(props.items[index]);
          return true;
        }
        return false;
      },
    }));
    if (!props.items.length) return null;
    return (
      <Paper
        elevation={4}
        style={{ maxHeight: 320, overflowY: 'auto', minWidth: 240 }}
      >
        <List dense role="listbox" aria-label="Insert block">
          {props.items.map((item, i) => (
            <ListItem
              key={item.id}
              button
              selected={i === index}
              role="option"
              aria-selected={i === index}
              onMouseDown={e => {
                e.preventDefault();
                props.command(item);
              }}
            >
              <ListItemText primary={item.label} />
            </ListItem>
          ))}
        </List>
      </Paper>
    );
  },
);

/** The `/` command menu. */
export function createSlashCommand(getItems: () => CmsInsertItem[]) {
  return Extension.create({
    name: 'cmsSlashCommand',
    addProseMirrorPlugins() {
      return [
        // eslint-disable-next-line new-cap
        Suggestion<CmsInsertItem>({
          editor: this.editor,
          char: '/',
          allowSpaces: false,
          items: ({ query }) => matchItems(getItems(), query).slice(0, 12),
          command: ({ editor, range, props }) => {
            editor.chain().focus().deleteRange(range).run();
            props.run(editor);
          },
          render: () => {
            let renderer: ReactRenderer<MenuHandle> | undefined;
            let host: HTMLDivElement | undefined;
            const place = (props: SuggestionProps<CmsInsertItem>) => {
              const rect = props.clientRect?.();
              if (!rect || !host) return;
              host.style.left = `${rect.left + window.scrollX}px`;
              host.style.top = `${rect.bottom + window.scrollY + 4}px`;
            };
            return {
              onStart: props => {
                renderer = new ReactRenderer(SlashMenuList, {
                  props,
                  editor: props.editor,
                });
                host = document.createElement('div');
                host.style.position = 'absolute';
                host.style.zIndex = '1500';
                host.appendChild(renderer.element);
                document.body.appendChild(host);
                place(props);
              },
              onUpdate: props => {
                renderer?.updateProps(props);
                place(props);
              },
              onKeyDown: ({ event }) => {
                if (event.key === 'Escape') {
                  host?.remove();
                  return true;
                }
                return renderer?.ref?.onKeyDown(event) ?? false;
              },
              onExit: () => {
                host?.remove();
                renderer?.destroy();
              },
            };
          },
        }),
      ];
    },
  });
}
