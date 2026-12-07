## ADDED Requirements

### Requirement: Rolling change sets per user per docs site
The system SHALL group a user's pending edits into a change set keyed by user, repository, and `mkdocs.yml` path. A change set maps to exactly one branch and at most one MR. It records its strategy, target project, branch, base upstream SHA, staged file contents, MR reference, draft flag, revision, and status (`active`, `forking`, `merged`, `closed`, `abandoned`). Several catalog entities that point at the same docs site SHALL share the change set.

#### Scenario: Continue existing change set
- **WHEN** a user with an active change set for a docs site opens the editor again, from any entity that uses that site
- **THEN** the editor resumes that change set and shows the user's staged content

#### Scenario: Start separate change
- **WHEN** the user chooses "Start separate change"
- **THEN** a second active change set with its own branch is created, and the Save dialog asks which change set to save into while more than one is active

### Requirement: Save rebuilds the branch on the latest upstream
On every Save, the system SHALL write one commit containing the change set's full staged content on top of the current upstream default branch head. It SHALL overwrite the change set branch with that commit, using the user's GitLab identity. The system MUST NOT perform git merges or server-side clones.

#### Scenario: First save
- **WHEN** a user saves for the first time in a change set
- **THEN** the branch is created with one commit on the upstream head, and a Draft MR is opened against the upstream default branch

#### Scenario: Subsequent save
- **WHEN** the user saves again after upstream gained new commits
- **THEN** the branch is replaced by a single commit on the new upstream head that contains all staged changes, and the same MR is updated

#### Scenario: Branch changed outside the CMS
- **WHEN** the branch head is not the last commit written by the CMS
- **THEN** the save is refused with "This branch was changed outside the CMS" and nothing is overwritten

### Requirement: Draft MR then ready for review
The first save SHALL open the MR as a Draft. The editor and the "My changes" page SHALL offer "Ready for review", which removes Draft status. Saves after that SHALL keep updating the same MR.

#### Scenario: Mark ready
- **WHEN** the user clicks "Ready for review"
- **THEN** the MR is no longer a Draft and the button changes to a "Ready for review" status

### Requirement: Submission strategy
Under the default `auto` strategy, the system SHALL use a branch in the upstream project named `techdocs-cms/<username>/<slug>` when the user has Developer access or higher. Otherwise it SHALL use a fork in the user's personal namespace, created on first save. Config SHALL allow forcing `fork` or `branch`.

#### Scenario: Reporter-access user
- **WHEN** a user with Reporter access and no fork saves for the first time under `auto`
- **THEN** a fork is created in their namespace, the change set shows `forking` until the fork is ready, and then the commit and MR proceed

#### Scenario: Developer-access user
- **WHEN** a user with Developer access saves under `auto`
- **THEN** the branch is created in upstream and no fork is created

#### Scenario: Stale fork
- **WHEN** the user's fork default branch is far behind upstream
- **THEN** the change set branch is still based on the upstream head, and the MR contains only the user's changes

### Requirement: Upstream drift merging
Before committing, the system SHALL three-way merge each staged file: the base (file at the change set's base SHA), theirs (file at the current upstream head), and mine (staged content). Clean merges SHALL be applied and reported to the user. Conflicts SHALL abort the save and return the conflict hunks.

#### Scenario: Clean merge
- **WHEN** upstream changed a different section of a page the user edited
- **THEN** the save succeeds with both changes, and the editor shows "Included newer changes from the docs"

#### Scenario: Conflict
- **WHEN** upstream changed the same paragraph the user edited
- **THEN** the save returns a conflict and the "review and update" view opens

### Requirement: Concurrent save protection
Each save SHALL include the change set's revision. The system SHALL reject a save whose revision does not match the stored revision.

#### Scenario: Two tabs
- **WHEN** the user saves from tab A and then saves stale content from tab B
- **THEN** tab B's save is rejected with a prompt to reload

### Requirement: Commit and MR metadata
The Save dialog SHALL prefill a commit message and MR title. The MR description SHALL list the touched pages and include an `Owner: <catalog owner>` line, a link back to the docs, and a hidden CMS marker. The system SHALL NOT assign reviewers; it relies on GitLab CODEOWNERS and approval rules.

#### Scenario: Prefilled metadata
- **WHEN** the user edited `docs/index.md` and `docs/faq.md` on an entity owned by `group:default/payments`
- **THEN** the commit message defaults to "docs: update Overview, FAQ", and the description lists both pages and "Owner: group:default/payments"

### Requirement: Discard change set
The user SHALL be able to discard a change set with one click. Discarding closes the MR, deletes the branch, and marks the change set `abandoned`.

#### Scenario: Discard
- **WHEN** the user clicks Discard on "My changes" and confirms
- **THEN** the MR is closed, the branch is deleted, and the change set no longer appears as active

### Requirement: Change set status reconciliation
The system SHALL mark a change set `merged` or `closed` when its MR is merged or closed outside the CMS. It SHALL flag the change set as out of date when upstream changes touch its staged files.

#### Scenario: MR merged in GitLab
- **WHEN** the change set's MR is merged
- **THEN** the change set becomes `merged`, and reopening the editor starts from the new upstream content

#### Scenario: Out of date
- **WHEN** another MR that edits a page in the user's change set is merged
- **THEN** the user's change set is flagged out of date, and the editor and "My changes" show "This page changed since you started — Review and update"
