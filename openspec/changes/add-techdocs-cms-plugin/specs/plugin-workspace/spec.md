## ADDED Requirements

### Requirement: Community-plugins workspace layout
The project SHALL be organized as a self-contained Yarn workspace at `workspaces/techdocs-cms/`, following the `backstage/community-plugins` conventions: root `package.json`, `backstage.json`, `tsconfig.json`, `.changeset/`, a `plugins/` directory, and a `packages/` directory.

#### Scenario: Workspace is self-contained
- **WHEN** the `workspaces/techdocs-cms/` directory is copied to another location and `yarn install && yarn tsc && yarn build:all` is run inside it
- **THEN** all packages install, type-check, and build without references to files outside the directory

### Requirement: Package boundaries
The workspace SHALL contain these packages, with these roles:
- `plugin-techdocs-cms` (frontend)
- `plugin-techdocs-cms-backend` (backend)
- `plugin-techdocs-cms-common` (isomorphic types, API contracts, permissions, markdown/mkdocs core)
- `plugin-techdocs-cms-node` (backend extension points)
- `plugin-techdocs-cms-backend-module-gitlab` (SCM provider; further providers are added as additional modules later)

The frontend package MUST NOT depend on backend packages. The `-common` package MUST NOT depend on Node-only or browser-only APIs.

#### Scenario: Frontend does not import backend code
- **WHEN** the dependency graph of `plugin-techdocs-cms` is inspected
- **THEN** it contains no dependency on `plugin-techdocs-cms-backend`, `-node`, or any `-backend-module-*` package

#### Scenario: Common package is isomorphic
- **WHEN** `plugin-techdocs-cms-common` is bundled for the browser and also imported in Node
- **THEN** both succeed without polyfills for Node built-ins

### Requirement: Standalone dev harness
The workspace SHALL include `packages/app` (legacy `createApp`, matching the target adopter app) and `packages/backend` (new backend system) that wire up the catalog, TechDocs, and all CMS packages, so the plugin can be run end-to-end with `yarn start`.

#### Scenario: Run locally
- **WHEN** a developer runs `yarn start` in the workspace with a valid `app-config.local.yaml` containing an SCM integration
- **THEN** the app serves the TechDocs reader and the CMS editor for catalog entities with a `backstage.io/techdocs-ref` annotation

### Requirement: Legacy frontend exports
The frontend plugin SHALL export legacy plugin API components: `techdocsCmsPlugin`, `TechDocsCmsPage`, `TechDocsCmsMyChangesPage`, `TechDocsCmsEditAddon`, and `TechDocsCmsInflightAddon`. New frontend system extensions are out of scope for v1.

#### Scenario: Legacy app installation
- **WHEN** an app using the legacy `createApp` mounts `TechDocsCmsPage` at `/docs/:namespace/:kind/:name/edit/*` and registers the CMS TechDocs addons
- **THEN** the editor route, the "Edit this page" button, and the pending-changes badge work

### Requirement: Repository tooling parity
Each package SHALL have `backstage-cli` lint, test, and build scripts, an API report (`report.api.md`), and changeset-based versioning, so that CI checks match `community-plugins`.

#### Scenario: CI checks pass
- **WHEN** `yarn lint:all`, `yarn test:all`, `yarn build:api-reports:only --ci`, and `yarn tsc` are run
- **THEN** all succeed on a clean checkout
