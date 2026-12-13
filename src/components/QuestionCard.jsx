import StickerBadge from './StickerBadge';

const ACCENT_BAR_COLOR = {
  lime: 'bg-accent-lime',
  purple: 'bg-accent-purple',
  coral: 'bg-accent-coral',
  yellow: 'bg-accent-yellow',
};

export default function QuestionCard({ question }) {
  if (!question) return null;
  const barColor = ACCENT_BAR_COLOR[question.accent] || 'bg-accent-lime';

  return (
    <div
      key={question.id}
      className="brutal-card relative p-5 sm:p-6 overflow-hidden animate-pop-in"
    >
      {/* Top accent strip */}
      <div className={`absolute top-0 left-0 right-0 h-2 border-b-2 border-black ${barColor}`} />

      <div className="pt-2 flex items-center justify-between gap-2 mb-4">
        <StickerBadge color={question.accent} rotate={-3} size="sm">
          {question.category}
        </StickerBadge>

        <span className="font-display font-extrabold text-xs px-2.5 py-1 rounded-lg bg-canvas-dark border-2 border-black text-off-white/80">
          #{String(question.number).padStart(2, '0')}
        </span>
      </div>

      <h2 className="font-display font-extrabold text-2xl sm:text-[26px] leading-[1.18] tracking-tight text-off-white mb-3">
        {question.prompt}
      </h2>

      <p className="text-sm text-off-white/75 font-medium leading-relaxed">
        {question.vibeTag}
      </p>
    </div>
  );
}
