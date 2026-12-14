import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import {
  AVATAR_PALETTE,
  DEMO_FRIENDS,
  MOCK_QUESTIONS,
} from '../data/mockQuestions';
import {
  addDemoMemberToCircle,
  buildQuestionKeyMap,
  createCircleWithSession,
  createNewSessionForCircle,
  fetchCircleMembers,
  fetchCircleSnapshot,
  fetchLatestSession,
  joinCircleWithCode,
  removeCircleMember,
  seedSessionQuestions,
  subscribeToCircleMembers,
  updateSessionStatus,
} from '../services/circleService';
import {
  ensureAnonymousAuth,
  isDemoMode,
  isSupabaseConfigured,
  supabaseConfigError,
} from '../services/supabase';
import {
  fetchSessionVotes,
  fetchWrappedStatsRpc,
  saveWrappedResultSnapshot,
  subscribeToSessionVotes,
  submitVote,
} from '../services/voteService';

const STATE_STORAGE_KEY = 'circle_app_mvp_state_v2';
const SESSION_STORAGE_KEY = 'circle_active_session_v1';
const GAME_PROGRESS_STORAGE_KEY = 'circle_gameroom_progress_v1';

const initialState = {
  circle: null,
  currentUserId: null, // Active member ID (members.id)
  nickname: '', // Active member nickname
  authUserId: null, // Supabase Anonymous Auth UID (auth.uid())
  members: [],
  session: null,
  questionMap: {}, // { q1: questionUuid, ... }
  votes: {}, // Current user's votes: { q1: targetMemberId, ... }
  sessionVotes: [], // All votes in active Supabase session
  rpcWrappedResults: null,
  quizStatus: 'idle', // 'idle' | 'in_progress' | 'completed'
  persistenceMode: isSupabaseConfigured ? 'supabase' : 'local', // 'local' | 'supabase'
};

const CircleContext = createContext(null);

function makeId(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

function mapSessionStatusToQuizStatus(status) {
  if (status === 'active' || status === 'in_progress') return 'in_progress';
  if (status === 'completed') return 'completed';
  return 'idle';
}

function isSessionStatusCheckError(err) {
  return (
    err?.code === '23514' ||
    String(err?.message || '').includes('sessions_status_check')
  );
}

function formatSupabaseError(
  err,
  fallback = 'Terjadi kesalahan koneksi ke Supabase.'
) {
  if (!err) return fallback;
  const baseMsg = err.message || (typeof err === 'string' ? err : fallback);
  const parts = [baseMsg];
  if (err.code) parts.push(`[${err.code}]`);
  if (err.details) parts.push(err.details);
  if (err.hint) parts.push(`Hint: ${err.hint}`);
  return parts.join(' — ');
}

function readSavedActiveSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function persistStateToSessionStorage(nextState) {
  try {
    sessionStorage.setItem(STATE_STORAGE_KEY, JSON.stringify(nextState));

    if (nextState?.circle?.id && nextState?.currentUserId) {
      const activeMember = (nextState.members || []).find(
        (m) => m.id === nextState.currentUserId
      );
      const activeSessionPayload = {
        circleId: nextState.circle.id,
        memberId: nextState.currentUserId,
        sessionId: nextState.session?.id || null,
        nickname: activeMember?.nickname || nextState.nickname || '',
      };
      sessionStorage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify(activeSessionPayload)
      );
    } else {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota issues in private browsing
  }
}

function loadInitialState() {
  try {
    const raw = sessionStorage.getItem(STATE_STORAGE_KEY);
    if (!raw) return initialState;
    const parsed = JSON.parse(raw);
    if (isSupabaseConfigured && parsed?.persistenceMode !== 'supabase') {
      sessionStorage.removeItem(STATE_STORAGE_KEY);
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
      return initialState;
    }
    if (!isSupabaseConfigured && parsed?.persistenceMode === 'supabase') {
      sessionStorage.removeItem(STATE_STORAGE_KEY);
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
      return initialState;
    }
    return { ...initialState, ...parsed };
  } catch {
    return initialState;
  }
}

export function generateInviteCode(circleName = '') {
  const words = circleName
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, '')
    .split(/\s+/)
    .filter(Boolean);

  let prefix = '';
  if (words.length >= 2) {
    prefix = `${words[0][0]}${words[1][0]}`;
  } else if (words.length === 1 && words[0].length >= 2) {
    prefix = words[0].slice(0, 2);
  } else {
    prefix = 'CR';
  }

  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '26';
  for (let i = 0; i < 2; i += 1) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }

  return `${prefix}${suffix}`.slice(0, 6);
}

function getNextColor(members) {
  return AVATAR_PALETTE[members.length % AVATAR_PALETTE.length];
}

export function computeWrappedResults(circle, members, votes) {
  if (!circle || !members?.length) {
    return null;
  }

  const memberMap = Object.fromEntries(members.map((m) => [m.id, m]));
  const voteCounts = {};
  members.forEach((m) => {
    voteCounts[m.id] = 0;
  });

  const questionOutcomes = [];
  let totalChaosPoints = 0;

  MOCK_QUESTIONS.forEach((question) => {
    const chosenId = votes?.[question.id];
    const winner = chosenId ? memberMap[chosenId] : null;

    if (winner) {
      voteCounts[winner.id] = (voteCounts[winner.id] || 0) + 1;
      totalChaosPoints += question.chaosWeight;
      questionOutcomes.push({
        question,
        winner,
      });
    }
  });

  const answeredCount = questionOutcomes.length;
  const uniqueWinners = new Set(questionOutcomes.map((o) => o.winner.id)).size;

  let chaoticPct = 87;
  if (answeredCount > 0) {
    const rawRatio = totalChaosPoints / (answeredCount * 10.5);
    const maxSingleMemberVotes = Math.max(0, ...Object.values(voteCounts));
    const dominanceFactor = maxSingleMemberVotes / answeredCount;
    const diversityBonus = Math.min(uniqueWinners * 2.5, 10);
    const topWeightCount = questionOutcomes.filter(
      (o) => o.question.chaosWeight >= 10
    ).length;

    const computed = Math.round(
      64 + rawRatio * 14 + dominanceFactor * 11 + diversityBonus + topWeightCount * 0.6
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

  const mvpMember = [...members].sort(
    (a, b) => (voteCounts[b.id] || 0) - (voteCounts[a.id] || 0)
  )[0];

  return {
    circleName: circle.name,
    inviteCode: circle.inviteCode,
    groupTitle,
    chaoticPct,
    normalPct,
    memberCount: members.length,
    answeredCount,
    topAwards,
    mvpMember,
    voteCounts,
    questionOutcomes,
  };
}

export function decodeWrappedSharePayload(token) {
  try {
    if (!token) return null;
    const base64 = token.replace(/-/g, '+').replace(/_/g, '/');
    const pad = base64.length % 4 ? '='.repeat(4 - (base64.length % 4)) : '';
    const binary = atob(base64 + pad);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json);
    if (!parsed?.n || !Array.isArray(parsed?.m)) return null;

    const circle = {
      id: `shared_${parsed.c || 'CIRCLE'}`,
      name: parsed.n,
      inviteCode: parsed.c || 'AK2026',
    };
    const members = parsed.m.map((item, idx) => ({
      id: item.i || `m_${idx}`,
      nickname: item.k || 'Bestie',
      emoji: item.e || '✨',
      color: item.o || AVATAR_PALETTE[idx % AVATAR_PALETTE.length],
    }));
    const votes = parsed.v || {};
    return { circle, members, votes };
  } catch {
    return null;
  }
}

function shouldApplyIncomingSession(prevSession, nextSession) {
  if (!nextSession) return false;
  if (!prevSession || prevSession.id === nextSession.id) return true;
  if (prevSession.createdAt && nextSession.createdAt) {
    return (
      new Date(nextSession.createdAt).getTime() >=
      new Date(prevSession.createdAt).getTime()
    );
  }
  return true;
}

function mergeSessionVoteRow(existingRows = [], savedRow) {
  if (!savedRow) return existingRows;
  const filtered = existingRows.filter(
    (row) =>
      row.id !== savedRow.id &&
      !(
        row.question_id === savedRow.question_id &&
        row.voter_id === savedRow.voter_id
      )
  );
  return [...filtered, savedRow];
}

function deriveMyVotesFromRows(rows, currentMemberId, questionMap) {
  if (!rows?.length || !currentMemberId || !questionMap) return {};
  const keyByUuid = Object.fromEntries(
    Object.entries(questionMap).map(([key, uuid]) => [uuid, key])
  );
  const myVotes = {};
  rows.forEach((row) => {
    if (row.voter_id === currentMemberId) {
      const qKey = keyByUuid[row.question_id];
      if (qKey) {
        myVotes[qKey] = row.target_member_id;
      }
    }
  });
  return myVotes;
}

export function CircleProvider({ children }) {
  const [state, setState] = useState(loadInitialState);
  const latestStateRef = useRef(state);
  latestStateRef.current = state;

  // Demo mode is ONLY allowed when VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY is empty
  const isSupabaseMode = isSupabaseConfigured;
  const [authReady, setAuthReady] = useState(!isSupabaseConfigured);
  const [supabaseError, setSupabaseError] = useState(() =>
    supabaseConfigError
      ? formatSupabaseError(supabaseConfigError, 'Konfigurasi Supabase tidak valid.')
      : ''
  );
  const [isRestoringSession, setIsRestoringSession] = useState(() => {
    if (!isSupabaseConfigured) return false;
    const savedState = loadInitialState();
    const savedActive = readSavedActiveSession();
    return Boolean(
      (savedState.persistenceMode === 'supabase' && savedState.circle?.id) ||
        savedActive?.circleId
    );
  });

  useEffect(() => {
    persistStateToSessionStorage(state);
  }, [state]);

  // Initialize Supabase Anonymous Auth on mount (never silently falls back to demo mode on errors)
  useEffect(() => {
    let active = true;

    async function bootstrapAuthAndSession() {
      if (!isSupabaseConfigured) {
        if (active) {
          setAuthReady(true);
          setIsRestoringSession(false);
        }
        return;
      }

      try {
        const { user, error } = await ensureAnonymousAuth();
        if (error || !user) {
          const authMessage = formatSupabaseError(
            error,
            'Supabase Anonymous Auth gagal. Pastikan Anonymous Sign-Ins aktif di Supabase.'
          );
          console.error('[CIRCLE?!] Supabase Anonymous Auth error:', authMessage);
          if (active) {
            setSupabaseError(authMessage);
            setAuthReady(true);
            setIsRestoringSession(false);
          }
          return;
        }

        if (!active) return;
        setSupabaseError('');
        setAuthReady(true);

        setState((prev) => ({
          ...prev,
          authUserId: user.id,
        }));

        const savedActive = readSavedActiveSession();
        const restoreCircleId = state.circle?.id || savedActive?.circleId;
        const restoreSessionId = state.session?.id || savedActive?.sessionId;
        const restoreMemberId = state.currentUserId || savedActive?.memberId;
        const restoreNickname = state.nickname || savedActive?.nickname || '';

        // Rehydrate active Supabase circle snapshot if user refreshed page
        if (restoreCircleId) {
          const snapshot = await fetchCircleSnapshot(
            restoreCircleId,
            restoreSessionId
          );
          if (!active) return;

          if (snapshot) {
            const selfMember =
              snapshot.members.find((m) => m.id === restoreMemberId) ||
              snapshot.members.find((m) => m.userId === user.id) ||
              (restoreNickname
                ? snapshot.members.find(
                    (m) =>
                      m.nickname.toLowerCase() === restoreNickname.toLowerCase()
                  )
                : null);

            let sessionVotes = [];
            let myVotes = {};
            if (snapshot.session?.id) {
              sessionVotes = await fetchSessionVotes(snapshot.session.id);
              myVotes = deriveMyVotesFromRows(
                sessionVotes,
                selfMember?.id,
                snapshot.questionMap
              );
            }

            if (!active) return;
            setState((prev) => ({
              ...prev,
              authUserId: user.id,
              circle: snapshot.circle,
              members: snapshot.members,
              session: snapshot.session,
              questionMap: snapshot.questionMap,
              currentUserId: selfMember?.id || restoreMemberId || prev.currentUserId,
              nickname:
                selfMember?.nickname || restoreNickname || prev.nickname,
              sessionVotes,
              votes: Object.keys(myVotes).length ? myVotes : prev.votes,
              quizStatus: mapSessionStatusToQuizStatus(snapshot.session?.status),
              persistenceMode: 'supabase',
            }));
          }
        }
      } catch (err) {
        const errMessage = formatSupabaseError(
          err,
          'Gagal menghubungkan ke Supabase.'
        );
        console.error('[CIRCLE?!] Supabase bootstrap error:', errMessage);
        if (active) {
          setSupabaseError(errMessage);
          setAuthReady(true);
        }
      } finally {
        if (active) {
          setIsRestoringSession(false);
        }
      }
    }

    bootstrapAuthAndSession();
    return () => {
      active = false;
    };
    // Intentionally bootstrap once on provider mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Subscribe to Realtime `members` & `sessions` updates in Lobby / Game Room
  useEffect(() => {
    if (!isSupabaseMode || !authReady || !state.circle?.id) {
      return undefined;
    }

    const unsubscribe = subscribeToCircleMembers(state.circle.id, {
      onMemberInsert: (newMember) => {
        if (!newMember?.id) return;
        setState((prev) => {
          if (prev.members.some((m) => m.id === newMember.id)) return prev;
          return {
            ...prev,
            members: [...prev.members, newMember],
          };
        });
      },
      onMembersSync: (latestMembers) => {
        setSupabaseError('');
        setState((prev) => ({
          ...prev,
          members: latestMembers,
        }));
      },
      onSessionChange: (nextSession, newQuestionMap) => {
        setState((prev) => {
          if (!shouldApplyIncomingSession(prev.session, nextSession)) {
            return prev;
          }
          const isNewSession = nextSession?.id && nextSession.id !== prev.session?.id;
          if (isNewSession) {
            try {
              sessionStorage.removeItem(GAME_PROGRESS_STORAGE_KEY);
            } catch {
              // Ignore storage errors
            }
          }
          const hasNewQuestions =
            newQuestionMap && Object.keys(newQuestionMap).length > 0;
          return {
            ...prev,
            session: nextSession,
            questionMap: hasNewQuestions
              ? newQuestionMap
              : isNewSession
                ? {}
                : prev.questionMap,
            quizStatus: mapSessionStatusToQuizStatus(nextSession?.status),
            votes: isNewSession ? {} : prev.votes,
            sessionVotes: isNewSession ? [] : prev.sessionVotes,
            rpcWrappedResults: isNewSession ? null : prev.rpcWrappedResults,
          };
        });
      },
      onSyncError: (err) => {
        setSupabaseError(
          formatSupabaseError(err, 'Gagal sinkronisasi data circle via Supabase.')
        );
      },
    });

    return () => {
      unsubscribe();
    };
  }, [isSupabaseMode, authReady, state.circle?.id]);

  const hasQuestionMap = Object.keys(state.questionMap || {}).length > 0;

  // Ensure question UUID mapping exists if session started via Realtime before seeding finished
  useEffect(() => {
    if (
      !isSupabaseMode ||
      !authReady ||
      state.persistenceMode !== 'supabase' ||
      !state.session?.id ||
      hasQuestionMap
    ) {
      return undefined;
    }

    let active = true;
    seedSessionQuestions(state.session.id)
      .then((qRows) => {
        if (!active || !qRows?.length) return;
        const builtMap = buildQuestionKeyMap(qRows);
        if (Object.keys(builtMap).length > 0) {
          setState((prev) => ({
            ...prev,
            questionMap: builtMap,
          }));
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [
    isSupabaseMode,
    authReady,
    state.persistenceMode,
    state.session?.id,
    hasQuestionMap,
  ]);

  // Subscribe to Realtime `votes` updates during active Game Room session
  useEffect(() => {
    if (
      !isSupabaseMode ||
      !authReady ||
      state.persistenceMode !== 'supabase' ||
      !state.session?.id
    ) {
      return undefined;
    }

    let active = true;
    const sessionId = state.session.id;

    fetchSessionVotes(sessionId)
      .then((rows) => {
        if (!active) return;
        setState((prev) => {
          if (prev.session?.id !== sessionId) return prev;
          const myVotes = deriveMyVotesFromRows(
            rows,
            prev.currentUserId,
            prev.questionMap
          );
          return {
            ...prev,
            sessionVotes: rows,
            votes: Object.keys(myVotes).length ? myVotes : prev.votes,
          };
        });
      })
      .catch(() => {});

    const unsubscribe = subscribeToSessionVotes(sessionId, (rows) => {
      setState((prev) => {
        if (prev.session?.id !== sessionId) return prev;
        const myVotes = deriveMyVotesFromRows(
          rows,
          prev.currentUserId,
          prev.questionMap
        );
        return {
          ...prev,
          sessionVotes: rows,
          votes: Object.keys(myVotes).length ? myVotes : prev.votes,
        };
      });
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [isSupabaseMode, authReady, state.persistenceMode, state.session?.id]);

  const ensureAuthUserId = useCallback(async () => {
    if (!isSupabaseMode) return null;
    const { user, error } = await ensureAnonymousAuth();
    if (error || !user) {
      const authMessage = formatSupabaseError(
        error,
        'Gagal signInAnonymously ke Supabase. Pastikan Anonymous Auth aktif.'
      );
      setSupabaseError(authMessage);
      throw new Error(authMessage);
    }
    setSupabaseError('');
    setState((prev) =>
      prev.authUserId === user.id ? prev : { ...prev, authUserId: user.id }
    );
    return user.id;
  }, [isSupabaseMode]);

  const refreshMembers = useCallback(async () => {
    if (!isSupabaseMode || !state.circle?.id) return [];
    try {
      const latestMembers = await fetchCircleMembers(state.circle.id);
      setSupabaseError('');
      setState((prev) => ({
        ...prev,
        members: latestMembers,
      }));
      return latestMembers;
    } catch (err) {
      const errMessage = formatSupabaseError(
        err,
        'Gagal mengambil daftar anggota dari Supabase.'
      );
      setSupabaseError(errMessage);
      console.error('[CIRCLE?!] fetchCircleMembers error:', errMessage);
      return [];
    }
  }, [isSupabaseMode, state.circle?.id]);

  const refreshCircleSession = useCallback(async () => {
    if (!isSupabaseMode || !state.circle?.id) return null;
    try {
      const snapshot = await fetchCircleSnapshot(state.circle.id);
      if (!snapshot) return null;
      setSupabaseError('');
      setState((prev) => {
        const nextSession = snapshot.session;
        const applySession = shouldApplyIncomingSession(prev.session, nextSession);
        const resolvedSession = applySession ? nextSession : prev.session;
        const isNewSession =
          applySession &&
          nextSession?.id &&
          nextSession.id !== prev.session?.id;
        if (isNewSession) {
          try {
            sessionStorage.removeItem(GAME_PROGRESS_STORAGE_KEY);
          } catch {
            // Ignore storage errors
          }
        }
        const hasNewQuestions =
          snapshot.questionMap && Object.keys(snapshot.questionMap).length > 0;
        return {
          ...prev,
          members: snapshot.members?.length ? snapshot.members : prev.members,
          session: resolvedSession,
          questionMap: hasNewQuestions
            ? snapshot.questionMap
            : isNewSession
              ? {}
              : prev.questionMap,
          quizStatus: mapSessionStatusToQuizStatus(resolvedSession?.status),
          votes: isNewSession ? {} : prev.votes,
          sessionVotes: isNewSession ? [] : prev.sessionVotes,
          rpcWrappedResults: isNewSession ? null : prev.rpcWrappedResults,
        };
      });
      return snapshot.session;
    } catch (err) {
      console.warn('[CIRCLE?!] refreshCircleSession error:', err?.message);
      return null;
    }
  }, [isSupabaseMode, state.circle?.id]);

  const createCircle = async ({ circleName, nickname, inviteCode }) => {
    const cleanName = circleName.trim() || 'Anak Nongkrong';
    const cleanNick = nickname.trim() || 'Bestie';
    const initialCode = (inviteCode || generateInviteCode(cleanName))
      .toUpperCase()
      .slice(0, 6);

    if (isSupabaseMode) {
      try {
        setSupabaseError('');
        const uid = await ensureAuthUserId();
        let attemptCode = initialCode;
        let created = null;

        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            created = await createCircleWithSession({
              circleName: cleanName,
              nickname: cleanNick,
              inviteCode: attemptCode,
              userId: uid,
            });
            break;
          } catch (err) {
            if (err?.code === '23505' && attempt < 2) {
              attemptCode = generateInviteCode(cleanName);
              continue;
            }
            throw err;
          }
        }

        const nextState = {
          circle: created.circle,
          currentUserId: created.currentMember.id,
          nickname: created.currentMember.nickname || cleanNick,
          authUserId: uid,
          members: created.members,
          session: created.session,
          questionMap: created.questionMap,
          votes: {},
          sessionVotes: [],
          rpcWrappedResults: null,
          quizStatus: 'idle',
          persistenceMode: 'supabase',
        };
        persistStateToSessionStorage(nextState);
        flushSync(() => {
          setState(nextState);
        });

        return created.circle;
      } catch (err) {
        console.error('[CIRCLE?!] Supabase createCircle error:', err);
        throw err;
      }
    }

    // Local Demo Mode (only active when Supabase env vars are empty)
    const userId = makeId('usr');
    const hostMember = {
      id: userId,
      nickname: cleanNick,
      emoji: '⚡',
      color: AVATAR_PALETTE[0],
      isHost: true,
      isDemo: false,
    };

    const newCircle = {
      id: makeId('cir'),
      name: cleanName,
      inviteCode: initialCode,
      createdAt: new Date().toISOString(),
      createdBy: userId,
    };

    const nextLocalState = {
      ...initialState,
      circle: newCircle,
      currentUserId: userId,
      nickname: cleanNick,
      members: [hostMember],
      persistenceMode: 'local',
    };
    persistStateToSessionStorage(nextLocalState);
    flushSync(() => {
      setState(nextLocalState);
    });

    return newCircle;
  };

  const joinCircle = async ({ inviteCode, nickname }) => {
    const code = (inviteCode || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6);
    const cleanNick = (nickname || '').trim() || 'New Bestie';

    if (isSupabaseMode) {
      try {
        setSupabaseError('');
        const uid = await ensureAuthUserId();
        const joined = await joinCircleWithCode({
          inviteCode: code,
          nickname: cleanNick,
          userId: uid,
          emoji: '⚡',
          color: AVATAR_PALETTE[Math.floor(Math.random() * AVATAR_PALETTE.length)],
        });

        const sessionVotes = joined.session?.id
          ? await fetchSessionVotes(joined.session.id)
          : [];
        const myVotes = deriveMyVotesFromRows(
          sessionVotes,
          joined.currentMember.id,
          joined.questionMap
        );

        const nextState = {
          circle: joined.circle,
          currentUserId: joined.currentMember.id,
          nickname: joined.currentMember.nickname || cleanNick,
          authUserId: joined.currentMember.userId || uid,
          members: joined.members,
          session: joined.session,
          questionMap: joined.questionMap,
          votes: myVotes,
          sessionVotes,
          rpcWrappedResults: null,
          quizStatus: mapSessionStatusToQuizStatus(joined.session?.status),
          persistenceMode: 'supabase',
        };
        persistStateToSessionStorage(nextState);
        flushSync(() => {
          setState(nextState);
        });

        return joined.circle;
      } catch (err) {
        console.error('[CIRCLE?!] Supabase joinCircle error:', err);
        throw err;
      }
    }

    // Local Demo Mode (only active when Supabase env vars are empty; zero auto demo friends)
    const userId = makeId('usr');

    if (
      state.persistenceMode === 'local' &&
      state.circle &&
      state.circle.inviteCode === code
    ) {
      const existing = state.members.find(
        (m) => m.nickname.toLowerCase() === cleanNick.toLowerCase()
      );
      if (existing) {
        const nextExistingState = {
          ...state,
          currentUserId: existing.id,
          nickname: existing.nickname,
        };
        persistStateToSessionStorage(nextExistingState);
        flushSync(() => {
          setState(nextExistingState);
        });
        return state.circle;
      }

      const newMember = {
        id: userId,
        nickname: cleanNick,
        emoji: '🔥',
        color: getNextColor(state.members),
        isHost: false,
        isDemo: false,
      };
      const nextAddedState = {
        ...state,
        currentUserId: userId,
        nickname: cleanNick,
        members: [...state.members, newMember],
      };
      persistStateToSessionStorage(nextAddedState);
      flushSync(() => {
        setState(nextAddedState);
      });
      return state.circle;
    }

    const joinedUser = {
      id: userId,
      nickname: cleanNick,
      emoji: '⚡',
      color: AVATAR_PALETTE[0],
      isHost: false,
      isDemo: false,
    };

    const circle = {
      id: makeId('cir'),
      name: `Squad ${code}`,
      inviteCode: code,
      createdAt: new Date().toISOString(),
      createdBy: userId,
    };

    const nextLocalState = {
      ...initialState,
      circle,
      currentUserId: userId,
      nickname: cleanNick,
      members: [joinedUser],
      persistenceMode: 'local',
    };
    persistStateToSessionStorage(nextLocalState);
    flushSync(() => {
      setState(nextLocalState);
    });

    return circle;
  };

  const addDemoFriend = async () => {
    if (!state.circle) return;

    const existingNames = new Set(
      state.members.map((m) => m.nickname.toLowerCase())
    );
    const nextPreset = DEMO_FRIENDS.find(
      (f) => !existingNames.has(f.nickname.toLowerCase())
    );
    const fallbackIndex = state.members.length + 1;
    const nickname = nextPreset ? nextPreset.nickname : `Bestie ${fallbackIndex}`;
    const emoji = nextPreset ? nextPreset.emoji : '✌️';
    const color = getNextColor(state.members);

    if (isSupabaseMode && state.persistenceMode === 'supabase') {
      const inserted = await addDemoMemberToCircle({
        circleId: state.circle.id,
        nickname,
        emoji,
        color,
      });
      if (inserted) {
        setState((prev) => {
          if (prev.members.some((m) => m.id === inserted.id)) return prev;
          return {
            ...prev,
            members: [...prev.members, inserted],
          };
        });
      }
      return;
    }

    const newFriend = {
      id: makeId('demo'),
      nickname,
      emoji,
      color,
      isHost: false,
      isDemo: true,
    };
    setState((prev) => ({
      ...prev,
      members: [...prev.members, newFriend],
    }));
  };

  const removeMember = async (memberId) => {
    if (memberId === state.currentUserId) return;

    if (isSupabaseMode && state.persistenceMode === 'supabase') {
      await removeCircleMember(memberId);
    }

    setState((prev) => {
      const nextMembers = prev.members.filter((m) => m.id !== memberId);
      const nextVotes = Object.fromEntries(
        Object.entries(prev.votes).filter(([, votedId]) => votedId !== memberId)
      );
      return {
        ...prev,
        members: nextMembers,
        votes: nextVotes,
      };
    });
  };

  const startQuiz = async (clearPreviousVotes = false) => {
    try {
      sessionStorage.removeItem(GAME_PROGRESS_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }

    if (isSupabaseMode && state.persistenceMode === 'supabase' && state.circle?.id) {
      const uid = await ensureAuthUserId();
      if (state.session?.id && state.session.status === 'lobby') {
        let updatedSession;
        try {
          updatedSession = await updateSessionStatus(state.session.id, 'active');
        } catch (err) {
          if (isSessionStatusCheckError(err)) {
            updatedSession = await updateSessionStatus(
              state.session.id,
              'in_progress'
            );
          } else {
            throw err;
          }
        }
        setState((prev) => ({
          ...prev,
          session: updatedSession,
          votes: clearPreviousVotes ? {} : prev.votes,
          sessionVotes: clearPreviousVotes ? [] : prev.sessionVotes,
          rpcWrappedResults: clearPreviousVotes ? null : prev.rpcWrappedResults,
          quizStatus: 'in_progress',
        }));
        return;
      }

      // Replay or fresh round -> create new session so past results remain preserved
      let created;
      try {
        created = await createNewSessionForCircle({
          circleId: state.circle.id,
          userId: uid,
          status: 'active',
        });
      } catch (err) {
        if (isSessionStatusCheckError(err)) {
          created = await createNewSessionForCircle({
            circleId: state.circle.id,
            userId: uid,
            status: 'in_progress',
          });
        } else {
          throw err;
        }
      }
      setState((prev) => ({
        ...prev,
        session: created.session,
        questionMap: created.questionMap,
        votes: {},
        sessionVotes: [],
        rpcWrappedResults: null,
        quizStatus: 'in_progress',
      }));
      return;
    }

    setState((prev) => ({
      ...prev,
      votes: clearPreviousVotes ? {} : prev.votes,
      quizStatus: 'in_progress',
    }));
  };

  const castVote = useCallback(
    async (questionKey, targetMemberId) => {
      // Optimistically update local UI state immediately
      setState((prev) => ({
        ...prev,
        votes: {
          ...prev.votes,
          [questionKey]: targetMemberId,
        },
      }));

      const currentState = latestStateRef.current;
      if (isSupabaseMode && currentState.persistenceMode === 'supabase') {
        const sessionId = currentState.session?.id;
        const voterId = currentState.currentUserId;
        if (!sessionId || !voterId) return false;

        let questionUuid = currentState.questionMap?.[questionKey];
        if (!questionUuid) {
          try {
            const qRows = await seedSessionQuestions(sessionId);
            const rebuiltMap = buildQuestionKeyMap(qRows);
            questionUuid = rebuiltMap[questionKey];
            if (Object.keys(rebuiltMap).length > 0) {
              setState((prev) => ({
                ...prev,
                questionMap: rebuiltMap,
              }));
            }
          } catch {
            return false;
          }
        }
        if (!questionUuid) return false;

        try {
          const savedRow = await submitVote({
            sessionId,
            questionId: questionUuid,
            voterId,
            targetMemberId,
          });
          if (savedRow) {
            setState((prev) => {
              if (prev.session?.id !== sessionId) return prev;
              return {
                ...prev,
                sessionVotes: mergeSessionVoteRow(prev.sessionVotes, savedRow),
              };
            });
          }
          return true;
        } catch (err) {
          console.error('[CIRCLE?!] Vote submission failed:', err);
          setSupabaseError(
            formatSupabaseError(err, 'Gagal menyimpan vote ke Supabase.')
          );
          return false;
        }
      }

      return true;
    },
    [isSupabaseMode]
  );

  const activeSessionId = state.session?.id;

  const refreshGameSync = useCallback(async () => {
    const currentState = latestStateRef.current;
    if (
      !isSupabaseMode ||
      currentState.persistenceMode !== 'supabase' ||
      !currentState.session?.id
    ) {
      return null;
    }

    const sessionId = currentState.session.id;
    const circleId = currentState.circle?.id;

    try {
      const [rows, latestSession] = await Promise.all([
        fetchSessionVotes(sessionId),
        circleId ? fetchLatestSession(circleId) : Promise.resolve(null),
      ]);

      setState((prev) => {
        if (prev.session?.id !== sessionId) return prev;
        const myVotes = deriveMyVotesFromRows(
          rows,
          prev.currentUserId,
          prev.questionMap
        );
        const nextSession =
          latestSession && latestSession.id === sessionId
            ? latestSession
            : prev.session;
        return {
          ...prev,
          session: nextSession,
          quizStatus: mapSessionStatusToQuizStatus(nextSession?.status),
          sessionVotes: rows,
          votes: Object.keys(myVotes).length ? myVotes : prev.votes,
        };
      });

      return { rows, session: latestSession };
    } catch (err) {
      console.warn('[CIRCLE?!] refreshGameSync error:', err?.message);
      return null;
    }
  }, [isSupabaseMode]);

  const ensureAllVotesSubmitted = useCallback(async () => {
    const currentState = latestStateRef.current;
    if (
      !isSupabaseMode ||
      currentState.persistenceMode !== 'supabase' ||
      !currentState.session?.id ||
      !currentState.currentUserId
    ) {
      return 0;
    }

    const sessionId = currentState.session.id;
    const voterId = currentState.currentUserId;
    let qMap = currentState.questionMap || {};

    if (Object.keys(qMap).length < MOCK_QUESTIONS.length) {
      try {
        const qRows = await seedSessionQuestions(sessionId);
        const rebuiltMap = buildQuestionKeyMap(qRows);
        if (Object.keys(rebuiltMap).length > 0) {
          qMap = rebuiltMap;
          setState((prev) => ({
            ...prev,
            questionMap: rebuiltMap,
          }));
        }
      } catch {
        // Proceed with existing map
      }
    }

    const latestRows = await fetchSessionVotes(sessionId).catch(
      () => currentState.sessionVotes || []
    );
    const existingQuestionIds = new Set(
      latestRows
        .filter((r) => r.voter_id === voterId)
        .map((r) => r.question_id)
    );

    const localVotes = latestStateRef.current.votes || {};
    const missingEntries = Object.entries(localVotes).filter(([qKey, targetId]) => {
      const qUuid = qMap[qKey];
      return Boolean(qUuid && targetId && !existingQuestionIds.has(qUuid));
    });

    if (missingEntries.length > 0) {
      await Promise.allSettled(
        missingEntries.map(([qKey, targetMemberId]) =>
          submitVote({
            sessionId,
            questionId: qMap[qKey],
            voterId,
            targetMemberId,
          })
        )
      );
    }

    const synced = await refreshGameSync();
    const finalRows = synced?.rows || latestRows;
    return new Set(
      finalRows.filter((r) => r.voter_id === voterId).map((r) => r.question_id)
    ).size;
  }, [isSupabaseMode, refreshGameSync]);

  const refreshWrappedStats = useCallback(async () => {
    if (
      !isSupabaseMode ||
      state.persistenceMode !== 'supabase' ||
      !activeSessionId
    ) {
      return null;
    }
    try {
      const rpcStats = await fetchWrappedStatsRpc(activeSessionId);
      if (rpcStats) {
        setState((prev) => ({
          ...prev,
          rpcWrappedResults: rpcStats,
        }));
      }
      return rpcStats;
    } catch (err) {
      console.warn('[CIRCLE?!] get_wrapped_stats RPC failed:', err?.message);
      return null;
    }
  }, [isSupabaseMode, state.persistenceMode, activeSessionId]);

  const completeQuiz = useCallback(async () => {
    const currentState = latestStateRef.current;
    if (
      isSupabaseMode &&
      currentState.persistenceMode === 'supabase' &&
      currentState.session?.id
    ) {
      const sessionId = currentState.session.id;
      const circleId = currentState.circle?.id;
      try {
        const updatedSession =
          currentState.session.status === 'completed'
            ? currentState.session
            : await updateSessionStatus(sessionId, 'completed');
        const rpcStats = await fetchWrappedStatsRpc(sessionId);
        if (rpcStats && circleId) {
          await saveWrappedResultSnapshot({
            sessionId,
            circleId,
            stats: rpcStats,
          }).catch(() => {});
        }
        setState((prev) => ({
          ...prev,
          session: updatedSession || prev.session,
          rpcWrappedResults: rpcStats || prev.rpcWrappedResults,
          quizStatus: 'completed',
        }));
        return;
      } catch (err) {
        console.warn('[CIRCLE?!] Failed to finalize Supabase session:', err?.message);
      }
    }

    setState((prev) => ({
      ...prev,
      quizStatus: 'completed',
    }));
  }, [isSupabaseMode]);

  const resetQuiz = async () => {
    try {
      sessionStorage.removeItem(GAME_PROGRESS_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }

    if (isSupabaseMode && state.persistenceMode === 'supabase' && state.circle?.id) {
      const uid = await ensureAuthUserId();
      const created = await createNewSessionForCircle({
        circleId: state.circle.id,
        userId: uid,
        status: 'lobby',
      });
      setState((prev) => ({
        ...prev,
        session: created.session,
        questionMap: created.questionMap,
        votes: {},
        sessionVotes: [],
        rpcWrappedResults: null,
        quizStatus: 'idle',
      }));
      return;
    }

    setState((prev) => ({
      ...prev,
      votes: {},
      quizStatus: 'idle',
    }));
  };

  const leaveCircle = () => {
    setState((prev) => ({
      ...initialState,
      authUserId: prev.authUserId,
    }));
    try {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
      sessionStorage.removeItem(STATE_STORAGE_KEY);
      sessionStorage.removeItem(GAME_PROGRESS_STORAGE_KEY);
      localStorage.removeItem(STATE_STORAGE_KEY);
    } catch {
      // Ignore storage clear errors
    }
  };

  const wrappedResults = useMemo(() => {
    if (state.persistenceMode === 'supabase' && state.rpcWrappedResults) {
      return state.rpcWrappedResults;
    }
    return computeWrappedResults(state.circle, state.members, state.votes);
  }, [
    state.persistenceMode,
    state.rpcWrappedResults,
    state.circle,
    state.members,
    state.votes,
  ]);

  const currentMember = useMemo(
    () => state.members.find((m) => m.id === state.currentUserId) || null,
    [state.members, state.currentUserId]
  );

  const shareUrl = useMemo(() => {
    const code = state.circle?.invite_code || state.circle?.inviteCode;
    if (!code) return '';
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origin}/wrapped?code=${code}`;
  }, [state.circle]);

  const value = {
    ...state,
    circleId: state.circle?.id || null,
    memberId: state.currentUserId || null,
    currentMember,
    sessionId: state.session?.id || null,
    isSupabaseMode,
    isDemoMode,
    authReady,
    supabaseError,
    isRestoringSession,
    isLoading: isRestoringSession || (isSupabaseMode && !authReady),
    wrappedResults,
    shareUrl,
    createCircle,
    joinCircle,
    refreshMembers,
    refreshCircleSession,
    refreshGameSync,
    ensureAllVotesSubmitted,
    addDemoFriend,
    removeMember,
    startQuiz,
    castVote,
    completeQuiz,
    refreshWrappedStats,
    resetQuiz,
    leaveCircle,
  };

  return <CircleContext.Provider value={value}>{children}</CircleContext.Provider>;
}

export function useCircle() {
  const ctx = useContext(CircleContext);
  if (!ctx) {
    throw new Error('useCircle must be used within a CircleProvider');
  }
  return ctx;
}
