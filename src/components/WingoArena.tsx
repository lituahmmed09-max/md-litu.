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
import { ArrowLeft, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock, Copy, Lock, Megaphone, Minus, Plus, RefreshCw, Wallet, X } from 'lucide-react';
import { WingoChipBall, WingoResultDigit, WingoSmallBall } from './WingoBall';
import { auth, db } from '../lib/firebase';
import { formatCurrency, getTimezone, normalizeUserProfile, round2, VIP_THRESHOLDS } from '../lib/constants';
import {
  getWingoPayoutRates,
  normalizeBet,
  normalizeGameResult,
  normalizeRoundOverride,
  normalizeWalletDoc,
  updateUserDocWithRepair,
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
  CountryCode,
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
  gamesConfig?: Record<string, Record<string, unknown>>;
  language: LanguageCode;
  activeInterval: WingoInterval;
  onChangeInterval: (interval: WingoInterval) => void;
  onBack?: () => void;
  onOpenWalletMode?: (mode: 'deposit' | 'withdraw') => void;
}

const STAKE_CHIPS = [1, 10, 100, 1000];
const MULTIPLIERS = [1, 5, 10, 20, 50, 100];

function formatCurrency2(amount: number | undefined | null, country: CountryCode): string {
  const safeAmt = Number(amount || 0);
  const sym = country === 'IN' ? '₹' : '৳';
  return `${sym}${safeAmt.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatOrderDateTime(iso: unknown, country: CountryCode): string {
  try {
    const d = iso instanceof Date ? iso : new Date(String(iso || ''));
    const valid = Number.isNaN(d.getTime()) ? new Date() : d;
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: getTimezone(country === 'IN' ? 'IN' : 'BD'),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(valid);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
    return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
  } catch {
    return String(iso || '');
  }
}

function formatSelectionDisplay(selection: string): string {
  const s = String(selection || '').trim().toUpperCase();
  if (s === 'BIG') return 'Big';
  if (s === 'SMALL') return 'Small';
  if (s === 'GREEN') return 'Green';
  if (s === 'RED') return 'Red';
  if (s === 'VIOLET') return 'Violet';
  return s;
}

function buildOrderNumber(bet: BetOrder): string {
  const cleanId = String(bet.id || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (cleanId.startsWith('WG') && cleanId.length >= 12) return cleanId;
  const periodTail = String(bet.periodId || '').slice(-8);
  const suffix = cleanId.slice(0, 8).padEnd(8, '0');
  return `WG${periodTail}${suffix}`;
}

export const WingoArena: React.FC<WingoArenaProps> = ({
  user,
  globalConfig,
  gamesConfig,
  language,
  activeInterval,
  onChangeInterval,
  onBack,
  onOpenWalletMode,
}) => {
  const t = getTranslations(language);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [overridesMap, setOverridesMap] = useState<Record<string, RoundOverrideDoc>>({});
  const [resultsMap, setResultsMap] = useState<Record<string, GameResultDoc>>({});
  const [myBets, setMyBets] = useState<BetOrder[]>([]);
  const [historyTab, setHistoryTab] = useState<'game' | 'chart' | 'my'>('game');
  const [gameHistoryPage, setGameHistoryPage] = useState(1);
  const [chartPage, setChartPage] = useState(1);
  const [myHistoryPage, setMyHistoryPage] = useState(1);
  const [expandedBetId, setExpandedBetId] = useState<string | null>(null);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);
  const [presaleRulesOpen, setPresaleRulesOpen] = useState(false);
  const [howToPlayOpen, setHowToPlayOpen] = useState(false);
  const [announcementOpen, setAnnouncementOpen] = useState(false);
  const [refreshingBal, setRefreshingBal] = useState(false);

  // Trade slip state
  const [slipOpen, setSlipOpen] = useState(false);
  const [slipBetType, setSlipBetType] = useState<'COLOR' | 'SIZE' | 'NUMBER'>('COLOR');
  const [slipSelection, setSlipSelection] = useState<string>('GREEN');
  const [stakeAmount, setStakeAmount] = useState<string>('1');
  const [multiplierInput, setMultiplierInput] = useState<string>('1');
  const [agreedPresale, setAgreedPresale] = useState<boolean>(true);
  const [placingBet, setPlacingBet] = useState(false);
  const [tradeFeedback, setTradeFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  // Result popup state
  const [resultPopup, setResultPopup] = useState<{
    periodId: string;
    gameLabel: string;
    selection: string;
    number: number;
    size: string;
    colors: WingoColor[];
    outcome: 'won' | 'lost';
    payout: number;
    totalStake: number;
  } | null>(null);
  const [autoCloseResult, setAutoCloseResult] = useState(true);
  const [resultCountdown, setResultCountdown] = useState(5);

  const settlingBetsRef = useRef<Set<string>>(new Set());
  const popupTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!resultPopup) return;
    setResultCountdown(5);
    setAutoCloseResult(true);
  }, [resultPopup]);

  useEffect(() => {
    if (!resultPopup || !autoCloseResult) return;
    if (resultCountdown <= 0) {
      setResultPopup(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setResultCountdown((prev) => prev - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resultPopup, autoCloseResult, resultCountdown]);

  // High-precision 250ms clock tick for synchronized UTC countdown
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setTradeFeedback(null);
  }, [activeInterval]);

  const periodInfo = useMemo(() => getWingoPeriodInfo(activeInterval, nowMs), [activeInterval, nowMs]);
  const activeRates = useMemo(
    () => getWingoPayoutRates(periodInfo.gameCode, gamesConfig, globalConfig.multipliers),
    [gamesConfig, globalConfig.multipliers, periodInfo.gameCode]
  );
  const isBettingLocked = periodInfo.remainingSec <= 5;
  const isRevealWindow = activeRates.enabled && periodInfo.remainingSec <= 3;

  // Real-time listeners: roundOverrides, gameResults, and user's own bets
  useEffect(() => {
    const uid = user?.uid;
    if (!uid || auth.currentUser?.uid !== uid) return;
    let active = true;

    const unsubOverrides = onSnapshot(
      collection(db, 'roundOverrides'),
      (snap) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        const next: Record<string, RoundOverrideDoc> = {};
        snap.docs.forEach((d) => {
          const item = normalizeRoundOverride(d.id, d.data() as Record<string, unknown>);
          next[item.roundId] = item;
        });
        setOverridesMap(next);
      },
      (err) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        console.warn('roundOverrides listener warning:', err);
      }
    );

    const unsubResults = onSnapshot(
      collection(db, 'gameResults'),
      (snap) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        const next: Record<string, GameResultDoc> = {};
        snap.docs.forEach((d) => {
          const item = normalizeGameResult(d.id, d.data() as Record<string, unknown>);
          next[item.roundId] = item;
        });
        setResultsMap(next);
      },
      (err) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        console.warn('gameResults listener warning:', err);
      }
    );

    return () => {
      active = false;
      unsubOverrides();
      unsubResults();
    };
  }, [user?.uid]);

  useEffect(() => {
    const uid = user?.uid;
    if (!uid || auth.currentUser?.uid !== uid) return;
    let active = true;
    const q = query(collection(db, 'bets'), where('userId', '==', uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        const list = snap.docs
          .map((d) => normalizeBet(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setMyBets(list);
      },
      (err) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        console.warn('bets listener warning:', err);
      }
    );
    return () => {
      active = false;
      unsub();
    };
  }, [user?.uid]);

  const activeSpec = getGameSpecByInterval(activeInterval);

  // Anchor period timestamp so 500 rounds only recompute when period changes, not every 250ms tick
  const periodAnchorMs = useMemo(
    () => Math.floor(nowMs / (activeSpec.duration * 1000)) * activeSpec.duration * 1000 + 1000,
    [activeSpec.duration, nowMs]
  );

  // Deterministic 500 closed periods (50 pages x 10 rows) overlaid with real-time roundOverrides & gameResults
  const gameHistoryRows: WingoRound[] = useMemo(() => {
    const closedPeriods = getRecentClosedPeriods(activeInterval, 500, periodAnchorMs);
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
        updatedAt: new Date(periodAnchorMs).toISOString(),
      };
    });
  }, [activeInterval, overridesMap, periodAnchorMs, resultsMap]);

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

            const rates = getWingoPayoutRates(bet.gameCode, gamesConfig, globalConfig.multipliers);
            let winMultiplier = 0;
            const bType = bet.betType.toUpperCase();
            const sel = String(bet.selection || '').trim().toUpperCase();
            if (bType === 'NUMBER') {
              if (Number(sel) === outcome.winningNumber) {
                winMultiplier = rates.numberPayoutRate;
              }
            } else if (bType === 'SIZE' || bType === 'BIG_SMALL') {
              if (sel === outcome.sizeResult) {
                winMultiplier = rates.bigSmallPayoutRate;
              }
            } else if (bType === 'COLOR') {
              if (sel === 'VIOLET') {
                winMultiplier = outcome.colors.includes('VIOLET') ? rates.violetPayoutRate : 0;
              } else if (sel === 'GREEN') {
                if (outcome.colorResult === 'GREEN') {
                  winMultiplier = rates.colorPayoutRate;
                } else if (outcome.colorResult === 'GREEN_VIOLET') {
                  winMultiplier = rates.colorVioletSplitRate;
                }
              } else if (sel === 'RED') {
                if (outcome.colorResult === 'RED') {
                  winMultiplier = rates.colorPayoutRate;
                } else if (outcome.colorResult === 'RED_VIOLET') {
                  winMultiplier = rates.colorVioletSplitRate;
                }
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
              gameLabel: getGameSpecByInterval(bet.interval).label,
              selection: String(bet.selection || '-').toUpperCase(),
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
                gameLabel: settledOutcome.gameLabel,
                selection: settledOutcome.selection,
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
  }, [activeInterval, gamesConfig, globalConfig.multipliers, myBets, nowMs, overridesMap, resultsMap, user.uid]);

  const openSlip = (betType: 'COLOR' | 'SIZE' | 'NUMBER', selection: string) => {
    if (isBettingLocked) return;
    setTradeFeedback(null);
    setSlipBetType(betType);
    setSlipSelection(selection);
    setAgreedPresale(true);
    setSlipOpen(true);
  };

  const handleRandomBet = () => {
    if (isBettingLocked) return;
    const randomNum = Math.floor(Math.random() * 10);
    openSlip('NUMBER', String(randomNum));
  };

  const parsedStake = round2(Math.max(0, Number(stakeAmount) || 0));
  const multInt = Math.max(1, Math.trunc(Number(multiplierInput) || 1));
  const totalBetCost = round2(parsedStake * multInt);

  const activeSlipPayoutRate = useMemo(() => {
    if (slipBetType === 'NUMBER') return activeRates.numberPayoutRate;
    if (slipBetType === 'SIZE') return activeRates.bigSmallPayoutRate;
    if (slipSelection === 'VIOLET') return activeRates.violetPayoutRate;
    return activeRates.colorPayoutRate;
  }, [activeRates, slipBetType, slipSelection]);

  const previewPotentialGrossPayout = round2(totalBetCost * activeSlipPayoutRate);

  const handlePlaceTrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBettingLocked) {
      setTradeFeedback({ type: 'error', text: t.betLocked });
      return;
    }
    if (!agreedPresale) {
      setTradeFeedback({ type: 'error', text: 'Please agree to the Pre-sale rules first.' });
      return;
    }
    if (parsedStake <= 0 || totalBetCost <= 0 || multInt < 1) {
      setTradeFeedback({ type: 'error', text: 'Enter a valid stake amount and quantity.' });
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

      let pendingVipUpgrade: number | null = null;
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
        if (uSnap.exists() && nextVip > currentVip) {
          pendingVipUpgrade = nextVip;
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

      if (pendingVipUpgrade !== null) {
        void updateUserDocWithRepair(user.uid, { vipLevel: pendingVipUpgrade }, user.email).catch((e) =>
          console.warn('VIP level update skipped:', e)
        );
      }

      setMultiplierInput('1');
      setSlipOpen(false);
      setTradeFeedback({ type: 'success', text: `Trade placed on ${slipSelection} for ${targetPeriodId}` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Trade failed.';
      setTradeFeedback({ type: 'error', text: msg });
    } finally {
      setPlacingBet(false);
    }
  };

  // Shared rows for BOTH Game History and Chart: include closing round preview when <= 3 seconds remaining
  const displayHistoryRows = useMemo(() => {
    if (isRevealWindow) {
      return [activePreviewRound, ...gameHistoryRows.filter((r) => r.id !== activePreviewRound.id)].slice(0, 500);
    }
    return gameHistoryRows;
  }, [activePreviewRound, gameHistoryRows, isRevealWindow]);

  const chartRows = displayHistoryRows;

  const totalChartPages = Math.max(1, Math.ceil(chartRows.length / 10));
  const safeChartPage = Math.min(chartPage, totalChartPages);
  const pagedChartRows = chartRows.slice((safeChartPage - 1) * 10, safeChartPage * 10);

  // Statistic (last 100 periods) for digits 0..9
  const chartStats = useMemo(() => {
    const sample = chartRows.slice(0, 100);
    const total = sample.length || 1;
    const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    return digits.map((d) => {
      let firstIdx = -1;
      let freq = 0;
      let maxConsec = 0;
      let curConsec = 0;
      for (let i = 0; i < sample.length; i++) {
        if (sample[i].number === d) {
          if (firstIdx === -1) firstIdx = i;
          freq++;
          curConsec++;
          if (curConsec > maxConsec) maxConsec = curConsec;
        } else {
          curConsec = 0;
        }
      }
      const missing = firstIdx === -1 ? sample.length : firstIdx;
      const avgMissing = Math.floor((total - freq) / (freq + 1));
      return {
        digit: d,
        missing,
        avgMissing,
        frequency: freq,
        maxConsecutive: maxConsec,
      };
    });
  }, [chartRows]);

  // My History: automatically hide settled trades older than 2 days (48h) and preview closing round at <= 3s
  const filteredMyBets = useMemo(() => {
    const twoDaysMs = 2 * 24 * 60 * 60 * 1000;
    return myBets
      .filter((b) => {
        if (b.status === 'PENDING') return true;
        const createdMs = Date.parse(b.createdAt);
        if (Number.isNaN(createdMs)) return true;
        return nowMs - createdMs <= twoDaysMs;
      })
      .map((b) => {
        if (b.status === 'PENDING' && b.roundId === periodInfo.roundId && isRevealWindow) {
          const rates = getWingoPayoutRates(b.gameCode, gamesConfig, globalConfig.multipliers);
          const bType = b.betType.toUpperCase();
          const sel = String(b.selection || '').trim().toUpperCase();
          let winMultiplier = 0;
          if (bType === 'NUMBER') {
            if (Number(sel) === activePreviewRound.number) {
              winMultiplier = rates.numberPayoutRate;
            }
          } else if (bType === 'SIZE' || bType === 'BIG_SMALL') {
            if (sel === activePreviewRound.size) {
              winMultiplier = rates.bigSmallPayoutRate;
            }
          } else if (bType === 'COLOR') {
            if (sel === 'VIOLET') {
              winMultiplier = activePreviewRound.colors.includes('VIOLET') ? rates.violetPayoutRate : 0;
            } else if (sel === 'GREEN') {
              if (activePreviewRound.colorResult === 'GREEN') {
                winMultiplier = rates.colorPayoutRate;
              } else if (activePreviewRound.colorResult === 'GREEN_VIOLET') {
                winMultiplier = rates.colorVioletSplitRate;
              }
            } else if (sel === 'RED') {
              if (activePreviewRound.colorResult === 'RED') {
                winMultiplier = rates.colorPayoutRate;
              } else if (activePreviewRound.colorResult === 'RED_VIOLET') {
                winMultiplier = rates.colorVioletSplitRate;
              }
            }
          }
          const previewWon = winMultiplier > 0;
          const previewGross = previewWon ? round2(b.stakeAmount * winMultiplier) : 0;
          return {
            ...b,
            status: previewWon ? ('WON' as const) : ('LOST' as const),
            grossPayout: previewGross,
            payout: previewGross,
            resultNumber: activePreviewRound.number,
            resultSize: activePreviewRound.size,
            resultColors: activePreviewRound.colors,
            winningColor: activePreviewRound.colorResult,
          };
        }
        if (b.resultNumber !== undefined && !b.resultColors && b.winningColor) {
          return { ...b, resultColors: colorResultToDots(b.winningColor) };
        }
        return b;
      });
  }, [activePreviewRound, gamesConfig, globalConfig.multipliers, isRevealWindow, myBets, nowMs, periodInfo.roundId]);

  const totalMyPages = Math.max(1, Math.ceil(filteredMyBets.length / 10));
  const safeMyPage = Math.min(myHistoryPage, totalMyPages);
  const pagedMyBets = filteredMyBets.slice((safeMyPage - 1) * 10, safeMyPage * 10);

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

  const getSelectionBadgeClass = (bet: BetOrder) => {
    const sel = String(bet.selection || '').toUpperCase();
    if (sel === 'BIG') return 'bg-[#FB923C] text-white';
    if (sel === 'SMALL') return 'bg-[#60A5FA] text-white';
    if (sel === 'GREEN') return 'bg-[#16A34A] text-white';
    if (sel === 'RED') return 'bg-[#DC2626] text-white';
    if (sel === 'VIOLET') return 'bg-[#7C3AED] text-white';
    const num = Number(sel);
    if (Number.isInteger(num) && num >= 0 && num <= 9) return numberBallClass(num);
    return 'bg-slate-800 text-white';
  };

  const getSlipTheme = () => {
    if (slipBetType === 'SIZE') {
      return slipSelection === 'BIG'
        ? { header: 'from-[#FFA726] to-[#F59E0B]', accentBg: 'bg-[#F59E0B] hover:bg-[#D97706]', accentText: 'text-[#F59E0B]', hex: '#F59E0B' }
        : { header: 'from-[#60A5FA] to-[#3B82F6]', accentBg: 'bg-[#3B82F6] hover:bg-[#2563EB]', accentText: 'text-[#3B82F6]', hex: '#3B82F6' };
    }
    if (slipBetType === 'COLOR') {
      if (slipSelection === 'GREEN') {
        return { header: 'from-[#22C55E] to-[#16A34A]', accentBg: 'bg-[#16A34A] hover:bg-[#15803D]', accentText: 'text-[#16A34A]', hex: '#16A34A' };
      }
      if (slipSelection === 'VIOLET') {
        return { header: 'from-[#8B5CF6] to-[#7C3AED]', accentBg: 'bg-[#7C3AED] hover:bg-[#6D28D9]', accentText: 'text-[#7C3AED]', hex: '#7C3AED' };
      }
      return { header: 'from-[#EF4444] to-[#DC2626]', accentBg: 'bg-[#DC2626] hover:bg-[#B91C1C]', accentText: 'text-[#DC2626]', hex: '#DC2626' };
    }
    const n = Number(slipSelection);
    if (n === 0 || n === 5) {
      return { header: 'from-[#8B5CF6] to-[#7C3AED]', accentBg: 'bg-[#7C3AED] hover:bg-[#6D28D9]', accentText: 'text-[#7C3AED]', hex: '#7C3AED' };
    }
    if (n % 2 === 1) {
      return { header: 'from-[#22C55E] to-[#16A34A]', accentBg: 'bg-[#16A34A] hover:bg-[#15803D]', accentText: 'text-[#16A34A]', hex: '#16A34A' };
    }
    return { header: 'from-[#EF4444] to-[#DC2626]', accentBg: 'bg-[#DC2626] hover:bg-[#B91C1C]', accentText: 'text-[#DC2626]', hex: '#DC2626' };
  };

  const slipTheme = getSlipTheme();
  const slipMarketTitle =
    activeInterval === '30s'
      ? 'Wingo 30 Seconds'
      : activeInterval === '1m'
        ? 'Wingo 1 Minute'
        : activeInterval === '3m'
          ? 'Wingo 3 Minutes'
          : 'Wingo 5 Minutes';

  const copyOrderNumber = async (betId: string, orderNo: string) => {
    try {
      await navigator.clipboard.writeText(orderNo);
      setCopiedOrderId(betId);
      window.setTimeout(() => setCopiedOrderId((prev) => (prev === betId ? null : prev)), 1500);
    } catch {
      // ignore
    }
  };

  const announcementText =
    language === 'BN'
      ? globalConfig.announcementBn || globalConfig.announcement
      : language === 'HI'
        ? globalConfig.announcementHi || globalConfig.announcement
        : globalConfig.announcement;

  const totalGamePages = Math.max(1, Math.ceil(displayHistoryRows.length / 10));

  return (
    <div className="space-y-4">
      {/* Android Golden Top Header + Wallet Balance Card */}
      <div
        className="-mx-3 sm:mx-0 sm:rounded-3xl px-4 pt-3 pb-4 shadow-sm space-y-3"
        style={{ background: 'linear-gradient(180deg, #FACC15 0%, #F59E0B 100%)' }}
      >
        <div className="flex items-center justify-between">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="w-8 h-8 rounded-full bg-white/30 hover:bg-white/45 flex items-center justify-center text-slate-950 transition-colors"
              aria-label="Back to Home"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          ) : (
            <div className="w-8" />
          )}
          <span className="text-lg font-black font-display tracking-tight text-slate-950">RWIN</span>
          <div className="w-8" />
        </div>

        {/* White Wallet Balance Card */}
        <div className="bg-white rounded-2xl p-4 shadow-sm">
          <div className="flex flex-col items-center text-center">
            <div className="flex items-center gap-2">
              <span className="text-2xl font-black font-mono tabular-nums text-slate-900">
                {formatCurrency2(user.balance, user.country)}
              </span>
              <button
                type="button"
                onClick={() => {
                  setRefreshingBal(true);
                  window.setTimeout(() => setRefreshingBal(false), 500);
                }}
                className="text-slate-500 hover:text-slate-900 transition-colors"
                aria-label="Refresh balance"
              >
                <RefreshCw className={`w-4 h-4 ${refreshingBal ? 'animate-spin' : ''}`} />
              </button>
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-slate-500">
              <Wallet className="w-3.5 h-3.5 text-[#F59E0B]" />
              <span>Wallet balance</span>
            </div>
          </div>

          <div className="mt-3.5 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onOpenWalletMode?.('withdraw')}
              className="h-10 rounded-full bg-[#EF4444] hover:bg-[#DC2626] text-white font-extrabold text-sm shadow-xs transition-all active:scale-[0.98]"
            >
              {t.withdraw}
            </button>
            <button
              type="button"
              onClick={() => onOpenWalletMode?.('deposit')}
              className="h-10 rounded-full bg-[#16A34A] hover:bg-[#15803D] text-white font-extrabold text-sm shadow-xs transition-all active:scale-[0.98]"
            >
              {t.deposit}
            </button>
          </div>
        </div>

        {/* Announcement Strip */}
        <div className="bg-white rounded-full px-3 py-1.5 flex items-center gap-2 shadow-2xs">
          <Megaphone className="w-4 h-4 text-[#F59E0B] shrink-0" />
          <p className="text-xs font-medium text-slate-700 truncate flex-1">{announcementText}</p>
          <button
            type="button"
            onClick={() => setAnnouncementOpen(true)}
            className="px-3 py-1 rounded-full bg-[#F59E0B] hover:bg-[#D97706] text-white text-[11px] font-bold shrink-0"
          >
            Detail
          </button>
        </div>
      </div>

      {/* 4-Interval Horizontal Selector Bar */}
      <div className="grid grid-cols-4 gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200/80 shadow-xs">
        {WINGO_GAMES.map((m) => {
          const active = activeInterval === m.interval;
          return (
            <button
              key={m.gameCode}
              type="button"
              onClick={() => {
                onChangeInterval(m.interval);
                setGameHistoryPage(1);
                setChartPage(1);
                setMyHistoryPage(1);
              }}
              className={`py-2 px-1.5 rounded-xl flex flex-col items-center justify-center gap-1 transition-all ${
                active
                  ? 'text-white shadow-xs'
                  : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900'
              }`}
              style={
                active
                  ? { background: 'linear-gradient(180deg, #FB923C 0%, #F59E0B 100%)' }
                  : undefined
              }
            >
              <span
                className={`w-8 h-8 rounded-full flex items-center justify-center ${
                  active ? 'bg-white/25 text-white' : 'bg-slate-100 text-slate-400'
                }`}
              >
                <Clock className="w-4 h-4" />
              </span>
              <span className="text-[11px] font-bold leading-tight text-center whitespace-nowrap">
                {m.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Golden Split Period & Countdown Ticket Card */}
      <div
        className="relative rounded-2xl px-3.5 py-3.5 text-slate-950 shadow-sm overflow-hidden"
        style={{ background: 'linear-gradient(135deg, #FCD34D 0%, #F59E0B 100%)' }}
      >
        {/* Ticket center notches */}
        <span className="hidden sm:block absolute left-1/2 -top-2.5 -translate-x-1/2 w-5 h-5 rounded-full bg-[#F4F5F7]" />
        <span className="hidden sm:block absolute left-1/2 -bottom-2.5 -translate-x-1/2 w-5 h-5 rounded-full bg-[#F4F5F7]" />

        <div className="grid grid-cols-12 items-center gap-2">
          {/* Left Half: How to play + Game name + 5 recent balls */}
          <div className="col-span-6 pr-2 sm:border-r sm:border-dashed sm:border-amber-900/25 space-y-2">
            <button
              type="button"
              onClick={() => setHowToPlayOpen(true)}
              className="px-3 py-1 rounded-full border border-white/75 bg-white/25 hover:bg-white/45 text-[11px] font-bold text-white shadow-2xs inline-flex items-center gap-1 transition-colors"
            >
              <BookOpen className="w-3 h-3" />
              <span>How to play</span>
            </button>
            <div className="text-xs font-extrabold text-white drop-shadow-2xs">
              {activeSpec.label}
            </div>
            <div className="flex items-center gap-1.5 pt-0.5">
              {displayHistoryRows.slice(0, 5).map((r) => (
                <WingoChipBall key={r.id} number={r.number} size="xs" />
              ))}
            </div>
          </div>

          {/* Right Half */}
          <div className="col-span-6 pl-2 flex flex-col items-end text-right">
            <span className="text-[11px] font-bold text-white/95">{t.timeRemaining}</span>
            <div className="mt-1.5 flex items-center gap-1 font-mono tabular-nums">
              <span className="w-7 h-9 sm:w-8 sm:h-10 rounded-lg bg-white text-slate-900 text-lg font-extrabold flex items-center justify-center shadow-xs">
                {mm[0]}
              </span>
              <span className="w-7 h-9 sm:w-8 sm:h-10 rounded-lg bg-white text-slate-900 text-lg font-extrabold flex items-center justify-center shadow-xs">
                {mm[1]}
              </span>
              <span className="text-lg font-black text-white">:</span>
              <span className="w-7 h-9 sm:w-8 sm:h-10 rounded-lg bg-white text-slate-900 text-lg font-extrabold flex items-center justify-center shadow-xs">
                {ss[0]}
              </span>
              <span className="w-7 h-9 sm:w-8 sm:h-10 rounded-lg bg-white text-slate-900 text-lg font-extrabold flex items-center justify-center shadow-xs">
                {ss[1]}
              </span>
            </div>
            <div className="mt-1.5 text-[11px] sm:text-xs font-mono font-extrabold text-white tabular-nums">
              {periodInfo.periodId}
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
        <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200/80 p-3.5 sm:p-5 relative overflow-hidden shadow-xs">
          {isBettingLocked && (
            <div className="absolute inset-0 z-20 bg-white/85 backdrop-blur-xs flex flex-col items-center justify-center p-4 text-center">
              <div className="w-16 h-16 rounded-2xl bg-slate-900 text-[#FACC15] flex items-center justify-center mb-3 shadow-sm">
                <Lock className="w-7 h-7" />
              </div>
              <div className="text-4xl font-black font-mono tabular-nums text-slate-900">
                00:0{periodInfo.remainingSec}
              </div>
              <p className="text-xs font-bold text-slate-600 mt-1">{t.betLocked}</p>
            </div>
          )}

          {/* Color Buttons */}
          <div className="grid grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => openSlip('COLOR', 'GREEN')}
              className="h-10 sm:h-11 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-extrabold text-sm tracking-wide shadow-xs transition-all active:scale-[0.98]"
            >
              Green
            </button>
            <button
              type="button"
              onClick={() => openSlip('COLOR', 'VIOLET')}
              className="h-10 sm:h-11 rounded-xl bg-[#A855F7] hover:bg-[#9333EA] text-white font-extrabold text-sm tracking-wide shadow-xs transition-all active:scale-[0.98]"
            >
              Violet
            </button>
            <button
              type="button"
              onClick={() => openSlip('COLOR', 'RED')}
              className="h-10 sm:h-11 rounded-xl bg-[#EF4444] hover:bg-[#DC2626] text-white font-extrabold text-sm tracking-wide shadow-xs transition-all active:scale-[0.98]"
            >
              Red
            </button>
          </div>

          {/* 0 - 9 Number Grid with 3D Lottery Balls */}
          <div className="mt-3 grid grid-cols-5 gap-2 sm:gap-2.5 bg-[#F3F4F6] p-2.5 sm:p-3 rounded-2xl">
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => openSlip('NUMBER', String(num))}
                className="flex items-center justify-center p-0.5 rounded-full hover:scale-105 transition-transform active:scale-95"
              >
                <WingoChipBall number={num} size="lg" />
              </button>
            ))}
          </div>

          {/* Quick Random & Multiplier Bar */}
          <div className="mt-3 grid grid-cols-[1.45fr_repeat(6,1fr)] gap-1 sm:flex sm:items-center sm:gap-1.5">
            <button
              type="button"
              onClick={handleRandomBet}
              className="px-1.5 sm:px-2.5 h-8 rounded-lg border border-red-400 text-red-500 hover:bg-red-50 text-[11px] sm:text-xs font-bold transition-colors truncate"
            >
              Random
            </button>
            {MULTIPLIERS.map((m) => {
              const active = multInt === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMultiplierInput(String(m))}
                  className={`px-1 sm:px-2.5 h-8 rounded-lg text-[11px] sm:text-xs font-mono font-bold transition-colors ${
                    active
                      ? 'bg-[#16A34A] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  X{m}
                </button>
              );
            })}
          </div>

          {/* BIG / SMALL Split Pill Buttons */}
          <div className="mt-3 grid grid-cols-2 overflow-hidden rounded-full shadow-xs">
            <button
              type="button"
              onClick={() => openSlip('SIZE', 'BIG')}
              className="h-10 sm:h-11 bg-gradient-to-r from-[#FFA726] to-[#F59E0B] hover:brightness-95 text-white font-extrabold text-sm tracking-wide transition-all active:scale-[0.99]"
            >
              Big
            </button>
            <button
              type="button"
              onClick={() => openSlip('SIZE', 'SMALL')}
              className="h-10 sm:h-11 bg-gradient-to-r from-[#60A5FA] to-[#3B82F6] hover:brightness-95 text-white font-extrabold text-sm tracking-wide transition-all active:scale-[0.99]"
            >
              Small
            </button>
          </div>
        </div>

        {/* Right: History & Chart */}
        <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200/80 overflow-hidden shadow-xs">
          <div className="grid grid-cols-3 bg-[#F4F5F7] p-2 gap-2">
            {(['game', 'chart', 'my'] as const).map((tabKey) => (
              <button
                key={tabKey}
                type="button"
                onClick={() => setHistoryTab(tabKey)}
                className={`py-2.5 text-xs sm:text-sm font-bold rounded-xl transition-all whitespace-nowrap ${
                  historyTab === tabKey
                    ? 'bg-gradient-to-r from-[#FBBF24] to-[#F59E0B] text-white shadow-xs'
                    : 'bg-white text-slate-600 border border-slate-200/70 hover:text-slate-900'
                }`}
              >
                {tabKey === 'game' ? t.gameHistory : tabKey === 'chart' ? t.chart : t.myHistory}
              </button>
            ))}
          </div>

          <div className="p-3 sm:p-4">
            {historyTab === 'game' && (
              <div>
                <div className="overflow-x-auto rounded-2xl border border-slate-100">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-gradient-to-r from-[#FBBF24] to-[#F59E0B] text-white text-xs font-bold">
                        <th className="py-3 px-3 sm:px-3.5">{t.period}</th>
                        <th className="py-3 px-2 sm:px-3 text-center">Number</th>
                        <th className="py-3 px-2 sm:px-3 text-center">Big Small</th>
                        <th className="py-3 px-3 sm:px-3.5 text-right">Color</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {displayHistoryRows
                        .slice((gameHistoryPage - 1) * 10, gameHistoryPage * 10)
                        .map((row) => {
                          const isPreview = row.periodId === periodInfo.periodId && isRevealWindow;
                          return (
                            <tr key={row.id} className="hover:bg-slate-50/70">
                              <td className="py-2.5 px-3 sm:px-3.5 font-mono tabular-nums text-[11px] sm:text-xs font-semibold text-slate-700">
                                <span className="inline-flex items-center gap-1">
                                  <span>{row.periodId}</span>
                                  {isPreview && (
                                    <span className="text-[9px] font-bold text-[#D97706]">•</span>
                                  )}
                                </span>
                              </td>
                              <td className="py-2.5 px-2 sm:px-3 text-center">
                                <WingoResultDigit number={row.number} size="md" />
                              </td>
                              <td className="py-2.5 px-2 sm:px-3 text-center text-xs font-bold text-slate-800">
                                {row.size === 'BIG' ? 'Big' : 'Small'}
                              </td>
                              <td className="py-2.5 px-3 sm:px-3.5 text-right">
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
                          );
                        })}
                    </tbody>
                  </table>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-center gap-6">
                  <button
                    type="button"
                    disabled={gameHistoryPage <= 1}
                    onClick={() => setGameHistoryPage((p) => Math.max(1, p - 1))}
                    className="h-9 w-9 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 disabled:opacity-40"
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-xs font-mono font-bold tabular-nums text-slate-600">
                    {gameHistoryPage}/{totalGamePages}
                  </span>
                  <button
                    type="button"
                    disabled={gameHistoryPage >= totalGamePages}
                    onClick={() => setGameHistoryPage((p) => Math.min(totalGamePages, p + 1))}
                    className="h-9 w-9 rounded-xl bg-[#FBBF24] hover:bg-[#F59E0B] flex items-center justify-center text-white disabled:opacity-40"
                    aria-label="Next page"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {historyTab === 'chart' && (
              <div className="space-y-3">
                {/* Statistic (last 100 period) Panel */}
                <div className="rounded-2xl border border-slate-100 bg-white p-2.5 sm:p-3 space-y-2">
                  <div className="text-xs font-extrabold text-slate-800">
                    Statistic (last 100 period)
                  </div>

                  {/* Winning Numbers row */}
                  <div className="flex items-center gap-1.5">
                    <span className="w-[88px] sm:w-[132px] shrink-0 text-[10px] sm:text-xs font-medium text-slate-600 leading-tight">
                      Winning Numbers
                    </span>
                    <div className="flex-1 grid grid-cols-10 items-center">
                      {chartStats.map((s) => (
                        <span
                          key={s.digit}
                          className="w-[18px] h-[18px] sm:w-5 sm:h-5 mx-auto rounded-full border border-[#EF4444] text-[#EF4444] text-[10px] font-mono font-bold flex items-center justify-center"
                        >
                          {s.digit}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Missing row */}
                  <div className="flex items-center gap-1.5">
                    <span className="w-[88px] sm:w-[132px] shrink-0 text-[10px] sm:text-xs font-medium text-slate-600 leading-tight">
                      Missing
                    </span>
                    <div className="flex-1 grid grid-cols-10 text-center text-[10px] sm:text-xs font-mono tabular-nums text-slate-500">
                      {chartStats.map((s) => (
                        <span key={s.digit}>{s.missing}</span>
                      ))}
                    </div>
                  </div>

                  {/* Avg missing row */}
                  <div className="flex items-center gap-1.5">
                    <span className="w-[88px] sm:w-[132px] shrink-0 text-[10px] sm:text-xs font-medium text-slate-600 leading-tight">
                      Avg missing
                    </span>
                    <div className="flex-1 grid grid-cols-10 text-center text-[10px] sm:text-xs font-mono tabular-nums text-slate-500">
                      {chartStats.map((s) => (
                        <span key={s.digit}>{s.avgMissing}</span>
                      ))}
                    </div>
                  </div>

                  {/* Frequency row */}
                  <div className="flex items-center gap-1.5">
                    <span className="w-[88px] sm:w-[132px] shrink-0 text-[10px] sm:text-xs font-medium text-slate-600 leading-tight">
                      Frequency
                    </span>
                    <div className="flex-1 grid grid-cols-10 text-center text-[10px] sm:text-xs font-mono tabular-nums text-slate-500">
                      {chartStats.map((s) => (
                        <span key={s.digit}>{s.frequency}</span>
                      ))}
                    </div>
                  </div>

                  {/* Max consecutive row */}
                  <div className="flex items-center gap-1.5">
                    <span className="w-[88px] sm:w-[132px] shrink-0 text-[10px] sm:text-xs font-medium text-slate-600 leading-tight">
                      Max consecutive
                    </span>
                    <div className="flex-1 grid grid-cols-10 text-center text-[10px] sm:text-xs font-mono tabular-nums text-slate-500">
                      {chartStats.map((s) => (
                        <span key={s.digit}>{s.maxConsecutive}</span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 10-Row Chart Matrix with Red Zigzag Line */}
                <div className="rounded-2xl border border-slate-100 overflow-hidden bg-white">
                  {/* Chart Header */}
                  <div className="flex items-center gap-1.5 px-2 sm:px-3 py-2.5 bg-gradient-to-r from-[#FBBF24] to-[#F59E0B] text-white text-[11px] sm:text-xs font-bold">
                    <span className="w-[100px] sm:w-[140px] shrink-0">{t.period}</span>
                    <span className="flex-1 text-center">Number</span>
                    <span className="w-5 sm:w-10 text-right shrink-0">B/S</span>
                  </div>

                  <div className="px-2 sm:px-3 flex items-stretch gap-1.5">
                    {/* Left Column: Period IDs */}
                    <div className="w-[100px] sm:w-[140px] shrink-0 divide-y divide-slate-100">
                      {pagedChartRows.map((row) => {
                        const isPreview = row.periodId === periodInfo.periodId && isRevealWindow;
                        return (
                          <div key={row.id} className="h-10 flex items-center gap-1 min-w-0">
                            <span className="font-mono tabular-nums text-[9.5px] sm:text-xs font-semibold text-slate-700 truncate">
                              {row.periodId}
                            </span>
                            {isPreview && (
                              <span className="text-[9px] font-bold text-[#D97706] shrink-0">
                                •
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Middle Column: 10-column [0..9] Balls + Exact Red Zigzag Polyline */}
                    <div className="flex-1 relative min-w-0">
                      {pagedChartRows.length > 1 && (
                        <svg
                          viewBox={`0 0 1000 ${pagedChartRows.length * 40}`}
                          preserveAspectRatio="none"
                          className="pointer-events-none absolute inset-0 w-full h-full z-0"
                        >
                          <polyline
                            fill="none"
                            stroke="#EF4444"
                            strokeWidth="1.4"
                            vectorEffect="non-scaling-stroke"
                            points={pagedChartRows
                              .map((r, i) => `${r.number * 100 + 50},${i * 40 + 20}`)
                              .join(' ')}
                          />
                        </svg>
                      )}
                      <div className="divide-y divide-slate-100 relative z-10">
                        {pagedChartRows.map((row) => (
                          <div key={row.id} className="h-10 grid grid-cols-10 items-center">
                            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                              <WingoSmallBall key={n} number={n} active={row.number === n} />
                            ))}
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Right Column: Big / Small */}
                    <div className="w-5 sm:w-10 shrink-0 divide-y divide-slate-100">
                      {pagedChartRows.map((row) => (
                        <div key={row.id} className="h-10 flex items-center justify-end">
                          <span
                            className={`sm:hidden text-[11px] font-extrabold ${
                              row.size === 'BIG' ? 'text-[#F59E0B]' : 'text-[#3B82F6]'
                            }`}
                          >
                            {row.size === 'BIG' ? 'B' : 'S'}
                          </span>
                          <span
                            className={`hidden sm:inline text-xs font-bold ${
                              row.size === 'BIG' ? 'text-[#F59E0B]' : 'text-[#3B82F6]'
                            }`}
                          >
                            {row.size === 'BIG' ? 'Big' : 'Small'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Chart Pagination < 1/50 > */}
                <div className="pt-2 border-t border-slate-100 flex items-center justify-center gap-6">
                  <button
                    type="button"
                    disabled={safeChartPage <= 1}
                    onClick={() => setChartPage((p) => Math.max(1, p - 1))}
                    className="h-9 w-9 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 disabled:opacity-40"
                    aria-label="Previous chart page"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-xs font-mono font-bold tabular-nums text-slate-600">
                    {safeChartPage}/{totalChartPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeChartPage >= totalChartPages}
                    onClick={() => setChartPage((p) => Math.min(totalChartPages, p + 1))}
                    className="h-9 w-9 rounded-xl bg-[#FBBF24] hover:bg-[#F59E0B] flex items-center justify-center text-white disabled:opacity-40"
                    aria-label="Next chart page"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {historyTab === 'my' && (
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-sm font-extrabold text-slate-900">{t.myHistory}</h4>
                  {pagedMyBets.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const firstId = pagedMyBets[0]?.id;
                        if (!firstId) return;
                        setExpandedBetId((prev) =>
                          prev === firstId || prev === null ? '__none__' : firstId
                        );
                      }}
                      className="px-3 py-1 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
                    >
                      <span>Detail</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="space-y-3">
                  {pagedMyBets.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-400">No trades placed yet.</p>
                  ) : (
                    pagedMyBets.map((b, idx) => {
                      const isExpanded =
                        expandedBetId === b.id || (expandedBetId === null && idx === 0);
                      const orderNo = buildOrderNumber(b);
                      const orderTime = formatOrderDateTime(b.createdAt, b.country);
                      const statusLabel =
                        b.status === 'WON' ? 'Win' : b.status === 'LOST' ? 'Lose' : 'Pending';
                      const winLoseDisplay =
                        b.status === 'WON'
                          ? `+${formatCurrency2(b.grossPayout || b.payout, b.country)}`
                          : b.status === 'LOST'
                            ? `-${formatCurrency2(b.stakeAmount || b.amount, b.country)}`
                            : formatCurrency2(b.stakeAmount || b.amount, b.country);
                      const taxAmount = round2(b.fee || (b.stakeAmount || b.amount) * 0.02);
                      const afterTaxAmount = round2(
                        b.contractAmount || (b.stakeAmount || b.amount) - taxAmount
                      );
                      const resColors =
                        b.resultColors ||
                        (b.winningColor ? colorResultToDots(b.winningColor) : undefined);

                      return (
                        <div
                          key={b.id}
                          className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedBetId((prev) =>
                                prev === b.id || (prev === null && idx === 0) ? '__none__' : b.id
                              )
                            }
                            className="w-full p-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/60 transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span
                                className={`w-10 h-10 rounded-xl font-bold text-xs flex items-center justify-center shrink-0 ${getSelectionBadgeClass(
                                  b
                                )}`}
                              >
                                {formatSelectionDisplay(b.selection)}
                              </span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900 font-mono tabular-nums">
                                  <span className="truncate">{b.periodId}</span>
                                  {isExpanded ? (
                                    <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                                  ) : (
                                    <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                                  {orderTime}
                                </div>
                              </div>
                            </div>

                            <div className="text-right shrink-0 space-y-1">
                              <div>
                                <span
                                  className={`inline-block px-3 py-0.5 rounded-md border text-[11px] font-bold ${
                                    b.status === 'WON'
                                      ? 'border-[#16A34A] text-[#16A34A] bg-emerald-50/40'
                                      : b.status === 'LOST'
                                        ? 'border-[#DC2626] text-[#DC2626] bg-red-50/40'
                                        : 'border-amber-500 text-amber-600 bg-amber-50/40'
                                  }`}
                                >
                                  {statusLabel}
                                </span>
                              </div>
                              <div
                                className={`text-sm font-extrabold font-mono tabular-nums ${
                                  b.status === 'WON'
                                    ? 'text-[#16A34A]'
                                    : b.status === 'LOST'
                                      ? 'text-[#DC2626]'
                                      : 'text-amber-600'
                                }`}
                              >
                                {winLoseDisplay}
                              </div>
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="px-3.5 pb-3.5 pt-1 border-t border-slate-100 space-y-1.5">
                              <div className="text-sm font-bold text-slate-900 py-1">Details</div>

                              <div className="flex items-center justify-between gap-2 bg-slate-50/90 rounded-lg px-3 py-2 text-xs">
                                <span className="text-slate-500">Order number</span>
                                <button
                                  type="button"
                                  onClick={() => copyOrderNumber(b.id, orderNo)}
                                  className="inline-flex items-center gap-1.5 font-mono text-slate-800 font-semibold hover:text-slate-950"
                                >
                                  <span>{orderNo}</span>
                                  {copiedOrderId === b.id ? (
                                    <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                                  )}
                                </button>
                              </div>

                              <div className="flex items-center justify-between gap-2 bg-slate-50/90 rounded-lg px-3 py-2 text-xs">
                                <span className="text-slate-500">Period</span>
                                <span className="font-mono text-slate-800">{b.periodId}</span>
                              </div>

                              <div className="flex items-center justify-between gap-2 bg-slate-50/90 rounded-lg px-3 py-2 text-xs">
                                <span className="text-slate-500">Purchase amount</span>
                                <span className="font-mono text-slate-800">
                                  {formatCurrency2(b.stakeAmount || b.amount, b.country)}
                                </span>
                              </div>

                              <div className="flex items-center justify-between gap-2 bg-slate-50/90 rounded-lg px-3 py-2 text-xs">
                                <span className="text-slate-500">Quantity</span>
                                <span className="font-mono text-slate-800">{b.multiplier}</span>
                              </div>

                              <div className="flex items-center justify-between gap-2 bg-slate-50/90 rounded-lg px-3 py-2 text-xs">
                                <span className="text-slate-500">Amount after tax</span>
                                <span className="font-mono text-[#DC2626]">
                                  {formatCurrency2(afterTaxAmount, b.country)}
                                </span>
                              </div>

                              <div className="flex items-center justify-between gap-2 bg-slate-50/90 rounded-lg px-3 py-2 text-xs">
                                <span className="text-slate-500">Tax</span>
                                <span className="font-mono text-slate-800">
                                  {formatCurrency2(taxAmount, b.country)}
                                </span>
                              </div>

                              <div className="flex items-center justify-between gap-2 bg-slate-50/90 rounded-lg px-3 py-2 text-xs">
                                <span className="text-slate-500">Result</span>
                                {b.resultNumber !== undefined ? (
                                  <span className="flex items-center gap-1.5 font-semibold">
                                    <span className="font-mono text-slate-900">{b.resultNumber}</span>
                                    {resColors?.map((c) => (
                                      <span
                                        key={c}
                                        className={
                                          c === 'GREEN'
                                            ? 'text-[#16A34A]'
                                            : c === 'RED'
                                              ? 'text-[#DC2626]'
                                              : 'text-[#7C3AED]'
                                        }
                                      >
                                        {c === 'GREEN' ? 'Green' : c === 'RED' ? 'Red' : 'Violet'}
                                      </span>
                                    ))}
                                    <span
                                      className={
                                        b.resultSize === 'BIG' ? 'text-[#FB923C]' : 'text-[#3B82F6]'
                                      }
                                    >
                                      {b.resultSize === 'BIG' ? 'Big' : 'Small'}
                                    </span>
                                  </span>
                                ) : (
                                  <span className="text-amber-600 font-semibold">Pending</span>
                                )}
                              </div>

                              <div className="flex items-center justify-between gap-2 bg-slate-50/90 rounded-lg px-3 py-2 text-xs">
                                <span className="text-slate-500">Select</span>
                                <span className="font-semibold text-slate-800">
                                  {formatSelectionDisplay(b.selection)}
                                </span>
                              </div>

                              <div className="flex items-center justify-between gap-2 bg-slate-50/90 rounded-lg px-3 py-2 text-xs">
                                <span className="text-slate-500">Status</span>
                                <span
                                  className={`font-bold ${
                                    b.status === 'WON'
                                      ? 'text-[#16A34A]'
                                      : b.status === 'LOST'
                                        ? 'text-[#DC2626]'
                                        : 'text-amber-600'
                                  }`}
                                >
                                  {statusLabel}
                                </span>
                              </div>

                              <div className="flex items-center justify-between gap-2 bg-slate-50/90 rounded-lg px-3 py-2 text-xs">
                                <span className="text-slate-500">Win/lose</span>
                                <span
                                  className={`font-mono font-bold ${
                                    b.status === 'WON'
                                      ? 'text-[#16A34A]'
                                      : b.status === 'LOST'
                                        ? 'text-[#DC2626]'
                                        : 'text-amber-600'
                                  }`}
                                >
                                  {b.status === 'PENDING' ? 'Pending' : winLoseDisplay}
                                </span>
                              </div>

                              <div className="flex items-center justify-between gap-2 bg-slate-50/90 rounded-lg px-3 py-2 text-xs">
                                <span className="text-slate-500">Order time</span>
                                <span className="font-mono text-slate-700">{orderTime}</span>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {filteredMyBets.length > 0 && (
                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-center gap-6">
                    <button
                      type="button"
                      disabled={safeMyPage <= 1}
                      onClick={() => setMyHistoryPage((p) => Math.max(1, p - 1))}
                      className="h-9 w-9 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 disabled:opacity-40"
                      aria-label="Previous page"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-xs font-mono font-bold tabular-nums text-slate-600">
                      {safeMyPage}/{totalMyPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeMyPage >= totalMyPages}
                      onClick={() => setMyHistoryPage((p) => Math.min(totalMyPages, p + 1))}
                      className="h-9 w-9 rounded-xl bg-[#FBBF24] hover:bg-[#F59E0B] flex items-center justify-center text-white disabled:opacity-40"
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

      {/* Trade Slip Bottom Sheet (1:1 Android WinGo Slip) */}
      {slipOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handlePlaceTrade}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden"
          >
            {/* Dynamic Colored Header + Pointer Wedge */}
            <div className="relative pb-4 bg-white">
              <div className={`bg-gradient-to-b ${slipTheme.header} px-5 pt-4 pb-6 text-center text-white`}>
                <div className="text-base font-extrabold tracking-tight">{slipMarketTitle}</div>
                <div className="mt-2.5 bg-white text-slate-900 rounded-xl py-2 px-4 text-sm font-bold shadow-xs">
                  Select {formatSelectionDisplay(slipSelection)}
                </div>
              </div>
              <div
                className="mx-auto w-0 h-0"
                style={{
                  borderLeft: '24px solid transparent',
                  borderRight: '24px solid transparent',
                  borderTop: `14px solid ${slipTheme.hex}`,
                }}
              />
            </div>

            <div className="px-5 pb-5 space-y-4">
              {/* Balance / Custom Unlimited Stake Amount */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-800">Balance</span>
                  <div className="flex items-center gap-1.5">
                    {STAKE_CHIPS.map((chip) => {
                      const active = Number(stakeAmount) === chip;
                      return (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => setStakeAmount(String(chip))}
                          className={`min-w-[40px] px-2.5 h-8 rounded-lg text-xs font-mono font-bold transition-colors ${
                            active
                              ? `${slipTheme.accentBg} text-white`
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {chip}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    Custom amount ({user.country === 'IN' ? '₹' : '৳'}) · Wallet:{' '}
                    <span className="font-mono font-bold text-slate-700">
                      {formatCurrency2(user.balance, user.country)}
                    </span>
                  </span>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    required
                    value={stakeAmount}
                    onChange={(e) => setStakeAmount(e.target.value)}
                    placeholder="Any amount"
                    className="w-36 h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 text-right text-sm font-mono font-bold text-slate-900 focus:border-[#F59E0B] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              {/* Quantity +/- & Editable Input */}
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-bold text-slate-800">Quantity</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMultiplierInput(String(Math.max(1, multInt - 1)))}
                    className={`w-9 h-9 rounded-lg ${slipTheme.accentBg} text-white flex items-center justify-center transition-colors`}
                    aria-label="Decrease quantity"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    required
                    value={multiplierInput}
                    onChange={(e) => setMultiplierInput(e.target.value)}
                    className="w-24 h-9 px-2 rounded-lg bg-slate-100 text-center text-sm font-mono font-bold text-slate-900 focus:bg-white focus:ring-1 focus:ring-slate-300 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setMultiplierInput(String(multInt + 1))}
                    className={`w-9 h-9 rounded-lg ${slipTheme.accentBg} text-white flex items-center justify-center transition-colors`}
                    aria-label="Increase quantity"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Multiplier Chips */}
              <div className="flex items-center justify-end gap-1.5 flex-wrap">
                {MULTIPLIERS.map((m) => {
                  const active = multInt === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMultiplierInput(String(m))}
                      className={`px-2.5 h-8 rounded-lg text-xs font-mono font-bold transition-colors ${
                        active
                          ? `${slipTheme.accentBg} text-white`
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      X{m}
                    </button>
                  );
                })}
              </div>

              {/* Agreement + Pre-sale rules */}
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAgreedPresale((v) => !v)}
                  className={`w-5 h-5 rounded-full flex items-center justify-center border transition-colors ${
                    agreedPresale
                      ? 'bg-[#FACC15] border-[#EAB308] text-white'
                      : 'bg-white border-slate-300 text-transparent'
                  }`}
                  aria-label="Agree to pre-sale rules"
                >
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </button>
                <span className="text-xs text-slate-600">I agree</span>
                <button
                  type="button"
                  onClick={() => setPresaleRulesOpen(true)}
                  className="text-xs font-semibold text-[#DC2626] hover:underline"
                >
                  《Pre-sale rules》
                </button>
              </div>

              {tradeFeedback?.type === 'error' && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs font-semibold text-red-700">
                  {tradeFeedback.text}
                </div>
              )}

              <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5">
                <span>Payout ({activeSlipPayoutRate}x)</span>
                <span className="font-mono font-bold text-slate-800">
                  {formatCurrency2(previewPotentialGrossPayout, user.country)}
                </span>
              </div>
            </div>

            {/* Bottom Split Bar: Cancel | Total amount */}
            <div className="grid grid-cols-12 h-12 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSlipOpen(false)}
                className="col-span-4 bg-slate-100 hover:bg-slate-200 text-slate-600 text-sm font-bold transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={placingBet || isBettingLocked}
                className={`col-span-8 ${slipTheme.accentBg} text-white text-sm font-extrabold transition-colors disabled:opacity-50`}
              >
                {placingBet
                  ? 'Placing Trade...'
                  : `Total amount ${formatCurrency2(totalBetCost, user.country)}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Pre-sale Rules Modal */}
      {presaleRulesOpen && (
        <div className="fixed inset-0 z-[60] bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">《Pre-sale rules》</h3>
              <button
                type="button"
                onClick={() => setPresaleRulesOpen(false)}
                className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-600 space-y-2 leading-relaxed">
              <p>
                1. A 2% platform service fee applies on trade contracts (e.g., for a{' '}
                {formatCurrency2(100, user.country)} purchase, tax is {formatCurrency2(2, user.country)} and
                amount after tax is {formatCurrency2(98, user.country)}).
              </p>
              <p>
                2. Betting locks 5 seconds before each round ends. Results are settled automatically via
                synchronized round outcomes.
              </p>
              <p>
                3. Winnings are credited automatically to your available wallet balance upon round completion.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setAgreedPresale(true);
                setPresaleRulesOpen(false);
              }}
              className="w-full h-10 rounded-xl bg-slate-900 text-white text-xs font-bold"
            >
              I Understand
            </button>
          </div>
        </div>
      )}

      {/* Win / Loss Result Popup (1:1 Android Winged Ticket Card) */}
      {resultPopup && (() => {
        const isWin = resultPopup.outcome === 'won';
        const colorText = resultPopup.colors
          .map((c) => (c === 'RED' ? 'Red' : c === 'GREEN' ? 'Green' : 'Violet'))
          .join('+');
        const colorBadgeBg =
          resultPopup.colors.includes('RED') && resultPopup.colors.includes('VIOLET')
            ? 'linear-gradient(90deg, #EF4444 0%, #9333EA 100%)'
            : resultPopup.colors.includes('GREEN') && resultPopup.colors.includes('VIOLET')
              ? 'linear-gradient(90deg, #16A34A 0%, #9333EA 100%)'
              : resultPopup.colors.includes('GREEN')
                ? '#16A34A'
                : resultPopup.colors.includes('VIOLET')
                  ? '#9333EA'
                  : '#EF4444';

        return (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="max-w-[330px] w-full flex flex-col items-center">
              <div
                className="relative w-full rounded-[26px] pt-11 pb-4 px-5 shadow-2xl"
                style={{
                  background: isWin
                    ? 'linear-gradient(180deg, #FDE047 0%, #FACC15 55%, #EAB308 100%)'
                    : 'linear-gradient(180deg, #8FA2BE 0%, #5D7394 100%)',
                }}
              >
                {/* Top Winged Medallion Crest */}
                <div className="absolute -top-9 left-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-none">
                  <svg
                    width="180"
                    height="68"
                    viewBox="0 0 180 68"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    aria-hidden="true"
                  >
                    {/* Platform pill behind badge */}
                    <rect
                      x="38"
                      y="52"
                      width="104"
                      height="8"
                      rx="4"
                      fill={isWin ? '#D97706' : '#334155'}
                      fillOpacity="0.55"
                    />
                    {/* Left Wing */}
                    <path
                      d="M58 31C41 25 22 25 14 31C23 33 38 35 55 37Z"
                      fill={isWin ? '#FEF9C3' : '#E2E8F0'}
                    />
                    <path
                      d="M60 39C45 36 28 37 20 42C29 44 43 44 58 45Z"
                      fill={isWin ? '#FEF08A' : '#CBD5E1'}
                    />
                    <path
                      d="M63 47C51 46 37 47 30 51C39 52 50 51 62 51Z"
                      fill={isWin ? '#FDE047' : '#94A3B8'}
                    />
                    {/* Right Wing */}
                    <path
                      d="M122 31C139 25 158 25 166 31C157 33 142 35 125 37Z"
                      fill={isWin ? '#FEF9C3' : '#E2E8F0'}
                    />
                    <path
                      d="M120 39C135 36 152 37 160 42C151 44 137 44 122 45Z"
                      fill={isWin ? '#FEF08A' : '#CBD5E1'}
                    />
                    <path
                      d="M117 47C129 46 143 47 150 51C141 52 130 51 118 51Z"
                      fill={isWin ? '#FDE047' : '#94A3B8'}
                    />
                    {/* Center Medallion Circle */}
                    <circle
                      cx="90"
                      cy="34"
                      r="25"
                      fill={isWin ? '#F59E0B' : '#CBD5E1'}
                    />
                    <circle cx="90" cy="34" r="20.5" fill="#FFFFFF" />
                    {isWin ? (
                      <g transform="translate(77, 21)">
                        <path
                          d="M18.5 3.5C14.2 3.8 10.3 5.7 7.6 8.9L4.2 9.4L2.5 12.1L6.2 13.8L9.2 16.8L10.9 20.5L13.6 18.8L14.1 15.4C17.3 12.7 19.2 8.8 19.5 4.5C19.5 3.9 19.1 3.5 18.5 3.5Z"
                          fill="#F59E0B"
                        />
                        <circle cx="13.5" cy="9.5" r="2" fill="#FFFFFF" />
                        <path
                          d="M4.5 16.5C3.5 17.5 3 19.2 3 20C3.8 20 5.5 19.5 6.5 18.5"
                          stroke="#EA580C"
                          strokeWidth="2"
                          strokeLinecap="round"
                        />
                      </g>
                    ) : (
                      <g>
                        <circle
                          cx="90"
                          cy="34"
                          r="11.5"
                          stroke="#475569"
                          strokeWidth="2"
                          fill="#F8FAFC"
                        />
                        <circle cx="86" cy="31.5" r="1.4" fill="#475569" />
                        <circle cx="94" cy="31.5" r="1.4" fill="#475569" />
                        <path
                          d="M85.5 39C86.7 37 88.2 36.2 90 36.2C91.8 36.2 93.3 37 94.5 39"
                          stroke="#475569"
                          strokeWidth="2"
                          strokeLinecap="round"
                        />
                      </g>
                    )}
                  </svg>
                </div>

                {/* Headline */}
                <h3
                  className={`text-center text-[22px] font-extrabold tracking-tight ${
                    isWin ? 'text-slate-900' : 'text-white'
                  }`}
                >
                  {isWin ? 'Congratulations' : 'Sorry'}
                </h3>

                {/* Lottery results row */}
                <div className="mt-3 flex items-center justify-center gap-1.5 flex-wrap">
                  <span
                    className={`text-[11px] font-semibold mr-0.5 ${
                      isWin ? 'text-slate-800' : 'text-white/95'
                    }`}
                  >
                    Lottery results
                  </span>
                  <span
                    className="px-2 py-0.5 rounded-md text-[11px] font-bold text-white shadow-2xs"
                    style={{ background: colorBadgeBg }}
                  >
                    {colorText}
                  </span>
                  <span
                    className={`w-6 h-6 rounded-full text-xs font-extrabold font-mono flex items-center justify-center border border-white/80 shadow-2xs ${numberBallClass(
                      resultPopup.number
                    )}`}
                  >
                    {resultPopup.number}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold text-white shadow-2xs ${
                      resultPopup.size === 'BIG' ? 'bg-[#FB923C]' : 'bg-[#22C55E]'
                    }`}
                  >
                    {resultPopup.size === 'BIG' ? 'Big' : 'Small'}
                  </span>
                </div>

                {/* Ticket Dispenser Slot */}
                <div
                  className="mt-4 mx-2 h-2.5 rounded-full"
                  style={{
                    backgroundColor: isWin ? 'rgba(146, 64, 14, 0.55)' : 'rgba(30, 41, 59, 0.55)',
                  }}
                />

                {/* White Ticket Card with Side Notches */}
                <div className="relative -mt-1 bg-white rounded-2xl px-4 py-4 text-center shadow-md">
                  <span
                    className="absolute -left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full"
                    style={{ backgroundColor: isWin ? '#F2BE13' : '#6D81A0' }}
                  />
                  <span
                    className="absolute -right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full"
                    style={{ backgroundColor: isWin ? '#F2BE13' : '#6D81A0' }}
                  />

                  <div
                    className={`text-sm font-bold ${
                      isWin ? 'text-[#D97706]' : 'text-slate-600'
                    }`}
                  >
                    {isWin ? 'Bonus' : 'Lose'}
                  </div>

                  <div
                    className={`mt-1 text-[28px] leading-tight font-black font-mono tabular-nums ${
                      isWin ? 'text-[#EA580C]' : 'text-[#EF4444]'
                    }`}
                  >
                    {isWin
                      ? formatCurrency2(resultPopup.payout, user.country)
                      : `-${formatCurrency2(resultPopup.totalStake, user.country)}`}
                  </div>

                  <div className="mt-2.5 text-[11px] text-slate-500">
                    Period: {resultPopup.gameLabel}
                  </div>
                  <div className="text-xs font-mono font-semibold text-slate-700 tabular-nums mt-0.5">
                    {resultPopup.periodId}
                  </div>
                  <div className="mt-1.5 text-[11px] font-medium text-slate-500 font-mono">
                    Pick: {resultPopup.selection} • Stake: {formatCurrency2(resultPopup.totalStake, user.country)}
                  </div>
                </div>

                {/* Bottom Auto Close Countdown Toggle */}
                <button
                  type="button"
                  onClick={() => setAutoCloseResult((v) => !v)}
                  className={`mt-3.5 flex items-center gap-2 text-xs font-semibold ${
                    isWin ? 'text-slate-900' : 'text-white'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full flex items-center justify-center ${
                      autoCloseResult
                        ? isWin
                          ? 'bg-slate-900 text-[#FACC15]'
                          : 'bg-white text-[#5D7394]'
                        : isWin
                          ? 'border border-slate-900 text-transparent'
                          : 'border border-white text-transparent'
                    }`}
                  >
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                  </span>
                  <span className="tabular-nums">
                    {autoCloseResult ? `${resultCountdown} seconds auto close` : 'Auto close paused'}
                  </span>
                </button>
              </div>

              {/* Floating Circular X Dismiss Button Below Card */}
              <button
                type="button"
                onClick={() => setResultPopup(null)}
                className="mt-4 w-10 h-10 rounded-full border-2 border-white bg-slate-950/35 hover:bg-slate-950/55 text-white flex items-center justify-center transition-transform active:scale-95"
                aria-label="Close result popup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        );
      })()}

      {/* How To Play Modal */}
      {howToPlayOpen && (
        <div className="fixed inset-0 z-[60] bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">How to play WinGo</h3>
              <button
                type="button"
                onClick={() => setHowToPlayOpen(false)}
                className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-600 space-y-2 leading-relaxed">
              <p>1. Choose your interval (30sec, 1Min, 3Min, or 5Min). Each round closes trading 5 seconds before settlement.</p>
              <p>2. Select a color (Green: 1,3,7,9; Red: 2,4,6,8; Violet: 0,5), Big (5–9) / Small (0–4), or an exact Number (0–9).</p>
              <p>3. Pick your stake &amp; quantity, confirm, and receive automatic winnings when the countdown hits 00:00.</p>
            </div>
            <button
              type="button"
              onClick={() => setHowToPlayOpen(false)}
              className="w-full h-10 rounded-xl bg-[#FACC15] text-slate-950 text-xs font-extrabold"
            >
              Got It
            </button>
          </div>
        </div>
      )}

      {/* Announcement Detail Modal */}
      {announcementOpen && (
        <div className="fixed inset-0 z-[60] bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">Platform Announcement</h3>
              <button
                type="button"
                onClick={() => setAnnouncementOpen(false)}
                className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">{announcementText}</p>
            <button
              type="button"
              onClick={() => setAnnouncementOpen(false)}
              className="w-full h-10 rounded-xl bg-slate-900 text-white text-xs font-bold"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
