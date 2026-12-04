-- ============================================================
-- 063_announcements
--
-- Platform-wide announcements shown as a banner above every dashboard
-- page ("WhatsApp pricing changes on 1 October", maintenance windows,
-- new features). Written by the platform operator through
-- /api/admin/announcements (service role); every signed-in user can
-- read the ones that are active and inside their time window.
--
-- Idempotent — safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  body TEXT NOT NULL DEFAULT '' CHECK (char_length(body) <= 1000),
  link_url TEXT CHECK (link_url IS NULL OR link_url ~ '^(https?://|/)'),
  link_label TEXT CHECK (link_label IS NULL OR char_length(link_label) <= 60),
  level TEXT NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'warning', 'success')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ends_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_announcements_active_window
  ON announcements (starts_at DESC)
  WHERE is_active;

ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON announcements;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON announcements
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP POLICY IF EXISTS "announcements_select_current" ON announcements;
CREATE POLICY "announcements_select_current" ON announcements
  FOR SELECT TO authenticated
  USING (is_active AND starts_at <= NOW() AND (ends_at IS NULL OR ends_at > NOW()));
-- No write policies: only the service role (platform admin API) writes.
