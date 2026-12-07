## ADDED Requirements

### Requirement: Provider-neutral SCM interface
The `-node` package SHALL define an `ScmProvider` interface that covers:
- Repository lookup, file tree reads, and file reads at a ref
- User access level, fork lookup and creation, and fork readiness
- Single-commit branch overwrite on a given upstream SHA (including cross-project for forks)
- MR create, update (title, description, draft), get, and close
- Branch delete
- Listing open MRs with their changed paths
- Webhook payload normalization

#### Scenario: Provider selection
- **WHEN** a docs source resolves to a host configured under `integrations.gitlab`
- **THEN** the backend uses the registered GitLab provider for all SCM operations on it

### Requirement: Provider extension point
The `-node` package SHALL expose `techdocsCmsScmProviderExtensionPoint` so that backend modules can register providers. v1 SHALL ship only the GitLab module, which registers through this extension point.

#### Scenario: Unsupported host
- **WHEN** a docs source is on a host with no registered provider (for example GitHub in v1)
- **THEN** the project is returned as read-only with reason `no-scm-provider`

### Requirement: GitLab provider
The GitLab module SHALL implement the interface with the GitLab REST API v4. Saves SHALL use a single `POST /projects/:target/repository/commits` call with `start_sha` set to the upstream head, `start_project` set to upstream when the target is a fork, and `force: true`. MRs SHALL be created from the target project to the upstream project.

#### Scenario: Save to fork
- **WHEN** a fork-strategy change set is saved
- **THEN** exactly one commits API call writes the branch on the fork from the upstream head SHA

### Requirement: GitLab webhook ingestion
The GitLab module SHALL accept `merge_request` and `push` events from group or system webhooks through the Backstage events system. It SHALL verify the configured secret token.

#### Scenario: Invalid secret
- **WHEN** a webhook arrives with a wrong `X-Gitlab-Token`
- **THEN** it is rejected and not processed

### Requirement: User token usage
All write operations, and all reads of MR content, MUST use the requesting user's GitLab token obtained through `ScmAuthApi` and supplied per request. The token MUST NOT be persisted, cached beyond the request, or logged. Background indexing SHALL use the integration token.

#### Scenario: Missing token
- **WHEN** a save request arrives without a user token
- **THEN** the backend responds `401 scm-token-required`, and the frontend runs the GitLab OAuth flow with `api` scope and retries

#### Scenario: Token not logged
- **WHEN** a GitLab call fails and the error is logged
- **THEN** the log entry contains no token value or authorization header

### Requirement: Rate limit resilience
The provider SHALL honour `429` and `Retry-After` with backoff and SHALL limit concurrency per GitLab host.

#### Scenario: Rate limited during reconciliation
- **WHEN** GitLab returns `429` with `Retry-After: 30` during the reconciliation poll
- **THEN** polling for that host pauses at least 30 seconds and resumes without failing
