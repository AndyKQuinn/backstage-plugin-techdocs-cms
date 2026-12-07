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
  BackstageCredentials,
  LoggerService,
  SchedulerService,
} from '@backstage/backend-plugin-api';
import { parseEntityRef, stringifyEntityRef } from '@backstage/catalog-model';
import { InputError, NotAllowedError, NotFoundError } from '@backstage/errors';
import type { EventsService } from '@backstage/plugin-events-node';
import type {
  InflightInfo,
  InflightMrSummary,
  PageSource,
  PresenceRequest,
} from '@backstage-community/plugin-techdocs-cms-common';
import {
  ScmAccessDeniedError,
  ScmCredentials,
  ScmMergeRequest,
  ScmProvider,
  ScmRepoRef,
  ScmWebhookEvent,
} from '@backstage-community/plugin-techdocs-cms-node';
import { CmsSettings } from '../config';
import { CmsStore } from '../database/CmsStore';
import { DocsProjectService } from './DocsProjectService';
import { ScmRegistry } from './ScmRegistry';

const MAX_PATHS_PER_MR = 1000;
/** How long a first-ever index of a repo may hold up a response. */
const INITIAL_INDEX_WAIT_MS = 10_000;
const CMS_MARKER = '<!-- techdocs-cms -->';

const DAY = 24 * 60 * 60 * 1000;

function toSummary(mr: ScmMergeRequest, paths: string[]): InflightMrSummary {
  return {
    id: mr.id,
    iid: mr.iid,
    title: mr.title,
    author: mr.author,
    url: mr.webUrl,
    draft: mr.draft,
    updatedAt: mr.updatedAt,
    paths: paths.slice(0, MAX_PATHS_PER_MR),
    fromCms: mr.description.includes(CMS_MARKER),
  };
}

/**
 * Keeps an index of open merge requests per docs repository and answers
 * "what's pending on this page?". Webhooks update it as events arrive; a
 * cluster-locked task reconciles active repos; stale entries refresh when a
 * page is opened.
 */
export class InflightService {
  private readonly refreshing = new Map<string, Promise<void>>();

  constructor(
    private readonly deps: {
      store: CmsStore;
      registry: ScmRegistry;
      projects: DocsProjectService;
      settings: CmsSettings;
      logger: LoggerService;
      now?: () => number;
    },
  ) {}

  private now() {
    return this.deps.now?.() ?? Date.now();
  }

  async start(options: {
    scheduler: SchedulerService;
    events?: EventsService;
  }): Promise<void> {
    await options.scheduler.scheduleTask({
      id: 'techdocs-cms-reconcile-inflight',
      scope: 'global',
      frequency: this.deps.settings.reconcileInterval,
      timeout: { minutes: 30 },
      initialDelay: { minutes: 1 },
      fn: () => this.reconcileActiveRepos(),
    });
    await options.scheduler.scheduleTask({
      id: 'techdocs-cms-presence-cleanup',
      scope: 'global',
      frequency: { minutes: 10 },
      timeout: { minutes: 1 },
      fn: async () => {
        await this.deps.store.deletePresenceBefore(
          new Date(this.now() - this.deps.settings.presenceTtlSeconds * 1000),
        );
      },
    });

    const topics = [
      ...new Set(this.deps.registry.all().flatMap(p => p.webhookTopics ?? [])),
    ];
    if (options.events && topics.length) {
      await options.events.subscribe({
        id: 'techdocs-cms',
        topics,
        onEvent: async params => {
          for (const provider of this.deps.registry.all()) {
            const event = provider.parseWebhook?.(
              params.topic,
              params.eventPayload,
            );
            if (event && provider.supportsHost(event.repo.host)) {
              await this.handleWebhook(provider, event).catch(e =>
                this.deps.logger.warn(
                  `Failed to handle ${params.topic} event: ${e.message}`,
                ),
              );
            }
          }
        },
      });
    }
  }

  /** Re-reads all open MRs of a repository into the index. */
  async refreshRepo(provider: ScmProvider, repo: ScmRepoRef): Promise<void> {
    const key = `${repo.host}/${repo.repo}`;
    const running = this.refreshing.get(key);
    if (running) return running;
    const task = (async () => {
      const creds: ScmCredentials = { kind: 'service' };
      const mrs = await provider.listOpenMergeRequests(repo, creds);
      const summaries: InflightMrSummary[] = [];
      for (const mr of mrs) {
        const paths = await provider.getMergeRequestPaths(repo, mr.iid, creds);
        summaries.push(toSummary(mr, paths));
      }
      await this.deps.store.replaceRepoMergeRequests(
        repo.host,
        repo.repo,
        summaries,
      );
      await this.reconcileChangeSets(
        provider,
        repo,
        new Set(mrs.map(m => m.iid)),
      );
    })().finally(() => this.refreshing.delete(key));
    this.refreshing.set(key, task);
    return task;
  }

  /** Marks CMS change sets whose MR is no longer open as merged or closed. */
  private async reconcileChangeSets(
    provider: ScmProvider,
    repo: ScmRepoRef,
    openIids: Set<number>,
  ) {
    const active = await this.deps.store.listChangeSets({
      host: repo.host,
      repo: repo.repo,
      statuses: ['active'],
    });
    for (const cs of active) {
      if (!cs.mergeRequest || openIids.has(cs.mergeRequest.iid)) continue;
      const mr = await provider.getMergeRequest(repo, cs.mergeRequest.iid, {
        kind: 'service',
      });
      if (mr && mr.state !== 'open') {
        await this.deps.store.updateChangeSet(cs.id, {
          status: mr.state === 'merged' ? 'merged' : 'closed',
        });
      }
    }
  }

  async reconcileActiveRepos(): Promise<void> {
    const since = new Date(
      this.now() - this.deps.settings.activeRepoDays * DAY,
    );
    const repos = await this.deps.store.listActiveRepos(since);
    for (const repo of repos) {
      const provider = this.deps.registry.forHost(repo.host);
      if (!provider) continue;
      try {
        await this.refreshRepo(provider, repo);
      } catch (e) {
        this.deps.logger.warn(
          `Failed to reconcile merge requests of ${repo.host}/${repo.repo}: ${
            (e as Error).message
          }`,
        );
      }
    }
  }

  async handleWebhook(
    provider: ScmProvider,
    event: ScmWebhookEvent,
  ): Promise<void> {
    const { store } = this.deps;
    const repo = event.repo;
    if (event.type === 'merge-request') {
      const mrId = `${repo.host}/${repo.repo}!${event.iid}`;
      const csId = await store.findChangeSetByMergeRequest(
        repo.host,
        repo.repo,
        event.iid,
      );
      if (event.action === 'merge' || event.action === 'close') {
        await store.removeMergeRequest(mrId);
        if (csId) {
          await store.updateChangeSet(csId, {
            status: event.action === 'merge' ? 'merged' : 'closed',
          });
        }
        return;
      }
      const mr = await provider.getMergeRequest(repo, event.iid, {
        kind: 'service',
      });
      if (!mr || mr.state !== 'open') {
        await store.removeMergeRequest(mr?.id ?? mrId);
        return;
      }
      const paths = await provider.getMergeRequestPaths(repo, event.iid, {
        kind: 'service',
      });
      await store.upsertMergeRequest(
        repo.host,
        repo.repo,
        toSummary(mr, paths),
      );
      return;
    }
    // Push: if it hit the default branch, change sets touching those paths
    // are now out of date.
    const repository = await provider.getRepository(repo, { kind: 'service' });
    if (event.branch !== repository.defaultBranch) return;
    const ids = await store.findActiveChangeSetsTouching(
      repo.host,
      repo.repo,
      event.paths,
    );
    await store.markOutOfDate(ids);
  }

  /** Called after a CMS save so the new MR shows up without waiting for a webhook. */
  async recordCmsMergeRequest(
    repo: ScmRepoRef,
    mr: ScmMergeRequest,
    paths: string[],
  ): Promise<void> {
    await this.deps.store.upsertMergeRequest(repo.host, repo.repo, {
      ...toSummary(mr, paths),
      fromCms: true,
    });
  }

  async getInflight(
    entityRef: string,
    paths: string[],
    credentials: BackstageCredentials,
  ): Promise<InflightInfo> {
    const source = await this.deps.projects.resolveSource(
      entityRef,
      credentials,
    );
    const presenceSince = new Date(
      this.now() - this.deps.settings.presenceTtlSeconds * 1000,
    );
    const presence = await this.deps.store.listPresence(
      stringifyEntityRef(source.entity),
      presenceSince,
    );
    if (source.kind !== 'scm') {
      return { byPath: {}, nav: [], presence, refreshing: false };
    }
    const { provider, repo } = source;
    const snapshot = await this.deps.projects.getSnapshot(source, {
      kind: 'service',
    });

    let refreshing = false;
    const state = await this.deps.store.getIndexState(repo.host, repo.repo);
    const age = state?.lastIndexedAt
      ? this.now() - state.lastIndexedAt.getTime()
      : Infinity;
    if (age > this.deps.settings.inflightTtlMs) {
      const task = this.refreshRepo(provider, repo).catch(e =>
        this.deps.logger.warn(
          `MR refresh of ${repo.repo} failed: ${e.message}`,
        ),
      );
      if (!state?.lastIndexedAt) {
        await Promise.race([
          task,
          new Promise(r => setTimeout(r, INITIAL_INDEX_WAIT_MS)),
        ]);
        refreshing = this.refreshing.has(`${repo.host}/${repo.repo}`);
      } else {
        refreshing = true;
      }
    }
    await this.deps.store.recordActivity(repo.host, repo.repo);

    const hideBefore =
      this.now() - this.deps.settings.hideDraftsAfterDays * DAY;
    const visible = (
      await this.deps.store.listMergeRequests(repo.host, repo.repo)
    ).filter(
      mr => !(mr.draft && new Date(mr.updatedAt).getTime() < hideBefore),
    );
    const userRef = (credentials.principal as { userEntityRef?: string })
      .userEntityRef;
    const own = userRef
      ? new Set(
          (
            await this.deps.store.listChangeSets({
              userRef,
              host: repo.host,
              repo: repo.repo,
            })
          )
            .map(cs => cs.mergeRequest?.iid)
            .filter((x): x is number => x !== undefined),
        )
      : new Set<number>();
    const others = visible.filter(mr => !own.has(mr.iid));

    const byPath: Record<string, InflightMrSummary[]> = {};
    for (const path of paths) {
      byPath[path] = others.filter(mr => mr.paths.includes(path));
    }
    const navPaths = [snapshot.mkdocsPath, snapshot.profile.navFile].filter(
      Boolean,
    );
    const nav = others.filter(mr => mr.paths.some(p => navPaths.includes(p)));
    return { byPath, nav, presence, refreshing };
  }

  /** Reads an MR's version of a page with the viewer's own token. */
  async getInflightPage(
    entityRef: string,
    mrId: string,
    path: string,
    credentials: BackstageCredentials,
    userCreds: Extract<ScmCredentials, { kind: 'user' }>,
  ): Promise<PageSource> {
    const source = await this.deps.projects.requireScmSource(
      entityRef,
      credentials,
    );
    const { provider, repo } = source;
    const m = /!(\d+)$/.exec(mrId);
    if (!m || !mrId.startsWith(`${repo.host}/${repo.repo}!`)) {
      throw new InputError('Merge request does not belong to these docs');
    }
    const snapshot = await this.deps.projects.getSnapshot(source, {
      kind: 'service',
    });
    if (!this.deps.projects.isDocsPath(snapshot, source.rootDir, path)) {
      throw new NotAllowedError(`${path} is not part of the docs site`);
    }
    let mr: ScmMergeRequest | undefined;
    try {
      mr = await provider.getMergeRequest(repo, Number(m[1]), userCreds);
    } catch (e) {
      if (
        e instanceof ScmAccessDeniedError ||
        (e as { status?: number }).status === 403 ||
        (e as { status?: number }).status === 404
      ) {
        throw new NotAllowedError(
          "You don't have access to this change in the SCM",
        );
      }
      throw e;
    }
    if (!mr) throw new NotFoundError('Merge request not found');
    const from = mr.sourceRepo ?? repo;
    const file = await provider.readFile(
      from,
      path,
      mr.headSha ?? mr.sourceBranch,
      userCreds,
    );
    if (!file)
      throw new NotFoundError(`${path} does not exist in this merge request`);
    return {
      path,
      content: file.content,
      blobSha: file.blobSha,
      ref: mr.headSha ?? mr.sourceBranch,
    };
  }

  async heartbeat(
    credentials: BackstageCredentials,
    request: PresenceRequest,
    displayName?: string,
  ): Promise<void> {
    const userRef = (credentials.principal as { userEntityRef?: string })
      .userEntityRef;
    if (!userRef) throw new NotAllowedError('Only users have presence');
    const entityRef = stringifyEntityRef(parseEntityRef(request.entityRef));
    if (request.leaving) {
      await this.deps.store.leave(userRef, entityRef, request.path);
      return;
    }
    await this.deps.store.heartbeat({
      userRef,
      entityRef,
      path: request.path,
      ...(displayName ? { displayName } : {}),
    });
  }
}
