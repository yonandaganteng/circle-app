const COLOR_MAP = {
  lime: 'bg-accent-lime text-black',
  purple: 'bg-accent-purple text-black',
  coral: 'bg-accent-coral text-black',
  yellow: 'bg-accent-yellow text-black',
  dark: 'bg-card-dark text-off-white',
  white: 'bg-off-white text-black',
};

const ROTATE_MAP = {
  '-3': '-rotate-3',
  '-2': '-rotate-2',
  0: 'rotate-0',
  2: 'rotate-2',
  3: 'rotate-3',
};

const SIZE_MAP = {
  xs: 'px-2 py-0.5 text-[10px] tracking-wider',
  sm: 'px-2.5 py-1 text-[11px] tracking-wider',
  md: 'px-3 py-1 text-xs tracking-wide',
  lg: 'px-3.5 py-1.5 text-sm tracking-wide',
};

export default function StickerBadge({
  children,
  color = 'lime',
  rotate = -3,
  size = 'sm',
  icon: Icon = null,
  className = '',
}) {
  const colorClasses = COLOR_MAP[color] || COLOR_MAP.lime;
  const rotateClasses = ROTATE_MAP[String(rotate)] ?? '-rotate-3';
  const sizeClasses = SIZE_MAP[size] || SIZE_MAP.sm;

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-display font-bold uppercase border-2 border-black rounded-lg shadow-brutal-sm select-none ${colorClasses} ${rotateClasses} ${sizeClasses} ${className}`}
    >
      {Icon && <Icon className="w-3.5 h-3.5 shrink-0 stroke-[2.5]" />}
      <span>{children}</span>
    </span>
  );
}
