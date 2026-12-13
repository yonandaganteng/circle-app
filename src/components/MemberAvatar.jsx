const SIZE_CLASSES = {
  xs: 'w-8 h-8 text-sm rounded-xl',
  sm: 'w-10 h-10 text-base rounded-xl',
  md: 'w-12 h-12 text-xl rounded-2xl',
  lg: 'w-14 h-14 text-2xl rounded-2xl',
};

export default function MemberAvatar({
  member,
  size = 'md',
  selected = false,
  className = '',
}) {
  const sizeClass = SIZE_CLASSES[size] || SIZE_CLASSES.md;
  const bgColor = member?.color || '#B7F36B';
  const initials = (member?.nickname || '?')
    .trim()
    .slice(0, 2)
    .toUpperCase();

  return (
    <div
      style={{ backgroundColor: bgColor }}
      className={`relative inline-flex items-center justify-center shrink-0 border-2 border-black font-display font-extrabold text-black select-none transition-transform ${sizeClass} ${
        selected ? 'shadow-brutal-sm scale-105' : 'shadow-brutal-sm'
      } ${className}`}
      title={member?.nickname}
    >
      {member?.emoji ? (
        <span className="leading-none">{member.emoji}</span>
      ) : (
        <span className="leading-none tracking-tight">{initials}</span>
      )}
    </div>
  );
}
