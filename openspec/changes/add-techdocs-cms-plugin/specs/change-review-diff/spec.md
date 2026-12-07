## ADDED Requirements

### Requirement: Source diff view
The system SHALL provide a Markdown source diff in side-by-side and unified layouts, with syntax highlighting.

#### Scenario: Review before save
- **WHEN** the user clicks "Review changes" before saving
- **THEN** a source diff of every touched file against its base version is shown

### Requirement: Friendly rendered diff
The system SHALL provide a "friendly" diff that renders both versions as formatted content. It SHALL highlight inserted text in green, deleted text in red strikethrough, and changed blocks with a margin marker. The diff SHALL work at block level, with word-level detail inside changed text blocks.

#### Scenario: Word change in paragraph
- **WHEN** a paragraph changed "must restart" to "should restart"
- **THEN** the friendly view shows the paragraph rendered, with "must" struck through in red and "should" highlighted in green

#### Scenario: Opaque block change
- **WHEN** an opaque block (for example, a macro) changed
- **THEN** the friendly view shows an inline source diff for that block

#### Scenario: Toggle views
- **WHEN** the user toggles between "Friendly" and "Source"
- **THEN** the same comparison is shown in the other format without refetching

### Requirement: Compare against in-flight changes
The user SHALL be able to compare their draft, or the current upstream page, with any in-flight MR's version of the page.

#### Scenario: Compare with someone else's MR
- **WHEN** the user clicks "View diff" on an in-flight MR in the side panel
- **THEN** the friendly diff of upstream vs. that MR's version of the page is shown, with an option to switch to "my draft vs. that MR"

### Requirement: Navigation diff
Changes to navigation SHALL be shown as a tree diff (added, removed, moved, and renamed entries), in addition to the raw file diff.

#### Scenario: Moved page
- **WHEN** the change set moves "FAQ" from "Guides" to "Reference"
- **THEN** the nav diff shows FAQ as moved, with old and new parents

### Requirement: Review and update out-of-date changes
When a change set is out of date, or a save returns conflicts, the system SHALL offer a "Review and update" flow. The flow SHALL show what changed upstream as a friendly diff, then each conflicting hunk with "what's published now" (theirs) and "your version" (mine). For each hunk the user SHALL be able to keep mine, keep theirs, keep both, or edit. Saving SHALL stay disabled until every hunk is resolved, and saving SHALL rebuild the branch on the latest upstream.

#### Scenario: Resolve conflict
- **WHEN** the user keeps theirs for hunk 1 and edits hunk 2
- **THEN** the resolved content is staged against the current upstream head, Save becomes enabled, and saving clears the MR's conflict

#### Scenario: No conflicts, just out of date
- **WHEN** the change set is out of date but upstream changes don't overlap the user's edits
- **THEN** the flow shows the upstream changes for information, and Save completes without per-hunk choices
