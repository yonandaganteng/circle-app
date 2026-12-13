import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Navbar from './components/Navbar';
import { CircleProvider } from './context/CircleContext';
import CreateJoin from './pages/CreateJoin';
import GameRoom from './pages/GameRoom';
import Home from './pages/Home';
import Lobby from './pages/Lobby';
import Wrapped from './pages/Wrapped';

export default function App() {
  return (
    <CircleProvider>
      <BrowserRouter>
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
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </div>
          </div>
        </div>
      </BrowserRouter>
    </CircleProvider>
  );
}
