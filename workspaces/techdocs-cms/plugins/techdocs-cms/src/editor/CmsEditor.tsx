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
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnyExtension, Editor, Extension, InputRule } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import CodeMirror from '@uiw/react-codemirror';
import { markdown as markdownLang } from '@codemirror/lang-markdown';
import { EditorView } from '@codemirror/view';
import { makeStyles } from '@material-ui/core/styles';
import Alert from '@material-ui/lab/Alert';
import {
  FeatureProfile,
  MdDocument,
  parseDocument,
  serializeDocument,
} from '@backstage-community/plugin-techdocs-cms-common';
import { availableItems, CmsInsertItem } from './blocks';
import { FrontMatterForm } from './FrontMatterForm';
import { EditorModel, fromEditorJson, toEditorModel } from './model';
import { nodeViews } from './nodeViews';
import { createNormalizer } from './normalize';
import { createCmsExtensions } from './schema';
import { createSlashCommand } from './slashMenu';
import { EditorMode, Toolbar } from './Toolbar';

export const useProseStyles = makeStyles(theme => ({
  canvas: {
    maxWidth: 860,
    margin: '0 auto',
    padding: theme.spacing(3, 4, 12),
    fontSize: '0.95rem',
    lineHeight: 1.6,
    '& .ProseMirror': { outline: 'none', minHeight: 400 },
    '& h1': { fontSize: '2em', fontWeight: 300, margin: '0 0 1.25em' },
    '& h2': { fontSize: '1.5625em', fontWeight: 300, margin: '1.6em 0 0.64em' },
    '& h3': { fontSize: '1.25em', fontWeight: 400, margin: '1.6em 0 0.8em' },
    '& h4': { fontSize: '1em', fontWeight: 700, margin: '1em 0' },
    '& a': { color: theme.palette.primary.main },
    '& code': {
      background: theme.palette.action.hover,
      borderRadius: 3,
      padding: '0 0.3em',
      fontSize: '0.85em',
    },
    '& blockquote': {
      borderLeft: `4px solid ${theme.palette.divider}`,
      margin: 0,
      paddingLeft: theme.spacing(2),
      color: theme.palette.text.secondary,
    },
    '& table': { borderCollapse: 'collapse', margin: theme.spacing(2, 0) },
    '& th, & td': {
      border: `1px solid ${theme.palette.divider}`,
      padding: theme.spacing(0.5, 1.5),
      minWidth: 60,
      verticalAlign: 'top',
    },
    '& th': { background: theme.palette.action.hover, fontWeight: 700 },
    '& ul[data-type="taskList"]': {
      listStyle: 'none',
      paddingLeft: theme.spacing(1),
      '& li': { display: 'flex', gap: theme.spacing(1) },
    },
    '& img': { maxWidth: '100%' },
    '& .ProseMirror-selectednode': {
      outline: `2px solid ${theme.palette.primary.light}`,
    },
    '& .cms-misspelled': {
      textDecoration: 'underline wavy #e53935',
      textDecorationSkipInk: 'none',
    },
    '& .cms-lint': { background: 'rgba(255, 193, 7, 0.25)' },
    '& .cms-broken-link': { textDecoration: 'underline wavy #ff9800' },
  },
}));

/** Options for adding images. */
export interface ImageUploader {
  (file: File): Promise<{ src: string } | undefined>;
}

export interface CmsEditorProps {
  path: string;
  content: string;
  profile: FeatureProfile;
  readOnly?: boolean;
  onChange(markdown: string): void;
  onSave?(): void;
  /** Called with the Tiptap editor once it exists (outline, jumps, decorations). */
  onEditor?(editor: Editor | null): void;
  /** Opens the link picker; resolves with the href or undefined. */
  pickLink?(current?: string): Promise<string | undefined>;
  uploadImage?: ImageUploader;
  resolveImageSrc?(src: string): string;
  customExtensions?: AnyExtension[];
  customItems?: CmsInsertItem[];
  /** Extra extensions such as spellcheck and lint decorations. */
  assistExtensions?: AnyExtension[];
}

const promptLink = async (current?: string) =>
  // eslint-disable-next-line no-alert
  window.prompt('Link to (URL or page path)', current ?? '') ?? undefined;

function imageFiles(list: FileList | null | undefined): File[] {
  return Array.from(list ?? []).filter(f => f.type.startsWith('image/'));
}

/**
 * The visual page editor (Tiptap) with a Markdown source mode. Writes
 * Markdown out through the block model so untouched parts stay byte-identical.
 */
export function CmsEditor(props: CmsEditorProps) {
  const classes = useProseStyles();
  const { profile, readOnly, onChange } = props;
  const [mode, setMode] = useState<EditorMode>('visual');
  const [source, setSource] = useState(props.content);
  const [parseError, setParseError] = useState<string>();
  const [doc, setDoc] = useState<MdDocument>();
  const [frontMatter, setFrontMatter] = useState<string>('');
  const modelRef = useRef<EditorModel>();
  const propsRef = useRef(props);
  propsRef.current = props;

  const items = useMemo(
    () => availableItems(profile, props.customItems),
    [profile, props.customItems],
  );
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const extensions = useMemo(() => {
    const base = createCmsExtensions({
      overrides: nodeViews,
      extra: [...(props.customExtensions ?? [])],
      resolveImageSrc: src => propsRef.current.resolveImageSrc?.(src) ?? src,
    });
    const behaviour = Extension.create({
      name: 'cmsBehaviour',
      addKeyboardShortcuts() {
        return {
          'Mod-s': () => {
            propsRef.current.onSave?.();
            return true;
          },
          'Mod-k': () => {
            insertLink();
            return true;
          },
        };
      },
      addInputRules() {
        return [
          new InputRule({
            find: /^!!!\s$/,
            handler: ({ range, chain }) => {
              chain()
                .deleteRange(range)
                .insertContent({
                  type: 'admonition',
                  attrs: { kind: 'note' },
                  content: [{ type: 'paragraph' }],
                })
                .run();
            },
          }),
        ];
      },
    });
    return [
      ...base,
      behaviour,
      createSlashCommand(() => itemsRef.current),
      ...(props.assistExtensions ?? []),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.customExtensions, props.assistExtensions]);

  const normalize = useMemo(() => createNormalizer(extensions), [extensions]);

  /** Parses Markdown into the block model; undefined on failure. */
  const parse = useCallback(
    (text: string) => {
      try {
        const parsed = parseDocument(text, {
          markdownExtensions: profile.markdownExtensions,
        });
        setParseError(undefined);
        return parsed;
      } catch (e) {
        setParseError((e as Error).message);
        return undefined;
      }
    },
    [profile.markdownExtensions],
  );

  // (Re)load when the page changes.
  useEffect(() => {
    const parsed = parse(props.content);
    setSource(props.content);
    setDoc(parsed);
    setFrontMatter(parsed?.frontMatter?.yaml ?? '');
    setMode(parsed ? 'visual' : 'source');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.path]);

  const model = useMemo(() => {
    if (!doc) return undefined;
    const m = toEditorModel(doc, normalize);
    modelRef.current = m;
    return m;
  }, [doc, normalize]);

  const fmRef = useRef(frontMatter);
  fmRef.current = frontMatter;

  const serialize = useCallback((editor: Editor) => {
    const m = modelRef.current;
    if (!m) return undefined;
    const out = fromEditorJson(m, editor.getJSON());
    const baseFm = m.base.frontMatter;
    const yaml = fmRef.current;
    let fm = baseFm;
    if (!yaml.trim()) fm = undefined;
    else if (!baseFm || baseFm.yaml !== yaml)
      fm = { ...baseFm, yaml, dirty: true };
    return serializeDocument({ ...out, frontMatter: fm });
  }, []);

  const timer = useRef<ReturnType<typeof setTimeout>>();
  const editor = useEditor(
    {
      extensions,
      content: model?.json,
      editable: !readOnly,
      immediatelyRender: true,
      shouldRerenderOnTransaction: false,
      editorProps: {
        attributes: { 'aria-label': 'Page content', spellcheck: 'false' },
        handlePaste: (_view, event) => {
          const files = imageFiles(event.clipboardData?.files);
          if (!files.length || !propsRef.current.uploadImage) return false;
          insertImages(files);
          return true;
        },
        handleDrop: (_view, event) => {
          const files = imageFiles((event as DragEvent).dataTransfer?.files);
          if (!files.length || !propsRef.current.uploadImage) return false;
          insertImages(files);
          return true;
        },
      },
      onUpdate: ({ editor: e }) => {
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          const md = serialize(e as Editor);
          if (md !== undefined) onChange(md);
        }, 250);
      },
    },
    [model],
  );

  useEffect(() => {
    props.onEditor?.(mode === 'visual' ? editor : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, mode]);
  useEffect(() => {
    // Don't emit an update: that would look like an edit and start a save.
    editor?.setEditable(!readOnly, false);
  }, [editor, readOnly]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const editorRef = useRef(editor);
  editorRef.current = editor;

  async function insertLink() {
    const e = editorRef.current;
    if (!e) return;
    const current = e.getAttributes('link').href as string | undefined;
    const href = await (propsRef.current.pickLink ?? promptLink)(current);
    if (href === undefined) return;
    if (!href) {
      e.chain().focus().extendMarkRange('link').unsetLink().run();
      return;
    }
    if (e.state.selection.empty && !current) {
      e.chain()
        .focus()
        .insertContent({
          type: 'text',
          text: href,
          marks: [{ type: 'link', attrs: { href } }],
        })
        .run();
    } else {
      e.chain().focus().extendMarkRange('link').setLink({ href }).run();
    }
  }

  async function insertImages(files: File[]) {
    const upload = propsRef.current.uploadImage;
    const e = editorRef.current;
    if (!upload || !e) return;
    for (const file of files) {
      const result = await upload(file);
      if (!result) continue;
      const alt =
        // eslint-disable-next-line no-alert
        window.prompt(
          'Describe the image for people who can’t see it (alt text)',
          '',
        ) ?? '';
      e.chain()
        .focus()
        .insertContent({ type: 'image', attrs: { src: result.src, alt } })
        .run();
    }
  }

  const pickImage = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => insertImages(imageFiles(input.files));
    input.click();
  };

  const switchMode = (next: EditorMode) => {
    if (next === mode) return;
    if (next === 'source') {
      const md = editor ? serialize(editor) : undefined;
      if (md !== undefined) setSource(md);
      setMode('source');
      return;
    }
    const parsed = parse(source);
    if (!parsed) return; // stay in source mode; the error is shown
    setDoc(parsed);
    setFrontMatter(parsed.frontMatter?.yaml ?? '');
    setMode('visual');
  };

  const onFrontMatter = (yaml: string) => {
    setFrontMatter(yaml);
    fmRef.current = yaml;
    if (editor) {
      const md = serialize(editor);
      if (md !== undefined) onChange(md);
    }
  };

  return (
    <div>
      <Toolbar
        editor={mode === 'visual' ? editor : null}
        items={items}
        mode={mode}
        readOnly={readOnly}
        onModeChange={switchMode}
        onInsertLink={insertLink}
        onInsertImage={props.uploadImage ? pickImage : undefined}
      />
      {parseError && (
        <Alert severity="warning">
          This page couldn’t be shown visually ({parseError}). You can still
          edit the Markdown.
        </Alert>
      )}
      {mode === 'visual' && model ? (
        <div className={classes.canvas}>
          <FrontMatterForm
            yaml={frontMatter}
            readOnly={readOnly}
            onChange={onFrontMatter}
          />
          <EditorContent editor={editor} />
        </div>
      ) : (
        <CodeMirror
          value={source}
          editable={!readOnly}
          extensions={[markdownLang(), EditorView.lineWrapping]}
          aria-label="Markdown source"
          onChange={value => {
            setSource(value);
            onChange(value);
          }}
          minHeight="500px"
        />
      )}
    </div>
  );
}
