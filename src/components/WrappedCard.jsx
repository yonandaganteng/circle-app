import { forwardRef } from 'react';
import {
  BatteryLow,
  BedDouble,
  Brain,
  Coffee,
  Crown,
  Eye,
  Flame,
  Ghost,
  Globe,
  Heart,
  Mic,
  Sparkles,
  Trophy,
  Zap,
} from 'lucide-react';
import StickerBadge from './StickerBadge';

const DEFAULT_PUBLIC_DOMAIN = 'circle-app-wine.vercel.app';

function getDisplayDomain() {
  if (typeof window === 'undefined' || !window.location?.host) {
    return DEFAULT_PUBLIC_DOMAIN;
  }
  const hostname = window.location.hostname || '';
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.startsWith('127.') ||
    hostname.endsWith('.local')
  ) {
    return DEFAULT_PUBLIC_DOMAIN;
  }
  return window.location.host;
}

const AWARD_CARD_COLORS = [
  'bg-accent-purple text-black',
  'bg-accent-coral text-black',
  'bg-accent-yellow text-black',
];

const AWARD_ICON_BY_KEY = {
  q1: Ghost,
  q2: Brain,
  q3: BedDouble,
  q4: Crown,
  q5: Flame,
  q6: Mic,
  q7: Coffee,
  q8: Eye,
  q9: Heart,
  q10: BatteryLow,
};

const MEMBER_BADGE_ICONS = [Crown, Zap, Flame];

function resolveAwardIcon(award) {
  if (award?.id && AWARD_ICON_BY_KEY[award.id]) {
    return AWARD_ICON_BY_KEY[award.id];
  }
  const title = (award?.title || '').toLowerCase();
  if (title.includes('ghost')) return Ghost;
  if (title.includes('overthink')) return Brain;
  if (title.includes('jam karet') || title.includes('otw')) return BedDouble;
  if (title.includes('main character')) return Crown;
  if (title.includes('wacana')) return Flame;
  if (title.includes('podcast')) return Mic;
  if (title.includes('cfo') || title.includes('matcha')) return Coffee;
  if (title.includes('intel')) return Eye;
  if (title.includes('delulu')) return Heart;
  if (title.includes('battery')) return BatteryLow;
  return Zap;
}

const WrappedCard = forwardRef(function WrappedCard({ data }, ref) {
  if (!data) return null;

  const {
    circleName,
    inviteCode,
    groupTitle,
    chaoticPct,
    normalPct,
    memberCount,
    members = [],
    topAwards = [],
  } = data;

  const totalMembers = memberCount || members.length || 0;
  const displayDomain = getDisplayDomain();

  return (
    <div
      ref={ref}
      id="wrapped-export-card"
      className="w-[360px] h-[640px] box-border mx-auto p-6 bg-[#211B2E] flex items-center justify-center select-none overflow-hidden"
      style={{
        backgroundImage:
          'radial-gradient(circle at 14% 12%, rgba(154, 120, 245, 0.28) 0%, transparent 45%), radial-gradient(circle at 86% 88%, rgba(183, 243, 107, 0.22) 0%, transparent 45%)',
      }}
    >
      {/* Wrapper for rounded offset shadow so Safari html-to-image never clips sharp corners */}
      <div className="relative w-full h-full">
        <div
          aria-hidden="true"
          className="absolute inset-0 translate-x-[4px] translate-y-[4px] bg-black rounded-[22px]"
        />

        {/* Inner Neo-Brutalist Story Card */}
        <div className="relative w-full h-full box-border bg-[#261E36] border-2 border-black rounded-[22px] p-4 flex flex-col justify-between overflow-hidden">
          {/* 1. Top Edition Header */}
          <div className="w-full box-border flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-accent-lime text-black border-2 border-black rounded-lg -rotate-2">
              <Sparkles className="w-3 h-3 shrink-0 stroke-[2.5]" />
              <span className="font-display font-extrabold text-[10px] tracking-wider uppercase whitespace-nowrap">
                CIRCLE?! 2026 EDITION
              </span>
            </div>

            <span className="px-2 py-1 bg-card-dark text-off-white border-2 border-black rounded-lg font-display font-bold text-[10px] tracking-widest shrink-0 whitespace-nowrap">
              #{inviteCode}
            </span>
          </div>

          {/* 2. Circle Name + Official Group Title + Squad Members */}
          <div className="w-full box-border text-center space-y-1.5">
            <p className="text-[10px] uppercase tracking-[0.18em] text-off-white/70 font-semibold">
              OFFICIAL CIRCLE RECEIPT
            </p>
            <h2 className="font-display font-extrabold text-[22px] leading-[1.1] tracking-tight text-off-white uppercase break-words px-1">
              {circleName}
            </h2>
            <div className="flex justify-center pt-0.5">
              <StickerBadge color="yellow" rotate={2} size="sm" icon={Flame}>
                {groupTitle}
              </StickerBadge>
            </div>

            {members.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-1 pt-1 px-1">
                {members.slice(0, 7).map((m, idx) => (
                  <span
                    key={m.id || idx}
                    className="px-2 py-0.5 bg-white/10 border border-white/15 rounded-full text-[9px] font-display font-bold text-off-white/90 whitespace-nowrap"
                  >
                    {m.nickname}
                  </span>
                ))}
                {members.length > 7 && (
                  <span className="px-2 py-0.5 bg-accent-lime/20 border border-accent-lime/40 rounded-full text-[9px] font-display font-bold text-accent-lime whitespace-nowrap">
                    +{members.length - 7} more
                  </span>
                )}
              </div>
            )}
          </div>

          {/* 3. Chaotic Energy % vs Normal Behavior % */}
          <div className="relative w-full box-border">
            <div
              aria-hidden="true"
              className="absolute inset-0 translate-x-[3px] translate-y-[3px] bg-black rounded-2xl"
            />
            <div className="relative w-full box-border bg-card-dark border-2 border-black rounded-2xl p-3">
              <div className="w-full box-border grid grid-cols-2 gap-2 items-end">
                <div className="text-left min-w-0">
                  <span className="block text-[9px] font-display font-bold uppercase tracking-wider text-accent-lime mb-0.5 whitespace-nowrap">
                    CHAOTIC ENERGY
                  </span>
                  <div className="font-display font-extrabold text-[36px] leading-none tracking-tighter text-accent-lime">
                    {chaoticPct}%
                  </div>
                </div>

                <div className="text-right min-w-0">
                  <span className="block text-[9px] font-display font-bold uppercase tracking-wider text-accent-coral mb-0.5 whitespace-nowrap">
                    NORMAL BEHAVIOR
                  </span>
                  <div className="font-display font-extrabold text-[36px] leading-none tracking-tighter text-accent-coral">
                    {normalPct}%
                  </div>
                </div>
              </div>

              {/* Segmented Neo-Brutalist Meter */}
              <div className="mt-2 h-3 w-full box-border bg-canvas-dark border-2 border-black rounded-full overflow-hidden flex">
                <div
                  style={{ width: `${chaoticPct}%` }}
                  className="h-full bg-accent-lime border-r-2 border-black"
                />
                <div
                  style={{ width: `${normalPct}%` }}
                  className="h-full bg-accent-coral"
                />
              </div>
            </div>
          </div>

          {/* 4. Top Individual Awards (Crisp Lucide SVG Icons Only) */}
          <div className="w-full box-border space-y-1.5">
            <div className="w-full box-border flex items-center justify-between gap-2 px-0.5">
              <span className="inline-flex items-center gap-1.5 font-display font-bold text-[10px] uppercase tracking-wider text-off-white/80 whitespace-nowrap">
                <Trophy className="w-3.5 h-3.5 text-accent-yellow stroke-[2.5] shrink-0" />
                TOP INDIVIDUAL AWARDS
              </span>
              <span className="text-[10px] font-display font-bold text-off-white/70 uppercase whitespace-nowrap shrink-0">
                {totalMembers} {totalMembers === 1 ? 'BESTIE' : 'BESTIES'}
              </span>
            </div>

            <div className="w-full box-border space-y-2">
              {topAwards.slice(0, 3).map((award, idx) => {
                const LeftIcon =
                  MEMBER_BADGE_ICONS[idx % MEMBER_BADGE_ICONS.length];
                const RightIcon = resolveAwardIcon(award);
                const badgeColor = award.winner?.color || '#B7F36B';

                return (
                  <div key={award.id || idx} className="relative w-full box-border">
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 translate-x-[2.5px] translate-y-[2.5px] bg-black rounded-xl"
                    />
                    <div
                      className={`relative w-full box-border flex items-center justify-between gap-2.5 px-2.5 py-1.5 border-2 border-black rounded-xl ${
                        AWARD_CARD_COLORS[idx % AWARD_CARD_COLORS.length]
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span
                          style={{ backgroundColor: badgeColor }}
                          className="w-7 h-7 shrink-0 rounded-lg border-2 border-black flex items-center justify-center text-black"
                        >
                          <LeftIcon className="w-3.5 h-3.5 stroke-[2.5]" />
                        </span>

                        <div className="min-w-0 flex-1">
                          <p className="font-display font-extrabold text-[10px] uppercase tracking-wide leading-tight truncate">
                            {award.title}
                          </p>
                          <p className="font-sans font-semibold text-xs text-black/85 truncate">
                            {award.winner?.nickname}
                          </p>
                        </div>
                      </div>

                      <span className="shrink-0 w-7 h-7 rounded-lg bg-white/90 border-2 border-black flex items-center justify-center text-black">
                        <RightIcon className="w-3.5 h-3.5 stroke-[2.5]" />
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 5. Story Footer Stamp & Domain Watermark Badge */}
          <div className="w-full box-border pt-2 pb-0.5 border-t-2 border-dashed border-off-white/20 space-y-2">
            <div className="w-full box-border flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="px-1.5 py-0.5 bg-accent-lime text-black font-display font-extrabold text-[9px] border border-black rounded shrink-0 whitespace-nowrap">
                  CIRCLE?!
                </span>
                <span className="text-[9.5px] font-medium text-off-white/70 whitespace-nowrap">
                  Certified Friend Stats
                </span>
              </div>
              <span className="text-[9.5px] font-display font-bold text-accent-yellow uppercase tracking-wider shrink-0 whitespace-nowrap">
                NO CAP • 2026
              </span>
            </div>

            <div className="w-full box-border flex justify-center">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-canvas-dark border-2 border-black rounded-full shadow-brutal-sm">
                <Globe className="w-3 h-3 text-accent-lime shrink-0 stroke-[2.5]" />
                <span className="font-display font-bold text-[9.5px] tracking-wider uppercase text-off-white/80 whitespace-nowrap">
                  PLAY AT{' '}
                  <span className="font-mono font-bold lowercase tracking-normal text-accent-lime">
                    {displayDomain}
                  </span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

export default WrappedCard;