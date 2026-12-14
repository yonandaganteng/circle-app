import { MOCK_QUESTIONS } from '../data/mockQuestions';
import { ensureAnonymousAuth, supabase } from './supabase';

const QUESTION_BY_KEY = Object.fromEntries(MOCK_QUESTIONS.map((q) => [q.id, q]));

export async function submitVote({
  sessionId,
  questionId,
  voterId,
  targetMemberId,
}) {
  if (!supabase) return null;

  const { data, error } = await supabase
    .from('votes')
    .upsert(
      {
        session_id: sessionId,
        question_id: questionId,
        voter_id: voterId,
        target_member_id: targetMemberId,
      },
      { onConflict: 'question_id,voter_id' }
    )
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function fetchSessionVotes(sessionId) {
  if (!supabase || !sessionId) return [];

  const { data, error } = await supabase
    .from('votes')
    .select('id, session_id, question_id, voter_id, target_member_id, created_at')
    .eq('session_id', sessionId);

  if (error) throw error;
  return data || [];
}

function normalizeRpcWrappedStats(data) {
  if (!data) return null;

  const rankedMembers = data.rankedMembers || [];
  const voteCounts = {};
  rankedMembers.forEach((m) => {
    voteCounts[m.id] = m.voteCount ?? 0;
  });

  const questionOutcomes = (data.questionOutcomes || []).map((outcome) => {
    const localQuestion = QUESTION_BY_KEY[outcome.questionKey];
    return {
      question: {
        id: outcome.questionKey,
        number: outcome.orderIndex,
        category: outcome.category,
        prompt: outcome.prompt,
        vibeTag: outcome.vibeTag || localQuestion?.vibeTag || '',
        awardTitle: outcome.awardTitle,
        awardEmoji: outcome.awardEmoji,
        accent: outcome.accent,
        chaosWeight: outcome.chaosWeight,
      },
      winner: outcome.winner,
      questionVotes: outcome.questionVotes,
    };
  });

  const topAwards = (data.topAwards || []).map((award) => ({
    id: award.id,
    title: award.title,
    emoji: award.emoji,
    accent: award.accent,
    voteTotal: award.voteTotal ?? 1,
    winner: award.winner,
  }));

  return {
    sessionId: data.sessionId,
    circleId: data.circleId,
    circleName: data.circleName,
    inviteCode: data.inviteCode,
    groupTitle: data.groupTitle || 'THE CHAOS CREW',
    chaoticPct: data.chaoticPct ?? 87,
    normalPct: data.normalPct ?? 13,
    memberCount: data.memberCount ?? rankedMembers.length,
    answeredCount: data.answeredCount ?? questionOutcomes.length,
    totalVotes: data.totalVotes ?? 0,
    rankedMembers,
    topAwards,
    mvpMember: rankedMembers[0] || null,
    voteCounts,
    questionOutcomes,
  };
}

function computeWrappedResultsFromSessionRows({
  circle,
  members = [],
  questions = [],
  votes = [],
  sessionId = null,
}) {
  if (!circle || !members.length) return null;

  const mappedMembers = members.map((m) => ({
    id: m.id,
    nickname: m.nickname,
    emoji: m.emoji,
    color: m.color,
    isHost: m.is_host ?? m.isHost ?? false,
    isDemo: m.is_demo ?? m.isDemo ?? false,
  }));
  const memberMap = Object.fromEntries(mappedMembers.map((m) => [m.id, m]));
  const memberOrderMap = Object.fromEntries(
    mappedMembers.map((m, idx) => [m.id, idx])
  );

  const voteCounts = {};
  mappedMembers.forEach((m) => {
    voteCounts[m.id] = 0;
  });

  votes.forEach((row) => {
    if (memberMap[row.target_member_id]) {
      voteCounts[row.target_member_id] =
        (voteCounts[row.target_member_id] || 0) + 1;
    }
  });

  const questionById = Object.fromEntries(questions.map((q) => [q.id, q]));
  const votesByQuestion = {};
  votes.forEach((row) => {
    if (!votesByQuestion[row.question_id]) {
      votesByQuestion[row.question_id] = [];
    }
    votesByQuestion[row.question_id].push(row);
  });

  const questionOutcomes = [];
  Object.entries(votesByQuestion).forEach(([questionId, qVotes]) => {
    const qRow = questionById[questionId];
    const localQ = qRow ? QUESTION_BY_KEY[qRow.question_key] : null;
    if (!qRow && !localQ) return;

    const perMemberCounts = {};
    qVotes.forEach((row) => {
      if (memberMap[row.target_member_id]) {
        perMemberCounts[row.target_member_id] =
          (perMemberCounts[row.target_member_id] || 0) + 1;
      }
    });

    const winnerEntry = Object.entries(perMemberCounts).sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      const totalDiff = (voteCounts[b[0]] || 0) - (voteCounts[a[0]] || 0);
      if (totalDiff !== 0) return totalDiff;
      return (memberOrderMap[a[0]] ?? 999) - (memberOrderMap[b[0]] ?? 999);
    })[0];

    if (!winnerEntry) return;

    const winner = memberMap[winnerEntry[0]];
    const question = {
      id: qRow?.question_key || localQ?.id,
      number: qRow?.order_index ?? localQ?.number ?? 0,
      category: qRow?.category || localQ?.category || '',
      prompt: qRow?.prompt || localQ?.prompt || '',
      vibeTag: qRow?.vibe_tag || localQ?.vibeTag || '',
      awardTitle: qRow?.award_title || localQ?.awardTitle || '',
      awardEmoji: qRow?.award_emoji || localQ?.awardEmoji || '✨',
      accent: qRow?.accent || localQ?.accent || 'lime',
      chaosWeight: qRow?.chaos_weight ?? localQ?.chaosWeight ?? 10,
    };

    questionOutcomes.push({
      question,
      winner,
      questionVotes: winnerEntry[1],
    });
  });

  questionOutcomes.sort((a, b) => a.question.number - b.question.number);

  const answeredCount = questionOutcomes.length;
  const uniqueWinners = new Set(questionOutcomes.map((o) => o.winner.id)).size;

  let chaoticPct = 87;
  if (answeredCount > 0) {
    const totalChaosPoints = questionOutcomes.reduce(
      (sum, o) => sum + (o.question.chaosWeight || 10),
      0
    );
    const maxMemberVotes = Math.max(0, ...Object.values(voteCounts));
    const rawRatio = totalChaosPoints / (answeredCount * 10.5);
    const dominanceFactor = maxMemberVotes / Math.max(votes.length, 1);
    const diversityBonus = Math.min(uniqueWinners * 2.5, 10);
    const topWeightCount = questionOutcomes.filter(
      (o) => (o.question.chaosWeight || 10) >= 10
    ).length;

    const computed = Math.round(
      64 +
        rawRatio * 14 +
        dominanceFactor * 11 +
        diversityBonus +
        topWeightCount * 0.6
    );
    chaoticPct = Math.max(64, Math.min(96, computed));
  }

  const normalPct = 100 - chaoticPct;

  let groupTitle = 'THE CHAOS CREW';
  if (chaoticPct >= 91) {
    groupTitle = 'UNHINGED BESTIES';
  } else if (chaoticPct >= 84) {
    groupTitle = 'THE CHAOS CREW';
  } else if (chaoticPct >= 76) {
    groupTitle = 'DELULU SYNDICATE';
  } else {
    groupTitle = 'CERTIFIED WACANA CLUB';
  }

  const sortedByImpact = [...questionOutcomes].sort((a, b) => {
    const countDiff = (voteCounts[b.winner.id] || 0) - (voteCounts[a.winner.id] || 0);
    if (countDiff !== 0) return countDiff;
    return b.question.chaosWeight - a.question.chaosWeight;
  });

  const topAwards = [];
  const usedWinnerIds = new Set();

  for (const item of sortedByImpact) {
    if (topAwards.length >= 3) break;
    if (!usedWinnerIds.has(item.winner.id)) {
      usedWinnerIds.add(item.winner.id);
      topAwards.push({
        id: item.question.id,
        title: item.question.awardTitle,
        emoji: item.question.awardEmoji,
        accent: item.question.accent,
        winner: item.winner,
        voteTotal: voteCounts[item.winner.id] || 1,
      });
    }
  }

  for (const item of sortedByImpact) {
    if (topAwards.length >= 3) break;
    if (!topAwards.some((award) => award.id === item.question.id)) {
      topAwards.push({
        id: item.question.id,
        title: item.question.awardTitle,
        emoji: item.question.awardEmoji,
        accent: item.question.accent,
        winner: item.winner,
        voteTotal: voteCounts[item.winner.id] || 1,
      });
    }
  }

  const rankedMembers = [...mappedMembers]
    .sort((a, b) => (voteCounts[b.id] || 0) - (voteCounts[a.id] || 0))
    .map((m) => ({
      ...m,
      voteCount: voteCounts[m.id] || 0,
    }));

  return {
    sessionId,
    circleId: circle.id,
    circleName: circle.name,
    inviteCode: circle.invite_code || circle.inviteCode,
    groupTitle,
    chaoticPct,
    normalPct,
    memberCount: mappedMembers.length,
    answeredCount,
    totalVotes: votes.length,
    rankedMembers,
    topAwards,
    mvpMember: rankedMembers[0] || null,
    voteCounts,
    questionOutcomes,
  };
}

/**
 * Calls PostgreSQL RPC `get_wrapped_stats(p_session_id)` and normalizes
 * the returned JSON payload to match WrappedCard / Wrapped.jsx expectations.
 */
export async function fetchWrappedStatsRpc(sessionId) {
  if (!supabase || !sessionId) return null;

  const { data, error } = await supabase.rpc('get_wrapped_stats', {
    p_session_id: sessionId,
  });

  if (error) throw error;
  return normalizeRpcWrappedStats(data);
}

/**
 * Loads Wrapped statistics directly from Supabase using a 6-char invite_code.
 * Queries circle, members, sessions, questions, and votes directly, with
 * fallback to `get_wrapped_by_invite_code` RPC for non-member share viewers.
 */
export async function fetchWrappedByInviteCode(inviteCode) {
  const cleanCode = (inviteCode || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);

  if (!supabase || cleanCode.length !== 6) return null;

  // Ensure anon session exists if viewer comes straight from an external share link
  await ensureAnonymousAuth().catch(() => {});

  const { data: circleRow, error: circleError } = await supabase
    .from('circles')
    .select('*')
    .eq('invite_code', cleanCode)
    .maybeSingle();

  if (circleError) throw circleError;

  if (circleRow) {
    const { data: memberRows, error: membersError } = await supabase
      .from('members')
      .select('*')
      .eq('circle_id', circleRow.id)
      .order('joined_at', { ascending: true });

    if (membersError) throw membersError;

    const { data: sessionRows, error: sessionsError } = await supabase
      .from('sessions')
      .select('*')
      .eq('circle_id', circleRow.id)
      .order('created_at', { ascending: false })
      .limit(5);

    if (sessionsError) throw sessionsError;

    const sessions = sessionRows || [];
    const preferredSession =
      sessions.find((s) => s.status === 'completed') || sessions[0] || null;

    if (!preferredSession) return null;

    let chosenSession = preferredSession;
    let voteRows = await fetchSessionVotes(chosenSession.id);

    // If newest session is an empty lobby after replay, find latest session with votes
    if (voteRows.length === 0 && sessions.length > 1) {
      for (const candidate of sessions) {
        if (candidate.id === chosenSession.id) continue;
        const candidateVotes = await fetchSessionVotes(candidate.id);
        if (candidateVotes.length > 0) {
          chosenSession = candidate;
          voteRows = candidateVotes;
          break;
        }
      }
    }

    const { data: questionRows, error: questionsError } = await supabase
      .from('questions')
      .select('*')
      .eq('session_id', chosenSession.id)
      .order('order_index', { ascending: true });

    if (questionsError) throw questionsError;

    return computeWrappedResultsFromSessionRows({
      circle: circleRow,
      members: memberRows || [],
      questions: questionRows || [],
      votes: voteRows,
      sessionId: chosenSession.id,
    });
  }

  // Non-member viewer opening a shared link -> call public-safe RPC if available
  const { data: rpcData, error: rpcError } = await supabase.rpc(
    'get_wrapped_by_invite_code',
    { p_invite_code: cleanCode }
  );

  if (rpcError) {
    if (
      rpcError.code === '42883' ||
      rpcError.code === 'PGRST202' ||
      String(rpcError.message || '').includes('get_wrapped_by_invite_code')
    ) {
      return null;
    }
    throw rpcError;
  }

  return normalizeRpcWrappedStats(rpcData);
}

export async function saveWrappedResultSnapshot({ sessionId, circleId, stats }) {
  if (!supabase || !sessionId || !circleId || !stats) return null;

  const { data, error } = await supabase
    .from('results')
    .upsert(
      {
        session_id: sessionId,
        circle_id: circleId,
        group_title: stats.groupTitle,
        chaotic_pct: stats.chaoticPct,
        normal_pct: stats.normalPct,
        top_awards: stats.topAwards || [],
        member_rankings: stats.rankedMembers || [],
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'session_id' }
    )
    .select()
    .single();

  if (error) throw error;
  return data;
}

/**
 * Subscribe to real-time INSERT / UPDATE / DELETE changes on `votes`
 * for an active game session.
 */
export function subscribeToSessionVotes(sessionId, onVotesSync) {
  if (!supabase || !sessionId) return () => {};

  const syncVotes = async () => {
    try {
      const rows = await fetchSessionVotes(sessionId);
      onVotesSync?.(rows);
    } catch {
      // Ignore transient fetch failures; subsequent events reconcile
    }
  };

  const channelId = `session-votes:${sessionId}:${Math.random().toString(36).slice(2, 7)}`;
  const channel = supabase
    .channel(channelId)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'votes',
        filter: `session_id=eq.${sessionId}`,
      },
      syncVotes
    )
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        syncVotes();
      }
    });

  return () => {
    supabase.removeChannel(channel);
  };
}
