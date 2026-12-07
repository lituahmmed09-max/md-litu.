import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { Activity, Eye, EyeOff, GripHorizontal, Lock, TrendingUp, X } from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { BRAND_LOGO_URL } from '../lib/constants';
import { normalizeGameResult, normalizeRoundOverride } from '../lib/androidSync';
import {
  analyzeWingoMarketTrend,
  getGameSpecByInterval,
  getRecentClosedPeriods,
  getWingoPeriodInfo,
  resolveWingoOutcome,
  sha256Hex,
  WINGO_GAMES,
} from '../lib/wingoEngine';
import { WingoChipBall } from './WingoBall';
import type { GameResultDoc, RoundOverrideDoc, WingoInterval } from '../types/rwin';

interface SignalOverlayPanelProps {
  activeInterval: WingoInterval;
  onChangeInterval: (interval: WingoInterval) => void;
  authUid?: string | null;
}

const SIGNAL_KEY_HASH = 'cee42f66348418f86141c13ce2a84d1ee3ba65ea2f15154b731c9c6eb1d594a2';
const SESSION_UNLOCK_KEY = 'rwin_signal_panel_unlocked_v1';
const SESSION_START_MS_KEY = 'rwin_signal_session_start_ms_v1';

function readStoredSessionStartMs(isUnlocked: boolean): number {
  if (!isUnlocked) return 0;
  try {
    const raw = Number(sessionStorage.getItem(SESSION_START_MS_KEY) || 0);
    if (Number.isFinite(raw) && raw > 0) return raw;
  } catch {
    // ignore
  }
  return Date.now();
}

export const SignalOverlayPanel: React.FC<SignalOverlayPanelProps> = ({
  activeInterval,
  onChangeInterval,
  authUid,
}) => {
  const [unlocked, setUnlocked] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(SESSION_UNLOCK_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [sessionStartMs, setSessionStartMs] = useState<number>(() =>
    readStoredSessionStartMs(
      (() => {
        try {
          return sessionStorage.getItem(SESSION_UNLOCK_KEY) === '1';
        } catch {
          return false;
        }
      })()
    )
  );
  const [hidden, setHidden] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [accessKeyInput, setAccessKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [keyError, setKeyError] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [resultsMap, setResultsMap] = useState<Record<string, GameResultDoc>>({});
  const [overridesMap, setOverridesMap] = useState<Record<string, RoundOverrideDoc>>({});

  const panelRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x: typeof window !== 'undefined' && window.innerWidth < 420 ? 12 : 18,
    y: 74,
  }));
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({
    dragging: false,
    startX: 0,
    startY: 0,
    origX: 16,
    origY: 74,
  });

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  // Listen to closed gameResults & roundOverrides only when authenticated (never peek active period)
  useEffect(() => {
    if (!authUid || auth.currentUser?.uid !== authUid) {
      setResultsMap({});
      setOverridesMap({});
      return;
    }
    let active = true;

    const unsubResults = onSnapshot(
      collection(db, 'gameResults'),
      (snap) => {
        if (!active || auth.currentUser?.uid !== authUid) return;
        const next: Record<string, GameResultDoc> = {};
        snap.docs.forEach((d) => {
          const item = normalizeGameResult(d.id, d.data() as Record<string, unknown>);
          next[item.roundId] = item;
        });
        setResultsMap(next);
      },
      (err) => {
        if (!active || auth.currentUser?.uid !== authUid) return;
        console.warn('signal gameResults listener warning:', err);
      }
    );

    const unsubOverrides = onSnapshot(
      collection(db, 'roundOverrides'),
      (snap) => {
        if (!active || auth.currentUser?.uid !== authUid) return;
        const next: Record<string, RoundOverrideDoc> = {};
        snap.docs.forEach((d) => {
          const item = normalizeRoundOverride(d.id, d.data() as Record<string, unknown>);
          next[item.roundId] = item;
        });
        setOverridesMap(next);
      },
      (err) => {
        if (!active || auth.currentUser?.uid !== authUid) return;
        console.warn('signal roundOverrides listener warning:', err);
      }
    );

    return () => {
      active = false;
      unsubResults();
      unsubOverrides();
    };
  }, [authUid]);

  const clampPos = useCallback((nx: number, ny: number) => {
    if (typeof window === 'undefined') return { x: nx, y: ny };
    const rect = panelRef.current?.getBoundingClientRect();
    const width = rect?.width || (hidden ? 190 : 258);
    const height = rect?.height || (hidden ? 42 : 260);
    const maxX = Math.max(4, window.innerWidth - width - 4);
    const maxY = Math.max(4, window.innerHeight - Math.min(height, window.innerHeight - 16) - 4);
    return {
      x: Math.min(maxX, Math.max(4, nx)),
      y: Math.min(maxY, Math.max(4, ny)),
    };
  }, [hidden]);

  // Keep panel inside viewport on resize or expand/collapse
  useEffect(() => {
    setPos((prev) => clampPos(prev.x, prev.y));
    const onResize = () => setPos((prev) => clampPos(prev.x, prev.y));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [clampPos, historyOpen, unlocked, hidden]);

  useEffect(() => {
    if (!isDragging) return;

    const handleMove = (e: PointerEvent) => {
      if (!dragRef.current.dragging) return;
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      setPos(clampPos(dragRef.current.origX + dx, dragRef.current.origY + dy));
    };

    const handleEnd = () => {
      dragRef.current.dragging = false;
      setIsDragging(false);
    };

    window.addEventListener('pointermove', handleMove, { passive: true });
    window.addEventListener('pointerup', handleEnd);
    window.addEventListener('pointercancel', handleEnd);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleEnd);
      window.removeEventListener('pointercancel', handleEnd);
    };
  }, [clampPos, isDragging]);

  const startDrag = (e: React.PointerEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, input, select, textarea, a, [data-no-drag="true"]')) {
      return;
    }
    e.preventDefault();
    dragRef.current = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
    setIsDragging(true);
  };

  const periodInfo = useMemo(
    () => getWingoPeriodInfo(activeInterval, nowMs),
    [activeInterval, nowMs]
  );

  const activeSpec = getGameSpecByInterval(activeInterval);
  const stepMs = activeSpec.duration * 1000;
  const periodAnchorMs = useMemo(
    () => Math.floor(nowMs / stepMs) * stepMs + 1000,
    [stepMs, nowMs]
  );

  // Build 48 closed outcomes for market trend analysis (only closed periods — active round is NEVER looked up)
  const closedOutcomes = useMemo(() => {
    const periods = getRecentClosedPeriods(activeInterval, 48, periodAnchorMs);
    return periods.map((p) =>
      resolveWingoOutcome(
        p.gameCode,
        p.periodId,
        overridesMap[p.roundId],
        resultsMap[p.roundId]
      )
    );
  }, [activeInterval, overridesMap, periodAnchorMs, resultsMap]);

  const currentSignal = useMemo(
    () => analyzeWingoMarketTrend(closedOutcomes, periodInfo.periodId),
    [closedOutcomes, periodInfo.periodId]
  );

  // Only show closed rounds that ended AFTER password unlock time (starting from the period running at unlock)
  const trackedClosedRows = useMemo(() => {
    if (!unlocked || !sessionStartMs) return [];
    const currentPeriodStartMs = Math.floor(nowMs / stepMs) * stepMs;
    const rows = [];
    const maxScan = Math.min(20, Math.max(0, closedOutcomes.length - 1));
    for (let i = 0; i < maxScan; i++) {
      const periodEndMs = currentPeriodStartMs - i * stepMs;
      if (periodEndMs <= sessionStartMs) break;
      const actual = closedOutcomes[i];
      const priorWindow = closedOutcomes.slice(i + 1, i + 31);
      const predicted = analyzeWingoMarketTrend(priorWindow, actual.periodId);
      const won = predicted.predictedSize === actual.sizeResult;
      rows.push({
        periodId: actual.periodId,
        shortPeriod: `#${actual.periodId.slice(-5)}`,
        predictedSize: predicted.predictedSize,
        predictedNumber: predicted.predictedNumber,
        actualNumber: actual.winningNumber,
        actualSize: actual.sizeResult,
        won,
      });
    }
    return rows;
  }, [closedOutcomes, nowMs, sessionStartMs, stepMs, unlocked]);

  const winCount = trackedClosedRows.filter((r) => r.won).length;
  const lossCount = trackedClosedRows.length - winCount;

  const handleActivatePanel = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = accessKeyInput.trim();
    if (!cleaned) {
      setKeyError('Enter access key first.');
      return;
    }
    if (sha256Hex(cleaned) === SIGNAL_KEY_HASH) {
      const startNow = Date.now();
      setUnlocked(true);
      setSessionStartMs(startNow);
      setKeyError('');
      setAccessKeyInput('');
      try {
        sessionStorage.setItem(SESSION_UNLOCK_KEY, '1');
        sessionStorage.setItem(SESSION_START_MS_KEY, String(startNow));
      } catch {
        // ignore
      }
    } else {
      setKeyError('Invalid access key.');
    }
  };

  const handleLockPanel = () => {
    setUnlocked(false);
    setSessionStartMs(0);
    setHistoryOpen(false);
    setKeyError('');
    try {
      sessionStorage.removeItem(SESSION_UNLOCK_KEY);
      sessionStorage.removeItem(SESSION_START_MS_KEY);
    } catch {
      // ignore
    }
  };

  if (hidden) {
    return (
      <div
        ref={panelRef}
        onPointerDown={startDrag}
        className="fixed z-[80] select-none touch-none"
        style={{ left: `${pos.x}px`, top: `${pos.y}px` }}
      >
        <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-full bg-[#FBF7EE] border-2 border-[#E4A733] shadow-[0_6px_20px_rgba(15,23,42,0.22)] cursor-grab active:cursor-grabbing">
          <img
            src={BRAND_LOGO_URL}
            alt="RWIN Signal"
            className="w-6 h-6 rounded-full object-cover border border-[#E4A733] pointer-events-none"
          />
          {unlocked ? (
            <div className="flex items-center gap-1.5 text-[11px] font-black">
              <span
                className={
                  currentSignal.predictedSize === 'BIG' ? 'text-[#EA8300]' : 'text-[#0284C7]'
                }
              >
                {currentSignal.predictedSize}
              </span>
              <span className="font-mono text-slate-700">
                #{currentSignal.predictedNumber}
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                {String(periodInfo.remainingSec).padStart(2, '0')}s
              </span>
            </div>
          ) : (
            <span className="text-[11px] font-extrabold text-slate-800">RWIN AI</span>
          )}
          <button
            type="button"
            onClick={() => setHidden(false)}
            className="px-2.5 h-6 rounded-full text-[10px] font-extrabold text-slate-950 shadow-xs"
            style={{ background: 'linear-gradient(180deg, #FFBA2F 0%, #EC8A00 100%)' }}
          >
            OPEN
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={panelRef}
      onPointerDown={startDrag}
      className="fixed z-[80] w-[258px] select-none touch-none cursor-grab active:cursor-grabbing"
      style={{ left: `${pos.x}px`, top: `${pos.y}px` }}
    >
      {/* Main Floating Analyzer Card */}
      <div className="rounded-[20px] bg-[#F7F1E5] border-2 border-[#E4A733] shadow-[0_12px_32px_rgba(15,23,42,0.26)] overflow-hidden">
        {/* Top Bar */}
        <div className="px-3 pt-2.5 pb-2 flex items-center justify-between gap-2 border-b border-[#E7DCC7]">
          <div className="flex items-center gap-2 min-w-0">
            <img
              src={BRAND_LOGO_URL}
              alt="RWIN AI"
              className="w-7 h-7 rounded-full object-cover border border-[#E4A733] shrink-0 pointer-events-none"
            />
            <div className="min-w-0">
              <div className="text-[11px] font-black tracking-tight text-slate-900 truncate flex items-center gap-1">
                <span>RWIN AI SIGNAL</span>
                <GripHorizontal className="w-3 h-3 text-slate-400 shrink-0" />
              </div>
              <div className="text-[9px] font-bold text-[#B45309] leading-none">
                MARKET ANALYZER
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {unlocked && (
              <button
                type="button"
                onClick={handleLockPanel}
                title="Lock Panel"
                className="w-6 h-6 rounded-full bg-[#EAE3D5] hover:bg-[#DFD6C3] text-slate-700 flex items-center justify-center"
              >
                <Lock className="w-3 h-3" />
              </button>
            )}
            <span className="w-6 h-6 rounded-full bg-[#229ED9] text-white flex items-center justify-center shadow-xs">
              <TrendingUp className="w-3.5 h-3.5" />
            </span>
          </div>
        </div>

        {/* Body */}
        {!unlocked ? (
          <form onSubmit={handleActivatePanel} className="p-3 space-y-2.5">
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={accessKeyInput}
                onChange={(e) => {
                  setAccessKeyInput(e.target.value);
                  if (keyError) setKeyError('');
                }}
                placeholder="TYPE ACCESS KEY"
                autoCapitalize="characters"
                autoComplete="off"
                className="w-full h-10 px-8 rounded-xl bg-[#EAE3D5] border border-[#D8CEBC] text-center text-xs font-extrabold tracking-wider text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-[#E4A733]"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                aria-label={showKey ? 'Hide access key' : 'Show access key'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
              >
                {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>

            {keyError && (
              <div className="text-[11px] font-bold text-[#DC2626] text-center">{keyError}</div>
            )}

            <button
              type="submit"
              className="w-full h-9 rounded-xl text-xs font-black tracking-wide text-slate-950 shadow-[0_2px_0_#C47000] active:translate-y-[1px] transition-transform"
              style={{ background: 'linear-gradient(180deg, #FFB82E 0%, #EC8A00 100%)' }}
            >
              ACTIVE PANEL
            </button>

            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setHidden(true)}
                className="h-8 rounded-xl text-[11px] font-black text-slate-950 shadow-[0_2px_0_#C47000]"
                style={{ background: 'linear-gradient(180deg, #FFB82E 0%, #EC8A00 100%)' }}
              >
                HIDE
              </button>
              <button
                type="button"
                onClick={() => setKeyError('Unlock panel first to view history.')}
                className="h-8 rounded-xl text-[11px] font-black text-slate-950 shadow-[0_2px_0_#C47000]"
                style={{ background: 'linear-gradient(180deg, #FFB82E 0%, #EC8A00 100%)' }}
              >
                HISTORY
              </button>
            </div>
          </form>
        ) : (
          <div className="p-3 space-y-2.5">
            {/* Period ID Pill */}
            <div className="rounded-xl bg-[#EAE3D5] border border-[#DBD1BF] py-1.5 px-3 text-center">
              <div className="flex items-center justify-center gap-1.5 text-[9px] font-extrabold tracking-wider text-slate-600 uppercase">
                <span>PERIOD ID</span>
                <span className="text-[#B45309]">· {activeSpec.shortLabel}</span>
              </div>
              <div className="text-sm font-black font-mono text-slate-950 tracking-wide">
                #{periodInfo.periodId.slice(-7)}
              </div>
            </div>

            {/* Signal + Number 2-col Grid */}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-[#EAE3D5] border border-[#DBD1BF] py-2 px-2 flex flex-col items-center justify-center">
                <span className="text-[9px] font-extrabold tracking-wider text-slate-600 uppercase">
                  SIGNAL
                </span>
                <span
                  className={`text-lg font-black tracking-wide mt-0.5 ${
                    currentSignal.predictedSize === 'BIG'
                      ? 'text-[#EA8300]'
                      : 'text-[#0284C7]'
                  }`}
                >
                  {currentSignal.predictedSize}
                </span>
              </div>

              <div className="rounded-xl bg-[#EAE3D5] border border-[#DBD1BF] py-2 px-2 flex flex-col items-center justify-center">
                <span className="text-[9px] font-extrabold tracking-wider text-slate-600 uppercase mb-1">
                  NUMBER
                </span>
                <WingoChipBall number={currentSignal.predictedNumber} size="md" />
              </div>
            </div>

            {/* Timer + Trend Reason */}
            <div className="flex items-center justify-between px-1 text-[11px]">
              <span className="font-black font-mono text-slate-900">
                TIME: {String(periodInfo.remainingSec).padStart(2, '0')}S
              </span>
              <span className="font-bold text-[#92400E] flex items-center gap-1">
                <Activity className="w-3 h-3" />
                {currentSignal.confidence}% Trend
              </span>
            </div>

            {/* Compact Interval Switcher */}
            <div className="grid grid-cols-4 gap-1 bg-[#EAE3D5] p-1 rounded-xl">
              {WINGO_GAMES.map((g) => (
                <button
                  key={g.interval}
                  type="button"
                  onClick={() => onChangeInterval(g.interval)}
                  className={`h-6 rounded-lg text-[10px] font-extrabold transition-colors ${
                    activeInterval === g.interval
                      ? 'bg-[#EC8A00] text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {g.shortLabel}
                </button>
              ))}
            </div>

            {/* Bottom Action Buttons */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setHidden(true)}
                className="h-8 rounded-xl text-[11px] font-black text-slate-950 shadow-[0_2px_0_#C47000] active:translate-y-[1px]"
                style={{ background: 'linear-gradient(180deg, #FFB82E 0%, #EC8A00 100%)' }}
              >
                HIDE
              </button>
              <button
                type="button"
                onClick={() => setHistoryOpen((o) => !o)}
                className="h-8 rounded-xl text-[11px] font-black text-slate-950 shadow-[0_2px_0_#C47000] active:translate-y-[1px]"
                style={{ background: 'linear-gradient(180deg, #FFB82E 0%, #EC8A00 100%)' }}
              >
                {historyOpen ? 'CLOSE HIST' : 'HISTORY'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Live Result History Card (Tracks strictly from unlock period forward) */}
      {unlocked && historyOpen && (
        <div className="mt-2 rounded-[18px] bg-[#FBF7EE] border-2 border-[#E4A733] shadow-[0_12px_32px_rgba(15,23,42,0.28)] overflow-hidden">
          <div className="px-3 py-2 flex items-center justify-between border-b border-[#E7DCC7]">
            <div>
              <div className="text-[11px] font-black tracking-wide text-slate-900">
                LIVE RESULT HISTORY
              </div>
              <div className="text-[9px] font-bold text-slate-500">
                {currentSignal.reason} · {winCount}W / {lossCount}L
              </div>
            </div>
            <button
              type="button"
              onClick={() => setHistoryOpen(false)}
              aria-label="Close Live Result History"
              className="w-6 h-6 rounded-lg bg-red-50 text-[#B91C1C] hover:bg-red-100 flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5 stroke-[2.75]" />
            </button>
          </div>

          <div
            data-no-drag="true"
            className="p-2.5 space-y-1.5 max-h-56 overflow-y-auto cursor-default touch-pan-y"
          >
            {/* Active waiting period */}
            <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-xl bg-amber-100/80 border border-amber-300/70 text-[11px]">
              <span className="font-mono font-bold text-slate-800">
                #{periodInfo.periodId.slice(-5)}
              </span>
              <span
                className={`font-black tracking-wide ${
                  currentSignal.predictedSize === 'BIG' ? 'text-[#EA8300]' : 'text-[#0284C7]'
                }`}
              >
                {currentSignal.predictedSize}
              </span>
              <WingoChipBall number={currentSignal.predictedNumber} size="xs" />
              <span className="px-1.5 h-5 rounded-full text-[9px] font-black bg-[#F59E0B] text-slate-950 flex items-center justify-center shrink-0">
                {String(periodInfo.remainingSec).padStart(2, '0')}S
              </span>
            </div>

            {trackedClosedRows.map((row) => (
              <div
                key={row.periodId}
                className="flex items-center justify-between gap-2 px-2 py-1 rounded-xl bg-[#F4EDE0] text-[11px]"
              >
                <span className="font-mono font-bold text-slate-700">{row.shortPeriod}</span>
                <span
                  className={`font-black tracking-wide ${
                    row.predictedSize === 'BIG' ? 'text-[#EA8300]' : 'text-[#0284C7]'
                  }`}
                >
                  {row.predictedSize}
                </span>
                <WingoChipBall number={row.actualNumber} size="xs" />
                <span
                  className={`w-5 h-5 rounded-full text-[10px] font-black text-white flex items-center justify-center shrink-0 ${
                    row.won ? 'bg-[#16A34A]' : 'bg-[#DC2626]'
                  }`}
                >
                  {row.won ? 'W' : 'L'}
                </span>
              </div>
            ))}

            {trackedClosedRows.length === 0 && (
              <div className="text-[10px] font-semibold text-slate-500 text-center py-1.5">
                Tracking live from #{periodInfo.periodId.slice(-5)} — results appear as periods close.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
