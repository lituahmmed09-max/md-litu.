import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { ChevronLeft, ChevronRight, Clock, Lock, Trophy, X } from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { formatCurrency, formatLocalTime, normalizeUserProfile, round2, VIP_THRESHOLDS } from '../lib/constants';
import {
  normalizeBet,
  normalizeGameResult,
  normalizeRoundOverride,
  normalizeWalletDoc,
} from '../lib/androidSync';
import {
  colorResultToDots,
  getGameSpecByInterval,
  getRecentClosedPeriods,
  getWingoPeriodInfo,
  resolveWingoOutcome,
  WINGO_GAMES,
} from '../lib/wingoEngine';
import { getTranslations } from '../lib/i18n';
import type {
  BetOrder,
  GameResultDoc,
  LanguageCode,
  PlatformGlobalConfig,
  RoundOverrideDoc,
  UserProfile,
  WingoColor,
  WingoInterval,
  WingoRound,
} from '../types/rwin';

interface WingoArenaProps {
  user: UserProfile;
  globalConfig: PlatformGlobalConfig;
  language: LanguageCode;
  activeInterval: WingoInterval;
  onChangeInterval: (interval: WingoInterval) => void;
}

const STAKE_CHIPS = [10, 50, 100, 500, 1000, 5000];
const MULTIPLIERS = [1, 5, 10, 20, 50, 100];

export const WingoArena: React.FC<WingoArenaProps> = ({
  user,
  globalConfig,
  language,
  activeInterval,
  onChangeInterval,
}) => {
  const t = getTranslations(language);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [overridesMap, setOverridesMap] = useState<Record<string, RoundOverrideDoc>>({});
  const [resultsMap, setResultsMap] = useState<Record<string, GameResultDoc>>({});
  const [myBets, setMyBets] = useState<BetOrder[]>([]);
  const [historyTab, setHistoryTab] = useState<'game' | 'chart' | 'my'>('game');
  const [gameHistoryPage, setGameHistoryPage] = useState(1);
  const [myHistoryPage, setMyHistoryPage] = useState(1);

  // Trade slip state
  const [slipOpen, setSlipOpen] = useState(false);
  const [slipBetType, setSlipBetType] = useState<'COLOR' | 'SIZE' | 'NUMBER'>('COLOR');
  const [slipSelection, setSlipSelection] = useState<string>('GREEN');
  const [stakeAmount, setStakeAmount] = useState<string>('100');
  const [multiplier, setMultiplier] = useState<number>(1);
  const [placingBet, setPlacingBet] = useState(false);
  const [tradeFeedback, setTradeFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  // Result popup state
  const [resultPopup, setResultPopup] = useState<{
    periodId: string;
    number: number;
    size: string;
    colors: WingoColor[];
    outcome: 'won' | 'lost';
    payout: number;
    totalStake: number;
  } | null>(null);

  const settlingBetsRef = useRef<Set<string>>(new Set());
  const popupTimerRef = useRef<number | null>(null);

  // High-precision 250ms clock tick for synchronized UTC countdown
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  const periodInfo = useMemo(() => getWingoPeriodInfo(activeInterval, nowMs), [activeInterval, nowMs]);
  const isBettingLocked = periodInfo.remainingSec <= 5;
  const isRevealWindow = periodInfo.remainingSec <= 3;

  // Real-time listeners: roundOverrides, gameResults, and user's own bets
  useEffect(() => {
    if (!auth.currentUser) return;
    const unsubOverrides = onSnapshot(
      collection(db, 'roundOverrides'),
      (snap) => {
        const next: Record<string, RoundOverrideDoc> = {};
        snap.docs.forEach((d) => {
          const item = normalizeRoundOverride(d.id, d.data() as Record<string, unknown>);
          next[item.roundId] = item;
        });
        setOverridesMap(next);
      },
      (err) => console.warn('roundOverrides listener warning:', err)
    );

    const unsubResults = onSnapshot(
      collection(db, 'gameResults'),
      (snap) => {
        const next: Record<string, GameResultDoc> = {};
        snap.docs.forEach((d) => {
          const item = normalizeGameResult(d.id, d.data() as Record<string, unknown>);
          next[item.roundId] = item;
        });
        setResultsMap(next);
      },
      (err) => console.warn('gameResults listener warning:', err)
    );

    return () => {
      unsubOverrides();
      unsubResults();
    };
  }, []);

  useEffect(() => {
    const uid = user?.uid || auth.currentUser?.uid;
    if (!auth.currentUser || !uid) return;
    const q = query(collection(db, 'bets'), where('userId', '==', uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => normalizeBet(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setMyBets(list);
      },
      (err) => console.warn('bets listener warning:', err)
    );
    return () => unsub();
  }, [user?.uid]);

  // Deterministic 80 closed periods generated immediately + overlaid with real-time roundOverrides & gameResults
  const gameHistoryRows: WingoRound[] = useMemo(() => {
    const closedPeriods = getRecentClosedPeriods(activeInterval, 80, nowMs);
    return closedPeriods.map((p) => {
      const resolved = resolveWingoOutcome(
        p.gameCode,
        p.periodId,
        overridesMap[p.roundId],
        resultsMap[p.roundId]
      );
      return {
        id: resolved.roundId,
        gameCode: resolved.gameCode,
        interval: resolved.interval,
        periodId: resolved.periodId,
        status: 'settled',
        lockedByOwner: resolved.source === 'OWNER_LOCKED',
        number: resolved.winningNumber,
        size: resolved.sizeResult,
        colors: resolved.colors,
        colorResult: resolved.colorResult,
        source: resolved.source,
        proofHash: resolved.proofHash,
        updatedAt: new Date(nowMs).toISOString(),
      };
    });
  }, [activeInterval, nowMs, overridesMap, resultsMap]);

  // Active period preview when <= 3 seconds remaining
  const activePreviewRound: WingoRound = useMemo(() => {
    const resolved = resolveWingoOutcome(
      periodInfo.gameCode,
      periodInfo.periodId,
      overridesMap[periodInfo.roundId],
      resultsMap[periodInfo.roundId]
    );
    return {
      id: resolved.roundId,
      gameCode: resolved.gameCode,
      interval: resolved.interval,
      periodId: resolved.periodId,
      status: isRevealWindow ? 'locked' : 'open',
      lockedByOwner: resolved.source === 'OWNER_LOCKED',
      number: resolved.winningNumber,
      size: resolved.sizeResult,
      colors: resolved.colors,
      colorResult: resolved.colorResult,
      source: resolved.source,
      proofHash: resolved.proofHash,
      updatedAt: new Date(nowMs).toISOString(),
    };
  }, [isRevealWindow, nowMs, overridesMap, periodInfo.gameCode, periodInfo.periodId, periodInfo.roundId, resultsMap]);

  // Settle any pending bets once their period ends
  useEffect(() => {
    const pendingBets = myBets.filter((b) => b.status === 'PENDING');
    if (pendingBets.length === 0) return;

    const currentPeriodByInterval: Record<WingoInterval, string> = {
      '30s': getWingoPeriodInfo('30s', nowMs).periodId,
      '1m': getWingoPeriodInfo('1m', nowMs).periodId,
      '3m': getWingoPeriodInfo('3m', nowMs).periodId,
      '5m': getWingoPeriodInfo('5m', nowMs).periodId,
    };

    for (const bet of pendingBets) {
      const currentPeriod = currentPeriodByInterval[bet.interval];
      if (!bet.periodId || bet.periodId >= currentPeriod) continue;
      if (settlingBetsRef.current.has(bet.id)) continue;

      settlingBetsRef.current.add(bet.id);

      void (async () => {
        try {
          const settledOutcome = await runTransaction(db, async (tx) => {
            const betRef = doc(db, 'bets', bet.id);
            const walletRef = doc(db, 'wallets', user.uid);
            const resultRef = doc(db, 'gameResults', bet.roundId);
            const overrideRef = doc(db, 'roundOverrides', bet.roundId);

            const [bSnap, wSnap, resSnap, ovSnap] = await Promise.all([
              tx.get(betRef),
              tx.get(walletRef),
              tx.get(resultRef),
              tx.get(overrideRef),
            ]);

            if (!bSnap.exists()) return null;
            const currentBet = bSnap.data() as Record<string, unknown>;
            if (
              String(currentBet.status || 'PENDING').toUpperCase() !== 'PENDING' ||
              currentBet.settled === true
            ) {
              return null;
            }

            const ovData = ovSnap.exists()
              ? normalizeRoundOverride(ovSnap.id, ovSnap.data() as Record<string, unknown>)
              : overridesMap[bet.roundId] || null;
            const resData = resSnap.exists()
              ? normalizeGameResult(resSnap.id, resSnap.data() as Record<string, unknown>)
              : resultsMap[bet.roundId] || null;

            const outcome = resolveWingoOutcome(bet.gameCode, bet.periodId, ovData, resData);

            const m = globalConfig.multipliers;
            let winMultiplier = 0;
            const bType = bet.betType.toUpperCase();
            if (bType === 'NUMBER') {
              if (Number(bet.selection) === outcome.winningNumber) {
                winMultiplier = m.number;
              }
            } else if (bType === 'SIZE' || bType === 'BIG_SMALL') {
              if (bet.selection === outcome.sizeResult) {
                winMultiplier = bet.selection === 'BIG' ? m.big : m.small;
              }
            } else if (bType === 'COLOR') {
              if (bet.selection === 'VIOLET' && outcome.colors.includes('VIOLET')) {
                winMultiplier = m.violet;
              } else if (bet.selection === 'GREEN' && outcome.colors.includes('GREEN')) {
                winMultiplier = outcome.colors.includes('VIOLET') ? m.greenViolet : m.green;
              } else if (bet.selection === 'RED' && outcome.colors.includes('RED')) {
                winMultiplier = outcome.colors.includes('VIOLET') ? m.redViolet : m.red;
              }
            }

            const won = winMultiplier > 0;
            const grossPayout = won ? round2(bet.stakeAmount * winMultiplier) : 0;
            const netProfit = won ? round2(grossPayout - bet.stakeAmount) : round2(-bet.stakeAmount);

            const wData = normalizeWalletDoc(
              user.uid,
              wSnap.exists() ? (wSnap.data() as Record<string, unknown>) : {}
            );

            // gameResults/{roundId} only allows create, NEVER update
            if (!resSnap.exists()) {
              tx.set(resultRef, {
                gameCode: outcome.gameCode,
                periodId: outcome.periodId,
                winningNumber: Math.trunc(outcome.winningNumber),
                sizeResult: outcome.sizeResult,
                colorResult: outcome.colorResult,
                verificationHash: outcome.proofHash,
                status: 'SETTLED',
                createdAt: serverTimestamp(),
              });
            }

            tx.update(betRef, {
              grossPayout,
              netProfit,
              winningNumber: Math.trunc(outcome.winningNumber),
              winningSize: outcome.sizeResult,
              winningColor: outcome.colorResult,
              status: won ? 'WON' : 'LOST',
              settled: true,
              updatedAt: serverTimestamp(),
            });

            if (won && grossPayout > 0) {
              const availAfter = round2(wData.availableBalance + grossPayout);
              const totalAfter = round2(availAfter + wData.lockedBalance + wData.vaultBalance);
              const totalProfitAfter = round2(wData.totalProfit + grossPayout);

              if (wSnap.exists()) {
                tx.update(walletRef, {
                  availableBalance: availAfter,
                  totalBalance: totalAfter,
                  totalProfit: totalProfitAfter,
                  updatedAt: serverTimestamp(),
                });
              } else {
                tx.set(walletRef, {
                  userId: user.uid,
                  availableBalance: availAfter,
                  lockedBalance: 0,
                  vaultBalance: 0,
                  totalBalance: totalAfter,
                  totalDeposit: 0,
                  totalWithdrawal: 0,
                  totalProfit: totalProfitAfter,
                  totalLoss: 0,
                  totalBetVolume: 0,
                  withdrawTurnoverRequired: 0,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
              }

              const winTxRef = doc(collection(db, 'transactions'));
              tx.set(winTxRef, {
                userId: user.uid,
                type: 'BET_WIN',
                direction: 'CREDIT',
                amount: grossPayout,
                balanceBefore: wData.totalBalance,
                balanceAfter: totalAfter,
                referenceId: bet.id,
                note: `WinGo ${bet.interval.toUpperCase()} Win (${bet.periodId})`,
                createdAt: serverTimestamp(),
              });
            } else if (wSnap.exists()) {
              tx.update(walletRef, {
                totalLoss: round2(wData.totalLoss + bet.stakeAmount),
                updatedAt: serverTimestamp(),
              });
            }

            return {
              periodId: bet.periodId,
              interval: bet.interval,
              outcome,
              payout: grossPayout,
              stake: bet.stakeAmount,
            };
          });

          if (settledOutcome && settledOutcome.interval === activeInterval) {
            if (popupTimerRef.current) window.clearTimeout(popupTimerRef.current);
            popupTimerRef.current = window.setTimeout(() => {
              setResultPopup({
                periodId: settledOutcome.periodId,
                number: settledOutcome.outcome.winningNumber,
                size: settledOutcome.outcome.sizeResult,
                colors: settledOutcome.outcome.colors,
                outcome: settledOutcome.payout > 0 ? 'won' : 'lost',
                payout: settledOutcome.payout,
                totalStake: settledOutcome.stake,
              });
            }, 900);
          }
        } catch (err) {
          console.warn('Settle bet retry scheduled:', err);
          settlingBetsRef.current.delete(bet.id);
        }
      })();
    }
  }, [activeInterval, globalConfig.multipliers, myBets, nowMs, overridesMap, resultsMap, user.uid]);

  const openSlip = (betType: 'COLOR' | 'SIZE' | 'NUMBER', selection: string) => {
    if (isBettingLocked) return;
    setTradeFeedback(null);
    setSlipBetType(betType);
    setSlipSelection(selection);
    setSlipOpen(true);
  };

  const parsedStake = round2(Math.max(0, Number(stakeAmount) || 0));
  const multInt = Math.max(1, Math.trunc(multiplier));
  const totalBetCost = round2(parsedStake * multInt);

  const activeSlipPayoutRate = useMemo(() => {
    const m = globalConfig.multipliers;
    if (slipBetType === 'NUMBER') return m.number;
    if (slipBetType === 'SIZE') return slipSelection === 'BIG' ? m.big : m.small;
    if (slipSelection === 'VIOLET') return m.violet;
    return slipSelection === 'GREEN' ? m.green : m.red;
  }, [globalConfig.multipliers, slipBetType, slipSelection]);

  const previewPotentialGrossPayout = round2(totalBetCost * activeSlipPayoutRate);

  const handlePlaceTrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBettingLocked) {
      setTradeFeedback({ type: 'error', text: t.betLocked });
      return;
    }
    if (parsedStake <= 0 || totalBetCost <= 0 || multInt < 1) {
      setTradeFeedback({ type: 'error', text: 'Enter a valid stake amount.' });
      return;
    }
    if (user.status === 'suspended') {
      setTradeFeedback({ type: 'error', text: 'Account is suspended.' });
      return;
    }
    if (totalBetCost > user.balance) {
      setTradeFeedback({ type: 'error', text: 'Insufficient wallet balance.' });
      return;
    }

    setPlacingBet(true);
    setTradeFeedback(null);

    try {
      const targetPeriodId = periodInfo.periodId;
      const targetGameCode = periodInfo.gameCode;
      const targetRoundId = `${targetGameCode}_${targetPeriodId.replace(/-/g, '_')}`;
      const mappedBetType = slipBetType === 'SIZE' ? 'BIG_SMALL' : slipBetType;
      const payoutRate = activeSlipPayoutRate;
      if (payoutRate <= 1.0) {
        throw new Error('Invalid payout multiplier.');
      }
      const potentialGrossPayout = round2(totalBetCost * payoutRate);
      const spec = getGameSpecByInterval(activeInterval);

      await runTransaction(db, async (tx) => {
        const walletRef = doc(db, 'wallets', user.uid);
        const userRef = doc(db, 'users', user.uid);
        const [wSnap, uSnap] = await Promise.all([tx.get(walletRef), tx.get(userRef)]);

        const rawUserData = uSnap.exists() ? (uSnap.data() as Record<string, unknown>) : {};
        if (String(rawUserData.status || '').toUpperCase() === 'SUSPENDED') {
          throw new Error('Account is suspended.');
        }

        const wData = normalizeWalletDoc(
          user.uid,
          wSnap.exists() ? (wSnap.data() as Record<string, unknown>) : {}
        );
        const uData = normalizeUserProfile(user.uid, rawUserData, user.email);

        const availBefore = wSnap.exists() ? wData.availableBalance : uData.balance;
        if (availBefore < totalBetCost) {
          throw new Error('Insufficient wallet balance.');
        }

        const availAfter = round2(availBefore - totalBetCost);
        const totalBefore = wSnap.exists() ? wData.totalBalance : availBefore;
        const totalAfter = round2(availAfter + wData.lockedBalance + wData.vaultBalance);
        const volumeAfter = round2((wData.totalBetVolume || 0) + totalBetCost);
        const turnoverAfter = Math.max(0, round2((wData.withdrawTurnoverRequired || 0) - totalBetCost));

        const currentVip = Math.max(0, Math.trunc(Number(rawUserData.vipLevel ?? uData.vipLevel ?? 0)));
        let nextVip = currentVip;
        for (let lvl = 0; lvl < VIP_THRESHOLDS.length; lvl++) {
          if (volumeAfter >= VIP_THRESHOLDS[lvl]) {
            nextVip = Math.max(nextVip, lvl);
          }
        }

        if (wSnap.exists()) {
          tx.update(walletRef, {
            availableBalance: availAfter,
            totalBalance: totalAfter,
            totalBetVolume: volumeAfter,
            withdrawTurnoverRequired: turnoverAfter,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(walletRef, {
            userId: user.uid,
            availableBalance: availAfter,
            lockedBalance: 0,
            vaultBalance: 0,
            totalBalance: totalAfter,
            totalDeposit: 0,
            totalWithdrawal: 0,
            totalProfit: 0,
            totalLoss: 0,
            totalBetVolume: volumeAfter,
            withdrawTurnoverRequired: turnoverAfter,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (uSnap.exists() && nextVip > currentVip) {
          tx.update(userRef, {
            vipLevel: nextVip,
            updatedAt: serverTimestamp(),
          });
        }

        const betRef = doc(collection(db, 'bets'));
        tx.set(betRef, {
          userId: user.uid,
          country: uData.country,
          gameCode: targetGameCode,
          roundId: targetRoundId,
          periodId: targetPeriodId,
          betType: mappedBetType,
          selection: String(slipSelection),
          baseAmount: parsedStake,
          multiplier: multInt,
          stakeAmount: totalBetCost,
          payoutRate,
          potentialGrossPayout,
          grossPayout: 0,
          netProfit: 0,
          status: 'PENDING',
          settled: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const txRef = doc(collection(db, 'transactions'));
        tx.set(txRef, {
          userId: user.uid,
          type: 'BET_STAKE',
          direction: 'DEBIT',
          amount: totalBetCost,
          balanceBefore: totalBefore,
          balanceAfter: totalAfter,
          referenceId: betRef.id,
          note: `${spec.label} • ${targetPeriodId} (${slipSelection})`,
          createdAt: serverTimestamp(),
        });
      });

      setMultiplier(1);
      setSlipOpen(false);
      setTradeFeedback({ type: 'success', text: `Trade placed on ${slipSelection} for ${targetPeriodId}` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Trade failed.';
      setTradeFeedback({ type: 'error', text: msg });
    } finally {
      setPlacingBet(false);
    }
  };

  // Chart rows: include closing round preview when <= 3 seconds remaining
  const chartRows = useMemo(() => {
    if (isRevealWindow) {
      return [activePreviewRound, ...gameHistoryRows.filter((r) => r.id !== activePreviewRound.id)].slice(0, 20);
    }
    return gameHistoryRows.slice(0, 20);
  }, [activePreviewRound, gameHistoryRows, isRevealWindow]);

  // My History: preview closing round result at <= 3s
  const filteredMyBets = useMemo(() => {
    return myBets.map((b) => {
      if (b.status === 'PENDING' && b.roundId === periodInfo.roundId && isRevealWindow) {
        return {
          ...b,
          resultNumber: activePreviewRound.number,
          resultSize: activePreviewRound.size,
          resultColors: activePreviewRound.colors,
        };
      }
      if (b.resultNumber !== undefined && !b.resultColors && b.winningColor) {
        return { ...b, resultColors: colorResultToDots(b.winningColor) };
      }
      return b;
    });
  }, [activePreviewRound, isRevealWindow, myBets, periodInfo.roundId]);

  const totalMyPages = Math.max(1, Math.ceil(filteredMyBets.length / 10));
  const pagedMyBets = filteredMyBets.slice((myHistoryPage - 1) * 10, myHistoryPage * 10);

  const mm = String(Math.floor(periodInfo.remainingSec / 60)).padStart(2, '0');
  const ss = String(periodInfo.remainingSec % 60).padStart(2, '0');
  const activeSpec = getGameSpecByInterval(activeInterval);

  const renderColorDot = (c: WingoColor) => {
    if (c === 'GREEN') return 'bg-[#16A34A]';
    if (c === 'RED') return 'bg-[#DC2626]';
    return 'bg-[#7C3AED]';
  };

  const numberBallClass = (n: number) => {
    if (n === 0) return 'bg-gradient-to-br from-[#DC2626] to-[#7C3AED] text-white';
    if (n === 5) return 'bg-gradient-to-br from-[#16A34A] to-[#7C3AED] text-white';
    if (n % 2 === 1) return 'bg-[#16A34A] text-white';
    return 'bg-[#DC2626] text-white';
  };

  return (
    <div className="space-y-5">
      {/* Interval Switcher */}
      <div className="grid grid-cols-4 gap-2 bg-white p-1.5 rounded-2xl border border-slate-200/80 shadow-xs">
        {WINGO_GAMES.map((m) => {
          const active = activeInterval === m.interval;
          return (
            <button
              key={m.gameCode}
              type="button"
              onClick={() => {
                onChangeInterval(m.interval);
                setGameHistoryPage(1);
                setMyHistoryPage(1);
              }}
              className={`py-2.5 px-2 rounded-xl text-center transition-all ${
                active
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <div className="text-xs font-bold whitespace-nowrap">{m.label}</div>
              <div className={`text-[11px] font-mono ${active ? 'text-[#FACC15]' : 'text-slate-400'}`}>
                {m.shortLabel}
              </div>
            </button>
          );
        })}
      </div>

      {/* Period & Synchronized Countdown Banner */}
      <div
        className="rounded-3xl p-5 sm:p-6 text-slate-950 shadow-sm border border-amber-300/60"
        style={{ background: 'linear-gradient(135deg, #FEF08A 0%, #FACC15 45%, #EAB308 100%)' }}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="text-xs font-bold text-slate-900/75 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              <span>
                {activeSpec.label} · {t.period}
              </span>
            </div>
            <div className="mt-1 text-xl sm:text-2xl font-extrabold font-mono tabular-nums tracking-tight text-slate-950">
              {periodInfo.periodId}
            </div>
            <div className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-slate-900/80">
              <span>Wallet:</span>
              <span className="font-mono tabular-nums font-bold text-slate-950">
                {formatCurrency(user.balance, user.country)}
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:items-end">
            <span className="text-xs font-bold text-slate-900/75">{t.timeRemaining}</span>
            <div className="mt-1.5 flex items-center gap-1.5 font-mono tabular-nums">
              <span className="w-10 h-12 rounded-xl bg-slate-950 text-white text-xl font-bold flex items-center justify-center">
                {mm[0]}
              </span>
              <span className="w-10 h-12 rounded-xl bg-slate-950 text-white text-xl font-bold flex items-center justify-center">
                {mm[1]}
              </span>
              <span className="text-2xl font-extrabold text-slate-950 px-0.5">:</span>
              <span className="w-10 h-12 rounded-xl bg-slate-950 text-white text-xl font-bold flex items-center justify-center">
                {ss[0]}
              </span>
              <span className="w-10 h-12 rounded-xl bg-slate-950 text-white text-xl font-bold flex items-center justify-center">
                {ss[1]}
              </span>
            </div>
          </div>
        </div>
      </div>

      {tradeFeedback && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-semibold border ${
            tradeFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {tradeFeedback.text}
        </div>
      )}

      {/* Main Trading Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Trade Controls */}
        <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200/80 p-5 relative overflow-hidden">
          {isBettingLocked && (
            <div className="absolute inset-0 z-20 bg-white/85 backdrop-blur-xs flex flex-col items-center justify-center p-4 text-center">
              <div className="w-14 h-14 rounded-2xl bg-slate-900 text-[#FACC15] flex items-center justify-center mb-3 shadow-sm">
                <Lock className="w-6 h-6" />
              </div>
              <div className="text-3xl font-extrabold font-mono tabular-nums text-slate-900">
                00:0{periodInfo.remainingSec}
              </div>
              <p className="text-xs font-semibold text-slate-600 mt-1">{t.betLocked}</p>
            </div>
          )}

          {/* Color Buttons (clean, no 2x / 4.5x labels) */}
          <div className="grid grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => openSlip('COLOR', 'GREEN')}
              className="h-12 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-bold text-sm shadow-xs transition-all active:scale-[0.98]"
            >
              {t.green}
            </button>
            <button
              type="button"
              onClick={() => openSlip('COLOR', 'VIOLET')}
              className="h-12 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-bold text-sm shadow-xs transition-all active:scale-[0.98]"
            >
              {t.violet}
            </button>
            <button
              type="button"
              onClick={() => openSlip('COLOR', 'RED')}
              className="h-12 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-sm shadow-xs transition-all active:scale-[0.98]"
            >
              {t.red}
            </button>
          </div>

          {/* 0 - 9 Number Grid (clean spheres, no 9x label below) */}
          <div className="mt-4 grid grid-cols-5 gap-2.5 bg-slate-50/90 p-3.5 rounded-2xl border border-slate-100">
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => openSlip('NUMBER', String(num))}
                className="flex flex-col items-center justify-center py-2 rounded-xl hover:bg-white transition-all active:scale-95"
              >
                <span
                  className={`w-11 h-11 rounded-full font-display font-extrabold text-lg flex items-center justify-center shadow-xs ${numberBallClass(
                    num
                  )}`}
                >
                  {num}
                </span>
              </button>
            ))}
          </div>

          {/* BIG / SMALL Buttons */}
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => openSlip('SIZE', 'BIG')}
              className="h-12 rounded-xl bg-[#EAB308] hover:bg-[#CA8A04] text-slate-950 font-extrabold text-sm tracking-wide shadow-xs transition-all active:scale-[0.98]"
            >
              {t.big.toUpperCase()}
            </button>
            <button
              type="button"
              onClick={() => openSlip('SIZE', 'SMALL')}
              className="h-12 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-sm tracking-wide shadow-xs transition-all active:scale-[0.98]"
            >
              {t.small.toUpperCase()}
            </button>
          </div>
        </div>

        {/* Right: History & Chart */}
        <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200/80 overflow-hidden">
          <div className="grid grid-cols-3 border-b border-slate-100 bg-slate-50/70 p-1.5 gap-1.5">
            {(['game', 'chart', 'my'] as const).map((tabKey) => (
              <button
                key={tabKey}
                type="button"
                onClick={() => setHistoryTab(tabKey)}
                className={`py-2.5 text-xs sm:text-sm font-bold rounded-xl transition-all whitespace-nowrap ${
                  historyTab === tabKey
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200/70'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {tabKey === 'game' ? t.gameHistory : tabKey === 'chart' ? t.chart : t.myHistory}
              </button>
            ))}
          </div>

          <div className="p-4 sm:p-5">
            {historyTab === 'game' && (
              <div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-100 text-xs font-semibold text-slate-500">
                        <th className="py-2.5 pr-3">{t.period}</th>
                        <th className="py-2.5 px-3 text-center">Number</th>
                        <th className="py-2.5 px-3 text-center">Big / Small</th>
                        <th className="py-2.5 pl-3 text-right">Color</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {gameHistoryRows
                        .slice((gameHistoryPage - 1) * 10, gameHistoryPage * 10)
                        .map((row) => (
                          <tr key={row.id} className="hover:bg-slate-50/70">
                            <td className="py-3 pr-3 font-mono tabular-nums text-xs font-semibold text-slate-700">
                              {row.periodId}
                            </td>
                            <td className="py-3 px-3 text-center">
                              <span
                                className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold font-mono ${numberBallClass(
                                  row.number
                                )}`}
                              >
                                {row.number}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-center text-xs font-bold text-slate-800">
                              {row.size === 'BIG' ? t.big : t.small}
                            </td>
                            <td className="py-3 pl-3 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {row.colors.map((c) => (
                                  <span
                                    key={c}
                                    className={`w-3 h-3 rounded-full inline-block ${renderColorDot(c)}`}
                                    title={c}
                                  />
                                ))}
                              </div>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                  <button
                    type="button"
                    disabled={gameHistoryPage <= 1}
                    onClick={() => setGameHistoryPage((p) => Math.max(1, p - 1))}
                    className="h-9 w-9 rounded-xl border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-xs font-mono tabular-nums text-slate-600">
                    Page {gameHistoryPage} / {Math.max(1, Math.ceil(gameHistoryRows.length / 10))}
                  </span>
                  <button
                    type="button"
                    disabled={gameHistoryPage >= Math.max(1, Math.ceil(gameHistoryRows.length / 10))}
                    onClick={() =>
                      setGameHistoryPage((p) =>
                        Math.min(Math.max(1, Math.ceil(gameHistoryRows.length / 10)), p + 1)
                      )
                    }
                    className="h-9 w-9 rounded-xl border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    aria-label="Next page"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {historyTab === 'chart' && (
              <div className="space-y-2.5">
                {chartRows.map((row) => {
                  const isPreview = row.periodId === periodInfo.periodId && isRevealWindow;
                  return (
                    <div
                      key={row.id}
                      className="flex items-center justify-between py-2 px-3 rounded-xl bg-slate-50/70 border border-slate-100"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono tabular-nums text-xs font-semibold text-slate-700">
                          {row.periodId}
                        </span>
                        {isPreview && (
                          <span className="text-[11px] font-bold text-[#CA8A04]">Closing</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => {
                          const hit = row.number === n;
                          return (
                            <span
                              key={n}
                              className={`w-6 h-6 rounded-full text-[11px] font-mono flex items-center justify-center ${
                                hit
                                  ? `${numberBallClass(n)} font-bold shadow-xs`
                                  : 'text-slate-300 bg-white border border-slate-100'
                              }`}
                            >
                              {n}
                            </span>
                          );
                        })}
                      </div>
                      <span className="text-xs font-bold text-slate-700 w-12 text-right">
                        {row.size === 'BIG' ? t.big : t.small}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {historyTab === 'my' && (
              <div>
                <div className="divide-y divide-slate-100">
                  {pagedMyBets.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-400">No trades placed yet.</p>
                  ) : (
                    pagedMyBets.map((b) => (
                      <div key={b.id} className="py-3 flex items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-mono tabular-nums font-bold text-slate-900">
                              {b.periodId}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="font-semibold text-slate-700">
                              {b.interval.toUpperCase()}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="font-bold text-slate-900">{b.selection}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                            {formatLocalTime(b.createdAt, user.country)}
                            {b.resultNumber !== undefined && ` · Result: ${b.resultNumber} (${b.resultSize})`}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div
                            className={`text-xs font-bold font-mono tabular-nums ${
                              b.status === 'WON'
                                ? 'text-[#16A34A]'
                                : b.status === 'LOST'
                                  ? 'text-[#DC2626]'
                                  : 'text-amber-600'
                            }`}
                          >
                            {b.status === 'WON'
                              ? `+${formatCurrency(b.payout, b.country)}`
                              : b.status === 'LOST'
                                ? `-${formatCurrency(b.amount, b.country)}`
                                : b.resultNumber !== undefined
                                  ? `Preview ${b.resultNumber}`
                                  : 'Pending'}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                            Stake {formatCurrency(b.amount, b.country)}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {filteredMyBets.length > 0 && (
                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                    <button
                      type="button"
                      disabled={myHistoryPage <= 1}
                      onClick={() => setMyHistoryPage((p) => Math.max(1, p - 1))}
                      className="h-9 w-9 rounded-xl border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                      aria-label="Previous page"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-xs font-mono tabular-nums text-slate-600">
                      Page {myHistoryPage} / {totalMyPages}
                    </span>
                    <button
                      type="button"
                      disabled={myHistoryPage >= totalMyPages}
                      onClick={() => setMyHistoryPage((p) => Math.min(totalMyPages, p + 1))}
                      className="h-9 w-9 rounded-xl border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                      aria-label="Next page"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Trade Slip Modal */}
      {slipOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handlePlaceTrade}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 p-6 shadow-xl space-y-5"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  WinGo {activeInterval.toUpperCase()} · Select {slipSelection}
                </h3>
                <p className="text-xs text-slate-500 font-mono">Period {periodInfo.periodId}</p>
              </div>
              <button
                type="button"
                onClick={() => setSlipOpen(false)}
                className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Stake Amount ({user.currency})
              </label>
              <input
                type="number"
                min="1"
                step="any"
                required
                value={stakeAmount}
                onChange={(e) => setStakeAmount(e.target.value)}
                className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-mono font-bold text-slate-900 focus:border-[#EAB308] focus:outline-none"
              />
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {STAKE_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setStakeAmount(String(chip))}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-colors ${
                      Number(stakeAmount) === chip
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {formatCurrency(chip, user.country)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Multiplier</label>
              <div className="grid grid-cols-6 gap-1.5">
                {MULTIPLIERS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMultiplier(m)}
                    className={`h-9 rounded-lg text-xs font-mono font-bold transition-colors ${
                      multiplier === m
                        ? 'bg-[#EAB308] text-slate-950'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    x{m}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3.5 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Total Stake</span>
                <span className="font-mono font-bold text-slate-900">
                  {formatCurrency(totalBetCost, user.country)}
                </span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Payout Multiplier</span>
                <span className="font-mono font-semibold">{activeSlipPayoutRate}x</span>
              </div>
              <div className="flex justify-between text-slate-700 font-semibold">
                <span>Potential Gross Payout</span>
                <span className="font-mono text-[#16A34A]">
                  {formatCurrency(previewPotentialGrossPayout, user.country)}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={placingBet || isBettingLocked}
              className="w-full h-12 rounded-xl font-bold text-sm text-slate-950 shadow-sm hover:brightness-95 disabled:opacity-50"
              style={{ background: 'linear-gradient(135deg, #FACC15 0%, #D99B00 100%)' }}
            >
              {placingBet
                ? 'Placing Trade...'
                : `${t.placeTrade} · ${formatCurrency(totalBetCost, user.country)}`}
            </button>
          </form>
        </div>
      )}

      {/* Win / Loss Result Popup */}
      {resultPopup && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-sm w-full bg-white rounded-3xl border border-slate-200 p-6 text-center shadow-xl">
            <div
              className={`w-14 h-14 mx-auto rounded-2xl flex items-center justify-center mb-3 ${
                resultPopup.outcome === 'won' ? 'bg-emerald-100 text-[#16A34A]' : 'bg-slate-100 text-slate-500'
              }`}
            >
              <Trophy className="w-7 h-7" />
            </div>
            <h3 className="text-xl font-extrabold text-slate-900">
              {resultPopup.outcome === 'won' ? 'Congratulations!' : 'Round Settled'}
            </h3>
            <p className="text-xs text-slate-500 font-mono mt-1">Period {resultPopup.periodId}</p>

            <div className="mt-4 flex items-center justify-center gap-3">
              <span
                className={`w-10 h-10 rounded-full font-extrabold text-lg font-mono flex items-center justify-center ${numberBallClass(
                  resultPopup.number
                )}`}
              >
                {resultPopup.number}
              </span>
              <span className="text-sm font-bold text-slate-800">{resultPopup.size}</span>
              <div className="flex gap-1">
                {resultPopup.colors.map((c) => (
                  <span key={c} className={`w-3.5 h-3.5 rounded-full ${renderColorDot(c)}`} />
                ))}
              </div>
            </div>

            <div className="mt-5 rounded-2xl bg-slate-50 border border-slate-100 p-4">
              {resultPopup.outcome === 'won' ? (
                <>
                  <div className="text-xs text-slate-500">Winnings Credited</div>
                  <div className="text-2xl font-extrabold font-mono text-[#16A34A] mt-0.5">
                    +{formatCurrency(resultPopup.payout, user.country)}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xs text-slate-500">Better luck next period</div>
                  <div className="text-lg font-bold font-mono text-slate-700 mt-0.5">
                    Stake {formatCurrency(resultPopup.totalStake, user.country)}
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setResultPopup(null)}
              className="mt-5 w-full h-11 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 transition-colors"
            >
              Continue Trading
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
