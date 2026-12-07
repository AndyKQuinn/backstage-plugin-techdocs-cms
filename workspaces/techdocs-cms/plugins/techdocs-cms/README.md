# TechDocs CMS

Edit TechDocs pages in a visual editor, without writing Markdown. Saving puts
your edits on a branch (or your fork) and opens a draft pull request (GitHub)
or merge request (GitLab) for review.

What you get:

- A visual editor that understands MkDocs Material: admonitions, tabs, code
  blocks, tables, task lists, Mermaid diagrams and front matter. Anything it
  can't show visually is kept byte-for-byte in a grey "rendered when
  published" box you can still edit as text.
- A Markdown source mode for people who prefer it.
- Nav editing for sites that use `nav:` in `mkdocs.yml` or the `literate-nav`
  plugin, plus new, renamed, moved and deleted pages (with link fixes).
- Open changes by others: a badge on the reader page, a warning when you open
  a page someone else is changing, and side-by-side or "friendly" diffs.
- Spellcheck, markdownlint, broken link and heading checks, a link picker,
  image paste and drop, autosave, and an outline.

Works with GitHub (github.com and Enterprise Server) and GitLab (gitlab.com
and self-hosted). Install the backend module for the host your docs live on.

## Packages

| Package                                                          | What it is                             |
| ---------------------------------------------------------------- | -------------------------------------- |
| `@backstage-community/plugin-techdocs-cms`                       | This frontend plugin                   |
| `@backstage-community/plugin-techdocs-cms-backend`               | The backend plugin                     |
| `@backstage-community/plugin-techdocs-cms-backend-module-github` | GitHub support                         |
| `@backstage-community/plugin-techdocs-cms-backend-module-gitlab` | GitLab support                         |
| `@backstage-community/plugin-techdocs-cms-common`                | Shared types, permissions and parsing  |
| `@backstage-community/plugin-techdocs-cms-node`                  | Interfaces for adding other code hosts |

Install the backend first: see
[the backend README](../techdocs-cms-backend/README.md).

## Install the frontend

```sh
yarn --cwd packages/app add @backstage-community/plugin-techdocs-cms
```

In `packages/app/src/App.tsx`, mount the CMS, add the reader addons and bind
the route back to the docs:

```tsx
import {
  techdocsCmsPlugin,
  TechDocsCmsEditAddon,
  TechDocsCmsInflightAddon,
  TechDocsCmsPage,
} from '@backstage-community/plugin-techdocs-cms';

const app = createApp({
  // ...
  bindRoutes({ bind }) {
    // ...
    bind(techdocsCmsPlugin.externalRoutes, {
      docs: techdocsPlugin.routes.docRoot,
    });
  },
});

const routes = (
  <FlatRoutes>
    {/* ... */}
    <Route
      path="/docs/:namespace/:kind/:name/*"
      element={<TechDocsReaderPage />}
    >
      <TechDocsAddons>
        <TechDocsCmsEditAddon />
        <TechDocsCmsInflightAddon />
      </TechDocsAddons>
    </Route>
    <Route path="/techdocs-cms" element={<TechDocsCmsPage />} />
  </FlatRoutes>
);
```

If you show TechDocs on entity pages too, add the same two addons inside that
`<TechDocsAddons>`.

`/techdocs-cms` lists the user's changes ("My doc changes"). The editor lives
at `/techdocs-cms/edit/:namespace/:kind/:name`; the "Edit this page" button
links there. You can add a sidebar item that points at `/techdocs-cms`.

### Sign in to GitHub or GitLab

Saving uses the person's own account, so pull or merge requests are theirs
and the code host's permissions apply. The plugin asks for a token through
`scmAuthApiRef` with write access: the `repo` scope on GitHub, and `api` plus
`write_repository` on GitLab. The token is sent with each request and never
stored.

`ScmAuth.createDefaultApiFactory()` covers github.com and gitlab.com. For
GitHub Enterprise or self-hosted GitLab, register your hosts in
`packages/app/src/apis.ts`:

```ts
import { githubAuthApiRef, gitlabAuthApiRef } from '@backstage/core-plugin-api';
import { ScmAuth, scmAuthApiRef } from '@backstage/integration-react';

createApiFactory({
  api: scmAuthApiRef,
  deps: { githubAuthApi: githubAuthApiRef, gitlabAuthApi: gitlabAuthApiRef },
  factory: ({ githubAuthApi, gitlabAuthApi }) =>
    ScmAuth.merge(
      ScmAuth.forGithub(githubAuthApi, { host: 'github.example.com' }),
      ScmAuth.forGitlab(gitlabAuthApi, { host: 'gitlab.example.com' }),
    ),
}),
```

You also need the matching auth provider in the backend
(`auth.providers.github` or `auth.providers.gitlab`). See the Backstage
[GitHub](https://backstage.io/docs/auth/github/provider) and
[GitLab](https://backstage.io/docs/auth/gitlab/provider) auth docs.

## Using it

1. Open a docs page and click **Edit this page**.
2. Edit. Your work is kept as a draft on the server (and in the browser) as
   you type.
3. Click **Save** (or press Ctrl/Cmd+S). The first save creates a branch, or
   a fork if you can't push to the repo, and opens a draft pull or merge
   request. Later saves update the same one.
4. Click **Ready for review** when you're done.

One change per docs site is open at a time; use **Start separate change** to
work on something unrelated.

If the published page changes while you edit, you'll see **Review and
update**: it shows what changed and lets you choose, paragraph by paragraph,
what to keep.

## Extending the editor

Add your own items to the Insert and `/` menus through
`techdocsCmsEditorExtensionsApiRef`. The simplest item inserts a Markdown
snippet, which the editor shows as a grey source box:

```ts
createApiFactory({
  api: techdocsCmsEditorExtensionsApiRef,
  deps: {},
  factory: () => ({
    insertItems: [
      {
        id: 'support-callout',
        label: 'Support contact',
        group: 'custom',
        run: editor =>
          editor
            .chain()
            .focus()
            .insertContent({
              type: 'rawBlock',
              attrs: {
                reason: 'unknown',
                source: '!!! info "Need help?"\n\n    Ask in #docs-help.\n',
              },
            })
            .run(),
      },
    ],
  }),
}),
```

You can also pass Tiptap `extensions` for editor behaviour such as shortcuts,
input rules or marks. New block types are not supported yet, because the
editor would not know how to write them back to Markdown.

## Developing

Run `yarn start` in the workspace root for the full app, or `yarn start` in
this folder for the plugin on its own (see [`dev`](./dev)).
