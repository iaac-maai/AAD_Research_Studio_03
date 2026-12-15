-- Run ONCE on a database made before accounts (ALTER fails the second time):
--   npx wrangler d1 execute concrete-evidence-db --remote --file=migrations/0001_owner.sql
-- owner = the account's user id, or 'team' for the team password. Rows from before (owner NULL) belong to the team.
ALTER TABLE projects ADD COLUMN owner TEXT;
ALTER TABLE checks ADD COLUMN owner TEXT;
CREATE INDEX IF NOT EXISTS idx_projects_owner ON projects (owner);
CREATE INDEX IF NOT EXISTS idx_checks_owner ON checks (owner);
