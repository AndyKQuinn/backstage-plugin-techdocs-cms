# TechDocs CMS architecture

How the pieces fit together. The diagrams are Mermaid, so GitHub and GitLab
render them.

## Packages

```mermaid
flowchart LR
  subgraph Browser
    reader["TechDocs reader<br/>+ CMS addons<br/>(Edit this page, in-flight badge)"]
    editor["Editor page<br/>(Tiptap visual + CodeMirror source)"]
    mine["My doc changes"]
  end

  subgraph plugins
    fe["techdocs-cms<br/>(frontend)"]
    common["techdocs-cms-common<br/>(types, parsing, permissions)"]
    be["techdocs-cms-backend<br/>(REST API, services, DB)"]
    node["techdocs-cms-node<br/>(ScmProvider interface,<br/>extension points)"]
    gh["backend-module-github"]
    gl["backend-module-gitlab"]
  end

  local["packages/backend/src/localGit<br/>(dev only)"]

  reader --> fe
  editor --> fe
  mine --> fe
  fe -- "HTTP /api/techdocs-cms" --> be
  fe --> common
  be --> common
  be --> node
  gh -- "registers provider" --> node
  gl -- "registers provider" --> node
  local -- "registers provider" --> node
  gh --> GitHub[(GitHub)]
  gl --> GitLab[(GitLab)]
  local --> sandbox[("Sandbox git repos<br/>.techdocs-cms-local/")]
  be --> catalog[(Catalog)]
  be --> db[("Database<br/>change sets, files,<br/>in-flight index, presence")]
```

The backend never talks to a code host directly. Everything goes through an
`ScmProvider` from `-node`, and each host is one backend module. The local
provider is a module in the dev app's backend, not a plugin, so a deployed
Backstage has only the GitHub and GitLab modules.

## Where a docs site lives

`DocsProjectService.resolveSource` turns an entity into a provider and a repo:

```mermaid
flowchart TD
  e["Entity with backstage.io/techdocs-ref"] --> ref{"techdocs-ref"}
  ref -- "url:…" --> url["That URL"]
  ref -- "dir:…" --> loc{"Location the entity<br/>came from"}
  loc -- "url (a repo)" --> url2["dir resolved against<br/>the location URL"]
  loc -- "file (local folder)" --> file["file://local/&lt;absolute folder&gt;"]
  url --> host{"Provider for<br/>the URL's host?"}
  url2 --> host
  file --> host
  host -- yes --> scm["Editable:<br/>provider + repo + rootDir"]
  host -- "no, host is local" --> ro1["Read-only:<br/>unsupported-source"]
  host -- "no, other host" --> ro2["Read-only:<br/>no-scm-provider"]
```

For a read-only site, the editor shows a notice instead of an empty editor.
A user without the edit permission sees the editor, but read-only.

## Editing and saving

Drafts live in three places, each a fallback for the one after it:

1. **The browser** (autosave in IndexedDB), on every change.
2. **The backend database** ("staged" files of a change set), about 1.5 s
   after typing stops.
3. **The code host** (one commit on a branch, plus a draft merge or pull
   request), when the user clicks Save.

```mermaid
sequenceDiagram
  actor U as User
  participant E as Editor (browser)
  participant B as CMS backend
  participant D as Database
  participant P as ScmProvider
  participant H as Code host

  U->>E: Open page
  E->>B: GET project, GET page
  B->>P: branch head, tree, file
  P->>H: read
  U->>E: Type
  E->>E: Autosave to browser storage
  E->>B: POST changesets (first edit only)
  E->>B: PUT changesets/:id/files (debounced)
  B->>D: Store staged files
  U->>E: Save (title, message)
  E->>B: POST changesets/:id/save + user's SCM token
  B->>P: getBranchHead(default branch)
  Note over B: Merge each staged file with upstream<br/>changes since it was written (conflict → 409)
  B->>P: writeBranch(one commit on upstream head)
  P->>H: commit, force-update branch
  B->>P: createMergeRequest(draft) or updateMergeRequest
  B->>D: Record merge request, mark change set saved
  B-->>E: Change set + merge request link
  U->>E: Ready for review
  E->>B: POST changesets/:id/ready
  B->>P: updateMergeRequest(draft: false)
```

Every save rewrites the branch as one commit on the current upstream head,
so a merge request always shows exactly the user's changes. The user's code
host token is sent with each request and never stored; background reads use
the integration token.

## Changes in flight

The CMS keeps an index of open merge or pull requests per repo, so it can
warn about overlapping edits.

```mermaid
flowchart LR
  wh["Webhooks<br/>(events topics github, gitlab)"] --> inf["InflightService"]
  sched["Scheduled reconcile<br/>(every 30 min by default)"] --> inf
  open["Editor opened"] --> inf
  inf -- "listOpenMergeRequests,<br/>getMergeRequestPaths" --> prov["ScmProvider"]
  inf --> idx[("In-flight index<br/>repo → merge requests → paths")]
  idx --> badge["Reader badge:<br/>open changes to this page"]
  idx --> warn["Editor: warning and<br/>side-by-side or friendly diff"]
  idx --> save["Save dialog:<br/>overlapping changes"]
  pres["Presence heartbeats"] --> people["Editor: who else is<br/>editing this page"]
```

Webhooks can't reach `localhost`, so in development the index fills from the
scheduled reconcile and from opening the editor.

## Local git provider (development)

```mermaid
flowchart LR
  folder["examples/docs/&lt;site&gt;<br/>(files on disk)"] -- "snapshot on every<br/>read of main" --> main["sandbox: main"]
  main -- "writeBranch:<br/>one commit on main" --> branch["sandbox: techdocs-cms/&lt;user&gt;/…"]
  branch --> reviews[("techdocs-cms-reviews.json<br/>merge requests")]
  folder -. "you copy a branch<br/>into the folder (git checkout)" .-> merged["Merge request counts as merged:<br/>folder matches the branch"]
```

- One bare repo per docs folder in `packages/backend/.techdocs-cms-local/`,
  named `<folder>-<hash>.git`.
- Writes use git plumbing (`hash-object`, `update-index`, `write-tree`,
  `commit-tree`, `update-ref`) with a temporary index, so the docs folder
  and any repo around it are never written.
- Nobody signs in: the frontend sends the placeholder token `local` for
  the `local` host, and the provider ignores it.

## Tests

| Layer               | Where                                                               | What it covers                                                                                |
| ------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Unit and component  | `plugins/*/src/**/*.test.ts(x)`                                     | Markdown round-trip, nav parsing, diff views, assist checks, permission gating, session logic |
| Provider            | `plugins/*-module-*/src/*.test.ts`, `packages/backend/src/localGit` | GitHub and GitLab APIs (mocked with msw), local git against real git in a temp folder         |
| Backend integration | `plugins/techdocs-cms-backend/src/**/*.test.ts`                     | Save, rebuild on upstream drift, conflicts, forks, webhooks, with `startTestBackend`          |
| End to end          | `packages/app/e2e-tests/techdocs-cms.test.ts`                       | The real app and backend in a browser, saving to the local sandbox. See below.                |

The end-to-end tests run against the dev app with Playwright. They use their
own docs site (`examples/docs/e2e`, entity `e2e-test-docs`), discard every
change they make, and check that the docs folder never changes:

- Local docs open editable. Opening them, or switching between visual and
  Markdown mode, saves nothing and logs no errors.
- Edit → **Save as Draft merge request** → **Ready for review** → listed in
  My doc changes → **Discard**. The sandbox branch holds exactly the edit,
  and untouched Markdown stays byte for byte.
- Switching between pages shows each page's own content and changes neither.
- **New page** adds the file and a nav entry in `mkdocs.yml`, and both are
  saved.
- Spellcheck: click a flagged word and pick a suggestion.

Run them with the dev app running (or let Playwright start it):

```sh
yarn test:e2e
```
