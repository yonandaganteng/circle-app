import { Sparkles, Users } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useCircle } from '../context/CircleContext';

export default function Navbar() {
  const { circle, members, quizStatus } = useCircle();
  const location = useLocation();

  const isPlayMode = location.pathname === '/play';

  return (
    <header className="w-full max-w-md mx-auto px-4 pt-4 pb-2 flex items-center justify-between">
      <Link
        to="/"
        className="group inline-flex items-center gap-1.5 focus:outline-none"
      >
        <span className="font-display font-extrabold text-xl tracking-tight text-off-white">
          CIRCLE
        </span>
        <span className="inline-flex items-center justify-center px-1.5 py-0.5 bg-accent-lime text-black font-display font-extrabold text-sm border-2 border-black rounded-md shadow-brutal-sm -rotate-3 group-hover:rotate-3 transition-transform">
          ?!
        </span>
      </Link>

      <div className="flex items-center gap-2">
        {circle && !isPlayMode ? (
          <Link
            to={quizStatus === 'completed' ? '/wrapped' : '/lobby'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-card-dark hover:bg-[#362C4B] text-off-white text-xs font-display font-bold border-2 border-black rounded-xl shadow-brutal-sm transition-colors"
          >
            <Users className="w-3.5 h-3.5 text-accent-lime stroke-[2.5]" />
            <span>{circle.inviteCode}</span>
            <span className="text-off-white/60">({members.length})</span>
          </Link>
        ) : (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-card-dark text-accent-yellow text-[11px] font-display font-bold uppercase tracking-wider border-2 border-black rounded-lg shadow-brutal-sm rotate-2">
            <Sparkles className="w-3 h-3 stroke-[2.5]" />
            2026
          </span>
        )}
      </div>
    </header>
  );
}
