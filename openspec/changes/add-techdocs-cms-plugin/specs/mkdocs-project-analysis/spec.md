## ADDED Requirements

### Requirement: Resolve entity to docs source
The backend SHALL resolve a catalog entity's docs source from its `backstage.io/techdocs-ref` annotation, together with its source location (`backstage.io/source-location` / managed-by-location). The result SHALL include the SCM integration, repository, default branch, path of `mkdocs.yml`, and `docs_dir`.

#### Scenario: dir:. reference
- **WHEN** an entity has `backstage.io/techdocs-ref: dir:.` and a managed-by-location in a GitLab repo
- **THEN** the backend returns the repo, default branch, `mkdocs.yml` path relative to the entity's directory, and `docs_dir` (default `docs`)

#### Scenario: Unsupported source
- **WHEN** the docs source does not match any configured SCM integration
- **THEN** the backend returns the project in `readOnly` mode with reason `unsupported-source`, and the editor shows a read-only notice

### Requirement: Tolerant mkdocs.yml parsing
The backend SHALL parse `mkdocs.yml` and MUST tolerate MkDocs-specific YAML tags: `!ENV`, `!!python/name:`, `!!python/object/apply:`, `!relative`, and `!include`. A tag the parser does not understand MUST NOT cause a failure.

#### Scenario: Python tag present
- **WHEN** `mkdocs.yml` contains `emoji_index: !!python/name:material.extensions.emoji.twemoji`
- **THEN** parsing succeeds and the value is kept as an opaque tagged scalar

#### Scenario: Missing mkdocs.yml
- **WHEN** no `mkdocs.yml` (or `mkdocs.yaml`) exists at the resolved path
- **THEN** the backend returns a profile with defaults (`docsDir: docs`, `navStrategy: implicit`, techdocs-core extensions), flagged `configMissing: true`

### Requirement: Feature profile detection
The backend SHALL produce a `FeatureProfile` that includes the enabled markdown extensions, enabled plugins, navigation strategy, a `navEditable` flag, nav file path, `docsDir`, and site metadata. Extensions implied by the `techdocs-core` plugin MUST be included in the enabled extensions.

#### Scenario: techdocs-core implied extensions
- **WHEN** `plugins: [techdocs-core]` is configured and `markdown_extensions` is empty
- **THEN** the profile's `markdownExtensions` includes `admonition`, `pymdownx.details`, `pymdownx.superfences`, `pymdownx.tabbed`, `pymdownx.tasklist`, `toc`, `tables`, and `footnotes`

#### Scenario: literate-nav detected
- **WHEN** `plugins` contains `literate-nav` with `nav_file: NAVIGATION.md`
- **THEN** `navStrategy` is `literate-nav` and `navFile` is `NAVIGATION.md`

#### Scenario: mkdocs nav detected
- **WHEN** `mkdocs.yml` has a top-level `nav:` key and no nav plugin
- **THEN** `navStrategy` is `mkdocs-nav`

#### Scenario: awesome-pages detected
- **WHEN** `plugins` contains `awesome-pages`
- **THEN** `navStrategy` is `awesome-pages` and `navEditable` is `false`

#### Scenario: monorepo detected
- **WHEN** `plugins` contains `monorepo`
- **THEN** `navEditable` is `false`

#### Scenario: No nav configuration
- **WHEN** there is no `nav:` key and no nav plugin
- **THEN** `navStrategy` is `implicit`

### Requirement: Extensible feature detection
The `-node` package SHALL expose a `techdocsCmsFeatureDetectorExtensionPoint`. Backend modules SHALL be able to register detectors through it that add custom flags to the feature profile.

#### Scenario: Custom detector
- **WHEN** a backend module registers a detector that sets `custom.diagrams = true` if `plugins` contains `kroki`
- **THEN** the profile returned for such a project includes `custom.diagrams: true`

### Requirement: Docs file tree and page retrieval
The backend SHALL return the Markdown and asset file tree under `docsDir`, plus raw page source with its blob SHA, for a given ref (default branch, branch name, or commit SHA). Results SHALL be cached per repo and commit SHA.

#### Scenario: Fetch page at MR head
- **WHEN** the client requests `pages?path=docs/index.md&ref=<mr-head-sha>`
- **THEN** the backend returns that file's content as of that commit

#### Scenario: Cached tree
- **WHEN** the file tree is requested twice for the same head SHA
- **THEN** the second request is served from cache without an SCM API call
