## 1. Workspace scaffolding

- [x] 1.1 Create `workspaces/techdocs-cms/` with root `package.json` (Yarn 4 workspaces, `@backstage/cli`, `@backstage/repo-tools`), `backstage.json`, `tsconfig.json`, `.changeset/config.json`, `.eslintrc.js`, and `.prettierrc`, mirroring community-plugins
- [x] 1.2 Scaffold packages with `backstage-cli new`: `plugins/techdocs-cms` (frontend), `techdocs-cms-backend`, `techdocs-cms-common` (common-library), and `techdocs-cms-node` (node-library)
- [x] 1.3 Scaffold `plugins/techdocs-cms-backend-module-gitlab` (backend-module)
- [x] 1.4 Create the `packages/app` (legacy `createApp` with catalog and TechDocs, matching the target app) and `packages/backend` (new backend system with catalog, techdocs, GitLab auth provider, permission, events + GitLab events module) dev harness
- [x] 1.5 Add `app-config.yaml` with sample catalog entities (literate-nav, mkdocs-nav, implicit, awesome-pages fixtures) that point to fixture docs repos, plus `app-config.local.yaml.example` for the GitLab integration, OAuth and webhook secret
- [x] 1.6 Add root scripts (`start`, `tsc`, `build:all`, `lint:all`, `test:all`, `build:api-reports`) and a dependency-boundary lint rule (frontend must not import backend packages)
- [x] 1.7 Verify the workspace builds when copied to a temp directory (portability check script)

## 2. Common: contracts, permissions, types

- [x] 2.1 Define `FeatureProfile` (incl. `navEditable`), `NavStrategy`, `NavTree`, `DocsProject`, `ChangeSet` (key, revision, baseSha, draft, outOfDate), `StagedFileChange`, `InflightMrSummary`, and `Presence` types in `-common`
- [x] 2.2 Define zod schemas for every REST request and response in design D14, and export a typed `TechDocsCmsApi` client interface
- [x] 2.3 Define the `techdocs.cms.edit`, `techdocs.cms.page.create`, and `techdocs.cms.admin` permissions, a permissions integration-router export, and a documented default-allow policy snippet
- [x] 2.4 Add the `techdocs-core` implied markdown-extension list as a constant, and add unit tests

## 3. Common: Markdown/MkDocs core

- [x] 3.1 Set up the unified/remark parse pipeline with position tracking (GFM, front matter, footnotes, definition lists)
- [x] 3.2 Implement a micromark/mdast extension for admonitions and details (`!!!`, `???`, `???+`, with titles and indented bodies)
- [x] 3.3 Implement a micromark/mdast extension for content tabs (`===`)
- [x] 3.4 Implement attr_list, abbreviation, and mermaid fence recognition
- [x] 3.5 Implement opaque-block detection for macros (`{{ }}`, `{% %}`), snippets (`--8<--`), raw HTML, and unknown constructs
- [x] 3.6 Implement document style detection (list marker, emphasis marker, fence style, indent, EOL, trailing newline)
- [x] 3.7 Implement block-level source-splice serialization (unchanged blocks emit their original slice; changed blocks use style-configured stringify)
- [x] 3.8 Build a fixture corpus (TechDocs and Material examples plus real-world samples) and a round-trip property test (`serialize(parse(src)) === src`)
- [x] 3.9 Implement a tolerant `mkdocs.yml` loader (`yaml` custom tags: `!ENV`, `!!python/*`, `!relative`, `!include`) that keeps the Document for comment-preserving edits
- [x] 3.10 Implement `buildFeatureProfile(mkdocsDoc)`, including nav strategy detection and `navEditable` (false for awesome-pages / monorepo), and add tests for each strategy
- [x] 3.11 Implement the block-level mdast diff (LCS over block hashes) and word-level diff for the friendly view, and the nav tree diff
- [x] 3.12 Implement three-way merge helpers (`node-diff3`) that return either merged content or structured conflict hunks (base / theirs / mine)

## 4. Node package: extension points

- [x] 4.1 Define the `ScmProvider` interface from the scm-provider-integration spec (reads, access level, forks, single-commit branch overwrite on an upstream SHA, MR create/update/draft/close, branch delete, MR listing with changed paths, and webhook normalization)
- [x] 4.2 Create `techdocsCmsScmProviderExtensionPoint` and `techdocsCmsFeatureDetectorExtensionPoint`
- [x] 4.3 Add a shared provider utility: rate-limit-aware fetch with backoff, `Retry-After` handling, ETag cache, and per-host concurrency limits, with token redaction in errors and logs

## 5. Backend: foundation

- [x] 5.1 Create the backend plugin with `createBackendPlugin`, wiring `httpRouter`, `httpAuth`, `userInfo`, `permissions`, `database`, `scheduler`, `cache`, `logger`, `config`, `discovery`, and the catalog client
- [x] 5.2 Write Knex migrations for the `techdocs_cms_changesets` (keyed by user + repo + mkdocs path, with revision, base_sha, last_cms_commit_sha), `techdocs_cms_changeset_files`, `techdocs_cms_inflight_mrs`, `techdocs_cms_repo_index_state`, and `techdocs_cms_presence` tables
- [x] 5.3 Define the config schema (`config.d.ts`): `techdocsCms.submission.strategy` (default `auto`), `branchPrefix`, `inflight.reconcileInterval` (default 30m), `inflight.ttl`, `inflight.hideDraftsAfterDays` (default 30), `presence.ttl`, `spellcheck.*`, and `assets.*`
- [x] 5.4 Implement user SCM token extraction from the `x-techdocs-cms-scm-token` header, with no persistence or logging
- [x] 5.5 Implement a permission middleware helper that authorizes `techdocs.cms.edit` and `techdocs.cms.page.create` against the resolved entity

## 6. Backend: project analysis

- [x] 6.1 Implement entity → docs source resolution (`techdocs-ref`, source location, integration lookup, `mkdocs.yml` path, `docsDir`), including read-only reasons
- [x] 6.2 Implement the project endpoint (`GET /entities/:ref/project`): feature profile, docs file tree, and nav model, cached per repo and head SHA
- [x] 6.3 Implement nav model builders for `mkdocs-nav`, `literate-nav`, and `implicit`, plus a read-only builder for `awesome-pages` (`.pages` order)
- [x] 6.4 Implement the page source endpoint (`GET /entities/:ref/pages`) with `ref` support and blob SHA
- [x] 6.5 Invoke registered feature detectors and merge their `custom` flags into the profile

## 7. GitLab provider

- [x] 7.1 Repo, tree and file reads at a ref, and user access level lookup
- [x] 7.2 Fork lookup in the user's namespace, fork creation, and `import_status` polling
- [x] 7.3 Single-commit branch overwrite: `POST /repository/commits` with `start_sha`, `start_project` (forks), `force: true`, and text plus base64 actions (create, update, delete, move)
- [x] 7.4 MR create (Draft), update title/description, set ready (`draft: false`), get (incl. `has_conflicts`), and close; branch delete
- [x] 7.5 List open MRs with changed paths (`/merge_requests/:iid/diffs`) for reconciliation
- [x] 7.6 Webhook handling for `merge_request` and `push` events via the Backstage events system, with `X-Gitlab-Token` verification
- [x] 7.7 Contract tests for the provider against msw-recorded GitLab fixtures

## 8. Backend: change sets and save flow

- [x] 8.1 Change set service: key by (user, repo, mkdocs path), resume active, start separate, list own (and all for admin), and an ownership check that returns 404 for others' change sets
- [x] 8.2 Staging endpoint (`PUT /changesets/:id/files`) for create, update, delete, and move, storing full staged content
- [x] 8.3 Strategy resolution (`auto` → branch for Developer+, otherwise fork; config override) and branch naming
- [x] 8.4 Save orchestration: ensure fork (async `forking` state), read the upstream head, three-way merge each staged file (409 with hunks on conflict), single force commit on the upstream head, then set `base_sha` and `last_cms_commit_sha`
- [x] 8.5 Guard against outside pushes: refuse the save when the branch head is not `last_cms_commit_sha`
- [x] 8.6 Optimistic concurrency on the change set revision (409 `stale-revision`)
- [x] 8.7 Open a Draft MR on the first save with prefilled title, page list, `Owner:` line, docs link and CMS marker; update it on later saves; `POST /changesets/:id/ready` removes Draft
- [x] 8.8 Asset upload endpoint with size and type limits, staged as a binary file change
- [x] 8.9 Discard endpoint: close MR, delete branch, mark abandoned
- [x] 8.10 Status reconciliation (merged / closed) and out-of-date flagging from webhooks, reconciliation and editor open
- [x] 8.11 `GET /me/changesets` for the "My changes" page

## 9. Backend: in-flight awareness

- [x] 9.1 Webhook-driven index updates: upsert or remove MRs and fetch changed paths with the integration token; mark change sets out of date on `push` to the default branch
- [x] 9.2 Reconciliation task (cluster-locked, default every 30 min) over repos with recent CMS activity or views
- [x] 9.3 On-open refresh when a repo's index entry is older than the TTL, with a `refreshing` flag in the response
- [x] 9.4 Filter to docs-relevant paths (`docsDir`, `mkdocs.yml`, nav file) and hide Draft MRs idle longer than `hideDraftsAfterDays`
- [x] 9.5 In-flight metadata endpoint (batched by paths), gated on catalog read access
- [x] 9.6 MR page content endpoint (`/inflight/:mrId/pages`) using the viewer's GitLab token; return 403 when GitLab denies access
- [x] 9.7 Presence heartbeat endpoint with TTL expiry and a cleanup task

## 10. Frontend: plugin shell and API client

- [x] 10.1 Implement the `TechDocsCmsClient` (fetchApi and discoveryApi) that attaches the GitLab token from `ScmAuthApi` (`api` scope, requested lazily) on writes and MR content reads, with a 401 re-auth retry
- [x] 10.2 Legacy exports: `techdocsCmsPlugin`, `TechDocsCmsPage`, `TechDocsCmsMyChangesPage`, `TechDocsCmsEditAddon`, and `TechDocsCmsInflightAddon`
- [x] 10.3 Full-screen editor layout styled like TechDocs: nav sidebar, document canvas, right panel (pending changes, people editing, problems), and a sticky bar (Save, Ready for review, Back to docs); lazy-loaded route
- [x] 10.4 "Back to docs" mapping from a source path to the reader URL, with an unsaved-changes prompt
- [x] 10.5 Permission-gated affordances via `usePermission`, with read-only mode reasons shown

## 11. Frontend: visual editor

- [x] 11.1 Tiptap setup with the mdast ↔ ProseMirror mapping, keeping each block's original source slice and dirty tracking
- [x] 11.2 Node views styled after TechDocs/Material: admonition (typed, titled, collapsible), tabs, details, code block (language and title), table, task list, footnotes, definition list, and image
- [x] 11.3 Opaque-block node view (grey "rendered when published" box with an inline plain-text editor)
- [x] 11.4 Mermaid node view with a lazy-loaded renderer and a source pane
- [x] 11.5 Gate node, toolbar, and slash-command items on the feature profile, plus a frontend extension blueprint for custom blocks
- [x] 11.6 Front matter form (title, description, tags, hide, and raw YAML) using comment-preserving edits
- [x] 11.7 Source mode (CodeMirror 6) with mode switching and parse-failure fallback
- [x] 11.8 New page dialog (title → slug → location in nav), staging the file and the nav update

## 12. Frontend: navigation editor

- [x] 12.1 Nav tree component with drag-and-drop reorder and move, rename, add, and remove; reorder disabled for `implicit`; read-only mode with a notice when `navEditable` is false
- [x] 12.2 Nav writers: `mkdocs.yml` `nav:` (yaml Document) and the literate-nav Markdown list (splice)
- [x] 12.3 Page rename and move with inbound-link detection and an optional link rewrite
- [x] 12.4 Delete safeguards (inbound links and in-flight MR warning)

## 13. Frontend: in-flight and diff UI

- [x] 13.1 Presence heartbeat hook (30s, on visibility change, cleanup on unload)
- [x] 13.2 In-flight banner and side panel (MRs, nav MRs, active editors, own change set) with polling, an overlap warning on opening a page, and a "Sign in to GitLab to view changes" state
- [x] 13.3 TechDocs reader addons: the "Edit this page" button and the pending-changes badge with popover
- [x] 13.4 Source diff component (CodeMirror merge view, split and unified)
- [x] 13.5 Friendly diff component (rendered blocks with word-level `<ins>`/`<del>`, and inline source diff for opaque blocks)
- [x] 13.6 Nav tree diff component
- [x] 13.7 Compare picker: draft vs. base, upstream vs. MR, and draft vs. MR
- [x] 13.8 "Review and update" flow: friendly diff of upstream changes, then a per-hunk resolver (keep mine, keep theirs, keep both, or edit; Save blocked until resolved)

## 14. Frontend: save flow

- [x] 14.1 Save dialog: prefilled commit message and MR title, a "Review changes" diff, an overlap warning, and a change set picker when more than one is active
- [x] 14.2 Save progress states (forking → saving → opening Draft MR) with polling for the async fork, plus "Included newer changes from the docs" and conflict handling
- [x] 14.3 Change set controls: resume, "Start separate change", "Ready for review", out-of-date banner, and Discard
- [x] 14.4 "My changes" page listing change sets with status (draft, ready, out of date, merged), MR links, "Review and update", and one-click Discard

## 15. Frontend: authoring assistance

- [x] 15.1 Web Worker host for spellcheck and lint
- [x] 15.2 nspell integration with a lazily loaded Hunspell dictionary, a prose-only text extractor, and ProseMirror decorations with a suggestions menu
- [x] 15.3 Dictionary merge (config words, repo `.techdocs-cms/dictionary.txt` or `cspell.json`, user ignore list) and "Add to repo dictionary" staging
- [x] 15.4 markdownlint integration with repo config detection and a Problems panel with jump-to-location
- [x] 15.5 Internal link and anchor validation, plus a link picker with page and heading search
- [x] 15.6 Image paste, drop, and pick with an alt-text prompt and staging via the assets endpoint
- [x] 15.7 IndexedDB autosave and restore prompt, plus a `beforeunload` guard
- [x] 15.8 Input rules, keyboard shortcuts (including Save), outline panel, and table controls

## 16. Quality, docs, and release

- [x] 16.1 Backend integration tests with `@backstage/backend-test-utils` (`startTestBackend`) and mocked GitLab for save, rebuild-on-drift, conflict, outside-push guard, fork, and webhook flows
- [x] 16.2 Frontend tests (`@backstage/frontend-test-utils`) for the editor round-trip, gating, diff views, and the permission-hidden UI
- [x] 16.3 Playwright e2e in the dev harness: edit page → save → Draft MR → ready for review (against the local git provider from section 18 instead of a mocked GitLab server)
- [x] 16.4 Generate and commit API reports, and add changesets for every package
- [x] 16.5 Write README files: installation (legacy frontend, backend, GitLab module, events), config reference, GitLab OAuth `api` scope, group/system webhook setup, default-allow and tightened permission policy examples, and a porting guide into another monorepo

## 17. GitHub support

- [x] 17.1 GitHub backend module: one provider per `integrations.github` entry (tokens or GitHub Apps for background reads), branches or forks, single-commit saves through the Git Data API, draft pull requests (GraphQL for ready-for-review), and webhook parsing for the `github` events topic
- [x] 17.2 Host-specific wording in the frontend ("pull request" and `#12` on GitHub; "merge request" and `!12` on GitLab)
- [x] 17.3 Dev harness: GitHub auth and events modules, an example local config, and setup steps in the workspace README

## 18. Local development mode and end-to-end tests

- [x] 18.1 Resolve docs from catalog `file:` locations to the host `local` (`LOCAL_SCM_HOST` in `-common`); read-only `unsupported-source` when no provider handles it
- [x] 18.2 Local git provider in the dev backend (`packages/backend/src/localGit`): a sandbox repo per docs folder, `main` synced from disk, single-commit branches via git plumbing, merge requests in a JSON file, "merged" when the folder matches the branch
- [x] 18.3 Frontend: no `ScmAuthApi` sign-in for the local host
- [x] 18.4 Editor: read-only sites that can't be read show a notice instead of an empty editor; errors show the backend's message
- [x] 18.5 Fix changes recorded without user edits: Tiptap `setEditable` emitting updates, and the editor mounting the previous page's draft after a page switch
- [x] 18.6 Fix the spellcheck menu reading the editor view before it is mounted
- [x] 18.7 Label every text field (MUI `TextField` needs an `id` to link its label)
- [x] 18.8 Playwright e2e suite with its own docs site (`examples/docs/e2e`) covering open, edit, save, ready, discard, page switching, new page and spellcheck
- [x] 18.9 Architecture overview with diagrams (`workspaces/techdocs-cms/ARCHITECTURE.md`)
