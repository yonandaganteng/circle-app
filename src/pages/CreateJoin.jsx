import { ArrowRight, Dices, Loader2, Sparkles, Ticket, Users } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import StickerBadge from '../components/StickerBadge';
import { generateInviteCode, useCircle } from '../context/CircleContext';

const QUICK_CIRCLE_NAMES = [
  'Anak Kos Jaksel',
  'Squad Wacana',
  'Tim Nongkrong',
  'Delulu Club',
];

function getReadableError(err) {
  if (!err) return 'Unknown error';
  if (typeof err === 'string') return err;
  if (err.message) {
    const extras = [
      err.code ? `[${err.code}]` : '',
      err.details || '',
      err.hint ? `Hint: ${err.hint}` : '',
    ]
      .filter(Boolean)
      .join(' — ');
    return extras ? `${err.message} (${extras})` : err.message;
  }
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

export default function CreateJoin() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { createCircle, joinCircle, supabaseError } = useCircle();

  const urlCode = (searchParams.get('code') || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  const modeParam = searchParams.get('mode');
  const tab =
    modeParam === 'join' || (Boolean(urlCode) && modeParam !== 'create')
      ? 'join'
      : 'create';

  const [circleName, setCircleName] = useState('');
  const [nickname, setNickname] = useState('');
  const [inviteCode, setInviteCode] = useState(urlCode);
  const [prevUrlCode, setPrevUrlCode] = useState(urlCode);
  const [previewCode, setPreviewCode] = useState(() => generateInviteCode('Anak Kos'));
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (urlCode !== prevUrlCode) {
    setPrevUrlCode(urlCode);
    if (urlCode) {
      setInviteCode(urlCode);
      setError('');
    }
  }

  const handleCircleNameChange = (value) => {
    setCircleName(value);
    setError('');
    if (value.trim().length >= 2) {
      setPreviewCode(generateInviteCode(value));
    }
  };

  const handleTabSwitch = (nextTab) => {
    setError('');
    setSearchParams({ mode: nextTab });
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!circleName.trim()) {
      setError('Give your circle a chaotic name first!');
      return;
    }
    if (!nickname.trim()) {
      setError('Drop your nickname so friends know who is judging.');
      return;
    }

    setIsSubmitting(true);
    setError('');
    try {
      await createCircle({
        circleName,
        nickname,
        inviteCode: previewCode,
      });
      navigate('/lobby');
    } catch (err) {
      console.error('[CIRCLE?!] Create circle error:', err);
      setError(getReadableError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleJoinSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    const cleanCode = inviteCode
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (cleanCode.length !== 6) {
      setError('Invite code must be exactly 6 characters (e.g. AK2026).');
      return;
    }
    if (!nickname.trim()) {
      setError('Enter your nickname to hop into the lobby!');
      return;
    }

    setIsSubmitting(true);
    setError('');
    try {
      await joinCircle({
        inviteCode: cleanCode,
        nickname,
      });
      navigate('/lobby');
    } catch (err) {
      console.error('[CIRCLE?!] Join circle error:', err);
      setError(getReadableError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="w-full max-w-md mx-auto px-4 pt-4 pb-12 space-y-5">
      <div className="space-y-2">
        <StickerBadge color="lime" rotate={-2} size="sm" icon={Sparkles}>
          {tab === 'create' ? 'START A NEW CIRCLE' : 'HOP IN WITH CODE'}
        </StickerBadge>
        <h1 className="font-display font-extrabold text-3xl tracking-tight text-off-white">
          {tab === 'create' ? 'Build your squad room.' : 'Crash the circle.'}
        </h1>
      </div>

      {/* Supabase Connection / Auth Error Banner (pre-submit) */}
      {supabaseError && !error && (
        <div
          role="alert"
          className="bg-accent-coral/15 border-2 border-accent-coral rounded-2xl p-3.5 text-xs font-semibold text-accent-coral leading-relaxed animate-pop-in"
        >
          <p className="font-display font-extrabold uppercase tracking-wider text-[11px] mb-0.5">
            Supabase Error
          </p>
          <p className="text-off-white">{supabaseError}</p>
        </div>
      )}

      {/* Tab Switcher */}
      <div className="grid grid-cols-2 gap-2 p-1.5 bg-card-dark border-2 border-black rounded-2xl shadow-brutal-sm">
        <button
          type="button"
          onClick={() => handleTabSwitch('create')}
          className={`py-2.5 px-3 rounded-xl font-display font-bold text-sm transition-all flex items-center justify-center gap-1.5 ${
            tab === 'create'
              ? 'bg-accent-lime text-black border-2 border-black shadow-brutal-sm'
              : 'text-off-white/75 hover:text-off-white'
          }`}
        >
          <Users className="w-4 h-4 stroke-[2.5]" />
          Create Circle
        </button>

        <button
          type="button"
          onClick={() => handleTabSwitch('join')}
          className={`py-2.5 px-3 rounded-xl font-display font-bold text-sm transition-all flex items-center justify-center gap-1.5 ${
            tab === 'join'
              ? 'bg-accent-purple text-black border-2 border-black shadow-brutal-sm'
              : 'text-off-white/75 hover:text-off-white'
          }`}
        >
          <Ticket className="w-4 h-4 stroke-[2.5]" />
          Join Circle
        </button>
      </div>

      {/* Form Card */}
      {tab === 'create' ? (
        <form
          onSubmit={handleCreateSubmit}
          className="brutal-card p-5 space-y-4 animate-pop-in"
        >
          <div className="space-y-1.5">
            <label
              htmlFor="circle-name"
              className="block font-display font-bold text-xs uppercase tracking-wider text-off-white/80"
            >
              Circle Name
            </label>
            <input
              id="circle-name"
              type="text"
              maxLength={32}
              value={circleName}
              onChange={(e) => handleCircleNameChange(e.target.value)}
              placeholder="e.g. Anak Kos Jaksel"
              className="brutal-input w-full px-3.5 py-3 rounded-xl text-sm font-medium placeholder:text-off-white/35"
            />
            <div className="flex flex-wrap gap-1.5 pt-1">
              {QUICK_CIRCLE_NAMES.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleCircleNameChange(preset)}
                  className="px-2.5 py-1 text-[11px] font-display font-bold bg-canvas-dark hover:bg-accent-purple hover:text-black text-off-white/80 border border-black rounded-lg transition-colors"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="create-nickname"
              className="block font-display font-bold text-xs uppercase tracking-wider text-off-white/80"
            >
              Your Nickname
            </label>
            <input
              id="create-nickname"
              type="text"
              maxLength={18}
              value={nickname}
              onChange={(e) => {
                setNickname(e.target.value);
                setError('');
              }}
              placeholder="e.g. Kayla"
              className="brutal-input w-full px-3.5 py-3 rounded-xl text-sm font-medium placeholder:text-off-white/35"
            />
          </div>

          {/* Auto-Generated 6-Char Invite Code Preview */}
          <div className="bg-canvas-dark border-2 border-black rounded-xl p-3.5 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-display font-bold uppercase tracking-wider text-off-white/60">
                AUTO-GENERATED INVITE CODE
              </p>
              <p className="font-display font-extrabold text-xl tracking-[0.18em] text-accent-yellow mt-0.5">
                {previewCode}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPreviewCode(generateInviteCode(circleName))}
              className="px-2.5 py-1.5 bg-card-dark hover:bg-[#362C4B] border-2 border-black rounded-lg text-xs font-display font-bold text-off-white flex items-center gap-1 shadow-brutal-sm"
              title="Roll new code"
            >
              <Dices className="w-3.5 h-3.5 text-accent-lime" />
              Roll
            </button>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="brutal-btn w-full py-3.5 px-5 bg-accent-lime text-black font-display font-extrabold text-base rounded-2xl flex items-center justify-center gap-2 disabled:opacity-70"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin stroke-[2.5]" />
                <span>Creating Circle...</span>
              </>
            ) : (
              <>
                <span>Enter Lobby</span>
                <ArrowRight className="w-4 h-4 stroke-[3]" />
              </>
            )}
          </button>

          {error && (
            <div
              role="alert"
              className="text-xs font-semibold text-off-white bg-accent-coral/15 border-2 border-accent-coral rounded-xl px-3.5 py-2.5 animate-pop-in"
            >
              <span className="font-display font-extrabold uppercase tracking-wider text-accent-coral mr-1.5">
                Error:
              </span>
              {error}
            </div>
          )}
        </form>
      ) : (
        <form
          onSubmit={handleJoinSubmit}
          className="brutal-card p-5 space-y-4 animate-pop-in"
        >
          <div className="space-y-1.5">
            <label
              htmlFor="invite-code"
              className="block font-display font-bold text-xs uppercase tracking-wider text-off-white/80"
            >
              6-Char Invite Code
            </label>
            <input
              id="invite-code"
              type="text"
              maxLength={6}
              value={inviteCode}
              onChange={(e) => {
                setInviteCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                setError('');
              }}
              placeholder="AK2026"
              className="brutal-input w-full px-3.5 py-3 rounded-xl font-display font-extrabold text-xl tracking-[0.22em] uppercase placeholder:text-off-white/25"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="join-nickname"
              className="block font-display font-bold text-xs uppercase tracking-wider text-off-white/80"
            >
              Your Nickname
            </label>
            <input
              id="join-nickname"
              type="text"
              maxLength={18}
              value={nickname}
              onChange={(e) => {
                setNickname(e.target.value);
                setError('');
              }}
              placeholder="e.g. Dinda"
              className="brutal-input w-full px-3.5 py-3 rounded-xl text-sm font-medium placeholder:text-off-white/35"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="brutal-btn w-full py-3.5 px-5 bg-accent-purple text-black font-display font-extrabold text-base rounded-2xl flex items-center justify-center gap-2 disabled:opacity-70"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin stroke-[2.5]" />
                <span>Joining Lobby...</span>
              </>
            ) : (
              <>
                <span>Join Circle Lobby</span>
                <ArrowRight className="w-4 h-4 stroke-[3]" />
              </>
            )}
          </button>

          {error && (
            <div
              role="alert"
              className="text-xs font-semibold text-off-white bg-accent-coral/15 border-2 border-accent-coral rounded-xl px-3.5 py-2.5 animate-pop-in"
            >
              <span className="font-display font-extrabold uppercase tracking-wider text-accent-coral mr-1.5">
                Gagal Join:
              </span>
              {error}
            </div>
          )}
        </form>
      )}
    </main>
  );
}
