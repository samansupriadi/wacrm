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
-- customer message never bounces a conversation twice, and
-- conversations.assigned_at (stamped by trigger on every change of
-- assignee) starts the idle clock at the assignment, so a conversation
-- assigned a minute ago is never treated as left unanswered.
-- Only members with the agent role are picked automatically.
-- ============================================================

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS auto_assign_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS max_open_per_agent INTEGER
    CHECK (max_open_per_agent IS NULL OR max_open_per_agent BETWEEN 1 AND 1000),
  ADD COLUMN IF NOT EXISTS idle_reassign_minutes INTEGER
    CHECK (idle_reassign_minutes IS NULL OR idle_reassign_minutes BETWEEN 5 AND 1440);

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS auto_reassigned_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.stamp_conversation_assigned_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.assigned_agent_id IS NULL THEN
    NEW.assigned_at := NULL;
  ELSIF TG_OP = 'INSERT' THEN
    NEW.assigned_at := COALESCE(NEW.assigned_at, now());
  ELSIF OLD.assigned_agent_id IS DISTINCT FROM NEW.assigned_agent_id THEN
    NEW.assigned_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS conversations_stamp_assigned_at ON conversations;
CREATE TRIGGER conversations_stamp_assigned_at
  BEFORE INSERT OR UPDATE OF assigned_agent_id ON conversations
  FOR EACH ROW EXECUTE FUNCTION public.stamp_conversation_assigned_at();
