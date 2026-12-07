## ADDED Requirements

### Requirement: Visual rendering of TechDocs pages for editing
The editor SHALL render a page's Markdown as an editable rich document whose look approximates the published TechDocs page: headings, paragraphs, lists, tables, code blocks with language labels, admonitions with type colors and icons, content tabs, collapsible details, images, and links.

#### Scenario: Open page in editor
- **WHEN** a permitted user clicks "Edit this page" on a TechDocs page
- **THEN** the editor opens that page's source rendered visually, with the cursor placed in the document

### Requirement: Separate full-screen editor page
Editing SHALL happen on a dedicated editor page, not inside the TechDocs reader. The page SHALL show the nav tree on the left, the document in the centre styled to look like TechDocs, a right panel (pending changes, people editing, problems), and a sticky bar with Save, "Ready for review", and "Back to docs". "Back to docs" SHALL return to the same page in the reader.

#### Scenario: Back to docs
- **WHEN** the user clicks "Back to docs" while editing `docs/guides/setup.md`
- **THEN** the TechDocs reader opens at the published `guides/setup/` page, after a prompt if there are unsaved edits

### Requirement: Lossless round-trip
The editor MUST produce output byte-identical to the input when no edits are made, including front matter, line endings, trailing newline, and unrecognized syntax.

#### Scenario: Open and save without edits
- **WHEN** a page is loaded and serialized without any user edit
- **THEN** the serialized output equals the original source exactly and Save reports "no changes"

### Requirement: Minimal-diff serialization
The editor SHALL serialize only modified blocks and SHALL keep the exact original source of unmodified blocks. Re-serialized blocks SHALL follow the document's detected style: list marker, emphasis marker, code fence style, and indentation.

#### Scenario: Edit one paragraph
- **WHEN** the user changes one word in the third paragraph of a 200-line page
- **THEN** the resulting diff touches only the line(s) of that paragraph

#### Scenario: Style preserved
- **WHEN** the document uses `*` list markers and the user adds a list item
- **THEN** the new item is written with `*`, not `-`

### Requirement: Opaque block preservation
Syntax the parser cannot map to an editor node (for example `{{ macros }}`, `--8<--` snippets, raw HTML blocks, or unknown extensions) SHALL be represented as an opaque block. An opaque block shows its source, can be edited as raw text, and is otherwise preserved verbatim.

#### Scenario: Snippet include
- **WHEN** a page contains `--8<-- "includes/abbreviations.md"`
- **THEN** the editor shows a grey "Snippet include — rendered when published" box, and saving without touching it preserves the line exactly

### Requirement: Feature-profile-driven block support
The editor SHALL offer insertion and editing for MkDocs blocks only when the project's feature profile enables the matching extension. The blocks are: admonitions (`admonition`), collapsible details (`pymdownx.details`), content tabs (`pymdownx.tabbed`), task lists (`pymdownx.tasklist`), footnotes, tables, definition lists (`def_list`), attribute lists (`attr_list`), abbreviations (`abbr`), and mermaid diagrams (`pymdownx.superfences` custom fence).

#### Scenario: Extension disabled
- **WHEN** the profile does not enable `pymdownx.tabbed`
- **THEN** the "Tabs" block is absent from the toolbar and slash menu, and any existing `===` syntax is shown as an opaque block

#### Scenario: Insert admonition
- **WHEN** `admonition` is enabled and the user picks "Note" from the slash menu
- **THEN** a note admonition is inserted and serialized as `!!! note` with a 4-space indented body

#### Scenario: Mermaid preview
- **WHEN** a ` ```mermaid ` fence exists and mermaid support is enabled
- **THEN** the block shows a rendered diagram preview with an editable source pane

### Requirement: Front matter editing
The editor SHALL show YAML front matter as a structured form (title, description, tags, hide options, plus raw YAML for other keys) and SHALL preserve key order and comments.

#### Scenario: Edit title
- **WHEN** the user changes the front matter `title`
- **THEN** only the `title:` line changes in the serialized output

### Requirement: Source mode fallback
The editor SHALL provide a raw Markdown source mode with syntax highlighting. Switching between modes SHALL keep content. If the source cannot be parsed for visual mode, the editor SHALL stay in source mode and show a warning.

#### Scenario: Toggle modes
- **WHEN** the user edits text in source mode and switches back to visual mode
- **THEN** the visual document reflects the source edits

### Requirement: Create new page
The editor SHALL let a permitted user create a new page under `docsDir` from a title, choosing its location in the nav. It SHALL generate a slugged filename and an initial `# Title` heading.

#### Scenario: New page
- **WHEN** the user creates "Getting Started" under the "Guides" section
- **THEN** `docs/guides/getting-started.md` is staged and the nav is updated according to the navigation strategy

### Requirement: Only the user's edits become changes
Opening a page, switching pages, and switching between visual and Markdown mode SHALL NOT record a change, stage files or create a change set. The editor SHALL only ever show, and write drafts for, the page that is currently open.

#### Scenario: Opening a page
- **WHEN** a user opens a page and makes no edits
- **THEN** the status shows "No changes" and no change set is created

#### Scenario: Switching back to a page
- **WHEN** a user opens page A, then page B, then page A again
- **THEN** the editor shows page A's content each time, and neither page's draft changes

#### Scenario: Editability changes
- **WHEN** the editor switches between read-only and editable (for example after the permission check finishes)
- **THEN** no change is reported
