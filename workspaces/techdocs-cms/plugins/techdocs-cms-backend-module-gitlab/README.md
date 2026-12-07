# TechDocs CMS: GitLab module

Adds GitLab (gitlab.com and self-hosted) to the
[TechDocs CMS backend](../techdocs-cms-backend/README.md).

```sh
yarn --cwd packages/backend add @backstage-community/plugin-techdocs-cms-backend-module-gitlab
```

```ts
backend.add(
  import('@backstage-community/plugin-techdocs-cms-backend-module-gitlab'),
);
```

It sets up one provider for each `integrations.gitlab` entry:

```yaml
integrations:
  gitlab:
    - host: gitlab.example.com
      apiBaseUrl: https://gitlab.example.com/api/v4
      token: ${GITLAB_TOKEN} # read-only is enough
```

## Tokens

- **The integration token** is only used to read: docs content and the list
  of open merge requests. A token with `read_api` is enough.
- **Writes use the person's own token**, which the frontend gets from
  GitLab sign-in with the `api` and `write_repository` scopes and sends with
  each request. It is never stored. Branches, forks, commits and merge
  requests are made as that person.
- **Merge request content** (diffs, changed pages) is also read with the
  person's token, so they only see changes in projects they can access.

## How saving works

- People with Developer access or above get a branch in the project; others
  get a fork in their own namespace. GitLab creates forks in the background;
  the editor shows "Setting up…" until the fork is ready.
- Every save rewrites the branch as one commit on top of the latest default
  branch, so the merge request always has a single clean commit.
- If someone pushes to the branch outside the CMS, the next save stops and
  asks what to do instead of overwriting their work.
- Merge requests start as Drafts (`Draft:` title prefix). **Ready for review**
  removes the prefix.

Webhooks: see the backend README. This module reads `merge_request` and
`push` events from the `gitlab` events topic.
