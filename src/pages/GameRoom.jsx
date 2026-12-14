import {
  ArrowLeft,
  Check,
  Clock,
  Eye,
  Loader2,
  Sparkles,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import MemberAvatar from '../components/MemberAvatar';
import QuestionCard from '../components/QuestionCard';
import StickerBadge from '../components/StickerBadge';
import { useCircle } from '../context/CircleContext';
import { MOCK_QUESTIONS } from '../data/mockQuestions';

const GAME_PROGRESS_STORAGE_KEY = 'circle_gameroom_progress_v1';

function readStoredQuestionIndex(sessionKey, votes = {}) {
  try {
    const raw = sessionStorage.getItem(GAME_PROGRESS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        parsed?.sessionKey === sessionKey &&
        Number.isInteger(parsed?.index) &&
        parsed.index >= 0 &&
        parsed.index < MOCK_QUESTIONS.length
      ) {
        return parsed.index;
      }
    }
  } catch {
    // Ignore storage read errors
  }

  const firstUnanswered = MOCK_QUESTIONS.findIndex((q) => !votes?.[q.id]);
  return firstUnanswered === -1 ? 0 : firstUnanswered;
}

export default function GameRoom() {
  const navigate = useNavigate();
  const {
    circle,
    session,
    members,
    currentUserId,
    currentMember,
    votes,
    sessionVotes,
    isSupabaseMode,
    persistenceMode,
    authReady,
    supabaseError,
    isRestoringSession,
    castVote,
    completeQuiz,
    refreshGameSync,
    ensureAllVotesSubmitted,
  } = useCircle();

  const totalQuestions = MOCK_QUESTIONS.length;
  const isLive = isSupabaseMode && persistenceMode === 'supabase';
  const sessionKey = session?.id || circle?.id || '';

  const [currentIndex, setCurrentIndex] = useState(() =>
    sessionKey ? readStoredQuestionIndex(sessionKey, votes) : 0
  );
  const [selectedMemberId, setSelectedMemberId] = useState(null);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [isCalculating, setIsCalculating] = useState(false);
  const [isWaitingForSquad, setIsWaitingForSquad] = useState(false);
  const [isSyncingVotes, setIsSyncingVotes] = useState(false);
  const timerRef = useRef(null);
  const prevSessionKeyRef = useRef(sessionKey);
  const pendingVotePromisesRef = useRef([]);
  const hasCompletedRedirectRef = useRef(false);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!sessionKey) {
      prevSessionKeyRef.current = '';
      return;
    }
    if (prevSessionKeyRef.current !== sessionKey) {
      prevSessionKeyRef.current = sessionKey;
      setCurrentIndex(readStoredQuestionIndex(sessionKey, votes));
      setSelectedMemberId(null);
      setIsTransitioning(false);
      setIsCalculating(false);
      setIsWaitingForSquad(false);
      setIsSyncingVotes(false);
      pendingVotePromisesRef.current = [];
      hasCompletedRedirectRef.current = false;
    }
  }, [sessionKey, votes]);

  useEffect(() => {
    if (!sessionKey) return;
    try {
      sessionStorage.setItem(
        GAME_PROGRESS_STORAGE_KEY,
        JSON.stringify({ sessionKey, index: currentIndex })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [sessionKey, currentIndex]);

  // Hitung progres jawaban tiap anggota secara real-time dari `sessionVotes`
  const memberProgressList = useMemo(() => {
    const questionsByVoter = new Map();
    (sessionVotes || []).forEach((row) => {
      if (!row?.voter_id || !row?.question_id) return;
      if (!questionsByVoter.has(row.voter_id)) {
        questionsByVoter.set(row.voter_id, new Set());
      }
      questionsByVoter.get(row.voter_id).add(row.question_id);
    });

    return (members || []).map((member) => {
      const dbCount = Math.min(
        questionsByVoter.get(member.id)?.size || 0,
        totalQuestions
      );
      const isSelf = member.id === currentUserId;
      const localCount = isSelf
        ? Math.min(Object.keys(votes || {}).length, totalQuestions)
        : 0;
      const answeredCount =
        isSelf && isWaitingForSquad ? Math.max(dbCount, localCount) : dbCount;

      return {
        ...member,
        dbCount,
        answeredCount,
        isDone: !member.isDemo && dbCount >= totalQuestions,
      };
    });
  }, [
    members,
    sessionVotes,
    currentUserId,
    votes,
    isWaitingForSquad,
    totalQuestions,
  ]);

  const votingMembersProgress = useMemo(() => {
    const nonDemo = memberProgressList.filter((m) => !m.isDemo);
    return nonDemo.length > 0 ? nonDemo : memberProgressList;
  }, [memberProgressList]);

  const finishedMembersCount = votingMembersProgress.filter(
    (m) => m.isDone
  ).length;
  const totalVotingMembers = votingMembersProgress.length;
  const totalVotesInSession = (sessionVotes || []).length;
  const expectedTotalVotes = totalVotingMembers * totalQuestions;
  const allVotesCollected =
    totalVotingMembers > 0 &&
    (finishedMembersCount >= totalVotingMembers ||
      totalVotesInSession >= expectedTotalVotes);
  const isSessionCompleted = session?.status === 'completed';

  const selfMemberProgress = memberProgressList.find(
    (m) => m.id === currentUserId
  );
  const hasSelfFinishedAll =
    (selfMemberProgress?.dbCount || 0) >= totalQuestions ||
    Object.keys(votes || {}).length >= totalQuestions;

  // Jika user reload halaman saat sudah menyelesaikan ke-10 pertanyaan, langsung tampilkan Waiting Room
  useEffect(() => {
    if (
      isLive &&
      !isRestoringSession &&
      session?.id &&
      !isSessionCompleted &&
      hasSelfFinishedAll &&
      !allVotesCollected &&
      !isWaitingForSquad &&
      !isCalculating &&
      !isTransitioning
    ) {
      setIsWaitingForSquad(true);
    }
  }, [
    isLive,
    isRestoringSession,
    session?.id,
    isSessionCompleted,
    hasSelfFinishedAll,
    allVotesCollected,
    isWaitingForSquad,
    isCalculating,
    isTransitioning,
  ]);

  const selfDbCount = selfMemberProgress?.dbCount || 0;
  const selfNeedsSyncRef = useRef(false);
  selfNeedsSyncRef.current =
    isWaitingForSquad && !isSyncingVotes && selfDbCount < totalQuestions;

  // Polling fallback setiap 2.5 detik untuk `votes` dan `sessions` mendampingi Supabase Realtime
  useEffect(() => {
    if (
      !isLive ||
      !authReady ||
      !session?.id ||
      hasCompletedRedirectRef.current
    ) {
      return undefined;
    }

    const syncTick = () => {
      if (selfNeedsSyncRef.current) {
        ensureAllVotesSubmitted();
      } else {
        refreshGameSync();
      }
    };

    syncTick();
    const pollTimer = setInterval(syncTick, 2500);

    return () => {
      clearInterval(pollTimer);
    };
  }, [isLive, authReady, session?.id, refreshGameSync, ensureAllVotesSubmitted]);

  // Arahkan semua pemain ke /wrapped secara serentak saat seluruh vote terkumpul atau session completed
  useEffect(() => {
    if (
      !isLive ||
      !session?.id ||
      isSyncingVotes ||
      hasCompletedRedirectRef.current
    ) {
      return;
    }

    const shouldFinalize =
      isSessionCompleted ||
      ((isWaitingForSquad || hasSelfFinishedAll) && allVotesCollected);

    if (!shouldFinalize) return;

    hasCompletedRedirectRef.current = true;
    setIsCalculating(true);

    (async () => {
      try {
        sessionStorage.removeItem(GAME_PROGRESS_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      await completeQuiz();
      timerRef.current = setTimeout(() => {
        navigate('/wrapped');
      }, 450);
    })();
  }, [
    isLive,
    session?.id,
    isSyncingVotes,
    isSessionCompleted,
    isWaitingForSquad,
    hasSelfFinishedAll,
    allVotesCollected,
    completeQuiz,
    navigate,
  ]);

  if (isRestoringSession && !circle) {
    return (
      <main className="w-full max-w-md mx-auto px-4 pt-12 pb-12">
        <div className="brutal-card p-6 text-center space-y-3">
          <Loader2 className="w-7 h-7 mx-auto text-accent-lime animate-spin" />
          <h1 className="font-display font-extrabold text-xl text-off-white">
            Restoring your game...
          </h1>
          <p className="text-xs text-off-white/70">
            Reconnecting to your circle session and saved votes.
          </p>
        </div>
      </main>
    );
  }

  if (!circle) {
    return (
      <main className="w-full max-w-md mx-auto px-4 pt-8 pb-12">
        <div className="brutal-card p-6 text-center space-y-4">
          <StickerBadge color="coral" rotate={-2} size="sm">
            NO CIRCLE FOUND
          </StickerBadge>
          <h1 className="font-display font-extrabold text-2xl text-off-white">
            Start a circle first!
          </h1>
          <button
            type="button"
            onClick={() => navigate('/start')}
            className="brutal-btn w-full py-3 bg-accent-lime text-black font-display font-extrabold rounded-2xl"
          >
            Go to Start
          </button>
        </div>
      </main>
    );
  }

  if (!isRestoringSession && members.length < 2) {
    return (
      <main className="w-full max-w-md mx-auto px-4 pt-8 pb-12">
        <div className="brutal-card p-6 text-center space-y-4">
          <StickerBadge color="yellow" rotate={-2} size="sm">
            WAITING FOR SQUAD
          </StickerBadge>
          <h1 className="font-display font-extrabold text-2xl text-off-white">
            Need at least 2 members!
          </h1>
          <p className="text-sm text-off-white/75">
            Head back to the lobby and invite at least one friend to start voting.
          </p>
          <button
            type="button"
            onClick={() => navigate('/lobby')}
            className="brutal-btn w-full py-3 bg-accent-lime text-black font-display font-extrabold rounded-2xl"
          >
            Back to Lobby
          </button>
        </div>
      </main>
    );
  }

  const currentQuestion = MOCK_QUESTIONS[currentIndex];
  const progressPct = Math.round(((currentIndex + 1) / totalQuestions) * 100);
  const existingVote = currentQuestion ? votes[currentQuestion.id] : null;
  const activeChoice = selectedMemberId || existingVote;

  const isHost = Boolean(
    currentMember?.isHost ||
      currentMember?.is_host ||
      (circle?.createdBy && currentMember?.userId === circle.createdBy) ||
      (members[0]?.id && currentUserId === members[0].id)
  );

  const handleVote = (memberId) => {
    if (isTransitioning || !currentQuestion) return;

    setSelectedMemberId(memberId);
    setIsTransitioning(true);
    const votePromise = castVote(currentQuestion.id, memberId);
    pendingVotePromisesRef.current.push(votePromise);

    timerRef.current = setTimeout(async () => {
      if (currentIndex + 1 < totalQuestions) {
        setCurrentIndex((prev) => prev + 1);
        setSelectedMemberId(null);
        setIsTransitioning(false);
      } else {
        try {
          sessionStorage.removeItem(GAME_PROGRESS_STORAGE_KEY);
        } catch {
          // Ignore storage errors
        }

        if (!isLive) {
          setIsCalculating(true);
          await completeQuiz();
          timerRef.current = setTimeout(() => {
            navigate('/wrapped');
          }, 450);
          return;
        }

        // Masuk Waiting Room & pastikan seluruh 10 vote tersimpan ke Supabase
        setIsTransitioning(false);
        setIsSyncingVotes(true);
        setIsWaitingForSquad(true);
        await Promise.allSettled(pendingVotePromisesRef.current);
        pendingVotePromisesRef.current = [];
        await ensureAllVotesSubmitted();
        setIsSyncingVotes(false);
      }
    }, 360);
  };

  const handlePrev = () => {
    if (currentIndex === 0 || isTransitioning) return;
    setSelectedMemberId(null);
    setCurrentIndex((prev) => prev - 1);
  };

  const handleForceReveal = async () => {
    if (hasCompletedRedirectRef.current) return;
    hasCompletedRedirectRef.current = true;
    setIsCalculating(true);
    try {
      sessionStorage.removeItem(GAME_PROGRESS_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    await completeQuiz();
    timerRef.current = setTimeout(() => {
      navigate('/wrapped');
    }, 350);
  };

  if (isCalculating) {
    return (
      <main className="w-full max-w-md mx-auto px-4 pt-16 pb-12">
        <div className="brutal-card p-8 text-center space-y-4 animate-pop-in">
          <div className="w-14 h-14 mx-auto bg-accent-lime border-2 border-black rounded-2xl shadow-brutal flex items-center justify-center animate-bounce">
            <Sparkles className="w-7 h-7 text-black stroke-[2.5]" />
          </div>
          <h1 className="font-display font-extrabold text-2xl text-off-white">
            Calculating Chaos Statistics...
          </h1>
          <p className="text-sm text-off-white/75">
            Generating your official 2026 Circle Wrapped receipt.
          </p>
        </div>
      </main>
    );
  }

  if (isLive && isWaitingForSquad) {
    const waitingPct =
      totalVotingMembers > 0
        ? Math.round((finishedMembersCount / totalVotingMembers) * 100)
        : 0;

    return (
      <main className="w-full max-w-md mx-auto px-4 pt-6 pb-14 space-y-5">
        {supabaseError && (
          <div className="bg-accent-coral/15 border-2 border-accent-coral rounded-2xl p-3 text-xs font-semibold text-off-white leading-relaxed">
            <span className="font-display font-extrabold uppercase tracking-wider text-accent-coral mr-1.5">
              Supabase Error:
            </span>
            {supabaseError}
          </div>
        )}

        <section className="brutal-card p-6 text-center space-y-4 animate-pop-in">
          <div className="flex justify-center">
            <StickerBadge color="yellow" rotate={-2} size="sm" icon={Clock}>
              WAITING ROOM
            </StickerBadge>
          </div>

          <div className="w-14 h-14 mx-auto bg-accent-purple border-2 border-black rounded-2xl shadow-brutal flex items-center justify-center">
            <Loader2 className="w-7 h-7 text-black stroke-[2.5] animate-spin" />
          </div>

          <div className="space-y-1.5">
            <h1 className="font-display font-extrabold text-2xl leading-tight text-off-white">
              Waiting for squad to finish...
            </h1>
            <p className="text-xs sm:text-sm text-off-white/75">
              Menunggu teman circle selesai menjawab semua pertanyaan. Hasil
              Wrapped akan terbuka otomatis secara bersamaan!
            </p>
          </div>

          <div className="bg-canvas-dark border-2 border-black rounded-2xl p-3.5 space-y-2.5 text-left">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-display font-extrabold text-xs uppercase tracking-wider text-accent-lime">
                <Users className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>
                  {finishedMembersCount} / {totalVotingMembers} members finished
                </span>
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-display font-bold text-off-white/70">
                <Loader2 className="w-3 h-3 animate-spin text-accent-yellow" />
                <span>{isSyncingVotes ? 'Saving...' : 'Syncing live'}</span>
              </span>
            </div>

            <div className="h-3 w-full bg-card-dark border-2 border-black rounded-full overflow-hidden">
              <div
                style={{ width: `${waitingPct}%` }}
                className="h-full bg-accent-lime border-r-2 border-black transition-all duration-300 ease-out"
              />
            </div>

            <p className="text-[11px] font-display font-bold text-off-white/55">
              {totalVotesInSession} / {expectedTotalVotes} votes collected
            </p>
          </div>
        </section>

        <section className="brutal-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-display font-extrabold text-xs uppercase tracking-wider text-off-white/80">
              SQUAD STATUS
            </span>
            <span className="text-[11px] font-display font-bold text-accent-purple">
              Auto-redirect active
            </span>
          </div>

          <ul className="space-y-2.5">
            {memberProgressList.map((member) => {
              const isYou = member.id === currentUserId;
              return (
                <li
                  key={member.id}
                  className="flex items-center justify-between gap-3 p-2.5 bg-canvas-dark border-2 border-black rounded-xl"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <MemberAvatar member={member} size="xs" />
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-display font-bold text-xs text-off-white truncate">
                        {member.nickname}
                      </span>
                      {isYou && (
                        <span className="px-1.5 py-0.5 text-[9px] font-display font-extrabold bg-accent-lime text-black rounded border border-black shrink-0">
                          YOU
                        </span>
                      )}
                      {member.isHost && (
                        <span className="px-1.5 py-0.5 text-[9px] font-display font-extrabold bg-accent-yellow text-black rounded border border-black shrink-0">
                          HOST
                        </span>
                      )}
                    </div>
                  </div>

                  {member.isDemo ? (
                    <span className="px-2.5 py-1 bg-card-dark text-off-white/60 font-display font-extrabold text-[10px] uppercase tracking-wider border border-black rounded-lg shrink-0">
                      DEMO
                    </span>
                  ) : member.isDone ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-accent-lime text-black font-display font-extrabold text-[10px] uppercase tracking-wider border border-black rounded-lg shrink-0">
                      <Check className="w-3 h-3 stroke-[3]" />
                      <span>DONE</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-accent-yellow/15 text-accent-yellow font-display font-extrabold text-[10px] uppercase tracking-wider border border-accent-yellow/40 rounded-lg shrink-0">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>
                        {member.answeredCount}/{totalQuestions}
                      </span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        {isHost && (
          <section className="space-y-2 text-center">
            <button
              type="button"
              onClick={handleForceReveal}
              className="brutal-btn w-full py-3 px-4 bg-card-dark hover:bg-[#362C4B] text-off-white font-display font-bold text-xs rounded-2xl flex items-center justify-center gap-2"
            >
              <Eye className="w-4 h-4 text-accent-yellow stroke-[2.5]" />
              <span>Reveal Result Now (Skip Waiting)</span>
            </button>
            <p className="text-[11px] text-off-white/55">
              Host control: reveal Wrapped for everyone if a friend went AFK.
            </p>
          </section>
        )}
      </main>
    );
  }

  return (
    <main className="w-full max-w-md mx-auto px-4 pt-3 pb-12 space-y-5">
      {supabaseError && (
        <div className="bg-accent-coral/15 border-2 border-accent-coral rounded-2xl p-3 text-xs font-semibold text-off-white leading-relaxed">
          <span className="font-display font-extrabold uppercase tracking-wider text-accent-coral mr-1.5">
            Supabase Error:
          </span>
          {supabaseError}
        </div>
      )}

      {/* Top Progress Header */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {currentIndex > 0 && (
              <button
                type="button"
                onClick={handlePrev}
                className="p-1.5 bg-card-dark hover:bg-[#362C4B] border-2 border-black rounded-lg text-off-white shadow-brutal-sm transition-colors"
                aria-label="Previous question"
              >
                <ArrowLeft className="w-4 h-4 stroke-[2.5]" />
              </button>
            )}
            <span className="font-display font-extrabold text-sm tracking-wide text-off-white">
              Question {String(currentIndex + 1).padStart(2, '0')}/
              {String(totalQuestions).padStart(2, '0')}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {isLive && (
              <span className="px-2 py-0.5 bg-accent-purple/20 border border-black rounded-md font-display font-bold text-[10px] text-accent-purple">
                {sessionVotes.length} LIVE VOTES
              </span>
            )}
            <span className="px-2.5 py-0.5 bg-card-dark border-2 border-black rounded-lg font-display font-bold text-xs text-accent-lime">
              {progressPct}%
            </span>
          </div>
        </div>

        {/* Neo-Brutalist Progress Bar */}
        <div className="h-3.5 w-full bg-card-dark border-2 border-black rounded-full overflow-hidden shadow-brutal-sm">
          <div
            style={{ width: `${progressPct}%` }}
            className="h-full bg-accent-lime border-r-2 border-black transition-all duration-300 ease-out"
          />
        </div>
      </section>

      {/* Witty Question Card */}
      <QuestionCard question={currentQuestion} />

      {/* Circle Members Voting Grid */}
      <section className="space-y-2.5">
        <p className="text-[11px] font-display font-bold uppercase tracking-widest text-off-white/60 px-1">
          TAP ONE FRIEND TO EXPOSE
        </p>

        <div className="grid grid-cols-2 gap-3">
          {members.map((member) => {
            const isSelected = activeChoice === member.id;
            return (
              <button
                key={member.id}
                type="button"
                disabled={isTransitioning}
                onClick={() => handleVote(member.id)}
                className={`brutal-btn relative p-3.5 rounded-2xl text-left flex flex-col items-center gap-2.5 transition-all ${
                  isSelected
                    ? 'bg-accent-lime text-black scale-[1.02]'
                    : 'bg-card-dark hover:bg-[#362C4B] text-off-white'
                }`}
              >
                {isSelected && (
                  <span className="absolute top-2 right-2 w-5 h-5 bg-black text-accent-lime rounded-full flex items-center justify-center">
                    <Check className="w-3 h-3 stroke-[3]" />
                  </span>
                )}

                <MemberAvatar member={member} size="md" selected={isSelected} />

                <div className="text-center w-full min-w-0">
                  <p
                    className={`font-display font-extrabold text-sm truncate ${
                      isSelected ? 'text-black' : 'text-off-white'
                    }`}
                  >
                    {member.nickname}
                  </p>
                  <p
                    className={`text-[10px] font-display font-bold uppercase tracking-wider mt-0.5 ${
                      isSelected ? 'text-black/75' : 'text-off-white/50'
                    }`}
                  >
                    {isSelected ? 'VOTED!' : 'TAP TO VOTE'}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </main>
  );
}
