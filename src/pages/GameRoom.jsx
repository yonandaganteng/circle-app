import { ArrowLeft, Check, Loader2, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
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
    votes,
    sessionVotes,
    isSupabaseMode,
    persistenceMode,
    isRestoringSession,
    castVote,
    completeQuiz,
    ensureDemoSquad,
  } = useCircle();

  const sessionKey = session?.id || circle?.id || '';
  const [currentIndex, setCurrentIndex] = useState(() =>
    sessionKey ? readStoredQuestionIndex(sessionKey, votes) : 0
  );
  const [selectedMemberId, setSelectedMemberId] = useState(null);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [isCalculating, setIsCalculating] = useState(false);
  const timerRef = useRef(null);
  const prevSessionKeyRef = useRef(sessionKey);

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

  // Ensure solo testers in dev/local demo mode never end up with < 2 people inside /play
  useEffect(() => {
    if (
      !isRestoringSession &&
      circle &&
      members.length < 2 &&
      (import.meta.env.DEV || persistenceMode === 'local')
    ) {
      ensureDemoSquad();
    }
  }, [isRestoringSession, circle, members.length, persistenceMode, ensureDemoSquad]);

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

  if (
    !import.meta.env.DEV &&
    isSupabaseMode &&
    persistenceMode === 'supabase' &&
    members.length < 2
  ) {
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

  const totalQuestions = MOCK_QUESTIONS.length;
  const currentQuestion = MOCK_QUESTIONS[currentIndex];
  const progressPct = Math.round(((currentIndex + 1) / totalQuestions) * 100);
  const existingVote = currentQuestion ? votes[currentQuestion.id] : null;
  const activeChoice = selectedMemberId || existingVote;
  const isLive = isSupabaseMode && persistenceMode === 'supabase';

  const handleVote = (memberId) => {
    if (isTransitioning || !currentQuestion) return;

    setSelectedMemberId(memberId);
    setIsTransitioning(true);
    castVote(currentQuestion.id, memberId);

    timerRef.current = setTimeout(async () => {
      if (currentIndex + 1 < totalQuestions) {
        setCurrentIndex((prev) => prev + 1);
        setSelectedMemberId(null);
        setIsTransitioning(false);
      } else {
        setIsCalculating(true);
        try {
          sessionStorage.removeItem(GAME_PROGRESS_STORAGE_KEY);
        } catch {
          // Ignore storage errors
        }
        await completeQuiz();
        timerRef.current = setTimeout(() => {
          navigate('/wrapped');
        }, 450);
      }
    }, 360);
  };

  const handlePrev = () => {
    if (currentIndex === 0 || isTransitioning) return;
    setSelectedMemberId(null);
    setCurrentIndex((prev) => prev - 1);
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

  return (
    <main className="w-full max-w-md mx-auto px-4 pt-3 pb-12 space-y-5">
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
