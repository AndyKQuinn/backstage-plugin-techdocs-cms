## Context

TechDocs sources are Markdown plus `mkdocs.yml`. They live in the entity's own repo, referenced by the `backstage.io/techdocs-ref` annotation (usually `dir:.`). They are built by `mkdocs-techdocs-core`, which bundles Material and a fixed set of extensions. Teams also commonly add `literate-nav`, `awesome-pages`, `monorepo` (`!include`), `macros`, and `pymdownx.snippets`.

The project is greenfield. The plugin has to be developed in isolation and later dropped into the user's Backstage app, which uses the **legacy `App.tsx` frontend**, and possibly into `backstage/community-plugins`. It must therefore follow that repo's workspace conventions and use only public Backstage APIs.

**The SCM is GitLab** (v1). The main audience is people who don't know Markdown and often have only Reporter or Guest access to docs repos. Simplicity is an explicit goal: where a choice exists, the simplest approach that works wins.

## Decisions log (from design review)

| #   | Topic          | Decision                                                                                                                                                   |
| --- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | SCM            | GitLab only in v1. Build the `ScmProvider` interface now and add GitHub later.                                                                             |
| 2   | Strategy       | `auto`: a branch in upstream for Developer+ users, a fork for everyone else. Config can force either.                                                      |
| 3   | Tokens         | GitLab OAuth through `ScmAuthApi`, requesting `api` scope at the first save. The token is sent per request and never stored.                               |
| 4   | Save           | The first Save opens a **Draft MR**. "Ready for review" removes Draft status.                                                                              |
| 5   | Scope          | One rolling change set per user per docs site, keyed by (user, repo, `mkdocs.yml` path). Starting a separate change is opt-in.                             |
| 6   | Index          | GitLab group or system webhooks are the primary source, with a slow reconciliation poll (30–60 min) over active repos and a refresh when a page is opened. |
| 7   | Privacy        | MR metadata (count, author, title, link) is shared. MR _content_ is fetched with the viewer's own GitLab token.                                            |
| 8   | Concurrency    | No locks. Users are warned up front. Out-of-date changes go through a guided "review and update".                                                          |
| 9   | Branch updates | **Rebuild, never merge.** Every save writes one commit on the latest upstream and overwrites the branch.                                                   |
| 10  | Unknown syntax | Grey "rendered when published" boxes, kept exactly as they were; the rest of the page edits visually.                                                      |
| 11  | v1 scope       | Includes everything in the proposal (nav move/rename, images, presence, lint and links) except GitHub.                                                     |
| 12  | Who edits      | Anyone who can see the docs. The MR review is the gate. A permission lets admins tighten this.                                                             |
| 13  | Frontend       | Legacy `App.tsx` exports first. New frontend system later.                                                                                                 |
| 14  | Edit surface   | A separate full-screen editor styled like TechDocs, opened from "Edit this page" in the reader.                                                            |
| 15  | Nav styles     | Editable: `mkdocs-nav`, `literate-nav`, and implicit. Detected but read-only for nav: `awesome-pages` and `monorepo`.                                      |
| 16  | Stale drafts   | No auto-close. Draft MRs idle for 30 days or more are hidden from banners. One-click discard.                                                              |
| 17  | Reviewers      | GitLab CODEOWNERS and approval rules, plus an "Owner: <catalog owner>" line in the MR description.                                                         |

## Goals / Non-Goals

**Goals:**

- Visual editing whose output is byte-identical outside edited regions, so MRs stay reviewable.
- A Git-native workflow where every save becomes a commit on a branch plus one Draft MR, made with the user's own GitLab identity.
- Awareness of concurrent edits (open MRs and live presence) at page granularity, driven by webhooks so it scales.
- Features driven by the docs' own `mkdocs.yml`.
- A workspace that can be built, tested, and run standalone and moved as one directory.

**Non-Goals (v1):**

- GitHub, Bitbucket, or Azure DevOps. The interface exists, but only GitLab is implemented.
- New frontend system extensions. The legacy exports come first.
- Real-time co-editing (CRDT/OT), and page locking.
- Server-side git clones or merges, and preserving commit history inside CMS MRs.
- A server-side MkDocs build or preview. Macros and snippets are not executed.
- Nav _editing_ for `awesome-pages` and `monorepo` sub-sites. These are detected and their nav is shown read-only; page content is still editable.
- Automatically closing stale MRs, and mapping Backstage groups to GitLab reviewers.
- In-place editing inside the TechDocs reader.

## Decisions

### D1. Workspace layout mirrors community-plugins

```
workspaces/techdocs-cms/
  package.json, backstage.json, tsconfig.json, app-config.yaml, .changeset/
  packages/app            # dev frontend (legacy createApp, matching the target app)
  packages/backend        # dev backend (new backend system)
  plugins/
    techdocs-cms                         # frontend plugin (+ TechDocs addons)
    techdocs-cms-backend                 # REST API, change tracker, DB
    techdocs-cms-common                  # types, API contracts, permissions, isomorphic markdown/mkdocs core
    techdocs-cms-node                    # backend extension points (scm providers, feature detectors)
    techdocs-cms-backend-module-gitlab
```

Package names use `@backstage-community/plugin-techdocs-cms*` and plugin ID `techdocs-cms`. A GitHub module slots in later through the same extension point.

### D2. Editor: Tiptap over a remark mdast bridge, with source-splice serialization

- **Parsing.** unified/remark plus micromark extensions for MkDocs syntax: admonitions and details (`!!!` / `???`), content tabs (`===`), attr_list, abbreviations, definition lists, footnotes, GFM tables and task lists, and front matter. Every node keeps its `position`.
- **Implementation note.** MkDocs containers are found with a line scan that mirrors Python-Markdown: a header at column 0 after a blank line, then 4-space-indented lines, with fenced code skipped. This replaced the planned micromark extensions. Between containers, `mdast-util-from-markdown` with GFM does the parsing. Each page is split into contiguous blocks, each holding its `raw` source and `trailing` whitespace, so unedited output is byte-identical by construction. Definition lists are opaque in v1.
- **Opaque blocks.** Anything without a mapping (`{{ macros }}`, `--8<--` snippets, raw HTML, unknown extensions) becomes an **opaque block**. It is a grey "rendered when published" box, kept verbatim, and editable as plain text.
- **Serialization.** Unchanged top-level blocks emit their original source slice. Changed blocks are re-serialized in the document's detected style (list marker, emphasis character, fences, indent). Line endings and the trailing newline are preserved. A property test checks `serialize(parse(src)) === src` across a fixture corpus.
- **Source mode.** A CodeMirror 6 fallback.

_Alternatives considered:_ Milkdown, Lexical, and BlockNote. All were rejected because of Markdown fidelity or because their custom node views are too limited.

### D3. Feature profile computed server-side from `mkdocs.yml`

A tolerant YAML load (`!ENV`, `!!python/*`, `!relative`, and `!include` are kept as opaque tags) produces a `FeatureProfile` with:

- the markdown extensions, with `techdocs-core` implied extensions expanded;
- `navStrategy` (`mkdocs-nav` | `literate-nav` | `awesome-pages` | `implicit`), plus a `navEditable` flag that is false for `awesome-pages` and when the `monorepo` plugin is detected;
- `docsDir` and the nav file.

The profile is cached per repo and head SHA. Detection is extensible through `techdocsCmsFeatureDetectorExtensionPoint`.

### D4. Navigation writers

- **`mkdocs-nav`.** Edit `nav:` with the `yaml` Document API, which preserves comments, order, and quoting.
- **`literate-nav`.** Edit the nav Markdown list through the same remark splice pipeline.
- **`implicit`.** Pages are listed alphabetically from the file tree. Reorder is disabled with an explanation. Moves only relocate files.
- **`awesome-pages` and `monorepo`.** The nav is shown read-only with a notice. Creating a page is allowed in `awesome-pages` (the file is placed and ordering is left to `.pages`). Page content is fully editable.

Moving or renaming a page updates the nav entries and offers to rewrite inbound relative links.

### D5. Change sets: one rolling change set per user per docs site

- **Change set row.** Key is `(user_ref, repo, mkdocs_path)`. Stores strategy (`fork` | `branch`), target project (fork or upstream), branch name, `base_sha` (the upstream commit the branch was last rebuilt on), the staged files (full content per touched path), MR IID and URL, `draft` flag, and status (`active`, `forking`, `merged`, `closed`, `abandoned`).
- **Separate changes.** "Start separate change" creates a second active change set for the same site. The editor asks which one to save into only when more than one is active.
- **Strategy (`auto`).** Look up the user's access level on upstream. Developer or higher → `branch` in upstream (`techdocs-cms/<username>/<slug>`). Otherwise → `fork` in the user's personal namespace, created on first save and polled through `import_status`. While that runs, the change set status is `forking`. Config `techdocsCms.submission.strategy` can force `fork` or `branch`.

### D6. Save = rebuild the branch from the latest upstream (no git merges)

On every save:

1. Read the current upstream default-branch head SHA (`H`).
2. For each staged file, run a three-way merge (`node-diff3`) of `base` (the file at `base_sha`), `theirs` (the file at `H`), and `mine` (the staged content):
   - If upstream didn't touch the file, mine wins outright.
   - If the merge is clean, the result is the new staged content.
   - If it conflicts, return `409` with conflict hunks. The editor shows the "review and update" view (D8), where the user picks a side per hunk, and the save is retried.
3. Make one GitLab commits API call: `POST /projects/:target/repository/commits` with `branch`, `start_sha: H`, `start_project: <upstream>` (for forks), `force: true`, and `actions[]` covering **all** of the change set's files. The branch now holds exactly one commit on top of the latest upstream.
4. Set `base_sha = H`. On the first save, open a **Draft MR** from target and branch to upstream default. Its description includes:

   - the touched pages;
   - an `Owner: <catalog owner ref>` line;
   - a back-link to the docs;
   - a `<!-- techdocs-cms -->` marker.

   Later saves update the title and description if they changed.

**Why:**

- It is one save path for normal saves, drifted saves, and resolving a conflicted MR.
- It needs no clone, and CMS MRs are always a single clean commit on the latest main.
- The cost: commit history inside the MR is replaced on every save, and earlier MR line comments may show as "outdated". That is acceptable for docs edits.

_Alternatives considered:_

- Appending commits and merging upstream through a server-side clone. Rejected for the disk, CPU, and failure-mode complexity.
- GitLab's rebase API. Rejected because it fails on conflicts with no way to resolve them.

**Concurrent tabs.** Each save sends the change set's `revision` (incremented on every successful save). A mismatch returns `409 stale-revision` with a reload prompt.

**Outside updates.** If someone pushes to the CMS branch from outside the CMS (the head no longer equals the last CMS commit), the save is refused with a notice. A force overwrite would silently drop their commit.

### D7. Credentials

The frontend gets a GitLab token through `ScmAuthApi` (`api` scope requested at the first save, or the first content view per D9) and sends it in `x-techdocs-cms-scm-token`. The backend uses it for all writes and all MR-content reads. It is never persisted or logged.

Background work (webhooks and the reconciliation poll) uses the integration token from `integrations.gitlab`, which needs `read_api`.

### D8. Ready for review, out-of-date changes, and stale drafts

- **"Ready for review"** removes the MR's Draft status (`PUT /merge_requests/:iid` title prefix or `draft: false`). The plugin does not set reviewers; GitLab CODEOWNERS and approval rules do the routing.
- **Out-of-date detection.**

  - From webhooks, when the upstream default branch moves.
  - When an MR reports `has_conflicts`.
  - On editor open, when `base_sha` is no longer the upstream head and an upstream commit touched a staged file.

  When detected, the change set is flagged `outOfDate`. The editor and "My changes" page show "This page changed since you started — Review and update". The flow opens the friendly diff, then the per-hunk resolver if needed, then Save (D6).

- **Stale drafts.** In-flight lists hide Draft MRs whose `updated_at` is older than `techdocsCms.inflight.hideDraftsAfterDays` (default 30). "My changes" lists all of the user's change sets with a one-click **Discard**: close the MR, delete the branch, mark the change set abandoned.

### D9. In-flight awareness

- **Index table.** `inflight_mrs`: repo, IID, author, title, URL, draft, `updated_at`, head SHA, and changed paths. Only MRs touching `docsDir`, `mkdocs.yml`, or the nav file are kept.
- **Sources:**
  1. **GitLab group or system webhooks** (primary). They arrive through `@backstage/plugin-events-backend` and a GitLab events module, covering `merge_request` and `push` events (`push` to the default branch marks out-of-date change sets). Changed paths are fetched with the integration token when an MR is opened or updated.
  2. **Reconciliation poll.** Every 30–60 minutes, cluster-locked through `SchedulerService`. It runs only over repos with CMS activity or views in the last N days, and catches missed webhooks.
  3. **On-open refresh.** Runs when a repo's index entry is older than its TTL.
- **Privacy split.** The in-flight API returns metadata only (count, author, title, draft, age, link), gated by catalog read access to the entity. Fetching an MR's version of a page, or its diff, uses the **viewer's** GitLab token, so GitLab enforces access. A reader with no token sees the list and a "Sign in to GitLab to view changes" prompt.
- **Presence.** Heartbeats every 30s with a TTL of 90s, stored in the DB. Works across replicas.

### D10. Diff views

- **Source diff.** CodeMirror merge view.
- **Friendly diff.** A block-level LCS over the mdast, plus word-level `diffWordsWithSpace` inside changed text blocks, rendered with the editor's read-only node views as `<ins>` / `<del>`. Opaque blocks show an inline source diff.
- **Nav tree diff.** Shows added, removed, moved, and renamed entries.
- **Comparison targets.** Draft vs. base, upstream vs. an MR, and draft vs. an MR, plus the per-hunk resolver used by D8.

### D11. Permissions

`-common` defines:

- `techdocs.cms.edit`: a resource permission on `catalog-entity`;
- `techdocs.cms.page.create`;
- `techdocs.cms.admin`.

The plugin's documented default is **allow for any user who can read the entity**: the MR review is the gate. Adopters can tighten it with policy conditions, for example `IS_ENTITY_OWNER` or a pilot group. The backend enforces these on every mutating endpoint. The frontend hides affordances with `usePermission`.

### D12. Frontend surfaces (legacy-first)

- **Exports.** `techdocsCmsPlugin`, `TechDocsCmsPage` (routable; mounted by adopters at `/docs/:namespace/:kind/:name/edit/*`), `TechDocsCmsMyChangesPage`, and TechDocs addons `TechDocsCmsEditAddon` and `TechDocsCmsInflightAddon` (Header/Subheader locations). New frontend system wrappers follow later.
- **Editor.** A separate full-screen page styled from the Backstage theme to look like TechDocs:
  - nav tree on the left;
  - document in the centre;
  - right panel with three tabs: pending changes, people editing, and Problems (spell, lint, links);
  - sticky Save bar, plus "Ready for review" and "Back to docs".

### D13. Authoring assistance (client-side, Web Worker)

- **Spellcheck.** nspell with an `en_US` Hunspell dictionary. Words are merged from config, the repo dictionary (`.techdocs-cms/dictionary.txt` or `cspell.json`), and a per-user ignore list. Code, URLs, and opaque blocks are skipped.
- **Lint.** markdownlint, using the repo's `.markdownlint.*` when present.
- **Links.** Internal link and anchor validation against the file tree and heading slugs.
- **Images.** Paste, drop, or pick. The image is staged as a binary file, with a size limit.
- **Autosave.** IndexedDB, with a restore prompt.

### D14. Backend API (REST, `/api/techdocs-cms`)

| Method   | Path                              | Purpose                                                                              |
| -------- | --------------------------------- | ------------------------------------------------------------------------------------ |
| GET      | `/entities/:ref/project`          | feature profile, file tree, nav model, the user's active change sets                 |
| GET      | `/entities/:ref/pages?path=&ref=` | page source and blob SHA (a non-default `ref` requires the user token)               |
| GET/POST | `/entities/:ref/changesets`       | list or create the user's change sets                                                |
| PUT      | `/changesets/:id/files`           | stage file changes (create, update, delete, move)                                    |
| POST     | `/changesets/:id/save`            | rebuild branch, commit, and open/update Draft MR (409 on conflict or stale revision) |
| POST     | `/changesets/:id/ready`           | remove Draft status                                                                  |
| POST     | `/changesets/:id/assets`          | upload an image (staged)                                                             |
| DELETE   | `/changesets/:id`                 | discard (close MR, delete branch)                                                    |
| GET      | `/me/changesets`                  | data for the "My changes" page                                                       |
| GET      | `/entities/:ref/inflight?paths=`  | MR metadata and presence (batched)                                                   |
| GET      | `/inflight/:mrId/pages?path=`     | an MR's version of a page (user token)                                               |
| POST     | `/presence`                       | heartbeat                                                                            |

Types live in `-common` and are validated with zod.

## Implementation notes

Changes made while building, kept simple on purpose:

- **Per-file merge base.** Each staged file keeps the commit it was based on
  (`baseSha`). Saves merge each file from its own base, so a conflict the user
  already resolved does not come back on the next save. After a save, every
  file's base becomes the new head.
- **`unsaved` flag on the change set.** Staging sets it and a successful save
  clears it, so "unsaved changes" is right across reloads and devices.
- **Spellcheck runs on the main thread, not in a Web Worker.** Checks
  run after typing pauses (700 ms), and the dictionary loads when the browser
  is idle. A separately bundled worker would break the plugin's published
  build when ported into another app. Revisit if large pages feel slow.
- **markdownlint runs on the backend** (`POST /lint`). Its Node-only config
  loader made app bundlers print a "Critical dependency" warning, and moving
  it also keeps it out of the browser bundle. The editor still decides which
  rules apply (repo config or MkDocs defaults) and sends them along.
- **The backend serves the Hunspell dictionary** (`GET /dictionaries/:lang`),
  because the `dictionary-*` packages only work in Node.
- **Repo config files** (`.techdocs-cms/dictionary.txt`, `cspell.json`,
  `.markdownlint.*` next to `mkdocs.yml`) come back with the project as
  `configFiles`. Without a markdownlint config the editor uses MkDocs-friendly
  defaults (4-space list indents; no line-length, inline-HTML or first-heading
  rules).
- **Custom blocks are insert items, not new node types.** Apps add Insert and
  `/` menu items (usually a Markdown snippet in a grey source box) and Tiptap
  behaviour extensions. New node types are not supported yet, because the
  editor has no way to write them back to Markdown.
- **GitHub is supported alongside GitLab.** The provider interface was
  already host-neutral, so GitHub is one more backend module. Pull requests
  use the same internal id format (`host/repo!number`); only the wording the
  user sees changes. GitHub only offers the broad `repo` OAuth scope for
  writes. Draft state changes go through GraphQL, and repos whose plan
  doesn't allow draft pull requests get a normal one.
- **Details, footnotes and definition lists** use the grey "rendered when
  published" box with its plain-text editor instead of dedicated views.
- **Local folders can be edited in development.** Docs from catalog `file:`
  locations resolve to the host `local`. The dev app's backend (not a
  published package) adds a provider for it that saves to a sandbox git repo
  per folder, with `main` kept equal to the folder on disk and merge requests
  kept in a JSON file. Nobody signs in to it. A deployed Backstage without
  that provider treats these docs as read-only, as before.

## Risks / Trade-offs

- **[Markdown round-trip fidelity]** → Opaque-block fallback, a round-trip property test over a large fixture corpus, and a "Review changes" diff shown before the first save.
- **[Force-overwriting the branch drops outside commits]** → Before overwriting, check that the branch head equals the last CMS commit. If it doesn't, refuse with "This branch was changed outside the CMS".
- **[Rebuilding on every save makes MR comments outdated]** → Accepted for docs. Documented. Reviewers comment on the latest version.
- **[`api` scope is broad]** → Requested only on first save or content view. Never stored. Documented.
- **[Missed webhooks]** → The reconciliation poll and on-open refresh.
- **[Rendering mismatch vs. the real build]** → Macros and snippets are labelled "rendered when published". A link to the MR pipeline's preview is shown when one is available.
- **[Fork creation latency]** → Async `forking` status with progress UI.
- **[Ghost presence]** → 90s TTL, shown as "last seen".
- **[Bundle size]** → Lazy editor route. Dictionaries are loaded on demand. Lint and spellcheck run in a worker.

## Migration Plan

Greenfield. Rollout:

1. Install the backend plugin, the GitLab module, and the events backend with GitLab webhook support. DB migrations run automatically.
2. Configure a GitLab group or system webhook pointed at Backstage.
3. Add GitLab as a Backstage auth provider, if it isn't one already.
4. Mount `TechDocsCmsPage` and register the TechDocs addons in `App.tsx`.

Rollback: remove the addons, the route, and the backend plugin. Open MRs stay valid in GitLab. The `techdocs_cms_*` tables can be dropped.

## Open Questions

1. Spellcheck languages beyond `en_US`, and whether an org-wide word list exists.
2. Whether the docs pipeline publishes per-MR previews (review apps) that the CMS could link to.
