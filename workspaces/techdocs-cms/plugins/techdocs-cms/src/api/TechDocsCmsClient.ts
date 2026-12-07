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
import {
  createApiRef,
  DiscoveryApi,
  FetchApi,
} from '@backstage/core-plugin-api';
import { ScmAuthApi } from '@backstage/integration-react';
import { ResponseError } from '@backstage/errors';
import {
  ChangeSet,
  ChangeSetSummary,
  CreateChangeSetRequest,
  DocsProject,
  InflightInfo,
  LintIssue,
  LintRequest,
  PageSource,
  PresenceRequest,
  SaveChangeSetRequest,
  SaveChangeSetResponse,
  SaveConflictResponse,
  LOCAL_SCM_HOST,
  SCM_TOKEN_HEADER,
  StageFilesRequest,
  TechDocsCmsApi,
  UploadAssetRequest,
  UploadAssetResponse,
} from '@backstage-community/plugin-techdocs-cms-common';

/**
 * API ref for the TechDocs CMS client.
 *
 * @public
 */
export const techdocsCmsApiRef = createApiRef<TechDocsCmsApi>({
  id: 'plugin.techdocs-cms.service',
});

/**
 * The user must sign in to the SCM (with write scope) before this action.
 *
 * @public
 */
export class ScmSignInRequiredError extends Error {
  readonly name = 'ScmSignInRequiredError';
  constructor(readonly host: string) {
    super(`Sign in to ${host} to continue`);
  }
}

/**
 * A save or stage was refused (HTTP 409); `body` says why.
 *
 * @public
 */
export class SaveConflictError extends Error {
  readonly name = 'SaveConflictError';
  constructor(readonly body: SaveConflictResponse) {
    super(`Save conflict: ${body.error}`);
  }
}

type TokenMode = 'none' | 'optional' | 'required';

const enc = encodeURIComponent;

/**
 * Talks to the TechDocs CMS backend. Attaches the user's own SCM token
 * (from `ScmAuthApi`, with write scope) to writes and to reads of MR
 * content; the backend never stores it.
 *
 * @public
 */
export class TechDocsCmsClient implements TechDocsCmsApi {
  private readonly hostsByEntity = new Map<string, string>();
  private readonly hostsByChangeSet = new Map<string, string>();

  constructor(
    private readonly options: {
      discoveryApi: DiscoveryApi;
      fetchApi: FetchApi;
      scmAuthApi: ScmAuthApi;
    },
  ) {}

  private async token(
    host: string,
    mode: TokenMode,
  ): Promise<string | undefined> {
    if (mode === 'none') return undefined;
    // Local folders have no sign-in; the backend ignores the value.
    if (host === LOCAL_SCM_HOST) return LOCAL_SCM_HOST;
    try {
      const { token } = await this.options.scmAuthApi.getCredentials({
        url: `https://${host}`,
        additionalScope: { repoWrite: true },
        optional: mode === 'optional',
      });
      if (token) return token;
    } catch (e) {
      if (mode === 'optional') return undefined;
      throw new ScmSignInRequiredError(host);
    }
    if (mode === 'required') throw new ScmSignInRequiredError(host);
    return undefined;
  }

  private async request<T>(
    path: string,
    init: { method?: string; body?: unknown } = {},
    scm?: { host?: string; mode: TokenMode },
  ): Promise<T> {
    const base = await this.options.discoveryApi.getBaseUrl('techdocs-cms');
    const send = async () => {
      const headers: Record<string, string> = {};
      if (init.body !== undefined) headers['Content-Type'] = 'application/json';
      if (scm?.host) {
        const token = await this.token(scm.host, scm.mode);
        if (token) headers[SCM_TOKEN_HEADER] = token;
      }
      return this.options.fetchApi.fetch(`${base}${path}`, {
        method: init.method ?? 'GET',
        headers,
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      });
    };

    let res = await send();
    // An expired SCM token: ScmAuth refreshes on the next call, so retry once.
    if (res.status === 401 && scm?.host && scm.mode !== 'none') {
      res = await send();
    }
    if (res.status === 409) {
      throw new SaveConflictError((await res.json()) as SaveConflictResponse);
    }
    if (res.status === 401 && scm?.host) {
      throw new ScmSignInRequiredError(scm.host);
    }
    if (!res.ok) {
      const error = await ResponseError.fromResponse(res);
      // Show the backend's reason ("Docs of … are read-only") rather than
      // the generic "Request failed with 403 Forbidden".
      const reason = error.body?.error?.message;
      if (reason) error.message = reason;
      throw error;
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  private async hostForEntity(entityRef: string): Promise<string | undefined> {
    if (!this.hostsByEntity.has(entityRef)) await this.getProject(entityRef);
    return this.hostsByEntity.get(entityRef);
  }

  private async hostForChangeSet(id: string): Promise<string | undefined> {
    if (!this.hostsByChangeSet.has(id)) await this.getChangeSet(id);
    return this.hostsByChangeSet.get(id);
  }

  private remember<T extends ChangeSet | ChangeSetSummary>(cs: T): T {
    this.hostsByChangeSet.set(cs.id, cs.host);
    return cs;
  }

  async getProject(entityRef: string): Promise<DocsProject> {
    const project = await this.request<DocsProject>(
      `/entities/${enc(entityRef)}/project`,
      {},
      { host: this.hostsByEntity.get(entityRef), mode: 'optional' },
    );
    if (project.source) this.hostsByEntity.set(entityRef, project.source.host);
    project.changeSets.forEach(cs => this.remember(cs));
    return project;
  }

  async getPage(
    entityRef: string,
    path: string,
    options: { ref?: string } = {},
  ): Promise<PageSource> {
    const q = new URLSearchParams({ path });
    if (options.ref) q.set('ref', options.ref);
    return this.request(
      `/entities/${enc(entityRef)}/pages?${q}`,
      {},
      options.ref
        ? { host: await this.hostForEntity(entityRef), mode: 'required' }
        : undefined,
    );
  }

  async listChangeSets(entityRef: string): Promise<ChangeSetSummary[]> {
    const list = await this.request<ChangeSetSummary[]>(
      `/entities/${enc(entityRef)}/changesets`,
    );
    return list.map(cs => this.remember(cs));
  }

  async listMyChangeSets(): Promise<ChangeSetSummary[]> {
    const list = await this.request<ChangeSetSummary[]>('/me/changesets');
    return list.map(cs => this.remember(cs));
  }

  async createChangeSet(
    entityRef: string,
    request: CreateChangeSetRequest = {},
  ): Promise<ChangeSet> {
    return this.remember(
      await this.request<ChangeSet>(`/entities/${enc(entityRef)}/changesets`, {
        method: 'POST',
        body: request,
      }),
    );
  }

  async getChangeSet(id: string): Promise<ChangeSet> {
    return this.remember(
      await this.request<ChangeSet>(`/changesets/${enc(id)}`),
    );
  }

  async stageFiles(id: string, request: StageFilesRequest): Promise<ChangeSet> {
    return this.remember(
      await this.request<ChangeSet>(`/changesets/${enc(id)}/files`, {
        method: 'PUT',
        body: request,
      }),
    );
  }

  async saveChangeSet(
    id: string,
    request: SaveChangeSetRequest,
  ): Promise<SaveChangeSetResponse> {
    const res = await this.request<SaveChangeSetResponse>(
      `/changesets/${enc(id)}/save`,
      { method: 'POST', body: request },
      { host: await this.hostForChangeSet(id), mode: 'required' },
    );
    this.remember(res.changeSet);
    return res;
  }

  async markReady(id: string): Promise<ChangeSet> {
    return this.request(
      `/changesets/${enc(id)}/ready`,
      { method: 'POST' },
      { host: await this.hostForChangeSet(id), mode: 'required' },
    );
  }

  async discardChangeSet(id: string): Promise<void> {
    await this.request(
      `/changesets/${enc(id)}`,
      { method: 'DELETE' },
      { host: await this.hostForChangeSet(id), mode: 'required' },
    );
  }

  async uploadAsset(
    id: string,
    request: UploadAssetRequest,
  ): Promise<UploadAssetResponse> {
    return this.request(`/changesets/${enc(id)}/assets`, {
      method: 'POST',
      body: request,
    });
  }

  async getInflight(entityRef: string, paths: string[]): Promise<InflightInfo> {
    const q = new URLSearchParams();
    paths.forEach(p => q.append('paths', p));
    return this.request(`/entities/${enc(entityRef)}/inflight?${q}`);
  }

  async getInflightPage(
    entityRef: string,
    mrId: string,
    path: string,
  ): Promise<PageSource> {
    return this.request(
      `/entities/${enc(entityRef)}/inflight/${enc(mrId)}/pages?path=${enc(
        path,
      )}`,
      {},
      { host: await this.hostForEntity(entityRef), mode: 'required' },
    );
  }

  async heartbeat(request: PresenceRequest): Promise<void> {
    await this.request('/presence', { method: 'POST', body: request });
  }

  async lint(request: LintRequest): Promise<LintIssue[]> {
    return this.request('/lint', { method: 'POST', body: request });
  }

  async getDictionary(lang: string): Promise<{ aff: string; dic: string }> {
    return this.request(`/dictionaries/${enc(lang)}`);
  }
}
