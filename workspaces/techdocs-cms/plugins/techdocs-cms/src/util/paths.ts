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
import type { DocsProject } from '@backstage-community/plugin-techdocs-cms-common';

const trimSlashes = (p: string) => p.replace(/^\/+|\/+$/g, '');

/**
 * Finds the source file of a TechDocs reader page, e.g. `guides/faq/` ->
 * `docs/guides/faq.md` or `docs/guides/faq/index.md`. Falls back to the
 * docs index page.
 */
export function readerPathToSource(
  project: DocsProject,
  readerPath: string,
): string {
  const docsDir = project.profile.docsDir;
  const prefix = docsDir ? `${docsDir}/` : '';
  const files = new Set(project.files.map(f => f.path));
  const page = trimSlashes(decodeURIComponent(readerPath.split('#')[0]));
  const candidates = page
    ? [
        `${prefix}${page}.md`,
        `${prefix}${page}/index.md`,
        `${prefix}${page}/README.md`,
        `${prefix}${page.replace(/\.html$/, '')}.md`,
      ]
    : [`${prefix}index.md`, `${prefix}README.md`];
  return candidates.find(c => files.has(c)) ?? candidates[0];
}

/** The reader-relative URL path of a source file (MkDocs `use_directory_urls`). */
export function sourceToReaderPath(
  project: DocsProject,
  sourcePath: string,
): string {
  const docsDir = project.profile.docsDir;
  const prefix = docsDir ? `${docsDir}/` : '';
  const rel = sourcePath.startsWith(prefix)
    ? sourcePath.slice(prefix.length)
    : sourcePath;
  const noExt = rel.replace(/\.md$/i, '');
  if (noExt === 'index' || noExt === 'README') return '';
  const dir = noExt.replace(/\/(index|README)$/, '');
  return `${dir}/`;
}

/** Builds the TechDocs reader URL path for an entity page. */
export function readerUrl(entityRef: string, readerPath: string): string {
  const [kind, rest] = entityRef.split(':');
  const [namespace, name] = rest.split('/');
  return `/docs/${namespace}/${kind}/${name}/${readerPath}`;
}

/** Parses `kind:namespace/name` (lower-cased) from URL params. */
export function entityRefFromParams(params: {
  namespace?: string;
  kind?: string;
  name?: string;
}): string {
  return `${params.kind}:${params.namespace}/${params.name}`.toLowerCase();
}

/** Docs-relative path of a repo path. */
export function docsRelative(project: DocsProject, path: string): string {
  const prefix = project.profile.docsDir ? `${project.profile.docsDir}/` : '';
  return path.startsWith(prefix) ? path.slice(prefix.length) : path;
}

/** Repo path of a docs-relative path. */
export function docsAbsolute(project: DocsProject, rel: string): string {
  const prefix = project.profile.docsDir ? `${project.profile.docsDir}/` : '';
  return `${prefix}${rel}`;
}
