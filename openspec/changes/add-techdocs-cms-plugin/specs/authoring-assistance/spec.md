## ADDED Requirements

### Requirement: Spellcheck
The editor SHALL spellcheck prose and underline misspellings, with suggestions in a context menu. It SHALL skip code blocks, inline code, URLs, link targets, front matter keys, and opaque blocks. Spellcheck SHALL run off the main thread.

#### Scenario: Misspelling
- **WHEN** the user types "recieve" in a paragraph
- **THEN** the word is underlined, and right-clicking offers "receive"

#### Scenario: Code ignored
- **WHEN** an inline code span contains `kubectl`
- **THEN** it is not flagged

### Requirement: Custom dictionaries
Spellcheck SHALL merge words from these sources:
- An org-wide list in app config (`techdocsCms.spellcheck.words`)
- A repo dictionary (`.techdocs-cms/dictionary.txt`, or `words` in a `cspell.json`/`.cspell.json` at the repo root)
- A per-user ignore list

The user SHALL be able to "Add to repo dictionary". Doing so stages a change to the repo dictionary file in the change set.

#### Scenario: Repo dictionary
- **WHEN** `cspell.json` lists `Backstage` and `TechDocs`
- **THEN** those words are not flagged

#### Scenario: Add to repo dictionary
- **WHEN** the user picks "Add to repo dictionary" for "Kubernetes"
- **THEN** `.techdocs-cms/dictionary.txt` (or `cspell.json` if it exists) is staged with the word added

### Requirement: Markdown lint
The system SHALL run markdownlint on the serialized output and show warnings in a Problems panel with jump-to-location. It SHALL use the repo's `.markdownlint.*` config when present, and a built-in docs preset otherwise. Lint warnings SHALL NOT block saving.

#### Scenario: Heading increment warning
- **WHEN** the page goes from `#` directly to `###`
- **THEN** a "heading levels should increment by one" warning appears in the Problems panel

### Requirement: Internal link validation
The system SHALL check that relative links and `#anchor` references resolve to existing files (including files staged in the change set) and heading slugs. It SHALL offer a page/heading picker when inserting links.

#### Scenario: Broken link
- **WHEN** a link targets `../setup.md` and no such file exists
- **THEN** the link is marked broken and listed in Problems

#### Scenario: Link picker
- **WHEN** the user inserts a link and types "inst"
- **THEN** pages and headings matching "inst" are suggested, and the chosen one is written as a correct relative path

### Requirement: Image upload
The user SHALL be able to paste, drop, or pick an image. The image SHALL be staged as a binary file under a configurable assets directory (default: `images/` next to the page, or a `docs/assets/` folder if one exists), and a relative image reference SHALL be inserted. Uploads above a configurable size limit SHALL be rejected.

#### Scenario: Paste screenshot
- **WHEN** the user pastes a PNG screenshot into the page
- **THEN** the image is staged as `docs/images/<page-slug>-<n>.png` and `![](images/<page-slug>-<n>.png)` is inserted with an alt-text prompt

### Requirement: Autosave and draft recovery
The editor SHALL autosave unsaved edits locally (IndexedDB) every few seconds, keyed by user, entity, change set, and path. When a local draft newer than the server state exists, the editor SHALL offer to restore it on reopen.

#### Scenario: Browser crash
- **WHEN** the browser closes with unsaved edits and the user reopens the page
- **THEN** the editor offers "Restore unsaved changes from <time>"

#### Scenario: Leave with unsaved changes
- **WHEN** the user navigates away with unsaved edits
- **THEN** a confirmation prompt is shown

### Requirement: Productivity features
The editor SHALL provide:
- A slash-command menu for inserting blocks enabled by the feature profile
- Markdown-style input shortcuts (for example, `## ` starts a heading)
- Keyboard shortcuts for formatting and Save
- Undo and redo
- A document outline
- Table row and column editing controls

#### Scenario: Slash menu
- **WHEN** the user types `/` at the start of an empty paragraph
- **THEN** a filterable menu of available block types appears
