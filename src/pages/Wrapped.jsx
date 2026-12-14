import confetti from 'canvas-confetti';
import { toPng } from 'html-to-image';
import {
  Check,
  ChevronDown,
  Clock,
  Download,
  Eye,
  Link as LinkIcon,
  Loader2,
  RotateCcw,
  Share2,
  Sparkles,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import MemberAvatar from '../components/MemberAvatar';
import StickerBadge from '../components/StickerBadge';
import WrappedCard from '../components/WrappedCard';
import {
  computeWrappedResults,
  decodeWrappedSharePayload,
  useCircle,
} from '../context/CircleContext';
import {
  fetchWrappedByInviteCode,
  subscribeToSessionVotes,
} from '../services/voteService';

function dataUrlToPngFile(dataUrl, filename) {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/:(.*?);/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], filename, { type: mimeType });
}

function triggerPngDownload(dataUrl, filename) {
  const link = document.createElement('a');
  link.download = filename;
  link.href = dataUrl;
  link.click();
}

// Direct REST fetch for raw session votes so per-member X/10 progress is accurate
async function fetchRawVotesForSession(sessionId) {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseKey || !sessionId) return null;

  const url = `${supabaseUrl}/rest/v1/votes?session_id=eq.${encodeURIComponent(
    sessionId
  )}&select=id,voter_member_id,question_id`;

  const res = await fetch(url, {
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
    },
  });

  if (!res.ok) return null;
  const rows = await res.json();
  return Array.isArray(rows) ? rows : null;
}

export default function Wrapped() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    circle,
    members,
    currentMember,
    session,
    sessionVotes,
    isSupabaseMode,
    persistenceMode,
    isRestoringSession,
    wrappedResults,
    startQuiz,
    refreshWrappedStats,
  } = useCircle();

  const [exportAction, setExportAction] = useState(null);
  const isExporting = exportAction !== null;
  const [toast, setToast] = useState('');
  const [isReceiptOpen, setIsReceiptOpen] = useState(false);
  const [forceRevealed, setForceRevealed] = useState(false);
  const [rawSessionVotes, setRawSessionVotes] = useState([]);
  const [codeFetchState, setCodeFetchState] = useState({
    code: '',
    data: null,
    error: '',
  });
  const hasCelebratedRef = useRef(false);
  const wrappedCardRef = useRef(null);

  const urlCode = (searchParams.get('code') || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);

  const activeCircleCode = (
    urlCode ||
    circle?.invite_code ||
    circle?.inviteCode ||
    wrappedResults?.inviteCode ||
    ''
  )
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);

  const shouldFetchByCode = Boolean(activeCircleCode && isSupabaseMode);
  const isCodeFetchDone = codeFetchState.code === activeCircleCode;
  const isLoadingCodeWrapped =
    Boolean(urlCode) && shouldFetchByCode && !isCodeFetchDone;
  const codeWrappedData =
    shouldFetchByCode && isCodeFetchDone ? codeFetchState.data : null;
  const codeLoadError =
    shouldFetchByCode && isCodeFetchDone ? codeFetchState.error : '';

  const resolvedSessionId =
    session?.id || codeWrappedData?.sessionId || wrappedResults?.sessionId;

  // Load & live-sync Wrapped stats + raw per-member votes from Supabase
  useEffect(() => {
    if (!shouldFetchByCode) {
      return undefined;
    }

    let active = true;
    let unsubscribeVotes = null;

    const syncAllLiveData = async () => {
      try {
        const stats = await fetchWrappedByInviteCode(activeCircleCode);
        if (!active) return;

        setCodeFetchState({
          code: activeCircleCode,
          data: stats,
          error: stats
            ? ''
            : `Hasil Wrapped untuk kode "${activeCircleCode}" belum ditemukan atau belum ada vote.`,
        });

        const targetSessionId = session?.id || stats?.sessionId;
        if (targetSessionId) {
          const rows = await fetchRawVotesForSession(targetSessionId);
          if (active && Array.isArray(rows)) {
            setRawSessionVotes(rows);
          }

          if (!unsubscribeVotes) {
            unsubscribeVotes = subscribeToSessionVotes(targetSessionId, () => {
              syncAllLiveData();
              if (!urlCode && typeof refreshWrappedStats === 'function') {
                refreshWrappedStats();
              }
            });
          }
        }
      } catch (err) {
        if (!active) return;
        console.error('[CIRCLE?!] Failed to sync Wrapped:', err);
        setCodeFetchState({
          code: activeCircleCode,
          data: null,
          error:
            err?.message || 'Gagal memuat data Wrapped dari Supabase.',
        });
      }
    };

    syncAllLiveData();
    // Auto-poll every 2.5 seconds so UI updates automatically without manual refresh
    const pollTimer = setInterval(syncAllLiveData, 2500);

    return () => {
      active = false;
      clearInterval(pollTimer);
      if (unsubscribeVotes) unsubscribeVotes();
    };
  }, [
    shouldFetchByCode,
    activeCircleCode,
    session?.id,
    urlCode,
    refreshWrappedStats,
  ]);

  // Fallback support for legacy ?data= links when ?code= is not provided
  const legacySharedData = useMemo(() => {
    if (urlCode) return null;
    const token = searchParams.get('data');
    if (!token) return null;
    const decoded = decodeWrappedSharePayload(token);
    if (!decoded) return null;
    return computeWrappedResults(decoded.circle, decoded.members, decoded.votes);
  }, [urlCode, searchParams]);

  // Keep active user's multiplayer Wrapped results synced with PostgreSQL RPC get_wrapped_stats()
  useEffect(() => {
    if (
      urlCode ||
      legacySharedData ||
      !isSupabaseMode ||
      persistenceMode !== 'supabase' ||
      !resolvedSessionId
    ) {
      return;
    }
    refreshWrappedStats();
  }, [
    urlCode,
    legacySharedData,
    isSupabaseMode,
    persistenceMode,
    resolvedSessionId,
    sessionVotes?.length,
    rawSessionVotes.length,
    refreshWrappedStats,
  ]);

  const rawResults = codeWrappedData || legacySharedData || wrappedResults;

  // Normalize member list so WrappedCard always receives all circle members
  const activeResults = useMemo(() => {
    if (!rawResults) return null;

    const existingMembers =
      rawResults.members ||
      rawResults.circleMembers ||
      rawResults.memberRankings ||
      rawResults.leaderboard ||
      (Array.isArray(members) && members.length > 0 ? members : null);

    if (existingMembers && existingMembers.length > 0) {
      return {
        ...rawResults,
        members: existingMembers,
      };
    }

    const derivedMap = new Map();
    (rawResults.questionOutcomes || []).forEach(({ winner }) => {
      if (winner?.nickname && !derivedMap.has(winner.id || winner.nickname)) {
        derivedMap.set(winner.id || winner.nickname, winner);
      }
    });

    return {
      ...rawResults,
      members: Array.from(derivedMap.values()),
    };
  }, [rawResults, members]);

  // Compute real-time completion progress per member (10 questions total)
  const memberProgressList = useMemo(() => {
    const squad =
      Array.isArray(members) && members.length > 0
        ? members
        : Array.isArray(activeResults?.members)
          ? activeResults.members
          : [];

    const combinedVotes = [
      ...(Array.isArray(rawSessionVotes) ? rawSessionVotes : []),
      ...(Array.isArray(sessionVotes) ? sessionVotes : []),
    ];

    const questionsByMember = new Map();
    combinedVotes.forEach((v) => {
      const voterId =
        v.voter_member_id ||
        v.voterMemberId ||
        v.voter_id ||
        v.voterId ||
        v.member_id ||
        v.memberId;
      const qId = v.question_id || v.questionId || v.round || v.index;
      if (!voterId) return;
      if (!questionsByMember.has(voterId)) {
        questionsByMember.set(voterId, new Set());
      }
      questionsByMember
        .get(voterId)
        .add(
          qId != null ? String(qId) : `v_${questionsByMember.get(voterId).size}`
        );
    });

    return squad.map((m) => {
      const answeredCount = questionsByMember.get(m.id)?.size || 0;
      const clampedCount = Math.min(answeredCount, 10);
      return {
        ...m,
        answeredCount: clampedCount,
        isDone: clampedCount >= 10,
      };
    });
  }, [members, activeResults, rawSessionVotes, sessionVotes]);

  const completedCount = memberProgressList.filter((m) => m.isDone).length;
  const totalSquadCount = memberProgressList.length;

  const isHost = Boolean(
    currentMember?.is_host ||
      currentMember?.isHost ||
      currentMember?.role === 'host' ||
      (circle?.created_by &&
        (currentMember?.user_id === circle.created_by ||
          currentMember?.userId === circle.created_by)) ||
      (memberProgressList[0]?.id &&
        currentMember?.id === memberProgressList[0].id)
  );

  // Show Waiting Room only while at least one squad member still has < 10 votes
  const isWaitingForSquad =
    !urlCode &&
    !legacySharedData &&
    !forceRevealed &&
    isSupabaseMode &&
    persistenceMode === 'supabase' &&
    totalSquadCount > 1 &&
    completedCount < totalSquadCount;

  useEffect(() => {
    if (!activeResults || isWaitingForSquad || hasCelebratedRef.current) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    hasCelebratedRef.current = true;
    const colors = ['#B7F36B', '#9A78F5', '#FF8B68', '#FFD66B'];
    const timer = setTimeout(() => {
      confetti({
        particleCount: 70,
        spread: 68,
        origin: { y: 0.6 },
        colors,
      });
    }, 220);

    return () => clearTimeout(timer);
  }, [activeResults, isWaitingForSquad]);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? '' : curr));
    }, 2400);
  };

  if ((isRestoringSession || isLoadingCodeWrapped) && !activeResults) {
    return (
      <main className="w-full max-w-md mx-auto px-4 pt-12 pb-12">
        <div className="brutal-card p-6 text-center space-y-3">
          <Loader2 className="w-7 h-7 mx-auto text-accent-lime animate-spin" />
          <h1 className="font-display font-extrabold text-xl text-off-white">
            Loading your Wrapped receipt...
          </h1>
          <p className="text-xs text-off-white/70">
            Fetching your circle&apos;s chaos statistics.
          </p>
        </div>
      </main>
    );
  }

  // Waiting Room until all squad members complete all 10 questions
  if (isWaitingForSquad) {
    return (
      <main className="w-full max-w-md mx-auto px-4 pt-6 pb-14 space-y-5">
        <section className="text-center space-y-2">
          <StickerBadge color="yellow" rotate={-2} size="sm" icon={Clock}>
            WAITING FOR SQUAD ({completedCount}/{totalSquadCount})
          </StickerBadge>
          <h1 className="font-display font-extrabold text-2xl sm:text-[28px] text-off-white">
            Hold up! Still cooking...
          </h1>
          <p className="text-xs sm:text-sm text-off-white/75">
            Your Wrapped card unlocks automatically once everyone finishes voting
            on all 10 questions.
          </p>
        </section>

        <section className="brutal-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-display font-extrabold text-xs uppercase tracking-wider text-off-white/80">
              LIVE VOTING PROGRESS
            </span>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-display font-bold text-accent-lime">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Syncing live</span>
            </span>
          </div>

          <ul className="space-y-2">
            {memberProgressList.map((member) => (
              <li
                key={member.id}
                className="flex items-center justify-between gap-3 p-2.5 bg-canvas-dark border-2 border-black rounded-xl"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <MemberAvatar member={member} size="xs" />
                  <span className="font-display font-bold text-xs text-off-white truncate">
                    {member.nickname}
                    {member.id === currentMember?.id ? ' (You)' : ''}
                  </span>
                </div>

                {member.isDone ? (
                  <span className="px-2.5 py-1 bg-accent-lime text-black font-display font-extrabold text-[10px] uppercase tracking-wider border border-black rounded-lg shrink-0">
                    DONE ✓
                  </span>
                ) : (
                  <span className="px-2.5 py-1 bg-accent-yellow/20 text-accent-yellow font-display font-extrabold text-[10px] uppercase tracking-wider border border-accent-yellow/40 rounded-lg shrink-0">
                    {member.answeredCount}/10
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-2 text-center">
          <button
            type="button"
            onClick={() => setForceRevealed(true)}
            className="brutal-btn w-full py-3 px-4 bg-card-dark hover:bg-[#362C4B] text-off-white font-display font-bold text-xs rounded-2xl flex items-center justify-center gap-2"
          >
            <Eye className="w-4 h-4 text-accent-yellow stroke-[2.5]" />
            <span>
              {isHost
                ? 'Reveal Result Now (Skip Waiting)'
                : 'Peek Current Result Anyway'}
            </span>
          </button>
          <p className="text-[11px] text-off-white/55">
            {isHost
              ? 'Host control: unlock early if someone went AFK.'
              : 'Results will unlock automatically the second everyone hits 10/10!'}
          </p>
        </section>
      </main>
    );
  }

  if (!activeResults) {
    return (
      <main className="w-full max-w-md mx-auto px-4 pt-8 pb-12">
        <div className="brutal-card p-6 text-center space-y-4">
          <StickerBadge color="yellow" rotate={-2} size="sm" icon={Sparkles}>
            NO WRAPPED YET
          </StickerBadge>
          <h1 className="font-display font-extrabold text-2xl text-off-white">
            {urlCode ? `Circle #${urlCode}` : 'Finish a Chaos Quiz first!'}
          </h1>
          <p className="text-sm text-off-white/75">
            {codeLoadError ||
              'Create or join a circle and vote through all 10 questions to unlock your 9:16 Wrapped Story Card.'}
          </p>
          <button
            type="button"
            onClick={() =>
              navigate(urlCode ? `/start?code=${urlCode}` : '/start')
            }
            className="brutal-btn w-full py-3 bg-accent-lime text-black font-display font-extrabold rounded-2xl"
          >
            {urlCode ? `Join Circle ${urlCode}` : 'Start Your Circle'}
          </button>
        </div>
      </main>
    );
  }

  const renderWrappedPngDataUrl = async () => {
    const cardNode =
      wrappedCardRef.current || document.getElementById('wrapped-export-card');
    if (!cardNode) return null;

    if (document.fonts?.ready) {
      await document.fonts.ready;
    }

    const exportOptions = {
      width: 360,
      height: 640,
      pixelRatio: 3,
      backgroundColor: '#211B2E',
      style: {
        margin: '0',
      },
    };

    try {
      return await toPng(cardNode, exportOptions);
    } catch {
      return await toPng(cardNode, {
        ...exportOptions,
        skipFonts: true,
      });
    }
  };

  const getWrappedFilename = () => {
    const slug = (activeResults.inviteCode || 'circle').toLowerCase();
    return `circle-${slug}-wrapped-2026.png`;
  };

  const handleDownloadPng = async () => {
    if (isExporting) return;

    setExportAction('download');
    try {
      const dataUrl = await renderWrappedPngDataUrl();
      if (!dataUrl) return;
      triggerPngDownload(dataUrl, getWrappedFilename());
      showToast('Story PNG (1080x1920) saved!');
    } catch {
      showToast('Export failed — try screenshot!');
    } finally {
      setExportAction(null);
    }
  };

  const handleNativeShare = async () => {
    if (isExporting) return;

    setExportAction('share');
    try {
      const dataUrl = await renderWrappedPngDataUrl();
      if (!dataUrl) return;

      const filename = getWrappedFilename();
      const file = dataUrlToPngFile(dataUrl, filename);
      const shareData = {
        files: [file],
        title: 'CIRCLE?! 2026 Wrapped',
        text: 'Cek statistik chaos circle kita di CIRCLE?!',
      };

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.canShare === 'function' &&
        typeof navigator.share === 'function' &&
        navigator.canShare(shareData)
      ) {
        try {
          await navigator.share(shareData);
          showToast('Wrapped card shared!');
          return;
        } catch (err) {
          if (err?.name === 'AbortError') {
            return;
          }
        }
      }

      triggerPngDownload(dataUrl, filename);
      showToast('Story PNG (1080x1920) saved!');
    } catch {
      showToast('Export failed — try screenshot!');
    } finally {
      setExportAction(null);
    }
  };

  const handleCopyShareLink = async () => {
    const activeInviteCode = (
      activeResults?.inviteCode ||
      circle?.invite_code ||
      circle?.inviteCode ||
      urlCode ||
      ''
    )
      .trim()
      .toUpperCase();
    const activeCircleName =
      activeResults?.circleName || circle?.name || 'Circle Kita';

    const shareTargetUrl = activeInviteCode
      ? `${window.location.origin}/wrapped?code=${activeInviteCode}`
      : window.location.href;
    const shareMessage = `Cek hasil CIRCLE?! Wrapped untuk "${activeCircleName}"! 🔥\n${shareTargetUrl}`;

    try {
      await navigator.clipboard.writeText(shareMessage);
      showToast('Share link copied for WhatsApp!');
    } catch {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = shareMessage;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
        showToast('Share link copied for WhatsApp!');
      } catch {
        showToast('Could not copy link');
      }
    }
  };

  const handleReplay = async () => {
    setForceRevealed(false);
    await startQuiz(true);
    navigate('/play');
  };

  return (
    <main className="w-full max-w-md mx-auto px-4 pt-3 pb-14 space-y-6">
      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 bg-accent-lime text-black font-display font-extrabold text-xs uppercase tracking-wider border-2 border-black rounded-xl shadow-brutal flex items-center gap-2 animate-pop-in">
          <Check className="w-4 h-4 stroke-[3]" />
          <span>{toast}</span>
        </div>
      )}

      {/* Header */}
      <section className="text-center space-y-1.5">
        <StickerBadge color="lime" rotate={-2} size="sm" icon={Sparkles}>
          YOUR RECEIPT IS READY
        </StickerBadge>
        <h1 className="font-display font-extrabold text-2xl sm:text-[28px] text-off-white">
          Drop this on IG Stories.
        </h1>
      </section>

      {/* 9:16 Instagram Story Exportable Card (360x640 -> 1080x1920 @ 3x) */}
      <section className="animate-pop-in -mx-4 sm:mx-0 flex justify-center overflow-x-auto">
        <div className="rounded-[24px] ring-1 ring-white/15 overflow-hidden shrink-0">
          <WrappedCard ref={wrappedCardRef} data={activeResults} />
        </div>
      </section>

      {/* Primary Export & Share Buttons */}
      <section className="space-y-3">
        <button
          type="button"
          onClick={handleNativeShare}
          disabled={isExporting}
          className="brutal-btn w-full py-3.5 px-4 bg-accent-lime text-black font-display font-extrabold text-sm rounded-2xl flex items-center justify-center gap-2 disabled:opacity-70"
        >
          {exportAction === 'share' ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin stroke-[2.5]" />
              <span>Preparing Card...</span>
            </>
          ) : (
            <>
              <Share2 className="w-4 h-4 stroke-[2.5]" />
              <span>Share Story Card</span>
            </>
          )}
        </button>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleDownloadPng}
            disabled={isExporting}
            className="brutal-btn w-full py-3 px-4 bg-card-dark hover:bg-[#362C4B] text-off-white font-display font-bold text-xs rounded-2xl flex items-center justify-center gap-1.5 disabled:opacity-70"
          >
            {exportAction === 'download' ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin stroke-[2.5]" />
                <span>Exporting...</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5 text-accent-lime stroke-[2.5]" />
                <span>Download PNG</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleCopyShareLink}
            className="brutal-btn w-full py-3 px-4 bg-accent-purple text-black font-display font-extrabold text-xs rounded-2xl flex items-center justify-center gap-1.5"
          >
            <LinkIcon className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Copy Share Link</span>
          </button>
        </div>
      </section>

      {/* Replay / Back Navigation */}
      {circle &&
        !legacySharedData &&
        (!urlCode ||
          (circle.invite_code || circle.inviteCode || '').toUpperCase() ===
            urlCode) && (
        <section className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleReplay}
            className="brutal-btn py-2.5 px-3 bg-card-dark hover:bg-[#362C4B] text-off-white font-display font-bold text-xs rounded-xl flex items-center justify-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5 text-accent-yellow stroke-[2.5]" />
            <span>Replay Quiz</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/lobby')}
            className="brutal-btn py-2.5 px-3 bg-card-dark hover:bg-[#362C4B] text-off-white font-display font-bold text-xs rounded-xl flex items-center justify-center gap-1.5"
          >
            <Users className="w-3.5 h-3.5 text-accent-lime stroke-[2.5]" />
            <span>Back to Lobby</span>
          </button>
        </section>
      )}

      {/* Collapsible Full 10-Question Breakdown Receipt */}
      {activeResults.questionOutcomes?.length > 0 && (
        <section className="brutal-card overflow-hidden">
          <button
            type="button"
            onClick={() => setIsReceiptOpen((prev) => !prev)}
            aria-expanded={isReceiptOpen}
            className="w-full p-5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.03] transition-colors"
          >
            <div className="min-w-0">
              <h2 className="font-display font-extrabold text-sm uppercase tracking-wider text-off-white">
                Full Roast Receipt ({activeResults.answeredCount}/10)
              </h2>
              <p className="text-[11px] font-display font-bold text-accent-yellow mt-0.5">
                MVP: {activeResults.mvpMember?.nickname || '-'} • Tap to{' '}
                {isReceiptOpen ? 'hide' : 'view'} details
              </p>
            </div>

            <div className="w-8 h-8 rounded-xl bg-canvas-dark border-2 border-black flex items-center justify-center shrink-0">
              <ChevronDown
                className={`w-4 h-4 text-accent-lime stroke-[2.5] transition-transform duration-200 ${
                  isReceiptOpen ? 'rotate-180' : ''
                }`}
              />
            </div>
          </button>

          {isReceiptOpen && (
            <div className="px-5 pb-5 pt-1 border-t border-white/10">
              <ul className="space-y-2 mt-3">
                {activeResults.questionOutcomes.map(({ question, winner }) => (
                  <li
                    key={question.id}
                    className="flex items-center justify-between gap-3 p-2.5 bg-canvas-dark border-2 border-black rounded-xl"
                  >
                    <div className="min-w-0">
                      <p className="font-display font-bold text-xs text-accent-lime uppercase tracking-wide truncate">
                        {question.awardEmoji} {question.awardTitle}
                      </p>
                      <p className="text-[11px] text-off-white/70 truncate mt-0.5">
                        {question.prompt}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-display font-bold text-xs text-off-white">
                        {winner.nickname}
                      </span>
                      <MemberAvatar member={winner} size="xs" />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
