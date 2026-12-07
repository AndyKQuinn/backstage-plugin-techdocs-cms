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
import { InputError } from '@backstage/errors';
import type { ScmProvider } from '@backstage-community/plugin-techdocs-cms-node';

/** The SCM providers registered by backend modules. */
export class ScmRegistry {
  constructor(private readonly providers: ScmProvider[]) {}

  forHost(host: string): ScmProvider | undefined {
    return this.providers.find(p => p.supportsHost(host));
  }

  requireForHost(host: string): ScmProvider {
    const provider = this.forHost(host);
    if (!provider) throw new InputError(`No SCM provider for host ${host}`);
    return provider;
  }

  all(): ScmProvider[] {
    return this.providers;
  }
}
