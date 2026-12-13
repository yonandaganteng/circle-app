import { useEffect } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import Navbar from './components/Navbar';
import { CircleProvider } from './context/CircleContext';
import CreateJoin from './pages/CreateJoin';
import GameRoom from './pages/GameRoom';
import Home from './pages/Home';
import Lobby from './pages/Lobby';
import Wrapped from './pages/Wrapped';

function getNormalizedCodeFromSearch(search) {
  const params = new URLSearchParams(search);
  const rawCode = params.get('code');
  if (!rawCode) return '';
  return rawCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

function InviteCodeRedirector() {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const cleanCode = getNormalizedCodeFromSearch(location.search);
    if (
      cleanCode &&
      location.pathname !== '/start' &&
      location.pathname !== '/wrapped'
    ) {
      navigate(`/start?code=${encodeURIComponent(cleanCode)}`, { replace: true });
    }
  }, [location.pathname, location.search, navigate]);

  return null;
}

function CatchAllRedirect() {
  const location = useLocation();
  const cleanCode = getNormalizedCodeFromSearch(location.search);

  if (cleanCode) {
    return (
      <Navigate to={`/start?code=${encodeURIComponent(cleanCode)}`} replace />
    );
  }

  return <Navigate to="/" replace />;
}

export default function App() {
  return (
    <CircleProvider>
      <BrowserRouter>
        <InviteCodeRedirector />
        <div className="min-h-screen desktop-grid-backdrop flex flex-col">
          {/* Ambient desktop-only framing accents */}
          <div className="flex-1 flex flex-col">
            <Navbar />
            <div className="flex-1">
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/start" element={<CreateJoin />} />
                <Route path="/lobby" element={<Lobby />} />
                <Route path="/play" element={<GameRoom />} />
                <Route path="/wrapped" element={<Wrapped />} />
                <Route path="*" element={<CatchAllRedirect />} />
              </Routes>
            </div>
          </div>
        </div>
      </BrowserRouter>
    </CircleProvider>
  );
}
