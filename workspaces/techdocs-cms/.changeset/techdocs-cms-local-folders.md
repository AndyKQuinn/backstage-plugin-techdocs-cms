---
'@backstage-community/plugin-techdocs-cms-common': minor
'@backstage-community/plugin-techdocs-cms-backend': patch
'@backstage-community/plugin-techdocs-cms': patch
---

Docs in local folders (catalog `file:` locations) now resolve to the host `local` (`LOCAL_SCM_HOST`), so a provider registered for that host can make them editable. Without one they stay read-only.
