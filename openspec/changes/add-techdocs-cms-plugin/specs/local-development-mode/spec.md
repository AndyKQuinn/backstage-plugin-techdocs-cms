## ADDED Requirements

### Requirement: Local folders resolve to the local host
The backend SHALL resolve docs whose entity came from a catalog `file:` location, with a `dir:` TechDocs ref, to the URL `file://local/<absolute folder>`, whose host is `LOCAL_SCM_HOST` (`local`), exported from `-common`. If no provider is registered for that host, the project SHALL be read-only with reason `unsupported-source`.

#### Scenario: Deployed Backstage without a local provider
- **WHEN** an entity from a `file:` location is opened in the editor and no provider supports the host `local`
- **THEN** the project is returned read-only with reason `unsupported-source`, and the editor shows a notice with a way back to the docs instead of an empty editor

#### Scenario: Dev backend with the local provider
- **WHEN** the same entity is opened in the dev app, which registers the local provider
- **THEN** the project is editable, and its source has provider `local`, host `local` and an empty `rootDir`

### Requirement: Local git provider for development
The dev app's backend (not a published package) SHALL register an `ScmProvider` for the host `local` that keeps one bare git repo per docs folder under `techdocsCms.localGit.dataDir` (default `.techdocs-cms-local`, relative to the backend's working directory). It SHALL:
- Keep the default branch `main` equal to the folder on disk, committing a snapshot whenever `main` is read and the folder changed, and ignoring `site/`
- Write branches with git plumbing and a temporary index, as one commit on the given start commit, without writing the docs folder or any repository around it
- Store merge requests in a JSON file in the sandbox, supporting create, update (title, description, draft), close, get, list open, and changed paths
- Report a merge request as merged once the folder on disk matches its branch for every path the branch changes
- Grant write access to everyone and never create forks

#### Scenario: Save without a code host
- **WHEN** a user edits a local docs page and saves
- **THEN** a branch with one commit holding exactly the edit, and a draft merge request, exist in the sandbox repo, and the docs folder is unchanged

#### Scenario: Folder changes on disk
- **WHEN** a file in the docs folder is changed outside the CMS
- **THEN** the next read of `main` returns a new commit whose tree matches the folder

#### Scenario: Merging by hand
- **WHEN** a developer copies a merge request's branch into the docs folder
- **THEN** that merge request is reported as merged and leaves the open list

#### Scenario: Discard
- **WHEN** a change set on a local site is discarded
- **THEN** its merge request is closed and its branch is deleted

### Requirement: No sign-in for the local host
The frontend SHALL NOT ask `ScmAuthApi` for a token for the host `local`. It SHALL send the placeholder token `local` instead, which the local provider ignores.

#### Scenario: Saving local docs
- **WHEN** a user saves a change to local docs
- **THEN** no code host sign-in popup appears and the save succeeds

### Requirement: End-to-end tests against the local provider
The workspace SHALL have Playwright end-to-end tests (`yarn test:e2e`) that drive the dev app in a browser and save to the local provider, so they need no code host, credentials or Docker. They SHALL use a dedicated docs site (`examples/docs/e2e`, entity `e2e-test-docs`), discard the change sets they create, and check after each test that the docs folder is unchanged. They SHALL cover at least:
- Opening local docs editable, with no change recorded and no page errors after opening and switching between visual and Markdown mode
- Editing, saving as a draft merge request, marking it ready for review, seeing it in My doc changes, and discarding it, checking the sandbox branch content
- Switching between pages, each showing its own content, with no change recorded
- Creating a page from the navigation and saving both the page and the nav entry
- Fixing a word from the spellcheck menu

#### Scenario: Running the suite
- **WHEN** a developer runs `yarn test:e2e` with no code host configured
- **THEN** the tests start or reuse the dev app and pass, leaving no open change sets for `e2e-test-docs`
