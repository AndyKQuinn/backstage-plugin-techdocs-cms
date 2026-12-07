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
import { parse as parseYaml } from 'yaml';
import type {
  DocsProject,
  TechDocsCmsApi,
} from '@backstage-community/plugin-techdocs-cms-common';

/** A problem shown in the Problems panel. */
export interface Problem {
  kind: 'spelling' | 'lint' | 'link';
  line?: number;
  message: string;
  rule?: string;
  /** Text to find in the editor when jumping to the problem. */
  context?: string;
  /** Editor range, when known. */
  from?: number;
  to?: number;
}

/**
 * Rules that misfire on MkDocs Markdown: admonition and tab bodies are
 * indented four spaces, nav lists use four-space indents, and long lines and
 * inline HTML are normal in docs.
 */
export const MKDOCS_LINT_DEFAULTS: Record<string, unknown> = {
  default: true,
  MD007: { indent: 4 },
  MD013: false,
  MD033: false,
  MD041: false,
  MD046: false,
};

/** markdownlint config from the repo, or the MkDocs-friendly defaults. */
export function lintConfig(
  configFiles: DocsProject['configFiles'],
): Record<string, unknown> {
  const f = configFiles.find(c =>
    /(^|\/)\.markdownlint\.(json|ya?ml)$/.test(c.path),
  );
  if (!f) return MKDOCS_LINT_DEFAULTS;
  try {
    const parsed = f.path.endsWith('.json')
      ? JSON.parse(f.content)
      : parseYaml(f.content);
    return parsed && typeof parsed === 'object' ? parsed : MKDOCS_LINT_DEFAULTS;
  } catch {
    return MKDOCS_LINT_DEFAULTS;
  }
}

/** Lints a page with markdownlint, which runs on the backend. */
export async function lintMarkdown(
  api: Pick<TechDocsCmsApi, 'lint'>,
  markdown: string,
  config: Record<string, unknown>,
): Promise<Problem[]> {
  const issues = await api.lint({ markdown, config });
  const lines = markdown.split(/\r?\n/);
  return issues.map(r => ({
    kind: 'lint' as const,
    line: r.line,
    rule: r.rule,
    message: r.message,
    context: lines[r.line - 1]
      ?.replace(/^[\s#>*+-]+|\d+\.\s/g, '')
      .slice(0, 60),
  }));
}
