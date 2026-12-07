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
  DatabaseService,
  resolvePackagePath,
} from '@backstage/backend-plugin-api';
import type {
  ChangeSet,
  ChangeSetStatus,
  ChangeSetSummary,
  InflightMrSummary,
  Presence,
  StagedFileChange,
} from '@backstage-community/plugin-techdocs-cms-common';
import { Knex } from 'knex';
import { randomUUID } from 'crypto';

const migrationsDir = resolvePackagePath(
  '@backstage-community/plugin-techdocs-cms-backend',
  'migrations',
);

const CS = 'techdocs_cms_changesets';
const FILES = 'techdocs_cms_changeset_files';
const MRS = 'techdocs_cms_inflight_mrs';
const INDEX = 'techdocs_cms_repo_index_state';
const PRESENCE = 'techdocs_cms_presence';

/** Statuses of change sets that can still be edited and saved. */
export const ACTIVE_STATUSES: ChangeSetStatus[] = ['active', 'forking'];

type ChangeSetRow = {
  id: string;
  user_ref: string;
  repo_host: string;
  repo: string;
  mkdocs_path: string;
  entity_ref: string;
  strategy: string;
  target_repo: string | null;
  branch: string;
  base_sha: string;
  last_cms_commit_sha: string | null;
  status: string;
  revision: number;
  draft: boolean | number;
  out_of_date: boolean | number;
  unsaved: boolean | number;
  mr_iid: number | null;
  mr_url: string | null;
  title: string | null;
  created_at: Date | string;
  updated_at: Date | string;
};

type FileRow = {
  changeset_id: string;
  path: string;
  action: string;
  previous_path: string | null;
  content: string | null;
  encoding: string | null;
  base_sha: string | null;
};

const iso = (d: Date | string) => new Date(d).toISOString();

/** A change set plus fields only the backend needs. */
export type StoredChangeSet = ChangeSet & { lastCmsCommitSha?: string };

function toSummary(
  row: ChangeSetRow,
  paths: string[],
): StoredChangeSet & { paths: string[] } {
  return {
    id: row.id,
    userRef: row.user_ref,
    host: row.repo_host,
    repo: row.repo,
    mkdocsPath: row.mkdocs_path,
    entityRef: row.entity_ref,
    strategy: row.strategy as ChangeSet['strategy'],
    ...(row.target_repo ? { targetRepo: row.target_repo } : {}),
    branch: row.branch,
    baseSha: row.base_sha,
    ...(row.last_cms_commit_sha
      ? { lastCmsCommitSha: row.last_cms_commit_sha }
      : {}),
    status: row.status as ChangeSetStatus,
    revision: row.revision,
    draft: Boolean(row.draft),
    outOfDate: Boolean(row.out_of_date),
    unsaved: Boolean(row.unsaved),
    ...(row.mr_iid && row.mr_url
      ? { mergeRequest: { iid: row.mr_iid, url: row.mr_url } }
      : {}),
    ...(row.title ? { title: row.title } : {}),
    files: [],
    paths,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function fileFromRow(row: FileRow): StagedFileChange {
  if (row.action === 'delete') return { action: 'delete', path: row.path };
  if (row.action === 'move') {
    return {
      action: 'move',
      path: row.path,
      previousPath: row.previous_path!,
      ...(row.content !== null ? { content: row.content } : {}),
      ...(row.base_sha ? { baseSha: row.base_sha } : {}),
    };
  }
  return {
    action: 'upsert',
    path: row.path,
    content: row.content ?? '',
    ...(row.encoding === 'base64' ? { encoding: 'base64' as const } : {}),
    ...(row.base_sha ? { baseSha: row.base_sha } : {}),
  };
}

/** Fields a new change set is created with. */
export type NewChangeSet = Pick<
  ChangeSet,
  | 'userRef'
  | 'host'
  | 'repo'
  | 'mkdocsPath'
  | 'entityRef'
  | 'strategy'
  | 'branch'
  | 'baseSha'
> &
  Partial<Pick<ChangeSet, 'targetRepo' | 'title' | 'status'>>;

/** Fields that can be updated on a change set. */
export type ChangeSetUpdate = Partial<
  Pick<
    ChangeSet,
    | 'status'
    | 'targetRepo'
    | 'baseSha'
    | 'draft'
    | 'outOfDate'
    | 'unsaved'
    | 'title'
    | 'mergeRequest'
    | 'strategy'
  > & { lastCmsCommitSha: string; revision: number }
>;

/**
 * All database access of the TechDocs CMS backend.
 */
export class CmsStore {
  static async create(database: DatabaseService): Promise<CmsStore> {
    const knex = await database.getClient();
    if (!database.migrations?.skip) {
      await knex.migrate.latest({ directory: migrationsDir });
    }
    return new CmsStore(knex);
  }

  constructor(private readonly db: Knex) {}

  // ---- change sets -------------------------------------------------------

  async createChangeSet(input: NewChangeSet): Promise<StoredChangeSet> {
    const now = new Date();
    const id = randomUUID();
    await this.db<ChangeSetRow>(CS).insert({
      id,
      user_ref: input.userRef,
      repo_host: input.host,
      repo: input.repo,
      mkdocs_path: input.mkdocsPath,
      entity_ref: input.entityRef,
      strategy: input.strategy,
      target_repo: input.targetRepo ?? null,
      branch: input.branch,
      base_sha: input.baseSha,
      last_cms_commit_sha: null,
      status: input.status ?? 'active',
      revision: 0,
      draft: true,
      out_of_date: false,
      unsaved: false,
      mr_iid: null,
      mr_url: null,
      title: input.title ?? null,
      created_at: now,
      updated_at: now,
    });
    return (await this.getChangeSet(id))!;
  }

  async getChangeSet(id: string): Promise<StoredChangeSet | undefined> {
    const row = await this.db<ChangeSetRow>(CS).where({ id }).first();
    if (!row) return undefined;
    const files = await this.db<FileRow>(FILES)
      .where({ changeset_id: id })
      .orderBy('path');
    const summary = toSummary(
      row,
      files.map(f => f.path),
    );
    const { paths: _paths, ...changeSet } = summary;
    return { ...changeSet, files: files.map(fileFromRow) };
  }

  async listChangeSets(filter: {
    userRef?: string;
    host?: string;
    repo?: string;
    mkdocsPath?: string;
    statuses?: ChangeSetStatus[];
    ids?: string[];
  }): Promise<Array<ChangeSetSummary & { lastCmsCommitSha?: string }>> {
    const q = this.db<ChangeSetRow>(CS).select('*');
    if (filter.userRef) q.where('user_ref', filter.userRef);
    if (filter.host) q.where('repo_host', filter.host);
    if (filter.repo) q.where('repo', filter.repo);
    if (filter.mkdocsPath) q.where('mkdocs_path', filter.mkdocsPath);
    if (filter.statuses) q.whereIn('status', filter.statuses);
    if (filter.ids) q.whereIn('id', filter.ids);
    const rows = await q.orderBy('updated_at', 'desc');
    if (!rows.length) return [];
    const files = await this.db<FileRow>(FILES)
      .select('changeset_id', 'path')
      .whereIn(
        'changeset_id',
        rows.map(r => r.id),
      );
    return rows.map(row => {
      const { files: _f, ...rest } = toSummary(
        row,
        files.filter(f => f.changeset_id === row.id).map(f => f.path),
      );
      return rest;
    });
  }

  async updateChangeSet(id: string, update: ChangeSetUpdate): Promise<void> {
    const patch: Partial<ChangeSetRow> = { updated_at: new Date() };
    if (update.status !== undefined) patch.status = update.status;
    if (update.targetRepo !== undefined) patch.target_repo = update.targetRepo;
    if (update.strategy !== undefined) patch.strategy = update.strategy;
    if (update.baseSha !== undefined) patch.base_sha = update.baseSha;
    if (update.draft !== undefined) patch.draft = update.draft;
    if (update.outOfDate !== undefined) patch.out_of_date = update.outOfDate;
    if (update.unsaved !== undefined) patch.unsaved = update.unsaved;
    if (update.title !== undefined) patch.title = update.title;
    if (update.lastCmsCommitSha !== undefined) {
      patch.last_cms_commit_sha = update.lastCmsCommitSha;
    }
    if (update.revision !== undefined) patch.revision = update.revision;
    if (update.mergeRequest !== undefined) {
      patch.mr_iid = update.mergeRequest.iid;
      patch.mr_url = update.mergeRequest.url;
    }
    await this.db<ChangeSetRow>(CS).where({ id }).update(patch);
  }

  /**
   * Bumps the revision only if it still equals `expected`. Returns false when
   * another save got there first.
   */
  async claimRevision(id: string, expected: number): Promise<boolean> {
    const count = await this.db<ChangeSetRow>(CS)
      .where({ id, revision: expected })
      .update({ revision: expected + 1, updated_at: new Date() });
    return count === 1;
  }

  async releaseRevision(id: string, claimed: number): Promise<void> {
    await this.db<ChangeSetRow>(CS)
      .where({ id, revision: claimed + 1 })
      .update({ revision: claimed });
  }

  /** Replaces the staged content of the given paths. */
  async stageFiles(id: string, files: StagedFileChange[]): Promise<void> {
    await this.db.transaction(async tx => {
      for (const file of files) {
        await tx<FileRow>(FILES)
          .where({ changeset_id: id, path: file.path })
          .delete();
        await tx<FileRow>(FILES).insert({
          changeset_id: id,
          path: file.path,
          action: file.action,
          previous_path: file.action === 'move' ? file.previousPath : null,
          content: file.action === 'delete' ? null : file.content ?? null,
          encoding: file.action === 'upsert' ? file.encoding ?? 'text' : null,
          base_sha: file.action === 'delete' ? null : file.baseSha ?? null,
        });
      }
      await tx<ChangeSetRow>(CS)
        .where({ id })
        .update({ updated_at: new Date(), unsaved: true });
    });
  }

  async unstageFiles(id: string, paths: string[]): Promise<void> {
    await this.db<FileRow>(FILES)
      .where({ changeset_id: id })
      .whereIn('path', paths)
      .delete();
  }

  /** Change sets touching any of the paths in a repo, for out-of-date marking. */
  async findActiveChangeSetsTouching(
    host: string,
    repo: string,
    paths: string[] | undefined,
  ): Promise<string[]> {
    const q = this.db<ChangeSetRow>(CS)
      .select(`${CS}.id`)
      .where({ repo_host: host, repo })
      .whereIn('status', ACTIVE_STATUSES);
    if (paths) {
      q.whereExists(
        this.db(FILES)
          .select(1)
          .whereRaw(`${FILES}.changeset_id = ${CS}.id`)
          .whereIn(`${FILES}.path`, paths),
      );
    }
    const rows = await q;
    return rows.map(r => r.id);
  }

  async markOutOfDate(ids: string[]): Promise<void> {
    if (!ids.length) return;
    await this.db<ChangeSetRow>(CS)
      .whereIn('id', ids)
      .update({ out_of_date: true, updated_at: new Date() });
  }

  async findChangeSetByMergeRequest(
    host: string,
    repo: string,
    iid: number,
  ): Promise<string | undefined> {
    const row = await this.db<ChangeSetRow>(CS)
      .select('id')
      .where({ repo_host: host, repo, mr_iid: iid })
      .first();
    return row?.id;
  }

  // ---- in-flight MRs -----------------------------------------------------

  async replaceRepoMergeRequests(
    host: string,
    repo: string,
    mrs: InflightMrSummary[],
  ): Promise<void> {
    await this.db.transaction(async tx => {
      await tx(MRS).where({ repo_host: host, repo }).delete();
      for (const mr of mrs) await this.insertMr(tx, host, repo, mr);
      await this.touchIndex(tx, host, repo);
    });
  }

  async upsertMergeRequest(
    host: string,
    repo: string,
    mr: InflightMrSummary,
  ): Promise<void> {
    await this.db.transaction(async tx => {
      await tx(MRS).where({ id: mr.id }).delete();
      await this.insertMr(tx, host, repo, mr);
    });
  }

  async removeMergeRequest(id: string): Promise<void> {
    await this.db(MRS).where({ id }).delete();
  }

  private async insertMr(
    tx: Knex,
    host: string,
    repo: string,
    mr: InflightMrSummary,
  ) {
    await tx(MRS).insert({
      id: mr.id,
      repo_host: host,
      repo,
      iid: mr.iid,
      title: mr.title,
      author_username: mr.author.username,
      author_name: mr.author.name ?? null,
      author_avatar: mr.author.avatarUrl ?? null,
      url: mr.url,
      draft: mr.draft,
      head_sha: null,
      from_cms: mr.fromCms,
      paths: JSON.stringify(mr.paths),
      mr_updated_at: new Date(mr.updatedAt),
      indexed_at: new Date(),
    });
  }

  async listMergeRequests(
    host: string,
    repo: string,
  ): Promise<InflightMrSummary[]> {
    const rows = await this.db(MRS).where({ repo_host: host, repo });
    return rows.map(row => ({
      id: row.id,
      iid: row.iid,
      title: row.title,
      author: {
        username: row.author_username,
        ...(row.author_name ? { name: row.author_name } : {}),
        ...(row.author_avatar ? { avatarUrl: row.author_avatar } : {}),
      },
      url: row.url,
      draft: Boolean(row.draft),
      updatedAt: iso(row.mr_updated_at),
      paths: JSON.parse(row.paths),
      fromCms: Boolean(row.from_cms),
    }));
  }

  private async touchIndex(tx: Knex, host: string, repo: string) {
    const now = new Date();
    const updated = await tx(INDEX)
      .where({ repo_host: host, repo })
      .update({ last_indexed_at: now });
    if (!updated) {
      await tx(INDEX).insert({
        repo_host: host,
        repo,
        last_indexed_at: now,
        last_activity_at: now,
      });
    }
  }

  async recordActivity(host: string, repo: string): Promise<void> {
    const now = new Date();
    const updated = await this.db(INDEX)
      .where({ repo_host: host, repo })
      .update({ last_activity_at: now });
    if (!updated) {
      await this.db(INDEX).insert({
        repo_host: host,
        repo,
        last_indexed_at: null,
        last_activity_at: now,
      });
    }
  }

  async getIndexState(
    host: string,
    repo: string,
  ): Promise<{ lastIndexedAt?: Date; lastActivityAt?: Date } | undefined> {
    const row = await this.db(INDEX).where({ repo_host: host, repo }).first();
    if (!row) return undefined;
    return {
      ...(row.last_indexed_at
        ? { lastIndexedAt: new Date(row.last_indexed_at) }
        : {}),
      ...(row.last_activity_at
        ? { lastActivityAt: new Date(row.last_activity_at) }
        : {}),
    };
  }

  async listActiveRepos(
    since: Date,
  ): Promise<Array<{ host: string; repo: string }>> {
    const rows = await this.db(INDEX).where('last_activity_at', '>=', since);
    return rows.map(r => ({ host: r.repo_host, repo: r.repo }));
  }

  // ---- presence ----------------------------------------------------------

  async heartbeat(
    p: Omit<Presence, 'lastSeen'> & { entityRef: string },
  ): Promise<void> {
    await this.db(PRESENCE)
      .insert({
        user_ref: p.userRef,
        entity_ref: p.entityRef,
        path: p.path,
        display_name: p.displayName ?? null,
        last_seen: new Date(),
      })
      .onConflict(['user_ref', 'entity_ref', 'path'])
      .merge(['last_seen', 'display_name']);
  }

  async leave(userRef: string, entityRef: string, path: string): Promise<void> {
    await this.db(PRESENCE)
      .where({ user_ref: userRef, entity_ref: entityRef, path })
      .delete();
  }

  async listPresence(entityRef: string, since: Date): Promise<Presence[]> {
    const rows = await this.db(PRESENCE)
      .where({ entity_ref: entityRef })
      .where('last_seen', '>=', since);
    return rows.map(r => ({
      userRef: r.user_ref,
      path: r.path,
      ...(r.display_name ? { displayName: r.display_name } : {}),
      lastSeen: iso(r.last_seen),
    }));
  }

  async deletePresenceBefore(before: Date): Promise<number> {
    return this.db(PRESENCE).where('last_seen', '<', before).delete();
  }
}
