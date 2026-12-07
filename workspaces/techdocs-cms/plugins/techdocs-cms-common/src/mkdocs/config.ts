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
import { Document, parseDocument, type ScalarTag } from 'yaml';
import type { FeatureProfile, NavStrategy } from '../types';
import {
  LITERATE_NAV_DEFAULT_FILE,
  MKDOCS_DEFAULT_DOCS_DIR,
  TECHDOCS_CORE_MARKDOWN_EXTENSIONS,
} from './constants';

/**
 * A tag MkDocs configs use that we keep as an opaque value. Without these,
 * `yaml` only warns about unknown tags, but declaring them keeps the
 * original tag when the document is written back.
 */
const opaqueTag = (tag: string): ScalarTag => ({
  tag,
  resolve: (str: string) => str,
});

const MKDOCS_TAGS = ['!ENV', '!relative', '!include'].map(opaqueTag);

/**
 * A loaded `mkdocs.yml`: the editable YAML document plus a plain object view.
 *
 * @public
 */
export interface MkdocsConfig {
  /** The YAML document; edit it to write `nav:` changes with comments intact. */
  document: Document;
  /** Plain JS view. Tagged values become strings. */
  value: Record<string, unknown>;
  /** Parse warnings, e.g. unknown `!!python/...` tags. */
  warnings: string[];
}

/**
 * Parses `mkdocs.yml`, tolerating MkDocs-specific YAML tags. Never throws for
 * unknown tags; throws only for YAML that cannot be parsed at all.
 *
 * @public
 */
export function loadMkdocsConfig(text: string): MkdocsConfig {
  const document = parseDocument(text, {
    customTags: MKDOCS_TAGS,
    keepSourceTokens: false,
    prettyErrors: false,
    uniqueKeys: false,
  });
  if (document.errors.length) {
    throw new Error(
      `Invalid mkdocs.yml: ${document.errors.map(e => e.message).join('; ')}`,
    );
  }
  const raw = document.toJS({ maxAliasCount: 100 });
  const value =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return {
    document,
    value,
    warnings: document.warnings.map(w => w.message),
  };
}

/**
 * MkDocs lists plugins and extensions either as names or as single-key maps
 * of name to options.
 */
function namedEntries(
  list: unknown,
): Array<{ name: string; options: Record<string, unknown> }> {
  if (!Array.isArray(list)) {
    if (list && typeof list === 'object') {
      return Object.entries(list as Record<string, unknown>).map(
        ([name, options]) => ({
          name,
          options: (options as Record<string, unknown>) ?? {},
        }),
      );
    }
    return [];
  }
  return list.flatMap(item => {
    if (typeof item === 'string') return [{ name: item, options: {} }];
    if (item && typeof item === 'object') {
      return Object.entries(item as Record<string, unknown>).map(
        ([name, options]) => ({
          name,
          options:
            options && typeof options === 'object'
              ? (options as Record<string, unknown>)
              : {},
        }),
      );
    }
    return [];
  });
}

const join = (...parts: string[]) =>
  parts
    .filter(Boolean)
    .join('/')
    .replace(/\/+/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/\.\//g, '/')
    .replace(/\/$/, '');

/**
 * A custom detector that adds flags to a feature profile.
 *
 * @public
 */
export type FeatureDetector = (input: {
  config: Record<string, unknown>;
  profile: FeatureProfile;
}) => Record<string, unknown> | undefined;

/**
 * Works out which editor and navigation features a docs site uses.
 *
 * @param options - `mkdocsPath` is the repo-relative path of `mkdocs.yml`;
 *   `mkdocsText` is its contents, or undefined if it doesn't exist.
 * @public
 */
export function buildFeatureProfile(options: {
  mkdocsPath: string;
  mkdocsText?: string;
  detectors?: FeatureDetector[];
}): FeatureProfile {
  const rootDir = options.mkdocsPath.includes('/')
    ? options.mkdocsPath.slice(0, options.mkdocsPath.lastIndexOf('/'))
    : '';
  const config =
    options.mkdocsText === undefined
      ? {}
      : loadMkdocsConfig(options.mkdocsText).value;

  const docsDir = join(
    rootDir,
    typeof config.docs_dir === 'string'
      ? config.docs_dir
      : MKDOCS_DEFAULT_DOCS_DIR,
  );

  const plugins = namedEntries(
    options.mkdocsText === undefined ? ['techdocs-core'] : config.plugins,
  );
  const pluginNames = plugins.map(p => p.name);

  const extensions = new Set(
    namedEntries(config.markdown_extensions).map(e => e.name),
  );
  if (pluginNames.includes('techdocs-core')) {
    TECHDOCS_CORE_MARKDOWN_EXTENSIONS.forEach(e => extensions.add(e));
  }

  let navStrategy: NavStrategy = 'implicit';
  let navFile: string | undefined;
  const literateNav = plugins.find(p => p.name === 'literate-nav');
  if (literateNav) {
    navStrategy = 'literate-nav';
    const file =
      typeof literateNav.options.nav_file === 'string'
        ? literateNav.options.nav_file
        : LITERATE_NAV_DEFAULT_FILE;
    navFile = join(docsDir, file);
  } else if (pluginNames.includes('awesome-pages')) {
    navStrategy = 'awesome-pages';
    navFile = join(docsDir, '.pages');
  } else if (Array.isArray(config.nav)) {
    navStrategy = 'mkdocs-nav';
    navFile = options.mkdocsPath;
  }

  const navEditable =
    navStrategy !== 'awesome-pages' && !pluginNames.includes('monorepo');

  const profile: FeatureProfile = {
    markdownExtensions: [...extensions],
    plugins: pluginNames,
    navStrategy,
    navEditable,
    ...(navFile ? { navFile } : {}),
    docsDir,
    mkdocsPath: options.mkdocsPath,
    ...(typeof config.site_name === 'string'
      ? { siteName: config.site_name }
      : {}),
    configMissing: options.mkdocsText === undefined,
    custom: {},
  };

  for (const detect of options.detectors ?? []) {
    Object.assign(profile.custom, detect({ config, profile }) ?? {});
  }
  return profile;
}
