-- ============================================================
-- 072_sla_report
--
-- Reports → SLA & agents. One RPC, scoped to the caller's account like
-- dashboard_overview (059):
--
--   * A "session" (Qontak's room) starts with a customer message that
--     follows more than 24 h of silence in the conversation (or is the
--     first message ever).
--   * First response time (FRT) = session start → first human agent
--     reply after it. SLA target = accounts.reply_target_minutes.
--   * Response time = every customer turn (a customer message whose
--     previous message was not from the customer) → next agent reply.
--   * Resolution time = closed_at → start of the latest session before
--     it, for conversations closed in the period.
--
-- Times are returned in minutes. Only human agent replies count
-- (sender_type = 'agent', not failed); AI replies are reported by the
-- dashboard separately.
-- ============================================================

CREATE OR REPLACE FUNCTION public.sla_report(
  p_days INTEGER,
  p_tz TEXT DEFAULT 'UTC'
) RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID;
  v_tz TEXT := 'UTC';
  v_now TIMESTAMPTZ := now();
  v_start TIMESTAMPTZ;
  v_target INTEGER;
  v_result JSONB;
BEGIN
  SELECT p.account_id INTO v_account
  FROM profiles p
  WHERE p.user_id = auth.uid();

  IF v_account IS NULL THEN
    RAISE EXCEPTION 'caller is not a member of an account' USING ERRCODE = '42501';
  END IF;

  IF p_days IS NULL OR p_days NOT IN (7, 30, 90) THEN
    RAISE EXCEPTION 'p_days must be one of 7, 30, 90' USING ERRCODE = '22023';
  END IF;

  IF p_tz IS NOT NULL THEN
    BEGIN
      PERFORM v_now AT TIME ZONE p_tz;
      v_tz := p_tz;
    EXCEPTION WHEN invalid_parameter_value THEN
      v_tz := 'UTC';
    END;
  END IF;

  v_start := (date_trunc('day', v_now AT TIME ZONE v_tz) - make_interval(days => p_days - 1)) AT TIME ZONE v_tz;

  SELECT a.reply_target_minutes INTO v_target FROM accounts a WHERE a.id = v_account;
  v_target := COALESCE(v_target, 5);

  WITH msgs AS (
    -- 30 extra days so a session that started before the period can
    -- still anchor a resolution inside it.
    SELECT m.id, m.conversation_id, m.sender_type, m.sender_id, m.status, m.created_at,
           lag(m.created_at) OVER w AS prev_at,
           lag(m.sender_type) OVER w AS prev_sender
    FROM messages m
    JOIN conversations c ON c.id = m.conversation_id
    WHERE c.account_id = v_account
      AND m.created_at >= v_start - interval '30 days'
      AND (m.sender_type <> 'agent' OR m.status <> 'failed')
    WINDOW w AS (PARTITION BY m.conversation_id ORDER BY m.created_at, m.id)
  ),
  session_starts AS (
    SELECT conversation_id, created_at AS started_at
    FROM msgs
    WHERE sender_type = 'customer'
      AND (prev_at IS NULL OR created_at - prev_at > interval '24 hours')
  ),
  sessions AS (
    SELECT s.conversation_id, s.started_at, r.sender_id AS responder, r.created_at AS responded_at,
           extract(epoch FROM r.created_at - s.started_at) / 60.0 AS frt
    FROM session_starts s
    LEFT JOIN LATERAL (
      SELECT m2.sender_id, m2.created_at
      FROM messages m2
      WHERE m2.conversation_id = s.conversation_id
        AND m2.created_at > s.started_at
        AND m2.sender_type = 'agent'
        AND m2.status <> 'failed'
      ORDER BY m2.created_at, m2.id
      LIMIT 1
    ) r ON TRUE
    WHERE s.started_at >= v_start
  ),
  turns AS (
    SELECT t.created_at AS asked_at, r.sender_id AS responder,
           extract(epoch FROM r.created_at - t.created_at) / 60.0 AS minutes
    FROM msgs t
    CROSS JOIN LATERAL (
      SELECT m2.sender_id, m2.created_at
      FROM messages m2
      WHERE m2.conversation_id = t.conversation_id
        AND m2.created_at > t.created_at
        AND m2.sender_type = 'agent'
        AND m2.status <> 'failed'
      ORDER BY m2.created_at, m2.id
      LIMIT 1
    ) r
    WHERE t.sender_type = 'customer'
      AND t.prev_sender IS DISTINCT FROM 'customer'
      AND t.created_at >= v_start
  ),
  resolved AS (
    SELECT c.id AS conversation_id, c.assigned_agent_id, c.closed_at,
           extract(epoch FROM c.closed_at - st.started_at) / 60.0 AS minutes
    FROM conversations c
    CROSS JOIN LATERAL (
      SELECT max(s.started_at) AS started_at
      FROM session_starts s
      WHERE s.conversation_id = c.id AND s.started_at <= c.closed_at
    ) st
    WHERE c.account_id = v_account
      AND c.status = 'closed'
      AND c.closed_at >= v_start
      AND st.started_at IS NOT NULL
  ),
  scored AS (
    SELECT s.*,
      CASE
        WHEN s.responded_at IS NOT NULL AND s.frt <= v_target THEN 'met'
        WHEN s.responded_at IS NOT NULL THEN 'breached'
        WHEN v_now - s.started_at > make_interval(mins => v_target) THEN 'breached'
        ELSE 'pending'
      END AS sla
    FROM sessions s
  ),
  members AS (
    SELECT p.user_id, p.full_name, p.account_role
    FROM profiles p
    WHERE p.account_id = v_account
  )
  SELECT jsonb_build_object(
    'targetMinutes', v_target,
    'summary', jsonb_build_object(
      'unassigned', (
        SELECT count(*) FROM conversations c
        WHERE c.account_id = v_account AND c.status <> 'closed' AND c.assigned_agent_id IS NULL
      ),
      'assigned', (
        SELECT count(*) FROM conversations c
        WHERE c.account_id = v_account AND c.status <> 'closed' AND c.assigned_agent_id IS NOT NULL
      ),
      'resolved', (SELECT count(*) FROM resolved),
      'sessions', (SELECT count(*) FROM scored),
      'avgFirstResponse', (SELECT avg(frt) FROM scored WHERE responded_at IS NOT NULL),
      'avgResponse', (SELECT avg(minutes) FROM turns),
      'avgResolution', (SELECT avg(minutes) FROM resolved),
      'slaMet', (SELECT count(*) FROM scored WHERE sla = 'met'),
      'slaBreached', (SELECT count(*) FROM scored WHERE sla = 'breached'),
      'slaPending', (SELECT count(*) FROM scored WHERE sla = 'pending')
    ),
    'agents', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'userId', mb.user_id,
        'name', mb.full_name,
        'role', mb.account_role,
        'presence', mp.status,
        'lastSeenAt', mp.last_seen_at,
        'open', (
          SELECT count(*) FROM conversations c
          WHERE c.account_id = v_account AND c.status <> 'closed' AND c.assigned_agent_id = mb.user_id
        ),
        'firstResponses', (SELECT count(*) FROM scored WHERE responder = mb.user_id),
        'avgFirstResponse', (SELECT avg(frt) FROM scored WHERE responder = mb.user_id),
        'slaMet', (SELECT count(*) FROM scored WHERE responder = mb.user_id AND sla = 'met'),
        'replies', (SELECT count(*) FROM turns WHERE responder = mb.user_id),
        'avgResponse', (SELECT avg(minutes) FROM turns WHERE responder = mb.user_id),
        'resolved', (SELECT count(*) FROM resolved WHERE assigned_agent_id = mb.user_id),
        'avgResolution', (SELECT avg(minutes) FROM resolved WHERE assigned_agent_id = mb.user_id)
      ) ORDER BY mb.full_name NULLS LAST)
      FROM members mb
      LEFT JOIN member_presence mp ON mp.user_id = mb.user_id AND mp.account_id = v_account
      WHERE mb.account_role <> 'viewer'
    ), '[]'::jsonb),
    'sessions', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'conversationId', x.conversation_id,
        'contactName', ct.name,
        'contactPhone', ct.phone,
        'channel', c.channel,
        'assignedAgentId', c.assigned_agent_id,
        'startedAt', x.started_at,
        'respondedAt', x.responded_at,
        'responderId', x.responder,
        'firstResponseMinutes', x.frt,
        'sla', x.sla,
        'closedAt', CASE WHEN c.closed_at >= x.started_at THEN c.closed_at END
      ) ORDER BY x.started_at DESC)
      FROM (SELECT * FROM scored ORDER BY started_at DESC LIMIT 500) x
      JOIN conversations c ON c.id = x.conversation_id
      LEFT JOIN contacts ct ON ct.id = c.contact_id
    ), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

ALTER FUNCTION public.sla_report(INTEGER, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.sla_report(INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sla_report(INTEGER, TEXT) TO authenticated;
