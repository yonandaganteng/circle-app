import {
  Check,
  Copy,
  Link as LinkIcon,
  Loader2,
  Play,
  Radio,
  Sparkles,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import MemberAvatar from '../components/MemberAvatar';
import StickerBadge from '../components/StickerBadge';
import { useCircle } from '../context/CircleContext';

export default function Lobby() {
  const navigate = useNavigate();
  const {
    circle,
    members,
    session,
    currentUserId,
    quizStatus,
    isSupabaseMode,
    isDemoMode,
    persistenceMode,
    supabaseError,
    isRestoringSession,
    isLoading,
    authReady,
    refreshCircleSession,
    addDemoFriend,
    removeMember,
    startQuiz,
  } = useCircle();

  const [toastMessage, setToastMessage] = useState('');
  const [isStarting, setIsStarting] = useState(false);
  const hasRedirectedRef = useRef(false);

  const isSessionActive =
    session?.status === 'active' ||
    session?.status === 'in_progress' ||
    quizStatus === 'in_progress';

  // Fetch snapshot & jalankan polling cadangan ringan (2.5 detik) selama di Lobby
  useEffect(() => {
    if (
      !isSupabaseMode ||
      !authReady ||
      persistenceMode !== 'supabase' ||
      !circle?.id ||
      isSessionActive
    ) {
      return undefined;
    }

    refreshCircleSession();
    const pollTimer = setInterval(() => {
      refreshCircleSession();
    }, 2500);

    return () => {
      clearInterval(pollTimer);
    };
  }, [
    isSupabaseMode,
    authReady,
    persistenceMode,
    circle?.id,
    isSessionActive,
    refreshCircleSession,
  ]);

  // Auto-navigate seluruh anggota ke GameRoom saat sesi berubah menjadi active / in_progress
  useEffect(() => {
    if (
      isSupabaseMode &&
      persistenceMode === 'supabase' &&
      circle &&
      isSessionActive &&
      members.length >= 2 &&
      !hasRedirectedRef.current
    ) {
      hasRedirectedRef.current = true;
      navigate('/play');
    }
  }, [
    isSupabaseMode,
    persistenceMode,
    circle,
    isSessionActive,
    members.length,
    navigate,
  ]);

  if ((isLoading || isRestoringSession) && !circle) {
    return (
      <main className="w-full max-w-md mx-auto px-4 pt-12 pb-12">
        <div className="brutal-card p-6 text-center space-y-3">
          <Loader2 className="w-7 h-7 mx-auto text-accent-lime animate-spin" />
          <h1 className="font-display font-extrabold text-xl text-off-white">
            Restoring your lobby...
          </h1>
          <p className="text-xs text-off-white/70">
            Reconnecting to your circle and live squad roster.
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
            NO ACTIVE CIRCLE
          </StickerBadge>
          <h1 className="font-display font-extrabold text-2xl text-off-white">
            Your lobby is empty!
          </h1>
          <p className="text-sm text-off-white/75">
            Create a fresh friend circle or join one with a 6-character code first.
          </p>
          <button
            type="button"
            onClick={() => navigate('/start')}
            className="brutal-btn w-full py-3 bg-accent-lime text-black font-display font-extrabold rounded-2xl"
          >
            Create or Join Circle
          </button>
        </div>
      </main>
    );
  }

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? '' : curr));
    }, 2200);
  };

  const handleCopy = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(label);
    } catch {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
        showToast(label);
      } catch {
        showToast('Could not copy — please copy manually');
      }
    }
  };

  const inviteCode = circle.invite_code || circle.inviteCode;
  const inviteLink = `${window.location.origin}/start?code=${inviteCode}`;
  const whatsappInviteText = `Yuk join circle "${circle.name}" di CIRCLE?! 🔥\nMasuk ke lobby lewat link ini (Kode: ${inviteCode}):\n${inviteLink}`;
  const hasEnoughMembers = members.length >= 2;

  const handleStartQuiz = async () => {
    if (isStarting || !hasEnoughMembers) return;
    setIsStarting(true);
    try {
      await startQuiz(true);
      if (!hasRedirectedRef.current) {
        hasRedirectedRef.current = true;
        navigate('/play');
      }
    } catch (err) {
      showToast(err?.message || 'Failed to start quiz');
    } finally {
      setIsStarting(false);
    }
  };

  const isLive =
    !isDemoMode &&
    isSupabaseMode &&
    Boolean((import.meta.env.VITE_SUPABASE_URL || '').trim());

  return (
    <main className="w-full max-w-md mx-auto px-4 pt-4 pb-12 space-y-5">
      {/* Copied! Toast */}
      {toastMessage && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 bg-accent-lime text-black font-display font-extrabold text-xs uppercase tracking-wider border-2 border-black rounded-xl shadow-brutal flex items-center gap-2 animate-pop-in">
          <Check className="w-4 h-4 stroke-[3]" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Supabase Error Alert */}
      {supabaseError && (
        <div className="bg-accent-coral/15 border-2 border-accent-coral rounded-2xl p-3.5 text-xs font-semibold leading-relaxed animate-pop-in">
          <p className="font-display font-extrabold uppercase tracking-wider text-[11px] text-accent-coral mb-0.5">
            Supabase Sync Error
          </p>
          <p className="text-off-white">{supabaseError}</p>
        </div>
      )}

      {/* Circle Header & Invite Code Card */}
      <section className="brutal-card p-5 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <StickerBadge color="yellow" rotate={-2} size="xs" icon={Sparkles}>
                LOBBY OPEN
              </StickerBadge>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-black font-display font-bold text-[10px] uppercase tracking-wider ${
                  isLive
                    ? 'bg-accent-lime/20 text-accent-lime'
                    : 'bg-canvas-dark text-off-white/65'
                }`}
              >
                <Radio className={`w-3 h-3 ${isLive ? 'animate-pulse' : ''}`} />
                {isLive ? 'LIVE ROOM' : 'DEMO MODE'}
              </span>
            </div>
            <h1 className="font-display font-extrabold text-2xl sm:text-[28px] leading-tight text-off-white mt-2 break-words">
              {circle.name}
            </h1>
          </div>
        </div>

        {/* Invite Code + Share Link Actions */}
        <div className="bg-canvas-dark border-2 border-black rounded-2xl p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[10px] font-display font-bold uppercase tracking-widest text-off-white/60">
                INVITE CODE
              </p>
              <p className="font-display font-extrabold text-2xl tracking-[0.2em] text-accent-lime">
                {inviteCode}
              </p>
            </div>

            <button
              type="button"
              onClick={() => handleCopy(inviteCode, 'Copied!')}
              className="brutal-btn px-3 py-2 bg-accent-purple text-black font-display font-bold text-xs rounded-xl flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Copy Code</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              handleCopy(whatsappInviteText, 'Invite link copied for WhatsApp!')
            }
            className="w-full py-2 px-3 bg-card-dark hover:bg-[#362C4B] border-2 border-black rounded-xl text-xs font-display font-bold text-off-white/90 flex items-center justify-center gap-1.5 transition-colors"
          >
            <LinkIcon className="w-3.5 h-3.5 text-accent-yellow stroke-[2.5]" />
            <span>Copy Invite Link</span>
          </button>
        </div>
      </section>

      {/* Joined Members List */}
      <section className="brutal-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-accent-lime stroke-[2.5]" />
            <h2 className="font-display font-extrabold text-base uppercase tracking-wide text-off-white">
              Squad Members ({members.length})
            </h2>
          </div>

          {import.meta.env.DEV && (
            <button
              type="button"
              onClick={addDemoFriend}
              className="px-3 py-1.5 bg-canvas-dark hover:bg-accent-yellow hover:text-black text-accent-yellow border-2 border-black rounded-xl font-display font-bold text-xs shadow-brutal-sm flex items-center gap-1 transition-colors"
            >
              <UserPlus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>+ Add Demo Friend</span>
            </button>
          )}
        </div>

        <ul className="space-y-2.5">
          {members.map((member) => {
            const isYou = member.id === currentUserId;
            return (
              <li
                key={member.id}
                className="flex items-center justify-between gap-3 p-2.5 bg-canvas-dark border-2 border-black rounded-xl shadow-brutal-sm animate-pop-in"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <MemberAvatar member={member} size="sm" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-display font-bold text-sm text-off-white truncate">
                        {member.nickname}
                      </span>
                      {isYou && (
                        <span className="px-1.5 py-0.5 text-[10px] font-display font-extrabold bg-accent-lime text-black rounded border border-black">
                          YOU
                        </span>
                      )}
                      {member.isHost && (
                        <span className="px-1.5 py-0.5 text-[10px] font-display font-extrabold bg-accent-yellow text-black rounded border border-black">
                          HOST
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-off-white/55">
                      {member.isDemo ? 'Demo squad member' : 'Joined live'}
                    </p>
                  </div>
                </div>

                {!isYou && (
                  <button
                    type="button"
                    onClick={() => removeMember(member.id)}
                    className="p-1.5 text-off-white/50 hover:text-accent-coral transition-colors"
                    aria-label={`Remove ${member.nickname}`}
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {/* Minimum 2 Members Validation Notice */}
      {!hasEnoughMembers && (
        <div className="bg-accent-coral/15 border-2 border-accent-coral rounded-2xl p-4 animate-pop-in">
          <p className="text-xs font-semibold text-off-white leading-relaxed">
            You need at least{' '}
            <span className="text-accent-yellow font-bold">2 members</span> in the
            lobby ({members.length}/2) to start. Share the invite link above with your
            friends!
          </p>
        </div>
      )}

      {/* Primary Quiz Start CTA */}
      <button
        type="button"
        disabled={isStarting || !hasEnoughMembers}
        onClick={handleStartQuiz}
        className="brutal-btn w-full py-4 px-5 bg-accent-lime text-black font-display font-extrabold text-lg rounded-2xl flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none disabled:shadow-none"
      >
        <Play className="w-5 h-5 fill-black stroke-black" />
        <span>{isStarting ? 'Starting Quiz...' : 'Start Chaos Quiz'}</span>
      </button>
    </main>
  );
}
