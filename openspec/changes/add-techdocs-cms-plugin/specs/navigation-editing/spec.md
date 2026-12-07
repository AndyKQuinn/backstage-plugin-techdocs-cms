## ADDED Requirements

### Requirement: Unified navigation model
The system SHALL present site navigation as a tree of sections, pages, and external links, built from the project's navigation strategy (`mkdocs-nav`, `literate-nav`, `awesome-pages`, or `implicit`). The tree SHALL be shown in the editor sidebar.

#### Scenario: Show literate-nav tree
- **WHEN** a project uses `literate-nav` with a `SUMMARY.md`
- **THEN** the sidebar tree reflects the nested list in `SUMMARY.md`, including section titles and link targets

### Requirement: Strategy-specific nav writes
Nav edits (add, rename title, reorder, move between sections, remove) SHALL be written to the strategy's native file:
- `mkdocs-nav`: the `nav:` key of `mkdocs.yml`
- `literate-nav`: the configured nav file

Formatting, comments, and untouched entries MUST be preserved.

#### Scenario: mkdocs-nav reorder preserves comments
- **WHEN** the user drags "FAQ" above "Install" in a project whose `mkdocs.yml` has comments in `nav:`
- **THEN** only the two moved entries change position in the diff and all comments remain

#### Scenario: literate-nav add page
- **WHEN** the user adds a page "Troubleshooting" under "Operations" in a literate-nav project
- **THEN** a `* [Troubleshooting](operations/troubleshooting.md)` item is inserted in the nav file under the "Operations" list, using that file's list marker and indentation


### Requirement: Implicit navigation behaviour
When the strategy is `implicit`, the nav tree SHALL be derived from the file tree in alphabetical order. Reordering SHALL be disabled with an explanation. Moves SHALL only relocate files.

#### Scenario: Reorder disabled
- **WHEN** the project uses implicit navigation
- **THEN** drag-to-reorder is disabled with a tooltip "Order follows file names; add a nav to control order"

### Requirement: Page moves and renames update links
Moving or renaming a page file SHALL update nav references and SHALL offer to update relative links to that page in other Markdown files under `docsDir`.

#### Scenario: Rename with inbound links
- **WHEN** the user renames `setup.md` to `installation.md` and two other pages link to `setup.md`
- **THEN** the change set stages the file rename, the nav update, and (if accepted) the edits to the two linking pages

### Requirement: Page deletion safeguards
Deleting a page SHALL remove it from the nav, SHALL warn about inbound links, and SHALL warn if the page is touched by an in-flight MR.

#### Scenario: Delete page with open MR
- **WHEN** the user deletes a page that an open MR modifies
- **THEN** a confirmation dialog lists the MR, and the deletion is staged only after confirmation

### Requirement: Read-only navigation for unsupported strategies
When `navEditable` is false (`awesome-pages`, or the `monorepo` plugin), the nav tree SHALL be shown read-only with a notice. Page content SHALL remain editable. Under `awesome-pages`, creating a page SHALL still place the file, and its ordering SHALL be left to `.pages`.

#### Scenario: awesome-pages project
- **WHEN** a user opens the editor on a project using `awesome-pages`
- **THEN** the nav tree shows "Navigation is managed by .pages files and can't be edited here yet", and drag, rename, and remove are disabled
