## ADDED Requirements

### Requirement: Index open merge requests touching docs
The backend SHALL keep an index of open MRs against each docs repository. For each MR it stores author, title, URL, draft state, last updated time, head SHA, and the paths it changes. Only MRs that touch `docsDir`, `mkdocs.yml`, or the nav file SHALL be surfaced.

#### Scenario: MR created outside the CMS
- **WHEN** an engineer opens an MR in GitLab that edits `docs/runbook.md`
- **THEN** the in-flight API returns that MR for `docs/runbook.md`

#### Scenario: MR not touching docs
- **WHEN** an open MR only changes `src/app.ts`
- **THEN** it is not returned

### Requirement: Webhook-first freshness with reconciliation
The index SHALL be updated from GitLab `merge_request` and `push` webhooks as they arrive. A scheduled reconciliation task SHALL run every 30–60 minutes (configurable), holding a cluster-wide lock, over repos with recent CMS activity or views. When a page is opened and its repo's index is older than the TTL, the system SHALL refresh it.

#### Scenario: Webhook update
- **WHEN** a `merge_request` webhook reports that an MR was opened
- **THEN** the MR appears in the in-flight API within seconds

#### Scenario: Missed webhook
- **WHEN** a webhook was lost and an MR was merged
- **THEN** the next reconciliation run removes it from the index

#### Scenario: Multiple replicas
- **WHEN** three backend replicas are running
- **THEN** each reconciliation run executes on exactly one replica

### Requirement: Metadata shared, content per user
The in-flight API SHALL return MR metadata only (count, author, title, draft, age, link) to any user who can read the entity. An MR's version of a page, or its diff, SHALL be fetched with the viewer's own GitLab token.

#### Scenario: Reader without GitLab token
- **WHEN** a reader with no GitLab session opens the pending-changes popover
- **THEN** they see the MR list and a "Sign in to GitLab to view changes" prompt instead of the diff

#### Scenario: Viewer lacks GitLab access
- **WHEN** a user whose GitLab account cannot read the repo requests an MR's page content
- **THEN** the request fails with `403`, and the UI shows "You don't have access to this change in GitLab"

### Requirement: Hide stale drafts
In-flight lists SHALL hide Draft MRs whose last activity is older than a configurable number of days (default 30). Non-draft MRs SHALL always be shown.

#### Scenario: Old draft
- **WHEN** a Draft MR touching a page has had no activity for 45 days
- **THEN** it does not count toward the page's pending-changes badge

### Requirement: Editing presence
The system SHALL track which users currently have a page open in the editor, using heartbeats stored in the database. Presence SHALL expire after a configurable TTL (default 90 seconds).

#### Scenario: Another user editing
- **WHEN** user A has `docs/faq.md` open and user B opens the same page
- **THEN** B sees "A is editing this page" with A's last-seen time

#### Scenario: Presence expires
- **WHEN** A closes the tab without leaving cleanly
- **THEN** A's presence disappears within the TTL

### Requirement: In-flight indicators in the editor
The editor SHALL show a banner and a side panel listing in-flight MRs and active editors for the current page, plus MRs that touch the nav. The user's own change set SHALL be shown separately.

#### Scenario: Open MRs on page
- **WHEN** the user opens a page that two open MRs modify
- **THEN** a banner reads "2 pending changes to this page", and the panel lists both with author, age, link, and "View diff"

### Requirement: In-flight indicators in the TechDocs reader
The TechDocs addon SHALL show a badge with the count of in-flight MRs for the current page and a popover listing them, fetched with one batched request per page view.

#### Scenario: Reader badge
- **WHEN** a reader views a page with one open MR
- **THEN** a "1 pending change" badge appears near the page title

### Requirement: Overlap warning
Before the user starts editing a page, and again at save, the system SHALL warn if another open MR modifies a page in the user's change set. It SHALL offer to view that MR's diff. The system SHALL NOT lock pages.

#### Scenario: Overlap
- **WHEN** the user saves changes to `docs/faq.md` while another user's MR also edits it
- **THEN** the save dialog shows an overlap warning with a compare link, and the user can proceed
