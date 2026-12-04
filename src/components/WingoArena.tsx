import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  where,
} from 'firebase/firestore';
import { ChevronLeft, ChevronRight, Clock, Lock, Trophy, X } from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  deterministicNumberForPeriod,
  formatCurrency,
  formatLocalTime,
  getColorsForNumber,
  getSizeForNumber,
  getUtcPeriodInfo,
  normalizeUserProfile,
  VIP_TIERS,
  WINGO_MARKETS,
} from '../lib/constants';
import { getTranslations } from '../lib/i18n';
import type {
  BetOrder,
  LanguageCode,
  PlatformGlobalConfig,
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
  const [rounds, setRounds] = useState<WingoRound[]>([]);
  const [myBets, setMyBets] = useState<BetOrder[]>([]);
  const [historyTab, setHistoryTab] = useState<'game' | 'chart' | 'my'>('game');
  const [myHistoryPage, setMyHistoryPage] = useState(1);

  // Trade slip state
  const [slipOpen, setSlipOpen] = useState(false);
  const [slipBetType, setSlipBetType] = useState<'COLOR' | 'SIZE' | 'NUMBER'>('COLOR');
  const [slipSelection, setSlipSelection] = useState<string>('GREEN');
  const [stakeAmount, setStakeAmount] = useState<string>('100');
  const [multiplier, setMultiplier] = useState<number>(1);
  const [placingBet, setPlacingBet] = useState(false);
  const [tradeFeedback, setTradeFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  // Result popup state (shown 1-2s after round timer completes)
  const [resultPopup, setResultPopup] = useState<{
    periodId: string;
    number: number;
    size: string;
    colors: WingoColor[];
    outcome: 'won' | 'lost';
    payout: number;
    totalStake: number;
  } | null>(null);

  const resolvingRoundsRef = useRef<Set<string>>(new Set());
  const settlingBetsRef = useRef<Set<string>>(new Set());
  const lastFinishedPeriodRef = useRef<string | null>(null);
  const popupTimerRef = useRef<number | null>(null);

  // High-precision 250ms clock tick for smooth synchronized countdown
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  const periodInfo = useMemo(() => getUtcPeriodInfo(activeInterval, nowMs), [activeInterval, nowMs]);
  const isBettingLocked = periodInfo.remainingSec <= 5;
  const isRevealWindow = periodInfo.remainingSec <= 3;

  // Listen to WinGo rounds for active interval
  useEffect(() => {
    if (!auth.currentUser) return;
    const q = query(
      collection(db, 'wingoRounds'),
      where('interval', '==', activeInterval),
      orderBy('periodId', 'desc'),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: WingoRound[] = snap.docs.map((d) => d.data() as WingoRound);
        setRounds(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'wingoRounds')
    );
    return () => unsub();
  }, [activeInterval]);

  // Listen to user's own bets
  useEffect(() => {
    const uid = user?.uid || auth.currentUser?.uid;
    if (!auth.currentUser || !uid) return;
    const q = query(
      collection(db, 'bets'),
      where('uid', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: BetOrder[] = snap.docs.map((d) => d.data() as BetOrder);
        setMyBets(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'bets')
    );
    return () => unsub();
  }, [user?.uid]);

  const roundsById = useMemo(() => {
    const map: Record<string, WingoRound> = {};
    for (const r of rounds) {
      map[r.id] = r;
    }
    return map;
  }, [rounds]);

  // Resolve current round into Firestore at <= 3s (preserving any Owner pre-locked result!)
  const ensureRoundResolved = useCallback(
    async (interval: WingoInterval, periodId: string, markSettled: boolean) => {
      const roundId = `${interval}_${periodId}`;
      const key = `${roundId}_${markSettled ? 's' : 'p'}`;
      if (resolvingRoundsRef.current.has(key)) return;
      resolvingRoundsRef.current.add(key);

      try {
        const roundRef = doc(db, 'wingoRounds', roundId);
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(roundRef);
          const now = new Date().toISOString();

          if (snap.exists()) {
            const existing = snap.data() as WingoRound;
            // NEVER overwrite an owner-locked outcome's number/size/colors
            if (markSettled && existing.status !== 'settled') {
              tx.update(roundRef, {
                status: 'settled',
                settledAt: now,
                updatedAt: now,
              });
            }
            return;
          }

          const num = deterministicNumberForPeriod(periodId, interval);
          const newRound: WingoRound = {
            id: roundId,
            interval,
            periodId,
            status: markSettled ? 'settled' : 'locked',
            lockedByOwner: false,
            number: num,
            size: getSizeForNumber(num),
            colors: getColorsForNumber(num),
            ...(markSettled ? { settledAt: now } : {}),
            updatedAt: now,
          };
          tx.set(roundRef, newRound);
        });
      } catch (err) {
        console.warn('Round resolution skipped/retried:', err);
        resolvingRoundsRef.current.delete(key);
      }
    },
    []
  );

  // Trigger resolution at <= 3s and settle previous period right when timer rolls over
  useEffect(() => {
    const currentId = periodInfo.periodId;
    if (isRevealWindow) {
      void ensureRoundResolved(activeInterval, currentId, periodInfo.remainingSec <= 1);
    }

    // Detect transition to a new period -> ensure previous period is marked settled
    const prevInfo = getUtcPeriodInfo(activeInterval, nowMs - periodInfo.durationSec * 1000);
    if (lastFinishedPeriodRef.current !== prevInfo.periodId) {
      const prevRoundId = `${activeInterval}_${prevInfo.periodId}`;
      const prevRound = roundsById[prevRoundId];
      if (!prevRound || prevRound.status !== 'settled') {
        void ensureRoundResolved(activeInterval, prevInfo.periodId, true);
      }
      lastFinishedPeriodRef.current = prevInfo.periodId;
    }
  }, [activeInterval, ensureRoundResolved, isRevealWindow, nowMs, periodInfo, roundsById]);

  // Settle any pending bets once their round is settled (or past its end time)
  useEffect(() => {
    const pendingBets = myBets.filter((b) => b.status === 'pending');
    if (pendingBets.length === 0) return;

    const currentRoundInfoByInterval: Record<WingoInterval, string> = {
      '30s': getUtcPeriodInfo('30s', nowMs).periodId,
      '1m': getUtcPeriodInfo('1m', nowMs).periodId,
      '3m': getUtcPeriodInfo('3m', nowMs).periodId,
      '5m': getUtcPeriodInfo('5m', nowMs).periodId,
    };

    for (const bet of pendingBets) {
      const activePeriodForBet = currentRoundInfoByInterval[bet.interval];
      const roundDoc = roundsById[bet.roundId];

      // Only settle once the round is past or settled in Firestore
      const isRoundEnded = bet.periodId < activePeriodForBet;
      const isSettledDoc = roundDoc && roundDoc.status === 'settled';
      if (!isRoundEnded && !isSettledDoc) continue;
      if (settlingBetsRef.current.has(bet.id)) continue;

      settlingBetsRef.current.add(bet.id);

      void (async () => {
        try {
          const roundRef = doc(db, 'wingoRounds', bet.roundId);
          const betRef = doc(db, 'bets', bet.id);
          const userRef = doc(db, 'users', user.uid);

          const settledOutcome = await runTransaction(db, async (tx) => {
            const bSnap = await tx.get(betRef);
            if (!bSnap.exists()) return null;
            const bData = bSnap.data() as BetOrder;
            if (bData.status !== 'pending') return null;

            const rSnap = await tx.get(roundRef);
            const uSnap = await tx.get(userRef);
            if (!uSnap.exists()) return null;
            const uData = normalizeUserProfile(user.uid, uSnap.data() as Record<string, unknown>, user.email);

            const now = new Date().toISOString();
            let finalRound: WingoRound;

            if (rSnap.exists()) {
              finalRound = rSnap.data() as WingoRound;
              if (finalRound.status !== 'settled') {
                tx.update(roundRef, { status: 'settled', settledAt: now, updatedAt: now });
                finalRound = { ...finalRound, status: 'settled', settledAt: now };
              }
            } else {
              const num = deterministicNumberForPeriod(bData.periodId, bData.interval);
              finalRound = {
                id: bData.roundId,
                interval: bData.interval,
                periodId: bData.periodId,
                status: 'settled',
                lockedByOwner: false,
                number: num,
                size: getSizeForNumber(num),
                colors: getColorsForNumber(num),
                settledAt: now,
                updatedAt: now,
              };
              tx.set(roundRef, finalRound);
            }

            // Compute payout based on globalConfig.multipliers
            const m = globalConfig.multipliers;
            let winMultiplier = 0;
            if (bData.betType === 'NUMBER') {
              if (Number(bData.selection) === finalRound.number) {
                winMultiplier = m.number;
              }
            } else if (bData.betType === 'SIZE') {
              if (bData.selection === finalRound.size) {
                winMultiplier = bData.selection === 'BIG' ? m.big : m.small;
              }
            } else if (bData.betType === 'COLOR') {
              if (bData.selection === 'VIOLET' && finalRound.colors.includes('VIOLET')) {
                winMultiplier = m.violet;
              } else if (bData.selection === 'GREEN' && finalRound.colors.includes('GREEN')) {
                winMultiplier = finalRound.colors.includes('VIOLET') ? m.greenViolet : m.green;
              } else if (bData.selection === 'RED' && finalRound.colors.includes('RED')) {
                winMultiplier = finalRound.colors.includes('VIOLET') ? m.redViolet : m.red;
              }
            }

            const payout = Number((bData.contractAmount * winMultiplier).toFixed(2));
            const status = payout > 0 ? 'won' : 'lost';

            tx.update(betRef, {
              status,
              payout,
              resultNumber: finalRound.number,
              resultSize: finalRound.size,
              resultColors: finalRound.colors,
              settledAt: now,
            });

            if (payout > 0) {
              const nextBal = Number((uData.balance + payout).toFixed(2));
              tx.update(userRef, { balance: nextBal, updatedAt: now });
              const winTxId = `tx_win_${bData.id}`;
              tx.set(doc(db, 'transactions', winTxId), {
                id: winTxId,
                uid: uData.uid,
                numericUid: uData.numericUid,
                country: uData.country,
                currency: uData.currency,
                type: 'win',
                amount: payout,
                balanceAfter: nextBal,
                title: `WinGo ${bData.interval.toUpperCase()} Win (${bData.periodId})`,
                refId: bData.id,
                createdAt: now,
              });
            }

            return {
              periodId: bData.periodId,
              interval: bData.interval,
              round: finalRound,
              payout,
              stake: bData.amount,
            };
          });

          if (settledOutcome && settledOutcome.interval === activeInterval) {
            if (popupTimerRef.current) window.clearTimeout(popupTimerRef.current);
            popupTimerRef.current = window.setTimeout(() => {
              setResultPopup({
                periodId: settledOutcome.periodId,
                number: settledOutcome.round.number,
                size: settledOutcome.round.size,
                colors: settledOutcome.round.colors,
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
  }, [activeInterval, globalConfig.multipliers, myBets, nowMs, roundsById, user.uid]);

  const openSlip = (betType: 'COLOR' | 'SIZE' | 'NUMBER', selection: string) => {
    if (isBettingLocked) return;
    setTradeFeedback(null);
    setSlipBetType(betType);
    setSlipSelection(selection);
    setSlipOpen(true);
  };

  const parsedStake = Math.max(0, Number(stakeAmount) || 0);
  const totalBetCost = Number((parsedStake * multiplier).toFixed(2));
  const serviceFee = Number((totalBetCost * 0.02).toFixed(2));
  const contractAmount = Number((totalBetCost - serviceFee).toFixed(2));

  const handlePlaceTrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBettingLocked) {
      setTradeFeedback({ type: 'error', text: t.betLocked });
      return;
    }
    if (parsedStake <= 0 || totalBetCost <= 0) {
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
      const betId = `bet_${user.uid.slice(0, 8)}_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      const txId = `tx_${betId}`;
      const now = new Date().toISOString();
      const targetPeriodId = periodInfo.periodId;
      const targetRoundId = periodInfo.roundId;

      await runTransaction(db, async (tx) => {
        const userRef = doc(db, 'users', user.uid);
        const uSnap = await tx.get(userRef);
        if (!uSnap.exists()) throw new Error('User profile not found.');
        const uData = normalizeUserProfile(user.uid, uSnap.data() as Record<string, unknown>, user.email);

        if (uData.balance < totalBetCost) {
          throw new Error('Insufficient wallet balance.');
        }

        const nextBalance = Number((uData.balance - totalBetCost).toFixed(2));
        const nextTurnover = Math.max(0, Number(((uData.turnoverRequired || 0) - totalBetCost).toFixed(2)));
        const nextTotalBet = Number(((uData.totalBet || 0) + totalBetCost).toFixed(2));

        let nextVip = uData.vipLevel || 0;
        for (const tier of VIP_TIERS) {
          if (nextTotalBet >= tier.requiredTurnover) {
            nextVip = Math.max(nextVip, tier.level);
          }
        }

        tx.update(userRef, {
          balance: nextBalance,
          turnoverRequired: nextTurnover,
          totalBet: nextTotalBet,
          vipLevel: nextVip,
          updatedAt: now,
        });

        const betDoc: BetOrder = {
          id: betId,
          uid: uData.uid,
          numericUid: uData.numericUid,
          nickname: uData.nickname,
          country: uData.country,
          currency: uData.currency,
          interval: activeInterval,
          periodId: targetPeriodId,
          roundId: targetRoundId,
          betType: slipBetType,
          selection: slipSelection,
          amount: totalBetCost,
          fee: serviceFee,
          contractAmount,
          multiplier,
          status: 'pending',
          payout: 0,
          createdAt: now,
        };
        tx.set(doc(db, 'bets', betId), betDoc);

        tx.set(doc(db, 'transactions', txId), {
          id: txId,
          uid: uData.uid,
          numericUid: uData.numericUid,
          country: uData.country,
          currency: uData.currency,
          type: 'bet',
          amount: -totalBetCost,
          balanceAfter: nextBalance,
          title: `WinGo ${activeInterval.toUpperCase()} · ${slipSelection} (${targetPeriodId})`,
          refId: betId,
          createdAt: now,
        });

        // Multi-tier referral commissions
        const chain = uData.referralChain || (uData.referredByUid ? [uData.referredByUid] : []);
        const rates = [
          globalConfig.commissionRates.tier1,
          globalConfig.commissionRates.tier2,
          globalConfig.commissionRates.tier3,
        ];
        chain.slice(0, 3).forEach((refUid, idx) => {
          const commAmt = Number((totalBetCost * rates[idx]).toFixed(2));
          if (commAmt > 0 && refUid && refUid !== uData.uid) {
            const commId = `comm_${betId}_t${idx + 1}`;
            tx.set(doc(db, 'commissions', commId), {
              id: commId,
              referrerUid: refUid,
              referredUid: uData.uid,
              referredNumericUid: uData.numericUid,
              country: uData.country,
              currency: uData.currency,
              tier: (idx + 1) as 1 | 2 | 3,
              betAmount: totalBetCost,
              amount: commAmt,
              status: 'pending',
              createdAt: now,
            });
          }
        });
      });

      // Automatically reset multiplier back to x1 after placing a trade
      setMultiplier(1);
      setSlipOpen(false);
      setTradeFeedback({ type: 'success', text: `Trade placed on ${slipSelection} for ${targetPeriodId}` });
    } catch (err) {
      setTradeFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Trade failed.' });
    } finally {
      setPlacingBet(false);
    }
  };

  // Game History shows only settled rounds (not future/current open rounds)
  const gameHistoryRows = useMemo(() => {
    return rounds.filter((r) => r.status === 'settled' && r.periodId < periodInfo.periodId);
  }, [rounds, periodInfo.periodId]);

  // Chart rows: include closing round preview when <= 3 seconds remaining
  const chartRows = useMemo(() => {
    const activeRound = roundsById[periodInfo.roundId];
    if (isRevealWindow && activeRound) {
      const rest = gameHistoryRows.filter((r) => r.id !== activeRound.id);
      return [activeRound, ...rest].slice(0, 15);
    }
    return gameHistoryRows.slice(0, 15);
  }, [gameHistoryRows, isRevealWindow, periodInfo.roundId, roundsById]);

  // My History: 10 rows per page, preview closing round result at <= 3s
  const filteredMyBets = useMemo(() => {
    return myBets.map((b) => {
      if (b.status === 'pending' && b.roundId === periodInfo.roundId && isRevealWindow) {
        const preview = roundsById[b.roundId];
        if (preview) {
          return {
            ...b,
            resultNumber: preview.number,
            resultSize: preview.size,
            resultColors: preview.colors,
          };
        }
      }
      return b;
    });
  }, [isRevealWindow, myBets, periodInfo.roundId, roundsById]);

  const totalMyPages = Math.max(1, Math.ceil(filteredMyBets.length / 10));
  const pagedMyBets = filteredMyBets.slice((myHistoryPage - 1) * 10, myHistoryPage * 10);

  const mm = String(Math.floor(periodInfo.remainingSec / 60)).padStart(2, '0');
  const ss = String(periodInfo.remainingSec % 60).padStart(2, '0');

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
        {WINGO_MARKETS.map((m) => {
          const active = activeInterval === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                onChangeInterval(m.id);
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
                WinGo {activeInterval.toUpperCase()} · {t.period}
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

          {/* Color Buttons */}
          <div className="grid grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => openSlip('COLOR', 'GREEN')}
              className="h-12 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-bold text-sm shadow-xs transition-all active:scale-[0.98]"
            >
              {t.green} · {globalConfig.multipliers.green}x
            </button>
            <button
              type="button"
              onClick={() => openSlip('COLOR', 'VIOLET')}
              className="h-12 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-bold text-sm shadow-xs transition-all active:scale-[0.98]"
            >
              {t.violet} · {globalConfig.multipliers.violet}x
            </button>
            <button
              type="button"
              onClick={() => openSlip('COLOR', 'RED')}
              className="h-12 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-sm shadow-xs transition-all active:scale-[0.98]"
            >
              {t.red} · {globalConfig.multipliers.red}x
            </button>
          </div>

          {/* 0 - 9 Number Grid */}
          <div className="mt-4 grid grid-cols-5 gap-2.5 bg-slate-50/90 p-3.5 rounded-2xl border border-slate-100">
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => openSlip('NUMBER', String(num))}
                className="flex flex-col items-center justify-center py-1.5 rounded-xl hover:bg-white transition-all active:scale-95"
              >
                <span
                  className={`w-11 h-11 rounded-full font-display font-extrabold text-lg flex items-center justify-center shadow-xs ${numberBallClass(
                    num
                  )}`}
                >
                  {num}
                </span>
                <span className="text-[10px] font-mono text-slate-500 mt-1">
                  {globalConfig.multipliers.number}x
                </span>
              </button>
            ))}
          </div>

          {/* BIG / SMALL Buttons (Strictly NO "5-9" or "0-4" text!) */}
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
                    {gameHistoryRows.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-xs text-slate-400">
                          Rounds appear automatically as each period settles.
                        </td>
                      </tr>
                    ) : (
                      gameHistoryRows.slice(0, 12).map((row) => (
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
                          {/* Non-clickable Big/Small cell (no fairness proof popup) */}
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
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {historyTab === 'chart' && (
              <div className="space-y-2.5">
                {chartRows.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-400">No trend data yet.</p>
                ) : (
                  chartRows.map((row) => {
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
                  })
                )}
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
                              b.status === 'won'
                                ? 'text-[#16A34A]'
                                : b.status === 'lost'
                                  ? 'text-[#DC2626]'
                                  : 'text-amber-600'
                            }`}
                          >
                            {b.status === 'won'
                              ? `+${formatCurrency(b.payout, b.country)}`
                              : b.status === 'lost'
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

                {/* Pagination (< and >) */}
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
                <span>Service Fee (2%)</span>
                <span className="font-mono">{formatCurrency(serviceFee, user.country)}</span>
              </div>
              <div className="flex justify-between text-slate-700 font-semibold">
                <span>Contract Amount</span>
                <span className="font-mono">{formatCurrency(contractAmount, user.country)}</span>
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
