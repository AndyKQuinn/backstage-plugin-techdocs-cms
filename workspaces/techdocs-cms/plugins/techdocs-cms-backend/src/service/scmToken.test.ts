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
import { getUserScmCredentials, requireUserScmCredentials } from './scmToken';

const req = (headers: Record<string, string>) =>
  ({ header: (name: string) => headers[name.toLowerCase()] } as any);

describe('scm token', () => {
  it('reads the header', () => {
    expect(
      getUserScmCredentials(req({ 'x-techdocs-cms-scm-token': ' t ' })),
    ).toEqual({
      kind: 'user',
      token: 't',
    });
  });

  it('requires it when asked', () => {
    expect(() => requireUserScmCredentials(req({}))).toThrow(
      'scm-token-required',
    );
  });
});
