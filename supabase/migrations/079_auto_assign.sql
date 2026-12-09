-- ============================================================
-- 079_auto_assign
--
-- Settings → Inbox → Assignment:
--   * auto_assign_enabled: the inbox cron (/api/inbox/cron, every
--     minute) assigns unassigned open conversations waiting for a reply
--     to the online agent with the fewest open conversations (within the
--     conversation's division when that division has members).
--   * max_open_per_agent: workload cap; agents at the cap get no new
--     conversations from auto-assign or idle reassignment. NULL = none.
--   * idle_reassign_minutes: when the assigned agent hasn't replied this
--     long after the customer's last message, the conversation moves to
--     another online agent, once per customer message. NULL = off.
-- conversations.auto_reassigned_at records that move so the same
-- customer message never bounces a conversation twice.
-- ============================================================

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS auto_assign_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS max_open_per_agent INTEGER
    CHECK (max_open_per_agent IS NULL OR max_open_per_agent BETWEEN 1 AND 1000),
  ADD COLUMN IF NOT EXISTS idle_reassign_minutes INTEGER
    CHECK (idle_reassign_minutes IS NULL OR idle_reassign_minutes BETWEEN 5 AND 1440);

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS auto_reassigned_at TIMESTAMPTZ;
