## ADDED Requirements

### Requirement: Permission definitions
The `-common` package SHALL define the following permissions:
- `techdocs.cms.edit`: a resource permission on `catalog-entity`
- `techdocs.cms.page.create`: a resource permission on `catalog-entity`
- `techdocs.cms.admin`: a basic permission

The resource permissions SHALL support conditional decisions using catalog permission rules. The documented default policy SHALL allow `techdocs.cms.edit` and `techdocs.cms.page.create` for any user who can read the entity, because MR review in GitLab is the approval gate.

#### Scenario: Default policy
- **WHEN** an adopter installs the plugin without custom policy rules for CMS permissions, using the recommended policy snippet
- **THEN** any signed-in user who can see an entity's docs can open the editor for them

#### Scenario: Owner-only policy
- **WHEN** a permission policy returns a conditional decision `IS_ENTITY_OWNER` for `techdocs.cms.edit`
- **THEN** only owners of an entity can open the editor for its docs

### Requirement: Backend enforcement
The backend SHALL authorize `techdocs.cms.edit` for the target entity on every editor bootstrap, staging, save, asset, and abandon endpoint. Page creation SHALL additionally require `techdocs.cms.page.create`. Unauthorized requests SHALL receive `403`.

#### Scenario: Unauthorized save
- **WHEN** a user without `techdocs.cms.edit` calls the save endpoint directly
- **THEN** the backend responds `403` and makes no SCM calls

### Requirement: Frontend affordances follow permissions
The frontend SHALL hide or disable "Edit this page", "New page", and edit controls when the user lacks the matching permission. Read-only in-flight information SHALL still be shown.

#### Scenario: Reader without edit permission
- **WHEN** a user without edit permission views a TechDocs page with open MRs
- **THEN** the in-flight badge is shown but "Edit this page" is not

### Requirement: Change set ownership
A user SHALL only be able to view, modify, save, or discard their own change sets. Holders of `techdocs.cms.admin` SHALL be able to view all change sets (read-only).

#### Scenario: Access another user's change set
- **WHEN** user B requests user A's change set by ID without admin permission
- **THEN** the backend responds `404`

### Requirement: Attribution through SCM identity
Commits and MRs SHALL be authored by the user's GitLab identity, through the user's own OAuth token. The system MUST NOT write to the SCM with a shared service identity on a user's behalf.

#### Scenario: MR author
- **WHEN** a user saves and an MR is opened
- **THEN** the MR's author in the SCM is that user's account
