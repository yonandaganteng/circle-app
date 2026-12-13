import { AVATAR_PALETTE, MOCK_QUESTIONS } from '../data/mockQuestions';
import { supabase } from './supabase';

export function mapCircleRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    inviteCode: row.invite_code,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

export function mapMemberRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    circleId: row.circle_id,
    userId: row.user_id,
    nickname: row.nickname,
    emoji: row.emoji,
    color: row.color,
    isHost: row.is_host,
    isDemo: row.is_demo,
    joinedAt: row.joined_at,
  };
}

export function mapSessionRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    circleId: row.circle_id,
    status: row.status,
    startedBy: row.started_by,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    createdAt: row.created_at,
  };
}

export function buildQuestionKeyMap(rows = []) {
  const map = {};
  rows.forEach((row) => {
    map[row.question_key] = row.id;
  });
  return map;
}

export async function upsertUserProfile({ userId, displayName, avatarEmoji = '⚡' }) {
  if (!supabase || !userId) return null;

  const { data, error } = await supabase
    .from('users')
    .upsert(
      {
        id: userId,
        display_name: displayName.trim().slice(0, 32) || 'Bestie',
        avatar_emoji: avatarEmoji,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    )
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function seedSessionQuestions(sessionId) {
  if (!supabase || !sessionId) return [];

  const payload = MOCK_QUESTIONS.map((q) => ({
    session_id: sessionId,
    question_key: q.id,
    order_index: q.number,
    category: q.category,
    prompt: q.prompt,
    vibe_tag: q.vibeTag,
    award_title: q.awardTitle,
    award_emoji: q.awardEmoji,
    accent: q.accent,
    chaos_weight: q.chaosWeight,
  }));

  const { error } = await supabase
    .from('questions')
    .upsert(payload, { onConflict: 'session_id,question_key', ignoreDuplicates: true });

  if (error) throw error;

  const { data: questions, error: fetchError } = await supabase
    .from('questions')
    .select('*')
    .eq('session_id', sessionId)
    .order('order_index', { ascending: true });

  if (fetchError) throw fetchError;
  return questions || [];
}

export async function createCircleWithSession({
  circleName,
  nickname,
  inviteCode,
  userId,
}) {
  if (!supabase) throw new Error('Supabase client not configured');

  const cleanName = circleName.trim() || 'Anak Nongkrong';
  const cleanNick = nickname.trim() || 'Bestie';
  const cleanCode = inviteCode.trim().toUpperCase().slice(0, 6);

  await upsertUserProfile({
    userId,
    displayName: cleanNick,
    avatarEmoji: '⚡',
  });

  const { data: circleRow, error: circleError } = await supabase
    .from('circles')
    .insert({
      name: cleanName,
      invite_code: cleanCode,
      created_by: userId,
    })
    .select()
    .single();

  if (circleError) throw circleError;

  const { data: memberRow, error: memberError } = await supabase
    .from('members')
    .insert({
      circle_id: circleRow.id,
      user_id: userId,
      nickname: cleanNick,
      emoji: '⚡',
      color: AVATAR_PALETTE[0],
      is_host: true,
      is_demo: false,
    })
    .select()
    .single();

  if (memberError) throw memberError;

  const { data: sessionRow, error: sessionError } = await supabase
    .from('sessions')
    .insert({
      circle_id: circleRow.id,
      status: 'lobby',
      started_by: userId,
    })
    .select()
    .single();

  if (sessionError) throw sessionError;

  const questionRows = await seedSessionQuestions(sessionRow.id);
  const members = await fetchCircleMembers(circleRow.id);
  const mappedMember = mapMemberRow(memberRow);

  return {
    circle: mapCircleRow(circleRow),
    currentMember: mappedMember,
    members: members.length ? members : [mappedMember],
    session: mapSessionRow(sessionRow),
    questionMap: buildQuestionKeyMap(questionRows),
  };
}

export async function joinCircleWithCode({
  inviteCode,
  nickname,
  userId,
  emoji = '⚡',
  color = AVATAR_PALETTE[1],
}) {
  if (!supabase) throw new Error('Supabase client not configured');

  const cleanCode = inviteCode.trim().toUpperCase().slice(0, 6);
  const cleanNick = nickname.trim() || 'New Bestie';

  await upsertUserProfile({
    userId,
    displayName: cleanNick,
    avatarEmoji: emoji,
  });

  const { data: rpcData, error: rpcError } = await supabase.rpc(
    'join_circle_by_code',
    {
      p_invite_code: cleanCode,
      p_nickname: cleanNick,
      p_emoji: emoji,
      p_color: color,
    }
  );

  if (rpcError) throw rpcError;

  const circle = mapCircleRow(rpcData.circle);
  const currentMember = mapMemberRow(rpcData.member);
  const session = mapSessionRow(rpcData.session);

  const members = await fetchCircleMembers(circle.id);
  const questionRows = await seedSessionQuestions(session.id);

  return {
    circle,
    currentMember,
    members,
    session,
    questionMap: buildQuestionKeyMap(questionRows),
  };
}

export async function fetchCircleMembers(circleId) {
  if (!supabase || !circleId) return [];

  const { data, error } = await supabase
    .from('members')
    .select('*')
    .eq('circle_id', circleId)
    .order('joined_at', { ascending: true });

  if (error) throw error;
  return (data || []).map(mapMemberRow);
}

export async function fetchCircleSnapshot(circleId, preferredSessionId = null) {
  if (!supabase || !circleId) return null;

  const { data: circleRow, error: circleError } = await supabase
    .from('circles')
    .select('*')
    .eq('id', circleId)
    .maybeSingle();

  if (circleError) throw circleError;
  if (!circleRow) return null;

  const members = await fetchCircleMembers(circleId);

  let sessionRow = null;
  if (preferredSessionId) {
    const { data: preferredSession, error: preferredError } = await supabase
      .from('sessions')
      .select('*')
      .eq('id', preferredSessionId)
      .maybeSingle();

    if (preferredError) throw preferredError;
    sessionRow = preferredSession;
  }

  if (!sessionRow) {
    const { data: latestSessions, error: sessionError } = await supabase
      .from('sessions')
      .select('*')
      .eq('circle_id', circleId)
      .order('created_at', { ascending: false })
      .limit(1);

    if (sessionError) throw sessionError;
    sessionRow = Array.isArray(latestSessions) ? latestSessions[0] : latestSessions;
  }
  let questionMap = {};

  if (sessionRow?.id) {
    const { data: qRows } = await supabase
      .from('questions')
      .select('*')
      .eq('session_id', sessionRow.id)
      .order('order_index', { ascending: true });

    questionMap = buildQuestionKeyMap(qRows || []);
  }

  return {
    circle: mapCircleRow(circleRow),
    members,
    session: mapSessionRow(sessionRow),
    questionMap,
  };
}

export async function addDemoMemberToCircle({ circleId, nickname, emoji, color }) {
  if (!supabase || !circleId) return null;

  const { data, error } = await supabase
    .from('members')
    .insert({
      circle_id: circleId,
      user_id: null,
      nickname,
      emoji,
      color,
      is_host: false,
      is_demo: true,
    })
    .select()
    .single();

  if (error) throw error;
  return mapMemberRow(data);
}

export async function removeCircleMember(memberId) {
  if (!supabase || !memberId) return;
  const { error } = await supabase.from('members').delete().eq('id', memberId);
  if (error) throw error;
}

export async function createNewSessionForCircle({ circleId, userId, status = 'active' }) {
  if (!supabase || !circleId) return null;

  const isStarted = status === 'active' || status === 'in_progress';
  const { data: sessionRow, error } = await supabase
    .from('sessions')
    .insert({
      circle_id: circleId,
      status,
      started_by: userId,
      started_at: isStarted ? new Date().toISOString() : null,
    })
    .select()
    .single();

  if (error) throw error;

  const questionRows = await seedSessionQuestions(sessionRow.id);
  return {
    session: mapSessionRow(sessionRow),
    questionMap: buildQuestionKeyMap(questionRows),
  };
}

export async function updateSessionStatus(sessionId, status) {
  if (!supabase || !sessionId) return null;

  const patch = { status };
  if (status === 'active' || status === 'in_progress') {
    patch.started_at = new Date().toISOString();
  } else if (status === 'completed') {
    patch.completed_at = new Date().toISOString();
  }

  const { data, error } = await supabase
    .from('sessions')
    .update(patch)
    .eq('id', sessionId)
    .select()
    .single();

  if (error) throw error;
  return mapSessionRow(data);
}

/**
 * Subscribe to real-time INSERT / UPDATE / DELETE changes on `members` and `sessions`
 * for an active circle.
 */
export function subscribeToCircleMembers(
  circleId,
  { onMemberInsert, onMembersSync, onSessionChange, onSyncError } = {}
) {
  if (!supabase || !circleId) return () => {};

  const channelId = `circle-lobby:${circleId}:${Math.random().toString(36).slice(2, 7)}`;
  const channel = supabase
    .channel(channelId)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'members',
        filter: `circle_id=eq.${circleId}`,
      },
      async (payload) => {
        if (payload?.eventType === 'INSERT' && payload?.new) {
          onMemberInsert?.(mapMemberRow(payload.new));
        }
        try {
          const latestMembers = await fetchCircleMembers(circleId);
          onMembersSync?.(latestMembers);
        } catch (err) {
          onSyncError?.(err);
        }
      }
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'sessions',
        filter: `circle_id=eq.${circleId}`,
      },
      async (payload) => {
        if (!payload?.new) return;
        const nextSession = mapSessionRow(payload.new);
        let questionMap = null;
        if (
          nextSession?.id &&
          (payload.eventType === 'INSERT' ||
            nextSession.status === 'active' ||
            nextSession.status === 'in_progress')
        ) {
          try {
            const { data: qRows } = await supabase
              .from('questions')
              .select('*')
              .eq('session_id', nextSession.id)
              .order('order_index', { ascending: true });
            const builtMap = buildQuestionKeyMap(qRows || []);
            if (Object.keys(builtMap).length > 0) {
              questionMap = builtMap;
            }
          } catch {
            questionMap = null;
          }
        }
        onSessionChange?.(nextSession, questionMap);
      }
    )
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        try {
          const snapshot = await fetchCircleSnapshot(circleId);
          if (snapshot) {
            onMembersSync?.(snapshot.members);
            if (snapshot.session) {
              onSessionChange?.(
                snapshot.session,
                Object.keys(snapshot.questionMap || {}).length > 0
                  ? snapshot.questionMap
                  : null
              );
            }
          }
        } catch (err) {
          onSyncError?.(err);
        }
      }
    });

  return () => {
    supabase.removeChannel(channel);
  };
}
