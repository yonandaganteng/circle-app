import { MOCK_QUESTIONS } from '../data/mockQuestions';
import { supabase } from './supabase';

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

  const channel = supabase
    .channel(`session-votes:${sessionId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'votes',
        filter: `session_id=eq.${sessionId}`,
      },
      async () => {
        try {
          const rows = await fetchSessionVotes(sessionId);
          onVotesSync?.(rows);
        } catch {
          // Ignore transient fetch failures; subsequent events reconcile
        }
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}
