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
import { z } from 'zod';
import type {
  ChangeSet,
  ChangeSetSummary,
  DocsProject,
  FileConflict,
  InflightInfo,
  PageSource,
} from './types';

/**
 * Header the frontend uses to pass the user's SCM token for one request.
 *
 * @public
 */
export const SCM_TOKEN_HEADER = 'x-techdocs-cms-scm-token';

/**
 * Host name for docs in local folders (catalog `file:` locations). A local
 * SCM provider can serve them for development; nobody signs in to it.
 *
 * @public
 */
export const LOCAL_SCM_HOST = 'local';

const repoPath = z
  .string()
  .min(1)
  .max(1024)
  .refine(p => !p.startsWith('/') && !p.split('/').includes('..'), {
    message: 'Path must be repo-relative and must not contain ".."',
  });

const sha = z.string().regex(/^[0-9a-f]{7,64}$/i, 'Must be a commit SHA');

/**
 * Body of `PUT /changesets/:id/files`.
 *
 * @public
 */
export const stageFilesRequestSchema = z.object({
  /** When set, staging fails with 409 if the change set moved past it. */
  revision: z.number().int().min(0).optional(),
  files: z
    .array(
      z.discriminatedUnion('action', [
        z.object({
          action: z.literal('upsert'),
          path: repoPath,
          content: z.string(),
          encoding: z.enum(['text', 'base64']).optional(),
          baseSha: sha.optional(),
        }),
        z.object({ action: z.literal('delete'), path: repoPath }),
        z.object({
          action: z.literal('move'),
          path: repoPath,
          previousPath: repoPath,
          content: z.string().optional(),
          baseSha: sha.optional(),
        }),
      ]),
    )
    .max(500),
});

/**
 * @public
 */
export type StageFilesRequest = z.infer<typeof stageFilesRequestSchema>;

/**
 * Body of `POST /entities/:ref/changesets`.
 *
 * @public
 */
export const createChangeSetRequestSchema = z.object({
  /** Create a new change set even if one is already active. */
  separate: z.boolean().optional(),
  title: z.string().max(255).optional(),
});

/**
 * @public
 */
export type CreateChangeSetRequest = z.infer<
  typeof createChangeSetRequestSchema
>;

/**
 * Body of `POST /changesets/:id/save`.
 *
 * @public
 */
export const saveChangeSetRequestSchema = z.object({
  /** The revision the client last saw. Saves against an older one are rejected. */
  revision: z.number().int().min(0),
  commitMessage: z.string().min(1).max(5000),
  title: z.string().min(1).max(255),
  description: z.string().max(20000).optional(),
});

/**
 * @public
 */
export type SaveChangeSetRequest = z.infer<typeof saveChangeSetRequestSchema>;

/**
 * Body of `POST /presence`.
 *
 * @public
 */
export const presenceRequestSchema = z.object({
  entityRef: z.string().min(1),
  path: repoPath,
  /** True when the user is leaving the page. */
  leaving: z.boolean().optional(),
});

/**
 * @public
 */
export type PresenceRequest = z.infer<typeof presenceRequestSchema>;

/**
 * Body of `POST /changesets/:id/assets`.
 *
 * @public
 */
export const uploadAssetRequestSchema = z.object({
  /** Repo-relative path of the page the image is for. */
  pagePath: repoPath,
  fileName: z.string().min(1).max(255),
  contentType: z.string().regex(/^image\//),
  /** Base64 image bytes. */
  data: z.string().min(1),
});

/**
 * @public
 */
export type UploadAssetRequest = z.infer<typeof uploadAssetRequestSchema>;

/**
 * Body of `POST /lint`.
 *
 * @public
 */
export const lintRequestSchema = z.object({
  markdown: z.string().max(2_000_000),
  /** markdownlint config (rule name to options). */
  config: z.record(z.string(), z.unknown()),
});

/**
 * @public
 */
export type LintRequest = z.infer<typeof lintRequestSchema>;

/**
 * One markdownlint finding.
 *
 * @public
 */
export interface LintIssue {
  line: number;
  rule: string;
  message: string;
}

/**
 * Result of a successful save.
 *
 * @public
 */
export interface SaveChangeSetResponse {
  changeSet: ChangeSet;
  /** True when newer upstream changes were merged in cleanly. */
  includedUpstreamChanges: boolean;
}

/**
 * Error bodies the API uses for `409 Conflict` responses.
 *
 * @public
 */
export type SaveConflictResponse =
  | { error: 'conflict'; conflicts: FileConflict[] }
  | { error: 'stale-revision'; revision: number }
  | { error: 'branch-modified' };

/**
 * Result of an asset upload.
 *
 * @public
 */
export interface UploadAssetResponse {
  /** Repo-relative path the image was staged at. */
  path: string;
  /** Path to use in the page's Markdown, relative to the page. */
  markdownPath: string;
}

/**
 * The client API for the TechDocs CMS backend.
 *
 * @public
 */
export interface TechDocsCmsApi {
  getProject(entityRef: string): Promise<DocsProject>;
  getPage(
    entityRef: string,
    path: string,
    options?: { ref?: string },
  ): Promise<PageSource>;
  listChangeSets(entityRef: string): Promise<ChangeSetSummary[]>;
  listMyChangeSets(): Promise<ChangeSetSummary[]>;
  createChangeSet(
    entityRef: string,
    request?: CreateChangeSetRequest,
  ): Promise<ChangeSet>;
  getChangeSet(id: string): Promise<ChangeSet>;
  stageFiles(id: string, request: StageFilesRequest): Promise<ChangeSet>;
  saveChangeSet(
    id: string,
    request: SaveChangeSetRequest,
  ): Promise<SaveChangeSetResponse>;
  markReady(id: string): Promise<ChangeSet>;
  discardChangeSet(id: string): Promise<void>;
  uploadAsset(
    id: string,
    request: UploadAssetRequest,
  ): Promise<UploadAssetResponse>;
  getInflight(entityRef: string, paths: string[]): Promise<InflightInfo>;
  getInflightPage(
    entityRef: string,
    mrId: string,
    path: string,
  ): Promise<PageSource>;
  heartbeat(request: PresenceRequest): Promise<void>;
  /** Hunspell dictionary for spellchecking, e.g. `en`. */
  getDictionary(lang: string): Promise<{ aff: string; dic: string }>;
  /** Runs markdownlint on a page (on the backend, which bundles it). */
  lint(request: LintRequest): Promise<LintIssue[]>;
}
