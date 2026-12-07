# TechDocs CMS backend

The backend for the [TechDocs CMS](../techdocs-cms/README.md). It:

- reads a docs site's `mkdocs.yml`, nav and pages from the code host;
- keeps each person's draft edits ("change sets") in the database;
- saves them as a single commit on a branch (or the person's fork) and opens
  or updates a draft pull request (GitHub) or merge request (GitLab);
- tracks other open pull or merge requests that touch the docs, from
  webhooks plus a slow background check;
- tracks who is editing which page right now;
- runs markdownlint and serves the spellcheck dictionary.

It needs a module for each code host your docs live on:
[GitHub](../techdocs-cms-backend-module-github/README.md) or
[GitLab](../techdocs-cms-backend-module-gitlab/README.md).

## Install

For GitHub (swap `github` for `gitlab` in the package names for GitLab, or
add both):

```sh
yarn --cwd packages/backend add \
  @backstage-community/plugin-techdocs-cms-backend \
  @backstage-community/plugin-techdocs-cms-backend-module-github \
  @backstage/plugin-events-backend \
  @backstage/plugin-events-backend-module-github
```

In `packages/backend/src/index.ts`:

```ts
backend.add(import('@backstage-community/plugin-techdocs-cms-backend'));
backend.add(
  import('@backstage-community/plugin-techdocs-cms-backend-module-github'),
);

// Webhooks, so open pull requests show up straight away (recommended).
backend.add(import('@backstage/plugin-events-backend'));
backend.add(import('@backstage/plugin-events-backend-module-github'));
```

The plugin works without the events plugins; it then relies on the background
check and on refreshing when someone opens a docs site.

The plugin finds a docs site from the entity's
`backstage.io/techdocs-ref` annotation (`dir:` or `url:`), so entities need
that annotation and an `integrations` entry for their host.

## Webhooks

Each code host module's README explains its webhook:
[GitHub](../techdocs-cms-backend-module-github/README.md#webhooks) or
[GitLab](#gitlab-webhooks).

### GitLab webhooks

Point a GitLab **group** webhook (or a system hook, for everything) at:

```
https://<your-backstage>/api/events/http/gitlab
```

Turn on **Merge request events** and **Push events**, and set a secret token.
Give Backstage the same secret:

```yaml
events:
  modules:
    gitlab:
      webhookSecret: ${GITLAB_WEBHOOK_SECRET}
```

Requests without the right `X-Gitlab-Token` are rejected.

## Configuration

Everything is optional.

```yaml
techdocsCms:
  submission:
    # auto (default): a branch in the repo for people who can push to it,
    # otherwise a fork. Or always `fork`, or always `branch`.
    strategy: auto
    branchPrefix: techdocs-cms
  inflight:
    reconcileInterval: { minutes: 30 } # background check of open MRs
    activeRepoDays: 14 # only check repos edited in this many days
    ttl: { minutes: 5 } # refresh a site's MRs on open when older than this
    hideDraftsAfterDays: 30 # hide others' Draft MRs idle this long
  presence:
    ttlSeconds: 90 # drop an editor after this long without a heartbeat
  spellcheck:
    enabled: true
    language: en # only `en` ships today
    words: [Backstage, TechDocs] # never flagged, for everyone
  lint:
    enabled: true
  assets:
    maxBytes: 5242880 # largest image upload
    directory: images # image folder, relative to the page
```

Docs sites can also carry their own settings next to `mkdocs.yml`:

- `.techdocs-cms/dictionary.txt`: one word per line. "Add to the docs
  dictionary" in the editor writes here. `cspell.json` `words` work too.
- `.markdownlint.json` or `.markdownlint.yaml`: markdownlint rules. Without
  one, the editor uses rules that suit MkDocs (four-space list indents, no
  line-length rule).

## Permissions

| Permission                 | What it allows                                        |
| -------------------------- | ----------------------------------------------------- |
| `techdocs.cms.edit`        | Open the editor and save changes for an entity's docs |
| `techdocs.cms.page.create` | Add, rename and move pages                            |
| `techdocs.cms.admin`       | See everyone's change sets (read-only)                |

`edit` and `page.create` are catalog entity permissions.

We recommend allowing edits for anyone who can see the docs: every change is
still a pull or merge request that the code host's own rules (protected
branches, approvals, `CODEOWNERS`) review. If your policy allows by default, you're done.

To limit editing to an entity's owners:

```ts
import { isPermission } from '@backstage/plugin-permission-common';
import {
  catalogConditions,
  createCatalogConditionalDecision,
} from '@backstage/plugin-catalog-backend/alpha';
import {
  techdocsCmsEditPermission,
  techdocsCmsPageCreatePermission,
} from '@backstage-community/plugin-techdocs-cms-common';

// In your PermissionPolicy's handle(request, user):
if (
  isPermission(request.permission, techdocsCmsEditPermission) ||
  isPermission(request.permission, techdocsCmsPageCreatePermission)
) {
  return createCatalogConditionalDecision(
    request.permission,
    catalogConditions.isEntityOwner({
      claims: user?.info.ownershipEntityRefs ?? [],
    }),
  );
}
```

A person without permission still sees the editor in read-only mode, with a
note saying why.

## Database

The plugin uses its own database (through Backstage's database service) for
change sets, the open merge request index and presence. Tokens are never
stored.
