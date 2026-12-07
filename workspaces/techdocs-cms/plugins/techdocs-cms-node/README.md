# TechDocs CMS node library

Interfaces for extending the
[TechDocs CMS backend](../techdocs-cms-backend/README.md):

- `techdocsCmsScmProviderExtensionPoint`: add a code host. Implement
  `ScmProvider` (read files, branches or forks, single-commit writes, merge
  requests, optional webhook parsing). See the GitLab module for a complete
  example.
- `techdocsCmsFeatureDetectorExtensionPoint`: teach the CMS about extra MkDocs
  plugins or Markdown extensions in a site's config.

Also includes `createScmFetch`, a small HTTP client with retries and secret
redaction for provider implementations.
