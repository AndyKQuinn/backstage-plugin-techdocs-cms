# TechDocs CMS common

Shared code for the [TechDocs CMS](../techdocs-cms/README.md) frontend and
backend:

- types and the HTTP API contract (with zod schemas for request bodies);
- permissions: `techdocsCmsEditPermission`, `techdocsCmsPageCreatePermission`,
  `techdocsCmsAdminPermission`;
- MkDocs config reading and feature detection (which Markdown extensions and
  nav style a site uses);
- nav parsing and writing for `mkdocs.yml` `nav:` and `literate-nav`, keeping
  comments and formatting;
- the block-level Markdown model used for round-trips, three-way merges and
  diffs.
