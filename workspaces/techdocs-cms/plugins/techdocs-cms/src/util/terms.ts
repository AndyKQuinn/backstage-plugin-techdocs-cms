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

/** How a code host names its review requests. */
export interface ReviewTerms {
  /** e.g. "merge request" or "pull request". */
  name: string;
  /** e.g. "!12" or "#12". */
  ref(iid: number): string;
}

const GITLAB: ReviewTerms = { name: 'merge request', ref: n => `!${n}` };
const GITHUB: ReviewTerms = { name: 'pull request', ref: n => `#${n}` };

/** Terms for a provider type (`github`, `gitlab`), from `project.source.provider`. */
export function reviewTerms(provider: string | undefined): ReviewTerms {
  return provider === 'github' ? GITHUB : GITLAB;
}

/** Terms guessed from a review request URL, when the provider isn't known. */
export function reviewTermsForUrl(url: string | undefined): ReviewTerms {
  return url && /\/pull\/\d+/.test(url) ? GITHUB : GITLAB;
}

/** Upper-cases the first letter. */
export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
