# TechDocs CMS: GitHub module

Adds GitHub (github.com and GitHub Enterprise Server) to the
[TechDocs CMS backend](../techdocs-cms-backend/README.md).

```sh
yarn --cwd packages/backend add @backstage-community/plugin-techdocs-cms-backend-module-github
```

```ts
backend.add(
  import('@backstage-community/plugin-techdocs-cms-backend-module-github'),
);
```

It sets up one provider for each `integrations.github` entry:

```yaml
integrations:
  github:
    - host: github.com
      token: ${GITHUB_TOKEN} # read-only is enough
```

GitHub Apps configured on the integration (`apps:`) work too.

## Tokens

- **The integration token (or GitHub App)** is only used to read: docs
  content and the list of open pull requests. A fine-grained token with
  "Contents: read" and "Pull requests: read" is enough.
- **Writes use the person's own token**, which the frontend gets from GitHub
  sign-in and sends with each request. It is never stored. GitHub OAuth Apps
  only offer the broad `repo` scope for this, so the sign-in popup asks for
  it. Branches, forks, commits and pull requests are made as that person.
- **Pull request content** is also read with the person's token, so they
  only see changes in repos they can access.

Set up GitHub sign-in in the backend (`auth.providers.github`, with
`@backstage/plugin-auth-backend-module-github-provider`). See the
[Backstage GitHub auth docs](https://backstage.io/docs/auth/github/provider).

## How saving works

- People who can push to the repo get a branch there; others get a fork in
  their own account (GitHub creates it in the background, so the editor
  shows "Setting up…" for a moment).
- Every save rewrites the branch as one commit on top of the latest default
  branch, using the Git Data API.
- Pull requests start as drafts. **Ready for review** marks them ready
  (through GitHub's GraphQL API, the only way to change draft state). On
  plans without draft pull requests for private repos, the pull request
  opens as a normal one instead.

## Webhooks

Add `@backstage/plugin-events-backend` and
`@backstage/plugin-events-backend-module-github`, then add a repository or
organization webhook:

- Payload URL: `https://<your-backstage>/api/events/http/github`
- Content type: `application/json`
- Events: **Pull requests** and **Pushes**
- Secret: the same value as `events.modules.github.webhookSecret`

Without webhooks, open pull requests still show up through the background
check and when someone opens a docs site.
