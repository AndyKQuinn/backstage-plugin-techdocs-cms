## Why

Updating TechDocs today means cloning a repo, knowing Markdown, knowing the MkDocs/Material extension syntax (admonitions, content tabs, `nav` vs. `SUMMARY.md`), and opening a merge request by hand. That barrier means the people who notice docs problems (support, PMs, new joiners) rarely fix them. A CMS layered on top of TechDocs lets anyone edit a page visually, and still produces a normal, reviewable merge request so docs-as-code governance is untouched.

Because many people may edit the same docs at once, the CMS also has to show in-flight work (open MRs, people currently editing) and help users avoid or resolve conflicts, instead of silently producing competing MRs.

## What Changes

- New **Backstage plugin workspace** (`workspaces/techdocs-cms/`) laid out like `backstage/community-plugins`: frontend, backend, common, node (extension points), a GitLab backend module, and a dev `app`/`backend` harness so the plugin can be built and run on its own and later moved into another monorepo.
- New **visual editor** that renders a TechDocs page as an editable document styled like the published page. It round-trips Markdown without loss and keeps edits minimal: untouched blocks keep their original bytes, so MR diffs only show real changes. A source (raw Markdown) mode is available as a fallback.
- **MkDocs-aware features**: the backend reads `mkdocs.yml` and turns on editor and navigation features to match. This covers markdown extensions (admonitions, tabs, details, tables, task lists, footnotes, mermaid, attr_list, and similar) and the navigation strategy: built-in `nav`, `literate-nav` (`SUMMARY.md`), or implicit filesystem order. `awesome-pages` and `monorepo` sub-sites are detected and shown read-only for navigation in v1.
- **Save → merge request workflow (GitLab)**: each user has one rolling change set per docs site. Every Save writes the user's final version as a single commit on top of the latest upstream (the branch is rebuilt, never git-merged) and opens a Draft MR on first save; "Ready for review" removes Draft status. Under the default `auto` strategy, users with Developer+ access get a branch in upstream; everyone else gets a fork in their personal namespace, created on demand.
- **In-flight change awareness**: open MRs that touch a page or its nav are indexed and live editing sessions are tracked; both are shown in the editor and on the TechDocs reader. GitLab group/system webhooks are the primary update source, with a slow reconciliation poll. MR metadata is shared; MR content is fetched with the viewer's own GitLab token. Draft MRs idle for 30 days are hidden.
- **Change review views**: a raw source diff, a "friendly" rendered diff (inline green insertions and red deletions on the rendered page), and a "your change is out of date" flow that reapplies the user's edits onto the latest page and asks them to pick where edits clash.
- **Authoring assistance out of the box**: spellcheck (with repo and org custom dictionaries), markdown lint warnings, internal link and anchor validation, image upload into the docs tree, local autosave and draft recovery, and slash-command block insertion.
- **Access control**: by default anyone who can see an entity's docs can edit them, because MR review is the gate. A Backstage permission lets admins tighten this. The user's own GitLab OAuth token is used for every write, so commits and MRs are attributed to that user.
- **TechDocs integration**: a TechDocs addon adds "Edit this page" and an in-flight changes badge to the reader, opening a separate full-screen editor styled like TechDocs. v1 targets the legacy (`App.tsx`) frontend; new frontend system support follows later.

## Capabilities

### New Capabilities
- `plugin-workspace`: Community-plugins-style workspace layout, package boundaries, dev harness, and portability requirements.
- `mkdocs-project-analysis`: Resolving an entity to its docs source (repo, `mkdocs.yml`, `docs_dir`, file tree, page content) and detecting the enabled MkDocs plugins, markdown extensions, and navigation strategy as a feature profile.
- `visual-editor`: WYSIWYG editing of TechDocs pages, lossless and minimal-diff Markdown round-trip, MkDocs/Material block support that follows the feature profile, front matter, and a source-mode fallback.
- `navigation-editing`: Viewing and editing site navigation (add, rename, move, and delete pages) for each navigation strategy, writing to the correct file in its native format.
- `change-submission`: The save flow, covering fork creation and sync, the branch strategy, commits, opening and updating MRs, the lifecycle of the user's change set, and handling upstream drift.
- `scm-provider-integration`: Provider-neutral SCM abstraction with a GitLab implementation in v1 (GitHub later), user-token handling, and an extension point for further providers.
- `inflight-change-awareness`: Indexing open MRs and active editing sessions per page, refreshing them by polling and webhooks, and showing them in the editor and reader.
- `change-review-diff`: Source diff, friendly rendered diff, comparing against in-flight MRs, and resolving out-of-date changes.
- `authoring-assistance`: Spellcheck, lint, link validation, image upload, autosave and draft recovery, and editor productivity features.
- `cms-access-control`: Permission definitions, enforcement points, and credential and attribution rules.

### Modified Capabilities
<!-- None: greenfield project, no existing specs. -->

## Impact

- **New code**: everything under `workspaces/techdocs-cms/`. No existing code is modified.
- **New packages**: `@backstage-community/plugin-techdocs-cms`, `-backend`, `-common`, `-node`, `-backend-module-gitlab` (GitHub module deferred).
- **Adopting Backstage instance**: needs the backend plugin installed, a database (uses the standard `DatabaseService`), SCM integrations configured in `integrations:`, and the GitLab auth provider (sign-in or secondary) so the frontend can get user tokens with `api` scope through `ScmAuthApi`. A GitLab group or system webhook pointed at `@backstage/plugin-events-backend` is recommended.
- **SCM APIs**: GitLab fork, commit (with `force`/`start_sha`), MR, and repository content endpoints, called with the user's token for writes. Rate limits are a consideration for MR indexing.
- **Key dependencies**: Tiptap/ProseMirror (editor), unified/remark/micromark (Markdown AST and custom MkDocs syntax), `yaml` (comment-preserving `mkdocs.yml` edits), CodeMirror 6 (source mode and diffs), `diff`/`node-diff3` (diffing and merging), nspell plus Hunspell dictionaries (spellcheck), markdownlint.
- **TechDocs**: integrates through the public TechDocs addon API. TechDocs build and publish are unchanged; published docs update through the repo's normal CI after MR merge.
