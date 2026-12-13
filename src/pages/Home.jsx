import { ArrowRight, RefreshCw, Sparkles, Ticket, Users, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import StickerBadge from '../components/StickerBadge';
import { useCircle } from '../context/CircleContext';
import { HOME_PREVIEW_PRESETS } from '../data/mockQuestions';

export default function Home() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { circle, quizStatus } = useCircle();
  const [presetIndex, setPresetIndex] = useState(0);

  const rawCode = searchParams.get('code');
  const inviteCodeParam = rawCode
    ? rawCode
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 6)
    : '';

  useEffect(() => {
    if (inviteCodeParam) {
      navigate(`/start?code=${encodeURIComponent(inviteCodeParam)}`, {
        replace: true,
      });
    }
  }, [inviteCodeParam, navigate]);

  if (inviteCodeParam) {
    return (
      <Navigate
        to={`/start?code=${encodeURIComponent(inviteCodeParam)}`}
        replace
      />
    );
  }

  const activePreview = HOME_PREVIEW_PRESETS[presetIndex];

  const handleCyclePreview = () => {
    setPresetIndex((prev) => (prev + 1) % HOME_PREVIEW_PRESETS.length);
  };

  return (
    <main className="w-full max-w-md mx-auto px-4 pt-4 pb-12 space-y-6">
      {/* Hero Section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <StickerBadge color="yellow" rotate={-3} size="sm" icon={Sparkles}>
            NO CAP FRIEND STATS
          </StickerBadge>
          <StickerBadge color="purple" rotate={2} size="sm">
            GEN Z ID EDITION
          </StickerBadge>
        </div>

        <h1 className="font-display font-extrabold text-[38px] sm:text-[42px] leading-[1.03] tracking-tight text-off-white">
          Your friendship.{' '}
          <span className="text-accent-lime">Your chaos.</span>{' '}
          <span className="text-accent-yellow">Your statistics.</span>
        </h1>

        <p className="text-sm sm:text-[15px] text-off-white/75 leading-relaxed">
          Turn your nongkrong group chat into hilarious voting rounds, exposes, and a
          Spotify Wrapped-style story card ready for IG Close Friends.
        </p>

        {/* Primary & Secondary CTAs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            onClick={() => navigate('/start?mode=create')}
            className="brutal-btn w-full px-5 py-3.5 bg-accent-lime text-black font-display font-extrabold text-base rounded-2xl flex items-center justify-center gap-2"
          >
            <span>Create Your Circle</span>
            <ArrowRight className="w-4 h-4 stroke-[3]" />
          </button>

          <button
            type="button"
            onClick={() => navigate('/start?mode=join')}
            className="brutal-btn w-full px-5 py-3.5 bg-card-dark hover:bg-[#362C4B] text-off-white font-display font-bold text-base rounded-2xl flex items-center justify-center gap-2"
          >
            <Ticket className="w-4 h-4 text-accent-purple stroke-[2.5]" />
            <span>Join with Code</span>
          </button>
        </div>

        {circle && (
          <button
            type="button"
            onClick={() =>
              navigate(quizStatus === 'completed' ? '/wrapped' : '/lobby')
            }
            className="w-full px-4 py-2.5 bg-canvas-dark/90 hover:bg-card-dark border-2 border-dashed border-accent-lime/60 rounded-xl text-xs font-display font-bold text-accent-lime flex items-center justify-between transition-colors"
          >
            <span className="flex items-center gap-2">
              <Users className="w-3.5 h-3.5" />
              Resume &ldquo;{circle.name}&rdquo; ({circle.inviteCode})
            </span>
            <span>Open &rarr;</span>
          </button>
        )}
      </section>

      {/* Interactive Mini-Preview Card */}
      <section aria-label="Interactive Wrapped preview" className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-display font-bold uppercase tracking-widest text-off-white/60">
            LIVE VIBE PREVIEW • TAP CARD
          </span>
          <button
            type="button"
            onClick={handleCyclePreview}
            className="inline-flex items-center gap-1 text-xs font-display font-bold text-accent-lime hover:underline"
          >
            <RefreshCw className="w-3 h-3" />
            Shuffle Squad
          </button>
        </div>

        <div
          role="button"
          tabIndex={0}
          onClick={handleCyclePreview}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleCyclePreview();
            }
          }}
          key={activePreview.groupTitle}
          className="brutal-card p-5 cursor-pointer hover:-translate-y-0.5 transition-transform animate-pop-in relative overflow-hidden"
        >
          <div className="flex items-start justify-between gap-3 mb-3">
            <div>
              <p className="text-[11px] font-display font-bold uppercase tracking-wider text-off-white/60">
                {activePreview.circleName}
              </p>
              <div className="mt-1.5">
                <StickerBadge
                  color={activePreview.badgeColor}
                  rotate={-2}
                  size="md"
                  icon={Zap}
                >
                  {activePreview.groupTitle} — {activePreview.chaoticPct}% Chaotic Energy
                </StickerBadge>
              </div>
            </div>
          </div>

          {/* Mini Energy Bar */}
          <div className="mt-4 mb-4">
            <div className="flex justify-between text-[11px] font-display font-bold mb-1.5">
              <span className="text-accent-lime">
                CHAOTIC {activePreview.chaoticPct}%
              </span>
              <span className="text-accent-coral">
                NORMAL {activePreview.normalPct}%
              </span>
            </div>
            <div className="h-3.5 w-full bg-canvas-dark border-2 border-black rounded-full overflow-hidden flex">
              <div
                style={{ width: `${activePreview.chaoticPct}%` }}
                className="h-full bg-accent-lime border-r-2 border-black transition-all duration-300"
              />
              <div
                style={{ width: `${activePreview.normalPct}%` }}
                className="h-full bg-accent-coral transition-all duration-300"
              />
            </div>
          </div>

          {/* Sample Awards Row */}
          <div className="grid grid-cols-3 gap-2">
            {activePreview.topAwards.map((award) => (
              <div
                key={award.title}
                className="bg-canvas-dark border-2 border-black rounded-xl p-2 text-center shadow-brutal-sm"
              >
                <div className="text-lg leading-none mb-1">{award.emoji}</div>
                <p className="font-display font-bold text-[10px] text-off-white leading-tight truncate">
                  {award.winner}
                </p>
                <p className="text-[9px] text-off-white/60 truncate mt-0.5">
                  {award.title}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How It Works 3-Step Strip */}
      <section className="grid grid-cols-3 gap-2.5 pt-1">
        {[
          { step: '01', label: 'Create Circle', bg: 'bg-accent-purple/20', accent: 'text-accent-purple' },
          { step: '02', label: 'Vote 10 Roasts', bg: 'bg-accent-coral/20', accent: 'text-accent-coral' },
          { step: '03', label: 'Share 9:16 Card', bg: 'bg-accent-lime/20', accent: 'text-accent-lime' },
        ].map((item) => (
          <div
            key={item.step}
            className={`border-2 border-black rounded-2xl p-3 shadow-brutal-sm ${item.bg}`}
          >
            <div className={`font-display font-extrabold text-lg leading-none ${item.accent}`}>
              {item.step}
            </div>
            <p className="font-display font-bold text-xs text-off-white mt-1.5 leading-snug">
              {item.label}
            </p>
          </div>
        ))}
      </section>
    </main>
  );
}
