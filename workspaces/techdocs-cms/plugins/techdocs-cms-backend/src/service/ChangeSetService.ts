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
  PermissionsService,
} from '@backstage/backend-plugin-api';
import {
  parseEntityRef,
  RELATION_OWNED_BY,
  stringifyEntityRef,
} from '@backstage/catalog-model';
import {
  AuthenticationError,
  InputError,
  NotAllowedError,
  NotFoundError,
} from '@backstage/errors';
import { SCM_TOKEN_REQUIRED } from './scmToken';
import {
  ChangeSet,
  ChangeSetSummary,
  CreateChangeSetRequest,
  FileConflict,
  mergeText,
  relativePath,
  SaveChangeSetRequest,
  SaveChangeSetResponse,
  SaveConflictResponse,
  StagedFileChange,
  StageFilesRequest,
  techdocsCmsAdminPermission,
  techdocsCmsEditPermission,
  techdocsCmsPageCreatePermission,
  UploadAssetRequest,
  UploadAssetResponse,
} from '@backstage-community/plugin-techdocs-cms-common';
import type {
  ScmCommitAction,
  ScmCredentials,
  ScmRepoRef,
} from '@backstage-community/plugin-techdocs-cms-node';
import { randomUUID } from 'crypto';
import { CmsSettings } from '../config';
import {
  ACTIVE_STATUSES,
  CmsStore,
  StoredChangeSet,
} from '../database/CmsStore';
import { DocsProjectService } from './DocsProjectService';
import type { InflightService } from './InflightService';
import { authorize, isAllowed } from './permissions';

type UserCreds = Extract<ScmCredentials, { kind: 'user' }>;

/** A save that can't go ahead; the router answers 409 with this body. */
export class SaveConflictError extends Error {
  readonly name = 'SaveConflictError';
  constructor(readonly body: SaveConflictResponse) {
    super(`Save conflict: ${body.error}`);
  }
}

/** Marker that identifies MRs created by the CMS. */
export const CMS_MARKER = '<!-- techdocs-cms -->';

function userRefOf(credentials: BackstageCredentials): string {
  const principal = credentials.principal as {
    type?: string;
    userEntityRef?: string;
  };
  if (principal.type !== 'user' || !principal.userEntityRef) {
    throw new NotAllowedError('Only users can edit docs');
  }
  return principal.userEntityRef;
}

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'docs-update';

const pageName = (path: string) =>
  path
    .split('/')
    .pop()!
    .replace(/\.md$/, '')
    .replace(/^index$/, 'Overview')
    .replace(/[-_]/g, ' ')
    .replace(/^./, c => c.toUpperCase());

/** Default commit message for the staged pages. */
export function defaultCommitMessage(paths: string[]): string {
  const pages = paths.filter(p => p.endsWith('.md')).map(pageName);
  return pages.length ? `docs: update ${pages.join(', ')}` : 'docs: update';
}

/**
 * Creates, stages, saves and discards change sets. Saving rebuilds the
 * branch as one commit on the latest upstream (never a git merge).
 */
export class ChangeSetService {
  constructor(
    private readonly deps: {
      store: CmsStore;
      projects: DocsProjectService;
      inflight: Pick<InflightService, 'recordCmsMergeRequest'>;
      settings: CmsSettings;
      permissions: PermissionsService;
      logger: LoggerService;
      appBaseUrl?: string;
    },
  ) {}

  private strip(cs: StoredChangeSet): ChangeSet {
    const { lastCmsCommitSha: _l, ...rest } = cs;
    return rest;
  }

  /** Loads a change set the caller owns (or can view as admin). */
  private async load(
    id: string,
    credentials: BackstageCredentials,
    options: { forWrite: boolean },
  ): Promise<StoredChangeSet> {
    const cs = await this.deps.store.getChangeSet(id);
    const userRef = userRefOf(credentials);
    if (!cs) throw new NotFoundError(`Change set ${id} not found`);
    if (cs.userRef !== userRef) {
      const admin =
        !options.forWrite &&
        (await isAllowed(
          this.deps.permissions,
          credentials,
          techdocsCmsAdminPermission,
        ));
      if (!admin) throw new NotFoundError(`Change set ${id} not found`);
    }
    return cs;
  }

  async get(id: string, credentials: BackstageCredentials): Promise<ChangeSet> {
    return this.strip(await this.load(id, credentials, { forWrite: false }));
  }

  async listForEntity(
    entityRef: string,
    credentials: BackstageCredentials,
  ): Promise<ChangeSetSummary[]> {
    const project = await this.deps.projects.getProject(entityRef, credentials);
    return project.changeSets;
  }

  async listMine(
    credentials: BackstageCredentials,
    options: { all?: boolean } = {},
  ): Promise<ChangeSetSummary[]> {
    if (options.all) {
      await authorize(
        this.deps.permissions,
        credentials,
        techdocsCmsAdminPermission,
      );
      const all = await this.deps.store.listChangeSets({});
      return all.map(({ lastCmsCommitSha: _l, ...cs }) => cs);
    }
    const mine = await this.deps.store.listChangeSets({
      userRef: userRefOf(credentials),
    });
    return mine.map(({ lastCmsCommitSha: _l, ...cs }) => cs);
  }

  /** Returns the user's active change set for the site, or creates one. */
  async create(
    entityRef: string,
    credentials: BackstageCredentials,
    request: CreateChangeSetRequest = {},
  ): Promise<ChangeSet> {
    const userRef = userRefOf(credentials);
    const source = await this.deps.projects.requireScmSource(
      entityRef,
      credentials,
    );
    const canonicalRef = stringifyEntityRef(source.entity);
    await authorize(
      this.deps.permissions,
      credentials,
      techdocsCmsEditPermission,
      canonicalRef,
    );
    const snapshot = await this.deps.projects.getSnapshot(source, {
      kind: 'service',
    });

    if (!request.separate) {
      const [active] = await this.deps.store.listChangeSets({
        userRef,
        host: source.repo.host,
        repo: source.repo.repo,
        mkdocsPath: snapshot.mkdocsPath,
        statuses: ACTIVE_STATUSES,
      });
      if (active)
        return this.strip((await this.deps.store.getChangeSet(active.id))!);
    }

    const username = parseEntityRef(userRef).name;
    const shortId = randomUUID().slice(0, 6);
    const branch = `${this.deps.settings.branchPrefix}/${slugify(
      username,
    )}/${slugify(request.title ?? 'docs-update')}-${shortId}`;
    const cs = await this.deps.store.createChangeSet({
      userRef,
      host: source.repo.host,
      repo: source.repo.repo,
      mkdocsPath: snapshot.mkdocsPath,
      entityRef: canonicalRef,
      strategy: this.deps.settings.strategy === 'branch' ? 'branch' : 'fork',
      branch,
      baseSha: snapshot.headSha,
      ...(request.title ? { title: request.title } : {}),
    });
    await this.deps.store.recordActivity(source.repo.host, source.repo.repo);
    return this.strip(cs);
  }

  async stage(
    id: string,
    credentials: BackstageCredentials,
    request: StageFilesRequest,
  ): Promise<ChangeSet> {
    const cs = await this.load(id, credentials, { forWrite: true });
    if (!ACTIVE_STATUSES.includes(cs.status)) {
      throw new InputError(`Change set is ${cs.status}`);
    }
    if (request.revision !== undefined && request.revision !== cs.revision) {
      throw new SaveConflictError({
        error: 'stale-revision',
        revision: cs.revision,
      });
    }
    const source = await this.deps.projects.requireScmSource(
      cs.entityRef,
      credentials,
    );
    const snapshot = await this.deps.projects.getSnapshot(source, {
      kind: 'service',
    });
    const existing = new Set(snapshot.files.map(f => f.path));
    for (const file of request.files) {
      const paths =
        file.action === 'move' ? [file.path, file.previousPath] : [file.path];
      for (const p of paths) {
        if (!this.deps.projects.isDocsPath(snapshot, source.rootDir, p)) {
          throw new NotAllowedError(`${p} is not part of the docs site`);
        }
      }
      const creates =
        (file.action === 'upsert' && !existing.has(file.path)) ||
        file.action === 'move';
      if (creates) {
        await authorize(
          this.deps.permissions,
          credentials,
          techdocsCmsPageCreatePermission,
          cs.entityRef,
        );
      }
    }
    await this.deps.store.stageFiles(
      cs.id,
      request.files as StagedFileChange[],
    );
    return this.strip((await this.deps.store.getChangeSet(cs.id))!);
  }

  private async resolveTarget(
    cs: StoredChangeSet,
    upstream: ScmRepoRef,
    provider: Awaited<
      ReturnType<DocsProjectService['requireScmSource']>
    >['provider'],
    userCreds: UserCreds,
  ): Promise<{
    target?: ScmRepoRef;
    strategy: ChangeSet['strategy'];
    forking: boolean;
  }> {
    if (cs.targetRepo) {
      const target = { host: upstream.host, repo: cs.targetRepo };
      if (cs.status === 'forking') {
        const ready = await provider.isForkReady(target, userCreds);
        return { target, strategy: cs.strategy, forking: !ready };
      }
      return { target, strategy: cs.strategy, forking: false };
    }
    let strategy: ChangeSet['strategy'];
    if (this.deps.settings.strategy === 'auto') {
      const access = await provider.getUserAccess(upstream, userCreds);
      strategy = access.level === 'write' ? 'branch' : 'fork';
    } else {
      strategy = this.deps.settings.strategy;
    }
    if (strategy === 'branch')
      return { target: upstream, strategy, forking: false };

    const existing = await provider.findFork(upstream, userCreds);
    if (existing) return { target: existing, strategy, forking: false };
    const { fork, ready } = await provider.createFork(upstream, userCreds);
    return { target: fork, strategy, forking: !ready };
  }

  private describe(
    cs: StoredChangeSet,
    paths: string[],
    owner?: string,
    siteName?: string,
  ) {
    const pages = paths.map(p => `- \`${p}\``).join('\n');
    const lines = [
      `Docs changes${
        siteName ? ` to **${siteName}**` : ''
      }, made with the TechDocs CMS.`,
      '',
      '**Pages changed:**',
      pages,
      '',
    ];
    if (owner) lines.push(`Owner: ${owner}`);
    if (this.deps.appBaseUrl) {
      const { kind, namespace, name } = parseEntityRef(cs.entityRef);
      lines.push(
        `Docs: ${this.deps.appBaseUrl}/docs/${namespace}/${kind}/${name}`,
      );
    }
    lines.push('', CMS_MARKER);
    return lines.join('\n');
  }

  async save(
    id: string,
    credentials: BackstageCredentials,
    userCreds: UserCreds,
    request: SaveChangeSetRequest,
  ): Promise<SaveChangeSetResponse> {
    const cs = await this.load(id, credentials, { forWrite: true });
    if (!ACTIVE_STATUSES.includes(cs.status)) {
      throw new InputError(`Change set is ${cs.status}`);
    }
    if (!cs.files.length) throw new InputError('Nothing to save');
    if (!(await this.deps.store.claimRevision(cs.id, request.revision))) {
      throw new SaveConflictError({
        error: 'stale-revision',
        revision: cs.revision,
      });
    }
    try {
      return await this.saveClaimed(cs, credentials, userCreds, request);
    } catch (e) {
      await this.deps.store.releaseRevision(cs.id, request.revision);
      throw e;
    }
  }

  private async saveClaimed(
    cs: StoredChangeSet,
    credentials: BackstageCredentials,
    userCreds: UserCreds,
    request: SaveChangeSetRequest,
  ): Promise<SaveChangeSetResponse> {
    const { store, projects } = this.deps;
    await authorize(
      this.deps.permissions,
      credentials,
      techdocsCmsEditPermission,
      cs.entityRef,
    );
    const source = await projects.requireScmSource(cs.entityRef, credentials);
    const { provider, repo: upstream } = source;

    const resolved = await this.resolveTarget(
      cs,
      upstream,
      provider,
      userCreds,
    );
    if (resolved.forking) {
      await store.updateChangeSet(cs.id, {
        status: 'forking',
        strategy: resolved.strategy,
        targetRepo: resolved.target!.repo,
        revision: request.revision,
      });
      const forking = (await store.getChangeSet(cs.id))!;
      return { changeSet: this.strip(forking), includedUpstreamChanges: false };
    }
    const target = resolved.target!;

    const repository = await provider.getRepository(upstream, userCreds);
    const head = await provider.getBranchHead(
      upstream,
      repository.defaultBranch,
      userCreds,
    );
    if (!head)
      throw new NotFoundError(`Branch ${repository.defaultBranch} not found`);

    if (cs.lastCmsCommitSha) {
      const branchHead = await provider.getBranchHead(
        target,
        cs.branch,
        userCreds,
      );
      if (branchHead && branchHead !== cs.lastCmsCommitSha) {
        throw new SaveConflictError({ error: 'branch-modified' });
      }
    }

    // Bring the staged files up to date with upstream. Each file merges
    // from the commit it was written against (the change set's base unless
    // the user already reviewed newer upstream changes for that file).
    const changedSince = new Map<string, Promise<Set<string>>>();
    const changed = (from: string) => {
      if (from === head) return Promise.resolve(new Set<string>());
      if (!changedSince.has(from)) {
        changedSince.set(
          from,
          provider
            .compare(upstream, from, head, userCreds)
            .then(p => new Set(p)),
        );
      }
      return changedSince.get(from)!;
    };
    const conflicts: FileConflict[] = [];
    let includedUpstreamChanges = false;
    const merged: StagedFileChange[] = [];
    for (const file of cs.files) {
      const isText =
        (file.action === 'upsert' && file.encoding !== 'base64') ||
        file.action === 'move';
      const content = isText ? file.content : undefined;
      const fileBase = (file.action !== 'delete' && file.baseSha) || cs.baseSha;
      const sourcePath = file.action === 'move' ? file.previousPath : file.path;
      if (content === undefined || !(await changed(fileBase)).has(sourcePath)) {
        merged.push(file);
        continue;
      }
      const base =
        (await provider.readFile(upstream, sourcePath, fileBase, userCreds))
          ?.content ?? '';
      const theirs =
        (await provider.readFile(upstream, sourcePath, head, userCreds))
          ?.content ?? '';
      const result = mergeText(base, theirs, content);
      if (!result.clean) {
        conflicts.push({
          path: file.path,
          theirsSha: head,
          chunks: result.chunks,
        });
        continue;
      }
      if (result.content !== content) includedUpstreamChanges = true;
      merged.push({ ...file, content: result.content } as StagedFileChange);
    }
    if (conflicts.length)
      throw new SaveConflictError({ error: 'conflict', conflicts });

    // Turn staged files into commit actions against the new head.
    const tree = new Set(
      (await provider.listTree(upstream, head, '', userCreds))
        .filter(e => e.type === 'blob')
        .map(e => e.path),
    );
    const actions: ScmCommitAction[] = [];
    for (const file of merged) {
      if (file.action === 'delete') {
        if (tree.has(file.path))
          actions.push({ action: 'delete', path: file.path });
      } else if (file.action === 'move') {
        if (tree.has(file.previousPath)) {
          actions.push({
            action: 'move',
            path: file.path,
            previousPath: file.previousPath,
            ...(file.content !== undefined ? { content: file.content } : {}),
          });
        } else if (file.content !== undefined) {
          actions.push({
            action: 'create',
            path: file.path,
            content: file.content,
          });
        }
      } else {
        actions.push({
          action: tree.has(file.path) ? 'update' : 'create',
          path: file.path,
          content: file.content,
          ...(file.encoding === 'base64'
            ? { encoding: 'base64' as const }
            : {}),
        });
      }
    }
    if (!actions.length)
      throw new InputError(
        'Nothing to save: all changes are already published',
      );

    const commitSha = await provider.writeBranch(
      {
        target,
        branch: cs.branch,
        ...(target.repo !== upstream.repo ? { startProject: upstream } : {}),
        startSha: head,
        message: request.commitMessage,
        actions,
      },
      userCreds,
    );

    const project = await projects.getSnapshot(source, userCreds);
    const description =
      request.description ??
      this.describe(
        cs,
        merged.map(f => f.path),
        source.entity.relations?.find(r => r.type === RELATION_OWNED_BY)
          ?.targetRef,
        project.profile.siteName,
      );
    const mr = cs.mergeRequest
      ? await provider.updateMergeRequest(
          upstream,
          cs.mergeRequest.iid,
          { title: request.title, description },
          userCreds,
        )
      : await provider.createMergeRequest(
          {
            source: target,
            sourceBranch: cs.branch,
            target: upstream,
            targetBranch: repository.defaultBranch,
            title: request.title,
            description,
            draft: true,
          },
          userCreds,
        );

    // Everything staged is now based on the new head.
    await store.stageFiles(
      cs.id,
      merged.map(f => (f.action === 'delete' ? f : { ...f, baseSha: head })),
    );
    await store.updateChangeSet(cs.id, {
      status: 'active',
      targetRepo: target.repo,
      baseSha: head,
      lastCmsCommitSha: commitSha,
      outOfDate: false,
      unsaved: false,
      title: request.title,
      draft: mr.draft,
      mergeRequest: { iid: mr.iid, url: mr.webUrl },
      strategy: resolved.strategy,
    });
    await this.deps.inflight.recordCmsMergeRequest(
      upstream,
      mr,
      merged.map(f => f.path),
    );

    const saved = (await store.getChangeSet(cs.id))!;
    return { changeSet: this.strip(saved), includedUpstreamChanges };
  }

  async markReady(
    id: string,
    credentials: BackstageCredentials,
    userCreds: UserCreds,
  ): Promise<ChangeSet> {
    const cs = await this.load(id, credentials, { forWrite: true });
    if (!cs.mergeRequest)
      throw new InputError('Save the change before marking it ready');
    const source = await this.deps.projects.requireScmSource(
      cs.entityRef,
      credentials,
    );
    await source.provider.updateMergeRequest(
      source.repo,
      cs.mergeRequest.iid,
      { draft: false },
      userCreds,
    );
    await this.deps.store.updateChangeSet(cs.id, { draft: false });
    return this.strip((await this.deps.store.getChangeSet(cs.id))!);
  }

  async discard(
    id: string,
    credentials: BackstageCredentials,
    userCreds: UserCreds | undefined,
  ): Promise<void> {
    const cs = await this.load(id, credentials, { forWrite: true });
    if (cs.mergeRequest || cs.lastCmsCommitSha) {
      if (!userCreds) throw new AuthenticationError(SCM_TOKEN_REQUIRED);
      const source = await this.deps.projects.requireScmSource(
        cs.entityRef,
        credentials,
      );
      if (cs.mergeRequest) {
        await source.provider
          .updateMergeRequest(
            source.repo,
            cs.mergeRequest.iid,
            { state: 'close' },
            userCreds,
          )
          .catch(e =>
            this.deps.logger.warn(`Could not close MR: ${e.message}`),
          );
      }
      if (cs.targetRepo) {
        await source.provider
          .deleteBranch(
            { host: cs.host, repo: cs.targetRepo },
            cs.branch,
            userCreds,
          )
          .catch(e =>
            this.deps.logger.warn(`Could not delete branch: ${e.message}`),
          );
      }
    }
    await this.deps.store.updateChangeSet(cs.id, { status: 'abandoned' });
  }

  async uploadAsset(
    id: string,
    credentials: BackstageCredentials,
    request: UploadAssetRequest,
  ): Promise<UploadAssetResponse> {
    const cs = await this.load(id, credentials, { forWrite: true });
    const bytes = Math.floor((request.data.length * 3) / 4);
    if (bytes > this.deps.settings.maxAssetBytes) {
      throw new InputError(
        `Image is too large (${bytes} bytes, limit ${this.deps.settings.maxAssetBytes})`,
      );
    }
    const source = await this.deps.projects.requireScmSource(
      cs.entityRef,
      credentials,
    );
    const snapshot = await this.deps.projects.getSnapshot(source, {
      kind: 'service',
    });
    const docsDir = snapshot.profile.docsDir;
    if (!request.pagePath.startsWith(`${docsDir}/`)) {
      throw new InputError('Images can only be added to docs pages');
    }
    const pageDir = request.pagePath.slice(
      0,
      request.pagePath.lastIndexOf('/'),
    );
    const hasAssetsDir = snapshot.files.some(f =>
      f.path.startsWith(`${docsDir}/assets/`),
    );
    let dir = hasAssetsDir ? `${docsDir}/assets` : `${pageDir}/images`;
    if (this.deps.settings.assetDirectory) {
      dir = `${pageDir}/${this.deps.settings.assetDirectory}`;
    }
    const ext = (
      request.fileName.match(/\.([a-z0-9]+)$/i)?.[1] ??
      request.contentType.split('/')[1] ??
      'png'
    )
      .toLowerCase()
      .replace('jpeg', 'jpg')
      .replace('svg+xml', 'svg');
    const stem = slugify(pageName(request.pagePath));
    const taken = new Set([
      ...snapshot.files.map(f => f.path),
      ...cs.files.map(f => f.path),
    ]);
    let n = 1;
    while (taken.has(`${dir}/${stem}-${n}.${ext}`)) n++;
    const path = `${dir}/${stem}-${n}.${ext}`;
    await this.deps.store.stageFiles(cs.id, [
      { action: 'upsert', path, content: request.data, encoding: 'base64' },
    ]);
    return { path, markdownPath: relativePath(pageDir, path) };
  }
}
