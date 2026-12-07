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
  HttpAuthService,
  PermissionsService,
  UserInfoService,
} from '@backstage/backend-plugin-api';
import { InputError, NotFoundError } from '@backstage/errors';
import { loadDictionary } from './service/dictionaries';
import { lintMarkdown } from './service/lint';
import {
  createChangeSetRequestSchema,
  lintRequestSchema,
  presenceRequestSchema,
  saveChangeSetRequestSchema,
  stageFilesRequestSchema,
  uploadAssetRequestSchema,
} from '@backstage-community/plugin-techdocs-cms-common';
import express from 'express';
import Router from 'express-promise-router';
import { z } from 'zod';
import { CmsSettings } from './config';
import {
  ChangeSetService,
  SaveConflictError,
} from './service/ChangeSetService';
import { DocsProjectService } from './service/DocsProjectService';
import { InflightService } from './service/InflightService';
import {
  getUserScmCredentials,
  requireUserScmCredentials,
} from './service/scmToken';

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new InputError(
      result.error.issues
        .map(i => `${i.path.join('.')}: ${i.message}`)
        .join('; '),
    );
  }
  return result.data;
}

const pathQuery = (value: unknown, name = 'path'): string => {
  if (typeof value !== 'string' || !value)
    throw new InputError(`${name} is required`);
  if (value.startsWith('/') || value.split('/').includes('..')) {
    throw new InputError(`${name} must be repo-relative`);
  }
  return value;
};

export async function createRouter(options: {
  httpAuth: HttpAuthService;
  userInfo: UserInfoService;
  permissions: PermissionsService;
  projects: DocsProjectService;
  changeSets: ChangeSetService;
  inflight: InflightService;
  settings: CmsSettings;
}): Promise<express.Router> {
  const { httpAuth, userInfo, projects, changeSets, inflight } = options;
  const router = Router();
  // Image uploads arrive as base64 JSON, so allow for their encoded size.
  router.use(
    express.json({
      limit: Math.ceil(options.settings.maxAssetBytes * 1.4) + 64 * 1024,
    }),
  );

  const user = (req: express.Request) =>
    httpAuth.credentials(req, { allow: ['user'] });

  router.get('/entities/:ref/project', async (req, res) => {
    const credentials = await user(req);
    res.json(
      await projects.getProject(
        req.params.ref,
        credentials,
        getUserScmCredentials(req),
      ),
    );
  });

  router.get('/entities/:ref/pages', async (req, res) => {
    const credentials = await user(req);
    const ref = typeof req.query.ref === 'string' ? req.query.ref : undefined;
    res.json(
      await projects.getPage(
        req.params.ref,
        pathQuery(req.query.path),
        credentials,
        {
          ...(ref ? { ref } : {}),
          userCreds: getUserScmCredentials(req),
        },
      ),
    );
  });

  router.get('/entities/:ref/changesets', async (req, res) => {
    res.json(await changeSets.listForEntity(req.params.ref, await user(req)));
  });

  router.post('/entities/:ref/changesets', async (req, res) => {
    const body = parse(createChangeSetRequestSchema, req.body ?? {});
    res
      .status(201)
      .json(await changeSets.create(req.params.ref, await user(req), body));
  });

  router.get('/me/changesets', async (req, res) => {
    res.json(
      await changeSets.listMine(await user(req), {
        all: req.query.all === 'true',
      }),
    );
  });

  router.get('/changesets/:id', async (req, res) => {
    res.json(await changeSets.get(req.params.id, await user(req)));
  });

  router.put('/changesets/:id/files', async (req, res) => {
    const body = parse(stageFilesRequestSchema, req.body);
    res.json(await changeSets.stage(req.params.id, await user(req), body));
  });

  router.post('/changesets/:id/save', async (req, res) => {
    const body = parse(saveChangeSetRequestSchema, req.body);
    const credentials = await user(req);
    res.json(
      await changeSets.save(
        req.params.id,
        credentials,
        requireUserScmCredentials(req),
        body,
      ),
    );
  });

  router.post('/changesets/:id/ready', async (req, res) => {
    const credentials = await user(req);
    res.json(
      await changeSets.markReady(
        req.params.id,
        credentials,
        requireUserScmCredentials(req),
      ),
    );
  });

  router.post('/changesets/:id/assets', async (req, res) => {
    const body = parse(uploadAssetRequestSchema, req.body);
    res
      .status(201)
      .json(await changeSets.uploadAsset(req.params.id, await user(req), body));
  });

  router.delete('/changesets/:id', async (req, res) => {
    await changeSets.discard(
      req.params.id,
      await user(req),
      getUserScmCredentials(req),
    );
    res.status(204).end();
  });

  router.get('/entities/:ref/inflight', async (req, res) => {
    const raw = req.query.paths;
    let list: unknown[] = [];
    if (Array.isArray(raw)) list = raw;
    else if (typeof raw === 'string') list = raw.split(',');
    const paths = list.map(p => pathQuery(p, 'paths')).slice(0, 200);
    res.json(
      await inflight.getInflight(req.params.ref, paths, await user(req)),
    );
  });

  router.get('/entities/:ref/inflight/:mrId/pages', async (req, res) => {
    const credentials = await user(req);
    res.json(
      await inflight.getInflightPage(
        req.params.ref,
        req.params.mrId,
        pathQuery(req.query.path),
        credentials,
        requireUserScmCredentials(req),
      ),
    );
  });

  router.post('/lint', async (req, res) => {
    await user(req);
    const body = parse(lintRequestSchema, req.body);
    res.json(await lintMarkdown(body.markdown, body.config));
  });

  router.get('/dictionaries/:lang', async (req, res) => {
    await user(req);
    const dictionary = await loadDictionary(req.params.lang);
    if (!dictionary)
      throw new NotFoundError(`No dictionary for ${req.params.lang}`);
    res.set('Cache-Control', 'private, max-age=604800');
    res.json(dictionary);
  });

  router.post('/presence', async (req, res) => {
    const body = parse(presenceRequestSchema, req.body);
    const credentials = await user(req);
    const info = await userInfo.getUserInfo(credentials).catch(() => undefined);
    const displayName = info?.userEntityRef.split('/').pop();
    await inflight.heartbeat(credentials, body, displayName);
    res.status(204).end();
  });

  router.use(
    (
      err: Error,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (err instanceof SaveConflictError) {
        res.status(409).json(err.body);
        return;
      }
      next(err);
    },
  );

  return router;
}
