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

/**
 * Markdown extensions that the `techdocs-core` MkDocs plugin enables on its
 * own, so a site using it gets them without listing them in `mkdocs.yml`.
 *
 * Source: mkdocs-techdocs-core `core.py`.
 *
 * @public
 */
export const TECHDOCS_CORE_MARKDOWN_EXTENSIONS: readonly string[] = [
  'admonition',
  'abbr',
  'attr_list',
  'def_list',
  'codehilite',
  'toc',
  'footnotes',
  'tables',
  'markdown_inline_graphviz',
  'plantuml_markdown',
  'mdx_truly_sane_lists',
  'pymdownx.arithmatex',
  'pymdownx.betterem',
  'pymdownx.caret',
  'pymdownx.critic',
  'pymdownx.details',
  'pymdownx.emoji',
  'pymdownx.inlinehilite',
  'pymdownx.magiclink',
  'pymdownx.mark',
  'pymdownx.smartsymbols',
  'pymdownx.superfences',
  'pymdownx.highlight',
  'pymdownx.tabbed',
  'pymdownx.tasklist',
  'pymdownx.tilde',
];

/**
 * Nav file name `literate-nav` uses when `nav_file` is not set.
 *
 * @public
 */
export const LITERATE_NAV_DEFAULT_FILE = 'SUMMARY.md';

/**
 * Docs directory MkDocs uses when `docs_dir` is not set.
 *
 * @public
 */
export const MKDOCS_DEFAULT_DOCS_DIR = 'docs';
