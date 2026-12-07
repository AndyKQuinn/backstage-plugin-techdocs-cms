# TechDocs CMS workspace

A visual editor for TechDocs that saves changes as GitHub pull requests or
GitLab merge requests. This
workspace follows the
[community-plugins](https://github.com/backstage/community-plugins) layout, so
you can work on the plugins in isolation and move them into another
Backstage repo later.

| Folder                                       | Package                                                                         |
| -------------------------------------------- | ------------------------------------------------------------------------------- |
| `plugins/techdocs-cms`                       | Frontend plugin ([README](plugins/techdocs-cms/README.md))                      |
| `plugins/techdocs-cms-backend`               | Backend plugin ([README](plugins/techdocs-cms-backend/README.md))               |
| `plugins/techdocs-cms-backend-module-github` | GitHub support ([README](plugins/techdocs-cms-backend-module-github/README.md)) |
| `plugins/techdocs-cms-backend-module-gitlab` | GitLab support ([README](plugins/techdocs-cms-backend-module-gitlab/README.md)) |
| `plugins/techdocs-cms-common`                | Shared code ([README](plugins/techdocs-cms-common/README.md))                   |
| `plugins/techdocs-cms-node`                  | Extension points ([README](plugins/techdocs-cms-node/README.md))                |
| `packages/app`, `packages/backend`           | A small Backstage app for trying it out                                         |

## Develop

```sh
yarn install
yarn start      # app + backend
yarn tsc        # type check
yarn test:all   # tests
yarn lint:all   # lint
yarn build:api-reports
```

End-to-end tests drive the dev app in a browser with Playwright. They save
to the local git sandbox (see below), so they need no GitHub, GitLab or
Docker. They start the app if it isn't running:

```sh
yarn test:e2e
```

[ARCHITECTURE.md](ARCHITECTURE.md) explains how the pieces fit together, with
diagrams.

### Try saving locally

The example docs sites are local folders, and the dev backend can save them
without GitHub or GitLab. Each folder gets a sandbox git repo in
`packages/backend/.techdocs-cms-local/` (git-ignored). Saving creates a
branch and a draft merge request there, and the example files stay as they
are. The sandbox's `main` branch always matches the folder on disk.

Look at what was saved with plain git:

```sh
cd packages/backend/.techdocs-cms-local
ls                                   # one repo per docs folder
git --git-dir=implicit-<id>.git log --all --oneline
git --git-dir=implicit-<id>.git diff main <branch>
```

To "merge", copy the branch into the folder. The merge request then counts
as merged and leaves the in-flight list:

```sh
git --git-dir=packages/backend/.techdocs-cms-local/implicit-<id>.git \
  --work-tree=examples/docs/implicit checkout <branch> -- .
```

(This doesn't remove files the branch deleted; remove those yourself.)

This is for development only. It lives in `packages/backend/src/localGit`,
not in the plugins, so a deployed Backstage only saves to GitHub or GitLab.

### Try saving against GitHub

To save to a real repo:

1. Make a GitHub repo for test docs with a `mkdocs.yml`, a `docs/index.md`
   and this `catalog-info.yaml`:

   ```yaml
   apiVersion: backstage.io/v1alpha1
   kind: Component
   metadata:
     name: my-test-docs
     annotations:
       backstage.io/techdocs-ref: dir:.
   spec:
     type: documentation
     lifecycle: experimental
     owner: guests
   ```

   Its `mkdocs.yml` needs `plugins: [techdocs-core]`.

2. Create a GitHub OAuth App at <https://github.com/settings/developers>
   with the homepage `http://localhost:3000` and the callback
   `http://localhost:7007/api/auth/github/handler/frame`.
3. Copy `app-config.local.example.yaml` to `app-config.local.yaml`, put your
   repo in the catalog location, and set `GITHUB_TOKEN`,
   `AUTH_GITHUB_CLIENT_ID` and `AUTH_GITHUB_CLIENT_SECRET` in your shell.
4. Run `yarn start`, sign in as a guest, open the docs for `my-test-docs` and
   click **Edit this page**. The first save opens a GitHub popup to give the
   CMS access, then creates a branch and a draft pull request.

TechDocs builds the docs with Docker here, so have Docker running (or set
`techdocs.generator.runIn: local` and install `mkdocs-techdocs-core`).

Webhooks can't reach `localhost`, so other people's pull requests show up
through refreshes instead (every 30 minutes by default, or when you open the editor).

GitLab works the same way with the GitLab integration, auth provider (`api`
scope) and an entity in a GitLab repo.

Every change to a published package needs a changeset (`yarn changeset`).

## Porting into another Backstage repo

The plugins only depend on published `@backstage/*` packages and each other,
so moving them is a copy:

1. Copy the five folders in `plugins/` into the other repo's `plugins/`.
2. Run `yarn install`. Check that the target uses Backstage 1.57 or newer,
   React 18 and Node 24, and line up any version differences in the copied
   `package.json` files.
3. Follow the install steps in the frontend and backend READMEs: the app
   routes and reader addons, the GitLab `scmAuthApi` setup, the backend
   modules, and the webhook.
4. Run `yarn tsc`, the tests and `yarn build:api-reports` in the target repo.

To publish from the community-plugins repo instead, copy this whole workspace
folder into `workspaces/` there; the layout and scripts already match.
