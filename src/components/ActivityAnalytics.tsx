import React, { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { formatCurrency, formatLocalTime, round2 } from '../lib/constants';
import {
  normalizeBet,
  normalizeGameResult,
  normalizeRoundOverride,
  normalizeTransaction,
} from '../lib/androidSync';
import {
  getRecentClosedPeriods,
  resolveWingoOutcome,
  WINGO_GAMES,
} from '../lib/wingoEngine';
import { WingoResultDigit } from './WingoBall';
import type {
  BetOrder,
  GameResultDoc,
  LanguageCode,
  RoundOverrideDoc,
  UserProfile,
  WalletTransaction,
  WingoColor,
  WingoInterval,
} from '../types/rwin';

interface ActivityAnalyticsProps {
  user: UserProfile;
  language: LanguageCode;
  initialSubTab?: 'game' | 'bets' | 'ledger' | 'stats';
  onBack?: () => void;
}

export const ActivityAnalytics: React.FC<ActivityAnalyticsProps> = ({
  user,
  initialSubTab = 'game',
  onBack,
}) => {
  const [subTab, setSubTab] = useState<'game' | 'bets' | 'ledger' | 'stats'>(initialSubTab);
  const [gameFilter, setGameFilter] = useState<'ALL' | WingoInterval>('ALL');
  const [dateFilter, setDateFilter] = useState<'ALL' | '24H' | '7D'>('ALL');
  const [page, setPage] = useState(1);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [overridesMap, setOverridesMap] = useState<Record<string, RoundOverrideDoc>>({});
  const [resultsMap, setResultsMap] = useState<Record<string, GameResultDoc>>({});
  const [myBets, setMyBets] = useState<BetOrder[]>([]);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const uid = user?.uid;
    if (!uid || auth.currentUser?.uid !== uid) return;
    let active = true;

    const unsubOv = onSnapshot(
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
        console.warn('activity roundOverrides warning:', err);
      }
    );

    const unsubRes = onSnapshot(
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
        console.warn('activity gameResults warning:', err);
      }
    );

    const unsubBets = onSnapshot(
      query(collection(db, 'bets'), where('userId', '==', uid)),
      (snap) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        setMyBets(
          snap.docs
            .map((d) => normalizeBet(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        );
      },
      (err) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        console.warn('activity bets warning:', err);
      }
    );

    const unsubTx = onSnapshot(
      query(collection(db, 'transactions'), where('userId', '==', uid)),
      (snap) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        setTransactions(
          snap.docs
            .map((d) => normalizeTransaction(d.id, d.data() as Record<string, unknown>, user.country))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        );
      },
      (err) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        console.warn('activity tx warning:', err);
      }
    );

    return () => {
      active = false;
      unsubOv();
      unsubRes();
      unsubBets();
      unsubTx();
    };
  }, [user.country, user?.uid]);

  // Combined live game results across selected interval(s)
  const gameRows = useMemo(() => {
    const intervals: WingoInterval[] =
      gameFilter === 'ALL' ? ['30s', '1m', '3m', '5m'] : [gameFilter];
    const collected = intervals.flatMap((itv) => {
      const periods = getRecentClosedPeriods(itv, gameFilter === 'ALL' ? 12 : 40, nowMs);
      return periods.map((p, idx) => {
        const resolved = resolveWingoOutcome(
          p.gameCode,
          p.periodId,
          overridesMap[p.roundId],
          resultsMap[p.roundId]
        );
        return {
          ...resolved,
          sortTs: nowMs - (idx + 1) * p.durationSec * 1000,
        };
      });
    });
    return collected.sort((a, b) => b.sortTs - a.sortTs);
  }, [gameFilter, nowMs, overridesMap, resultsMap]);

  const dateCutoffMs = useMemo(() => {
    if (dateFilter === '24H') return nowMs - 24 * 3600 * 1000;
    if (dateFilter === '7D') return nowMs - 7 * 24 * 3600 * 1000;
    return 0;
  }, [dateFilter, nowMs]);

  const filteredBets = useMemo(() => {
    return myBets.filter((b) => {
      if (gameFilter !== 'ALL' && b.interval !== gameFilter) return false;
      if (dateCutoffMs > 0) {
        const ts = new Date(b.createdAt).getTime();
        if (!Number.isNaN(ts) && ts < dateCutoffMs) return false;
      }
      return true;
    });
  }, [dateCutoffMs, gameFilter, myBets]);

  const filteredLedger = useMemo(() => {
    return transactions.filter((tx) => {
      if (dateCutoffMs > 0) {
        const ts = new Date(tx.createdAt).getTime();
        if (!Number.isNaN(ts) && ts < dateCutoffMs) return false;
      }
      return true;
    });
  }, [dateCutoffMs, transactions]);

  const statsSummary = useMemo(() => {
    const totalCount = filteredBets.length;
    const wonList = filteredBets.filter((b) => b.status === 'WON');
    const lostList = filteredBets.filter((b) => b.status === 'LOST');
    const totalStaked = round2(filteredBets.reduce((s, b) => s + (b.stakeAmount || b.amount || 0), 0));
    const totalPayout = round2(wonList.reduce((s, b) => s + (b.grossPayout || b.payout || 0), 0));
    const netProfit = round2(
      filteredBets.reduce((s, b) => {
        if (b.status === 'WON') return s + (b.netProfit || (b.grossPayout || b.payout) - (b.stakeAmount || b.amount));
        if (b.status === 'LOST') return s - (b.stakeAmount || b.amount);
        return s;
      }, 0)
    );
    const settledCount = wonList.length + lostList.length;
    const winRate = settledCount > 0 ? Math.round((wonList.length / settledCount) * 100) : 0;

    return { totalCount, wonCount: wonList.length, lostCount: lostList.length, totalStaked, totalPayout, netProfit, winRate };
  }, [filteredBets]);

  const renderDot = (c: WingoColor) => {
    if (c === 'GREEN') return 'bg-[#16A34A]';
    if (c === 'RED') return 'bg-[#DC2626]';
    return 'bg-[#7C3AED]';
  };

  const pageSize = 12;
  const activeListLen =
    subTab === 'game' ? gameRows.length : subTab === 'bets' ? filteredBets.length : filteredLedger.length;
  const totalPages = Math.max(1, Math.ceil(activeListLen / pageSize));
  const safePage = Math.min(page, totalPages);

  return (
    <div className="space-y-4">
      {/* Android Gold Header Bar */}
      <div
        className="-mx-3 sm:mx-0 sm:rounded-3xl px-4 py-3.5 text-slate-950 shadow-xs"
        style={{ background: 'linear-gradient(135deg, #FACC15 0%, #F59E0B 100%)' }}
      >
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="w-8 h-8 rounded-full bg-white/30 hover:bg-white/50 flex items-center justify-center transition-colors"
              aria-label="Back"
            >
              <ArrowLeft className="w-4 h-4 text-slate-950" />
            </button>
          )}
          <h1 className="text-lg font-extrabold font-display tracking-tight">Activity &amp; Analytics</h1>
        </div>
      </div>

      {/* 4 Segmented Tabs (Game | My Bets | Ledger | Statistics &) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-1.5 shadow-xs grid grid-cols-4 gap-1">
        {(
          [
            { id: 'game', label: 'Game' },
            { id: 'bets', label: 'My Bets' },
            { id: 'ledger', label: 'Ledger' },
            { id: 'stats', label: 'Statistics &' },
          ] as const
        ).map((tab) => {
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSubTab(tab.id);
                setPage(1);
              }}
              className={`py-2 px-2 rounded-xl text-xs font-bold transition-all truncate ${
                active
                  ? 'bg-[#FFF3D6] text-slate-950 shadow-2xs border border-amber-300/60'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Game & Date Filter Chip Rows */}
      <div className="space-y-2">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          <button
            type="button"
            onClick={() => {
              setGameFilter('ALL');
              setPage(1);
            }}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all border ${
              gameFilter === 'ALL'
                ? 'bg-[#FFF3D6] border-amber-300 text-amber-800'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            All Games
          </button>
          {WINGO_GAMES.map((g) => {
            const active = gameFilter === g.interval;
            return (
              <button
                key={g.gameCode}
                type="button"
                onClick={() => {
                  setGameFilter(g.interval);
                  setPage(1);
                }}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all border ${
                  active
                    ? 'bg-[#FFF3D6] border-amber-300 text-amber-800'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {g.label.replace('WinGo', 'WinGo')}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {(
            [
              { id: 'ALL', label: 'All Dates' },
              { id: '24H', label: 'Last 24h' },
              { id: '7D', label: 'Last 7 days' },
            ] as const
          ).map((df) => {
            const active = dateFilter === df.id;
            return (
              <button
                key={df.id}
                type="button"
                onClick={() => {
                  setDateFilter(df.id);
                  setPage(1);
                }}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all border ${
                  active
                    ? 'bg-[#FFF3D6] border-amber-300 text-amber-800'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {df.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Content */}
      {subTab === 'game' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-bold text-slate-500 bg-slate-50/60">
                  <th className="py-3 px-4">Period</th>
                  <th className="py-3 px-2 text-center">Number</th>
                  <th className="py-3 px-2 text-center">Big Small</th>
                  <th className="py-3 px-4 text-right">Color</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {gameRows.slice((safePage - 1) * pageSize, safePage * pageSize).map((row) => (
                  <tr key={row.roundId} className="hover:bg-slate-50/60">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700 font-semibold">
                      {row.periodId}
                    </td>
                    <td className="py-3 px-2 text-center">
                      <WingoResultDigit number={row.winningNumber} size="sm" />
                    </td>
                    <td className="py-3 px-2 text-center font-semibold text-slate-700">
                      {row.sizeResult === 'BIG' ? 'Big' : 'Small'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {row.colors.map((c) => (
                          <span key={c} className={`w-2.5 h-2.5 rounded-full inline-block ${renderDot(c)}`} />
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div className="p-3 border-t border-slate-100 flex items-center justify-between">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="w-8 h-8 rounded-xl border border-slate-200 flex items-center justify-center text-slate-700 disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono text-slate-500">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="w-8 h-8 rounded-xl bg-[#FACC15] text-slate-950 flex items-center justify-center disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {subTab === 'bets' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-2.5 shadow-xs">
          {filteredBets.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">No trade records match these filters.</p>
          ) : (
            filteredBets.slice((safePage - 1) * pageSize, safePage * pageSize).map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-between gap-3 py-2.5 px-3 rounded-xl bg-slate-50/80 border border-slate-100"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-bold">
                      {b.interval.toUpperCase()}
                    </span>
                    <span className="text-xs font-bold text-slate-900 truncate">Select {b.selection}</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 mt-0.5 truncate">
                    {b.periodId} · {formatLocalTime(b.createdAt, user.country)}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div
                    className={`text-xs font-extrabold font-mono ${
                      b.status === 'WON'
                        ? 'text-[#16A34A]'
                        : b.status === 'LOST'
                          ? 'text-[#DC2626]'
                          : 'text-amber-600'
                    }`}
                  >
                    {b.status === 'WON'
                      ? `+${formatCurrency(b.grossPayout || b.payout, b.country)}`
                      : b.status === 'LOST'
                        ? `-${formatCurrency(b.stakeAmount || b.amount, b.country)}`
                        : formatCurrency(b.stakeAmount || b.amount, b.country)}
                  </div>
                  <div className="text-[10px] font-bold uppercase text-slate-400">{b.status}</div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'ledger' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-2.5 shadow-xs">
          {filteredLedger.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">No ledger entries found.</p>
          ) : (
            filteredLedger.slice((safePage - 1) * pageSize, safePage * pageSize).map((tx) => (
              <div
                key={tx.id}
                className="flex items-center justify-between gap-3 py-2.5 px-3 rounded-xl bg-slate-50/80 border border-slate-100"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate">{tx.title}</div>
                  <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                    {formatLocalTime(tx.createdAt, user.country)}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div
                    className={`text-xs font-extrabold font-mono ${
                      tx.amount >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                    }`}
                  >
                    {tx.amount >= 0
                      ? `+${formatCurrency(tx.amount, tx.country)}`
                      : formatCurrency(tx.amount, tx.country)}
                  </div>
                  <div className="text-[10px] font-mono text-slate-400">
                    Bal {formatCurrency(tx.balanceAfter, tx.country)}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'stats' && (
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
            <div className="text-xs text-slate-500">Total Trades</div>
            <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1">
              {statsSummary.totalCount}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Won {statsSummary.wonCount} · Lost {statsSummary.lostCount}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
            <div className="text-xs text-slate-500">Win Rate</div>
            <div className="text-2xl font-extrabold font-mono text-[#16A34A] mt-1">
              {statsSummary.winRate}%
            </div>
            <div className="text-[11px] text-slate-500 mt-1">Settled WinGo rounds</div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
            <div className="text-xs text-slate-500">Total Volume</div>
            <div className="text-xl font-extrabold font-mono text-slate-900 mt-1">
              {formatCurrency(statsSummary.totalStaked, user.country)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Gross payout {formatCurrency(statsSummary.totalPayout, user.country)}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
            <div className="text-xs text-slate-500 flex items-center gap-1">
              <span>Net Profit / Loss</span>
              {statsSummary.netProfit >= 0 ? (
                <TrendingUp className="w-3.5 h-3.5 text-[#16A34A]" />
              ) : (
                <TrendingDown className="w-3.5 h-3.5 text-[#DC2626]" />
              )}
            </div>
            <div
              className={`text-xl font-extrabold font-mono mt-1 ${
                statsSummary.netProfit >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
              }`}
            >
              {statsSummary.netProfit >= 0 ? '+' : ''}
              {formatCurrency(statsSummary.netProfit, user.country)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">Filtered window</div>
          </div>
        </div>
      )}
    </div>
  );
};
