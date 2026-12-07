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
  CacheService,
  LoggerService,
  PermissionsService,
} from '@backstage/backend-plugin-api';
import {
  ANNOTATION_LOCATION,
  ANNOTATION_SOURCE_LOCATION,
  Entity,
  parseLocationRef,
  RELATION_OWNED_BY,
  stringifyEntityRef,
} from '@backstage/catalog-model';
import { dirname, resolve as resolvePath } from 'node:path';
import { InputError, NotAllowedError, NotFoundError } from '@backstage/errors';
import { ScmIntegrationRegistry } from '@backstage/integration';
import type { CatalogService } from '@backstage/plugin-catalog-node';
import {
  buildFeatureProfile,
  buildNavTree,
  DocsFile,
  DocsProject,
  LOCAL_SCM_HOST,
  DocsSource,
  FeatureDetector,
  FeatureProfile,
  NavTree,
  PageSource,
  techdocsCmsEditPermission,
} from '@backstage-community/plugin-techdocs-cms-common';
import type {
  ScmCredentials,
  ScmProvider,
  ScmRepoRef,
} from '@backstage-community/plugin-techdocs-cms-node';
import { ACTIVE_STATUSES, CmsStore } from '../database/CmsStore';
import { isAllowed } from './permissions';
import { ScmRegistry } from './ScmRegistry';

const TECHDOCS_REF = 'backstage.io/techdocs-ref';
const MANAGED_BY_LOCATION = 'backstage.io/managed-by-location';
const CACHE_TTL_MS = 60 * 60 * 1000;

/** Files outside `docsDir` the CMS may read and write. */
const REPO_ROOT_FILES = [
  '.techdocs-cms/dictionary.txt',
  'cspell.json',
  '.cspell.json',
  '.markdownlint.json',
  '.markdownlint.yaml',
  '.markdownlint.yml',
];

/** Where an entity's docs live, resolved against a registered provider. */
export type ResolvedSource =
  | {
      kind: 'scm';
      entity: Entity;
      provider: ScmProvider;
      repo: ScmRepoRef;
      /** Repo-relative directory of `mkdocs.yml`, '' for the repo root. */
      rootDir: string;
    }
  | {
      kind: 'unsupported';
      entity: Entity;
      reason: 'unsupported-source' | 'no-scm-provider';
    };

/** What a docs site looks like at one commit. Cached by head SHA. */
interface SiteSnapshot {
  defaultBranch: string;
  headSha: string;
  mkdocsPath: string;
  profile: FeatureProfile;
  files: DocsFile[];
  nav: NavTree;
  configFiles: Array<{ path: string; content: string }>;
}

function classify(path: string): DocsFile['type'] {
  if (/\.md$/i.test(path)) return 'markdown';
  if (/\.(png|jpe?g|gif|svg|webp|avif|ico)$/i.test(path)) return 'asset';
  return 'other';
}

/**
 * Resolves entities to their docs repository and builds the editor's view of
 * a docs site: feature profile, file tree and navigation.
 */
export class DocsProjectService {
  constructor(
    private readonly deps: {
      catalog: CatalogService;
      integrations: ScmIntegrationRegistry;
      registry: ScmRegistry;
      cache: CacheService;
      store: CmsStore;
      permissions: PermissionsService;
      logger: LoggerService;
      detectors: () => FeatureDetector[];
    },
  ) {}

  async getEntity(
    entityRef: string,
    credentials: BackstageCredentials,
  ): Promise<Entity> {
    const entity = await this.deps.catalog.getEntityByRef(entityRef, {
      credentials,
    });
    if (!entity) throw new NotFoundError(`Entity ${entityRef} not found`);
    return entity;
  }

  /** Works out where an entity's docs are stored. */
  async resolveSource(
    entityRef: string,
    credentials: BackstageCredentials,
  ): Promise<ResolvedSource> {
    const entity = await this.getEntity(entityRef, credentials);
    const ref = entity.metadata.annotations?.[TECHDOCS_REF];
    if (!ref) {
      throw new NotFoundError(`Entity ${entityRef} has no TechDocs`);
    }
    let docsUrl: string | undefined;
    if (ref.startsWith('dir:')) {
      const locationRef =
        entity.metadata.annotations?.[MANAGED_BY_LOCATION] ??
        entity.metadata.annotations?.[ANNOTATION_LOCATION];
      const location = locationRef ? parseLocationRef(locationRef) : undefined;
      if (location?.type === 'url') {
        docsUrl = this.deps.integrations.resolveUrl({
          url: ref.slice('dir:'.length),
          base: location.target,
        });
      } else if (location?.type === 'file') {
        // A local folder: served by a local SCM provider, if one is installed.
        const dir = resolvePath(
          dirname(location.target),
          ref.slice('dir:'.length),
        );
        docsUrl = `file://${LOCAL_SCM_HOST}${dir}`;
      }
    } else if (ref.startsWith('url:')) {
      docsUrl = ref.slice('url:'.length);
    }
    if (!docsUrl) {
      const source = entity.metadata.annotations?.[ANNOTATION_SOURCE_LOCATION];
      if (!source || !ref.startsWith('dir:')) {
        return { kind: 'unsupported', entity, reason: 'unsupported-source' };
      }
      const loc = parseLocationRef(source);
      if (loc.type !== 'url') {
        return { kind: 'unsupported', entity, reason: 'unsupported-source' };
      }
      docsUrl = this.deps.integrations.resolveUrl({
        url: ref.slice('dir:'.length),
        base: loc.target,
      });
    }

    let host: string;
    try {
      host = new URL(docsUrl).host;
    } catch {
      return { kind: 'unsupported', entity, reason: 'unsupported-source' };
    }
    const provider = this.deps.registry.forHost(host);
    if (!provider) {
      const reason =
        host === LOCAL_SCM_HOST ? 'unsupported-source' : 'no-scm-provider';
      return { kind: 'unsupported', entity, reason };
    }
    const parsed = provider.parseUrl(docsUrl);
    if (!parsed)
      return { kind: 'unsupported', entity, reason: 'unsupported-source' };
    const rootDir = parsed.path.replace(/^\/+|\/+$/g, '');
    return { kind: 'scm', entity, provider, repo: parsed.repo, rootDir };
  }

  /** Requires an SCM-backed source; throws for unsupported ones. */
  async requireScmSource(
    entityRef: string,
    credentials: BackstageCredentials,
  ): Promise<Extract<ResolvedSource, { kind: 'scm' }>> {
    const source = await this.resolveSource(entityRef, credentials);
    if (source.kind !== 'scm') {
      throw new NotAllowedError(
        `Docs of ${entityRef} are read-only: ${source.reason}`,
      );
    }
    return source;
  }

  /** Reads a snapshot of the docs site at the current default-branch head. */
  async getSnapshot(
    source: Extract<ResolvedSource, { kind: 'scm' }>,
    creds: ScmCredentials,
  ): Promise<SiteSnapshot> {
    const { provider, repo, rootDir } = source;
    const repository = await provider.getRepository(repo, creds);
    const headSha = await provider.getBranchHead(
      repo,
      repository.defaultBranch,
      creds,
    );
    if (!headSha) {
      throw new NotFoundError(`Branch ${repository.defaultBranch} not found`);
    }
    const key = `snapshot:v2:${repo.host}/${repo.repo}:${rootDir}@${headSha}`;
    const cached = (await this.deps.cache.get(key)) as SiteSnapshot | undefined;
    if (cached) return cached;

    const join = (p: string) => (rootDir ? `${rootDir}/${p}` : p);
    let mkdocsPath = join('mkdocs.yml');
    let mkdocs = await provider.readFile(repo, mkdocsPath, headSha, creds);
    if (!mkdocs) {
      const alt = await provider.readFile(
        repo,
        join('mkdocs.yaml'),
        headSha,
        creds,
      );
      if (alt) {
        mkdocs = alt;
        mkdocsPath = join('mkdocs.yaml');
      }
    }
    let profile: FeatureProfile;
    try {
      profile = buildFeatureProfile({
        mkdocsPath,
        mkdocsText: mkdocs?.content,
        detectors: this.deps.detectors(),
      });
    } catch (e) {
      throw new InputError(
        `Could not read ${mkdocsPath}: ${(e as Error).message}`,
      );
    }

    const tree = await provider.listTree(repo, headSha, profile.docsDir, creds);
    const files: DocsFile[] = tree
      .filter(e => e.type === 'blob')
      .map(e => ({ path: e.path, type: classify(e.path) }));
    const readCache = new Map<string, string | undefined>();
    if (mkdocs) readCache.set(mkdocsPath, mkdocs.content);
    const nav = await buildNavTree(
      profile,
      files.map(f => f.path),
      async path => {
        if (!readCache.has(path)) {
          readCache.set(
            path,
            (await provider.readFile(repo, path, headSha, creds))?.content,
          );
        }
        return readCache.get(path);
      },
    );
    const configFiles = (
      await Promise.all(
        REPO_ROOT_FILES.map(async p => {
          const f = await provider
            .readFile(repo, join(p), headSha, creds)
            .catch(() => undefined);
          return f ? { path: f.path, content: f.content } : undefined;
        }),
      )
    ).filter((f): f is { path: string; content: string } => Boolean(f));
    const snapshot: SiteSnapshot = {
      defaultBranch: repository.defaultBranch,
      headSha,
      mkdocsPath,
      profile,
      files,
      nav,
      configFiles,
    };
    await this.deps.cache.set(key, snapshot as any, { ttl: CACHE_TTL_MS });
    return snapshot;
  }

  async getProject(
    entityRef: string,
    credentials: BackstageCredentials,
    userCreds?: ScmCredentials,
  ): Promise<DocsProject> {
    const source = await this.resolveSource(entityRef, credentials);
    const owner = source.entity.relations?.find(
      r => r.type === RELATION_OWNED_BY,
    )?.targetRef;
    const canonicalRef = stringifyEntityRef(source.entity);

    if (source.kind !== 'scm') {
      const profile = buildFeatureProfile({ mkdocsPath: 'mkdocs.yml' });
      return {
        entityRef: canonicalRef,
        ...(owner ? { owner } : {}),
        readOnly: true,
        readOnlyReason: source.reason,
        profile,
        files: [],
        nav: { strategy: profile.navStrategy, editable: false, items: [] },
        configFiles: [],
        changeSets: [],
      };
    }

    const snapshot = await this.getSnapshot(
      source,
      userCreds ?? { kind: 'service' },
    );
    const canEdit = await isAllowed(
      this.deps.permissions,
      credentials,
      techdocsCmsEditPermission,
      canonicalRef,
    );
    const userRef = (credentials.principal as { userEntityRef?: string })
      .userEntityRef;
    const changeSets = userRef
      ? await this.deps.store.listChangeSets({
          userRef,
          host: source.repo.host,
          repo: source.repo.repo,
          mkdocsPath: snapshot.mkdocsPath,
          statuses: ACTIVE_STATUSES,
        })
      : [];
    await this.deps.store.recordActivity(source.repo.host, source.repo.repo);

    // On editor open, flag change sets whose staged pages changed upstream.
    for (const cs of changeSets) {
      if (cs.outOfDate || cs.baseSha === snapshot.headSha || !cs.paths.length)
        continue;
      try {
        const changed = await source.provider.compare(
          source.repo,
          cs.baseSha,
          snapshot.headSha,
          userCreds ?? { kind: 'service' },
        );
        if (changed.some(p => cs.paths.includes(p))) {
          await this.deps.store.markOutOfDate([cs.id]);
          cs.outOfDate = true;
        }
      } catch (e) {
        this.deps.logger.warn(
          `Could not check change set ${cs.id}: ${(e as Error).message}`,
        );
      }
    }

    const docsSource: DocsSource = {
      provider: source.provider.type,
      host: source.repo.host,
      repo: source.repo.repo,
      defaultBranch: snapshot.defaultBranch,
      rootDir: source.rootDir,
    };
    return {
      entityRef: canonicalRef,
      ...(owner ? { owner } : {}),
      source: docsSource,
      readOnly: !canEdit,
      ...(canEdit ? {} : { readOnlyReason: 'no-permission' as const }),
      headSha: snapshot.headSha,
      profile: snapshot.profile,
      files: snapshot.files,
      nav: snapshot.nav,
      configFiles: snapshot.configFiles,
      changeSets: changeSets.map(({ lastCmsCommitSha: _l, ...cs }) => cs),
    };
  }

  /** True when the CMS may read or write this repo-relative path. */
  isDocsPath(
    snapshot: Pick<SiteSnapshot, 'profile' | 'mkdocsPath'>,
    rootDir: string,
    path: string,
  ): boolean {
    const { profile } = snapshot;
    if (path === snapshot.mkdocsPath) return true;
    if (profile.navFile && path === profile.navFile) return true;
    if (path.startsWith(`${profile.docsDir}/`)) return true;
    const rel =
      rootDir && path.startsWith(`${rootDir}/`)
        ? path.slice(rootDir.length + 1)
        : path;
    return REPO_ROOT_FILES.includes(rel) || REPO_ROOT_FILES.includes(path);
  }

  /**
   * Reads one docs file. The default branch is read with whatever creds are
   * given; any other ref needs the user's own token.
   */
  async getPage(
    entityRef: string,
    path: string,
    credentials: BackstageCredentials,
    options: { ref?: string; userCreds?: ScmCredentials },
  ): Promise<PageSource> {
    const source = await this.requireScmSource(entityRef, credentials);
    const creds = options.userCreds ?? { kind: 'service' as const };
    const snapshot = await this.getSnapshot(source, creds);
    if (!this.isDocsPath(snapshot, source.rootDir, path)) {
      throw new NotAllowedError(`${path} is not part of the docs site`);
    }
    if (options.ref && options.ref !== snapshot.headSha && !options.userCreds) {
      throw new NotAllowedError('Reading other refs needs your SCM token');
    }
    const ref = options.ref ?? snapshot.headSha;
    const file = await source.provider.readFile(source.repo, path, ref, creds);
    if (!file) throw new NotFoundError(`${path} not found at ${ref}`);
    return { path, content: file.content, blobSha: file.blobSha, ref };
  }
}
