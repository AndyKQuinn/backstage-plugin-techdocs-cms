/*
 * Dev harness backend for the TechDocs CMS workspace.
 *
 * Wires the minimum Backstage needs to run the CMS end-to-end: catalog,
 * TechDocs, GitHub and GitLab auth, permissions, events (for webhooks) and
 * the CMS backend plus its GitHub and GitLab modules.
 */

import { createBackend } from '@backstage/backend-defaults';
import { techdocsCmsModuleLocalGit } from './localGit/module';

const backend = createBackend();

backend.add(import('@backstage/plugin-app-backend'));
backend.add(import('@backstage/plugin-proxy-backend'));

// catalog
backend.add(import('@backstage/plugin-catalog-backend'));
backend.add(import('@backstage/plugin-catalog-backend-module-logs'));

// techdocs
backend.add(import('@backstage/plugin-techdocs-backend'));

// auth: guest for quick local runs, GitHub or GitLab for real CMS saves
backend.add(import('@backstage/plugin-auth-backend'));
backend.add(import('@backstage/plugin-auth-backend-module-guest-provider'));
backend.add(import('@backstage/plugin-auth-backend-module-github-provider'));
backend.add(import('@backstage/plugin-auth-backend-module-gitlab-provider'));

// permissions (allow-all in the harness; see the plugin README for policies)
backend.add(import('@backstage/plugin-permission-backend'));
backend.add(
  import('@backstage/plugin-permission-backend-module-allow-all-policy'),
);

// events: receives webhooks at /api/events/http/github and .../gitlab
backend.add(import('@backstage/plugin-events-backend'));
backend.add(import('@backstage/plugin-events-backend-module-github'));
backend.add(import('@backstage/plugin-events-backend-module-gitlab'));

// search: in-memory index of catalog entities and TechDocs pages, used by
// the TechDocs reader's search box
backend.add(import('@backstage/plugin-search-backend'));
backend.add(import('@backstage/plugin-search-backend-module-catalog'));
backend.add(import('@backstage/plugin-search-backend-module-techdocs'));
// TechDocs CMS
backend.add(import('@backstage-community/plugin-techdocs-cms-backend'));
backend.add(
  import('@backstage-community/plugin-techdocs-cms-backend-module-github'),
);
backend.add(
  import('@backstage-community/plugin-techdocs-cms-backend-module-gitlab'),
);
// Development only: edit the local example docs, saving to sandbox git repos.
backend.add(techdocsCmsModuleLocalGit);

backend.start();
