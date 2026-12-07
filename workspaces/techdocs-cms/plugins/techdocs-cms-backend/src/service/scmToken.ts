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
import { AuthenticationError } from '@backstage/errors';
import { SCM_TOKEN_HEADER } from '@backstage-community/plugin-techdocs-cms-common';
import type { ScmCredentials } from '@backstage-community/plugin-techdocs-cms-node';
import type { Request } from 'express';

/** Error message the frontend reacts to by running the SCM OAuth flow. */
export const SCM_TOKEN_REQUIRED = 'scm-token-required';

/**
 * Reads the user's SCM token from the request. The token lives only for this
 * request: it is never stored or logged.
 */
export function getUserScmCredentials(
  req: Request,
): Extract<ScmCredentials, { kind: 'user' }> | undefined {
  const value = req.header(SCM_TOKEN_HEADER);
  if (!value || !value.trim()) return undefined;
  return { kind: 'user', token: value.trim() };
}

/** Like {@link getUserScmCredentials}, but responds 401 when missing. */
export function requireUserScmCredentials(
  req: Request,
): Extract<ScmCredentials, { kind: 'user' }> {
  const creds = getUserScmCredentials(req);
  if (!creds) throw new AuthenticationError(SCM_TOKEN_REQUIRED);
  return creds;
}
