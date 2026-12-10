-- ============================================================
-- 077_broadcast_recipients_contact_idx
--
-- The contact panel (inbox sidebar, contact detail) lists a contact's
-- latest campaign messages: broadcast_recipients filtered by contact_id,
-- newest first. Without this index that is a scan of every recipient
-- row of every broadcast.
--
-- Plain CREATE INDEX (scripts/migrate.sh runs each file in one
-- transaction, which rules out CONCURRENTLY): writes to
-- broadcast_recipients wait while it builds, so apply outside a send.
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_contact_created
  ON broadcast_recipients (contact_id, created_at DESC)
  WHERE contact_id IS NOT NULL;
