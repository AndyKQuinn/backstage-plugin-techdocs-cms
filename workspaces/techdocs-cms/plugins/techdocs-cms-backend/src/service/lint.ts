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
import type { LintIssue } from '@backstage-community/plugin-techdocs-cms-common';
import { lint } from 'markdownlint/sync';

/**
 * Runs markdownlint on one page. It runs here rather than in the browser
 * because its Node-only config loader makes app bundlers warn.
 */
export async function lintMarkdown(
  markdown: string,
  config: Record<string, unknown>,
): Promise<LintIssue[]> {
  const result = lint({ strings: { page: markdown }, config: config as any });
  return (result.page ?? []).map(r => ({
    line: r.lineNumber,
    rule: r.ruleNames[0],
    message: `${r.ruleDescription}${
      r.errorDetail ? ` (${r.errorDetail})` : ''
    }`,
  }));
}
