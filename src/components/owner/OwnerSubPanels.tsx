import React, { useMemo, useState } from 'react';
import { deleteDoc, doc, setDoc, updateDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  Award,
  Check,
  Copy,
  Gift,
  Headphones,
  Lock,
  Plus,
  RefreshCw,
  Settings,
  Sliders,
  Trash2,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  formatCurrency,
  formatLocalTime,
  generate20CharPromoCode,
  getColorsForNumber,
  getSizeForNumber,
  getUtcPeriodInfo,
  WINGO_MARKETS,
} from '../../lib/constants';
import type {
  AuditLog,
  BetOrder,
  CountryCode,
  PlatformCountryConfig,
  PlatformGlobalConfig,
  PromoCode,
  PromotionItem,
  SupportRequest,
  UserProfile,
  WingoColor,
  WingoInterval,
  WingoRound,
  WinningShowcaseItem,
} from '../../types/rwin';

interface OwnerSubPanelsProps {
  activeTab: 'trades' | 'games' | 'winning' | 'promos' | 'support' | 'settings';
  countryFilter: 'ALL' | CountryCode;
  adminUser: UserProfile;
  bets: BetOrder[];
  rounds: WingoRound[];
  promoCodes: PromoCode[];
  promotions: PromotionItem[];
  showcaseItems: WinningShowcaseItem[];
  supportRequests: SupportRequest[];
  auditLogs: AuditLog[];
  globalConfig: PlatformGlobalConfig;
  bdConfig: PlatformCountryConfig;
  inConfig: PlatformCountryConfig;
  logAdminAction: (action: string, targetId: string, country: 'ALL' | CountryCode, details: string) => Promise<void>;
}

export const OwnerSubPanels: React.FC<OwnerSubPanelsProps> = ({
  activeTab,
  countryFilter,
  bets,
  rounds,
  promoCodes,
  promotions,
  showcaseItems,
  supportRequests,
  auditLogs,
  globalConfig,
  bdConfig,
  inConfig,
  logAdminAction,
}) => {
  // --- Live Trades State ---
  const [tradeInterval, setTradeInterval] = useState<WingoInterval>('30s');
  const [historyDateFilter, setHistoryDateFilter] = useState('');

  // --- Games & Round Control State ---
  const [controlInterval, setControlInterval] = useState<WingoInterval>('30s');
  const currentControlPeriod = getUtcPeriodInfo(controlInterval);
  const [targetPeriodOffset, setTargetPeriodOffset] = useState<0 | 1 | 2>(0);
  const targetPeriodInfo = useMemo(() => {
    return getUtcPeriodInfo(
      controlInterval,
      Date.now() + targetPeriodOffset * currentControlPeriod.durationSec * 1000
    );
  }, [controlInterval, currentControlPeriod.durationSec, targetPeriodOffset]);

  const [lockNumber, setLockNumber] = useState<number>(2);
  const [lockColor, setLockColor] = useState<WingoColor>('RED');
  const [lockSaving, setLockSaving] = useState(false);
  const [multForm, setMultForm] = useState(globalConfig.multipliers);
  const [multSaved, setMultSaved] = useState(false);

  // --- Winning & Rank State ---
  const [winCat, setWinCat] = useState<'winning_info' | 'earnings_rank'>('winning_info');
  const [winName, setWinName] = useState('');
  const [winMarket, setWinMarket] = useState('WinGo 1Min');
  const [winAmount, setWinAmount] = useState('2500');
  const [winCountry, setWinCountry] = useState<CountryCode>('BD');
  const [winRank, setWinRank] = useState('1');

  // --- Promos & Gifts State ---
  const [newPromoModalOpen, setNewPromoModalOpen] = useState(false);
  const [newCodeValue, setNewCodeValue] = useState(() => generate20CharPromoCode());
  const [promoAmtBD, setPromoAmtBD] = useState('50');
  const [promoAmtIN, setPromoAmtIN] = useState('50');
  const [promoCountry, setPromoCountry] = useState<'ALL' | CountryCode>('ALL');
  const [promoMaxUses, setPromoMaxUses] = useState('100');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const [bdDailyBase, setBdDailyBase] = useState(String(bdConfig.dailyRewardBase));
  const [bdDailyInc, setBdDailyInc] = useState(String(bdConfig.dailyRewardStreakIncrement));
  const [inDailyBase, setInDailyBase] = useState(String(inConfig.dailyRewardBase));
  const [inDailyInc, setInDailyInc] = useState(String(inConfig.dailyRewardStreakIncrement));

  const [promoTitle, setPromoTitle] = useState('');
  const [promoSubtitle, setPromoSubtitle] = useState('');
  const [promoBannerCountry, setPromoBannerCountry] = useState<'ALL' | CountryCode>('ALL');

  // --- Support State ---
  const [replyMap, setReplyMap] = useState<Record<string, string>>({});

  // --- Platform Settings State ---
  const [bdUsdtDep, setBdUsdtDep] = useState(String(bdConfig.usdtDepositRate));
  const [bdUsdtWd, setBdUsdtWd] = useState(String(bdConfig.usdtWithdrawRate));
  const [inUsdtDep, setInUsdtDep] = useState(String(inConfig.usdtDepositRate));
  const [inUsdtWd, setInUsdtWd] = useState(String(inConfig.usdtWithdrawRate));
  const [annEn, setAnnEn] = useState(globalConfig.announcement);
  const [annBn, setAnnBn] = useState(globalConfig.announcementBn);
  const [annHi, setAnnHi] = useState(globalConfig.announcementHi);
  const [settingsSaved, setSettingsSaved] = useState(false);

  const filteredBets = useMemo(() => {
    return bets.filter((b) => countryFilter === 'ALL' || b.country === countryFilter);
  }, [bets, countryFilter]);

  const activeLivePeriod = getUtcPeriodInfo(tradeInterval).periodId;
  const livePeriodBets = useMemo(() => {
    return filteredBets.filter(
      (b) => b.interval === tradeInterval && b.periodId === activeLivePeriod
    );
  }, [activeLivePeriod, filteredBets, tradeInterval]);

  const poolStats = useMemo(() => {
    const keys = ['BIG', 'SMALL', 'GREEN', 'RED', 'VIOLET', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
    const map: Record<string, { total: number; users: Set<string>; bets: BetOrder[] }> = {};
    for (const k of keys) map[k] = { total: 0, users: new Set(), bets: [] };

    const userSides: Record<string, { big: boolean; small: boolean; nickname: string; numericUid: string }> = {};
    for (const b of livePeriodBets) {
      if (!map[b.selection]) map[b.selection] = { total: 0, users: new Set(), bets: [] };
      map[b.selection].total += b.amount;
      map[b.selection].users.add(b.uid);
      map[b.selection].bets.push(b);

      if (!userSides[b.uid]) {
        userSides[b.uid] = { big: false, small: false, nickname: b.nickname, numericUid: b.numericUid };
      }
      if (b.selection === 'BIG') userSides[b.uid].big = true;
      if (b.selection === 'SMALL') userSides[b.uid].small = true;
    }

    const dualAlerts = Object.entries(userSides)
      .filter(([, v]) => v.big && v.small)
      .map(([uid, v]) => ({ uid, ...v }));

    return { map, dualAlerts };
  }, [livePeriodBets]);

  const historicalBets = useMemo(() => {
    if (!historyDateFilter) return filteredBets.slice(0, 30);
    return filteredBets.filter((b) => b.createdAt.startsWith(historyDateFilter));
  }, [filteredBets, historyDateFilter]);

  const copyVal = async (val: string, key: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedCode(key);
      window.setTimeout(() => setCopiedCode(null), 1500);
    } catch {
      // ignore
    }
  };

  // --- Handlers ---
  const handleLockRoundOutcome = async (e: React.FormEvent) => {
    e.preventDefault();
    setLockSaving(true);
    try {
      const now = new Date().toISOString();
      const roundData: WingoRound = {
        id: targetPeriodInfo.roundId,
        interval: controlInterval,
        periodId: targetPeriodInfo.periodId,
        status: 'locked',
        lockedByOwner: true,
        number: lockNumber,
        size: getSizeForNumber(lockNumber),
        colors: lockColor === 'VIOLET' && lockNumber !== 0 && lockNumber !== 5
          ? ['VIOLET']
          : getColorsForNumber(lockNumber),
        updatedAt: now,
      };
      await setDoc(doc(db, 'wingoRounds', targetPeriodInfo.roundId), roundData);
      await logAdminAction(
        'LOCK_ROUND_OUTCOME',
        targetPeriodInfo.roundId,
        'ALL',
        `Locked ${controlInterval} ${targetPeriodInfo.periodId} -> #${lockNumber} (${roundData.size})`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'wingoRounds');
    } finally {
      setLockSaving(false);
    }
  };

  const handleSaveMultipliers = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await setDoc(
        doc(db, 'platformConfig', 'global'),
        {
          ...globalConfig,
          multipliers: multForm,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      await logAdminAction('UPDATE_MULTIPLIERS', 'global', 'ALL', 'Updated WinGo payout multipliers');
      setMultSaved(true);
      window.setTimeout(() => setMultSaved(false), 1800);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'platformConfig/global');
    }
  };

  const handleAddShowcase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!winName.trim()) return;
    const id = `win_${Date.now()}`;
    try {
      await setDoc(doc(db, 'winningShowcase', id), {
        id,
        category: winCat,
        displayName: winName.trim(),
        market: winMarket,
        amount: Number(winAmount) || 0,
        country: winCountry,
        rank: Number(winRank) || 1,
        active: true,
        createdAt: new Date().toISOString(),
      });
      await logAdminAction('ADD_SHOWCASE', id, winCountry, `${winCat}: ${winName} (${winAmount})`);
      setWinName('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'winningShowcase');
    }
  };

  const handleCreatePromoCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = newCodeValue.trim().toUpperCase();
    if (code.length < 6) return;
    try {
      const payload: PromoCode = {
        code,
        amountBD: Number(promoAmtBD) || 0,
        amountIN: Number(promoAmtIN) || 0,
        country: promoCountry,
        maxUses: Math.max(1, Number(promoMaxUses) || 1),
        usedCount: 0,
        active: true,
        createdAt: new Date().toISOString(),
      };
      await setDoc(doc(db, 'promoCodes', code), payload);
      await logAdminAction('CREATE_GIFT_CODE', code, promoCountry, `BD:${payload.amountBD} IN:${payload.amountIN}`);
      await copyVal(code, code);
      setNewPromoModalOpen(false);
      setNewCodeValue(generate20CharPromoCode());
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'promoCodes');
    }
  };

  const handleSaveDailyRewardConfig = async (target: CountryCode) => {
    const base = Math.max(10, Number(target === 'BD' ? bdDailyBase : inDailyBase) || 10);
    const inc = Math.max(0, Number(target === 'BD' ? bdDailyInc : inDailyInc) || 0);
    try {
      const baseDoc = target === 'BD' ? bdConfig : inConfig;
      await setDoc(
        doc(db, 'platformConfig', target),
        {
          ...baseDoc,
          dailyRewardBase: base,
          dailyRewardStreakIncrement: inc,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      await logAdminAction('UPDATE_DAILY_REWARD', target, target, `Base ${base}, Step +${inc}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `platformConfig/${target}`);
    }
  };

  const handleCreatePromotion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoTitle.trim()) return;
    const id = `promo_${Date.now()}`;
    try {
      await setDoc(doc(db, 'promotions', id), {
        id,
        title: promoTitle.trim(),
        subtitle: promoSubtitle.trim() || 'Limited time platform campaign.',
        country: promoBannerCountry,
        active: true,
        createdAt: new Date().toISOString(),
      });
      setPromoTitle('');
      setPromoSubtitle('');
      await logAdminAction('CREATE_PROMOTION', id, promoBannerCountry, promoTitle.trim());
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'promotions');
    }
  };

  const handleSavePlatformSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const now = new Date().toISOString();
      await Promise.all([
        setDoc(
          doc(db, 'platformConfig', 'global'),
          {
            ...globalConfig,
            announcement: annEn,
            announcementBn: annBn,
            announcementHi: annHi,
            updatedAt: now,
          },
          { merge: true }
        ),
        setDoc(
          doc(db, 'platformConfig', 'BD'),
          {
            ...bdConfig,
            usdtDepositRate: Number(bdUsdtDep) || bdConfig.usdtDepositRate,
            usdtWithdrawRate: Number(bdUsdtWd) || bdConfig.usdtWithdrawRate,
            updatedAt: now,
          },
          { merge: true }
        ),
        setDoc(
          doc(db, 'platformConfig', 'IN'),
          {
            ...inConfig,
            usdtDepositRate: Number(inUsdtDep) || inConfig.usdtDepositRate,
            usdtWithdrawRate: Number(inUsdtWd) || inConfig.usdtWithdrawRate,
            updatedAt: now,
          },
          { merge: true }
        ),
      ]);
      await logAdminAction('UPDATE_PLATFORM_SETTINGS', 'global', 'ALL', 'Updated USDT rates & announcements');
      setSettingsSaved(true);
      window.setTimeout(() => setSettingsSaved(false), 2000);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'platformConfig');
    }
  };

  // --- Render Active Tab ---
  if (activeTab === 'trades') {
    return (
      <div className="space-y-5">
        <div className="bg-white rounded-3xl border border-slate-200/80 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Live Pool Breakdown · Period {activeLivePeriod}
              </h3>
              <p className="text-xs text-slate-500">
                {livePeriodBets.length} live orders in WinGo {tradeInterval.toUpperCase()}
              </p>
            </div>
            <div className="flex gap-1.5">
              {WINGO_MARKETS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setTradeInterval(m.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                    tradeInterval === m.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {m.shortLabel}
                </button>
              ))}
            </div>
          </div>

          {poolStats.dualAlerts.length > 0 && (
            <div className="mb-4 rounded-2xl bg-red-50 border border-red-200 p-3.5 space-y-1">
              <div className="flex items-center gap-2 text-xs font-extrabold text-red-700">
                <AlertTriangle className="w-4 h-4" />
                <span>Dual Big + Small Hedging Alert</span>
              </div>
              {poolStats.dualAlerts.map((a) => (
                <div key={a.uid} className="text-xs text-red-700 font-mono">
                  UID {a.numericUid} ({a.nickname}) placed both BIG & SMALL in {activeLivePeriod}
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {Object.entries(poolStats.map).map(([sel, info]) => (
              <div key={sel} className="rounded-2xl border border-slate-200/80 p-3 bg-slate-50/70">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-900">{sel}</span>
                  <span className="text-[11px] font-mono text-slate-500">{info.users.size} users</span>
                </div>
                <div className="text-sm font-extrabold font-mono text-slate-900 mt-1">
                  {info.total.toLocaleString('en-US')}
                </div>
                {info.bets.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-slate-200/60 space-y-1 max-h-24 overflow-y-auto">
                    {info.bets.map((b) => (
                      <div key={b.id} className="text-[10px] font-mono text-slate-600 flex justify-between">
                        <span className="truncate">{b.numericUid} {b.nickname}</span>
                        <span>{formatCurrency(b.amount, b.country)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-3xl border border-slate-200/80 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <h3 className="text-base font-extrabold text-slate-900">Historical Trade Analytics</h3>
            <input
              type="date"
              value={historyDateFilter}
              onChange={(e) => setHistoryDateFilter(e.target.value)}
              className="h-9 px-3 rounded-xl border border-slate-200 text-xs font-mono text-slate-800"
            />
          </div>
          <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
            {historicalBets.map((b) => (
              <div key={b.id} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <span className="font-mono font-bold text-slate-900">UID {b.numericUid}</span>{' '}
                  <span className="text-slate-600">({b.nickname})</span> ·{' '}
                  <span className="font-bold">{b.interval.toUpperCase()} {b.selection}</span>
                </div>
                <div className="font-mono font-bold text-slate-900">
                  {formatCurrency(b.amount, b.country)} ({b.status})
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (activeTab === 'games') {
    const existingLock = rounds.find((r) => r.id === targetPeriodInfo.roundId);
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form
          onSubmit={handleLockRoundOutcome}
          className="lg:col-span-6 bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <Lock className="w-5 h-5 text-[#CA8A04]" />
            <div>
              <h3 className="text-base font-extrabold text-slate-900">Round Outcome Control</h3>
              <p className="text-xs text-slate-500">Pre-lock exact number, size & color before timer reaches 0</p>
            </div>
          </div>

          <div className="flex gap-2">
            {WINGO_MARKETS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setControlInterval(m.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                  controlInterval === m.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {m.shortLabel}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2">
            {([0, 1, 2] as const).map((off) => {
              const p = getUtcPeriodInfo(
                controlInterval,
                Date.now() + off * currentControlPeriod.durationSec * 1000
              );
              return (
                <button
                  key={off}
                  type="button"
                  onClick={() => setTargetPeriodOffset(off)}
                  className={`p-2.5 rounded-xl border text-left ${
                    targetPeriodOffset === off ? 'border-[#D99B00] bg-amber-50' : 'border-slate-200'
                  }`}
                >
                  <div className="text-[11px] font-bold text-slate-500">
                    {off === 0 ? 'Current' : off === 1 ? 'Next +1' : 'Next +2'}
                  </div>
                  <div className="text-xs font-mono font-bold text-slate-900 truncate">{p.periodId}</div>
                </button>
              );
            })}
          </div>

          {existingLock?.lockedByOwner && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs font-semibold text-emerald-800">
              Currently Locked: #{existingLock.number} · {existingLock.size} · {existingLock.colors.join(' + ')}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              Select Winning Number (0–9) — Auto-sets Big/Small ({getSizeForNumber(lockNumber)})
            </label>
            <div className="grid grid-cols-5 gap-2">
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    setLockNumber(n);
                    setLockColor(getColorsForNumber(n)[0]);
                  }}
                  className={`h-10 rounded-xl font-mono font-extrabold text-sm border ${
                    lockNumber === n
                      ? 'bg-slate-900 text-[#FACC15] border-slate-900'
                      : 'bg-slate-50 text-slate-800 border-slate-200'
                  }`}
                >
                  {n} ({getSizeForNumber(n)[0]})
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Color Override</label>
            <div className="grid grid-cols-3 gap-2">
              {(['GREEN', 'VIOLET', 'RED'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setLockColor(c)}
                  className={`h-10 rounded-xl text-xs font-bold border ${
                    lockColor === c ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 text-slate-700'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={lockSaving}
            className="w-full h-11 rounded-xl font-bold text-xs text-slate-950 shadow-xs"
            style={{ background: 'linear-gradient(135deg, #FACC15 0%, #D99B00 100%)' }}
          >
            {lockSaving ? 'Locking...' : `Lock Outcome for ${targetPeriodInfo.periodId}`}
          </button>
        </form>

        <form
          onSubmit={handleSaveMultipliers}
          className="lg:col-span-6 bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <Sliders className="w-5 h-5 text-slate-700" />
            <h3 className="text-base font-extrabold text-slate-900">Payout Multipliers</h3>
          </div>
          {multSaved && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800">
              Multipliers saved.
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            {(Object.keys(multForm) as Array<keyof typeof multForm>).map((k) => (
              <div key={k}>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{k}</label>
                <input
                  type="number"
                  step="0.1"
                  value={multForm[k]}
                  onChange={(e) => setMultForm({ ...multForm, [k]: Number(e.target.value) })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm font-mono font-bold text-slate-900"
                />
              </div>
            ))}
          </div>
          <button
            type="submit"
            className="w-full h-11 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
          >
            Save Multipliers
          </button>
        </form>
      </div>
    );
  }

  if (activeTab === 'winning') {
    const visibleItems = showcaseItems.filter(
      (i) => countryFilter === 'ALL' || i.country === countryFilter
    );
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form
          onSubmit={handleAddShowcase}
          className="lg:col-span-5 bg-white rounded-3xl border border-slate-200/80 p-5 space-y-3.5"
        >
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 text-[#CA8A04]" />
            <h3 className="text-base font-extrabold text-slate-900">Add Showcase Entry</h3>
          </div>
          <select
            value={winCat}
            onChange={(e) => setWinCat(e.target.value as 'winning_info' | 'earnings_rank')}
            className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold"
          >
            <option value="winning_info">Winning Information</option>
            <option value="earnings_rank">Today&apos;s Earnings Chart</option>
          </select>
          <input
            type="text"
            required
            value={winName}
            onChange={(e) => setWinName(e.target.value)}
            placeholder="Player display name (auto-masked on Home)"
            className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
          />
          <div className="grid grid-cols-2 gap-2.5">
            <select
              value={winCountry}
              onChange={(e) => setWinCountry(e.target.value as CountryCode)}
              className="h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold"
            >
              <option value="BD">Bangladesh (৳)</option>
              <option value="IN">India (₹)</option>
            </select>
            <input
              type="text"
              value={winMarket}
              onChange={(e) => setWinMarket(e.target.value)}
              placeholder="Market (e.g. WinGo 1Min)"
              className="h-10 px-3 rounded-xl border border-slate-200 text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="number"
              required
              value={winAmount}
              onChange={(e) => setWinAmount(e.target.value)}
              placeholder="Amount"
              className="h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
            />
            <input
              type="number"
              required
              value={winRank}
              onChange={(e) => setWinRank(e.target.value)}
              placeholder="Rank"
              className="h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono"
            />
          </div>
          <button
            type="submit"
            className="w-full h-10 rounded-xl bg-slate-900 text-white text-xs font-bold"
          >
            Add Entry
          </button>
        </form>

        <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200/80 p-5">
          <h3 className="text-base font-extrabold text-slate-900 mb-3">Curated Entries</h3>
          <div className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto">
            {visibleItems.map((item) => (
              <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-slate-900">
                    #{item.rank} · {item.displayName} ({item.country})
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {item.category === 'winning_info' ? 'Winning Info' : 'Earnings Rank'} · {item.market}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold text-[#16A34A]">
                    {formatCurrency(item.amount, item.country)}
                  </span>
                  <button
                    type="button"
                    onClick={() => updateDoc(doc(db, 'winningShowcase', item.id), { active: !item.active })}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                      item.active ? 'bg-emerald-50 text-[#16A34A]' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {item.active ? 'Active' : 'Hidden'}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteDoc(doc(db, 'winningShowcase', item.id))}
                    className="p-1.5 rounded-lg text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (activeTab === 'promos') {
    const visibleCodes = promoCodes.filter(
      (c) => countryFilter === 'ALL' || c.country === 'ALL' || c.country === countryFilter
    );
    return (
      <div className="space-y-5">
        {/* Gift Code Manager */}
        <div className="bg-white rounded-3xl border border-slate-200/80 p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Gift className="w-5 h-5 text-[#7C3AED]" />
              <h3 className="text-base font-extrabold text-slate-900">Gift / Promo Code Manager</h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setNewCodeValue(generate20CharPromoCode());
                setNewPromoModalOpen(true);
              }}
              className="px-4 py-2 rounded-xl font-bold text-xs text-slate-950 flex items-center gap-1.5"
              style={{ background: 'linear-gradient(135deg, #FACC15 0%, #D99B00 100%)' }}
            >
              <Plus className="w-4 h-4" />
              <span>New Gift Code</span>
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {visibleCodes.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">No promo codes created yet.</p>
            ) : (
              visibleCodes.map((c) => (
                <div key={c.code} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-mono font-extrabold text-slate-900">{c.code}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      BD: ৳{c.amountBD} · IN: ₹{c.amountIN} · Region: {c.country} · Uses: {c.usedCount}/{c.maxUses}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copyVal(c.code, c.code)}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-800 flex items-center gap-1"
                    >
                      {copiedCode === c.code ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedCode === c.code ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteDoc(doc(db, 'promoCodes', c.code));
                        await logAdminAction('DELETE_GIFT_CODE', c.code, c.country, 'Deleted promo code');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Daily Reward Settings (BD & IN separate) + Promotions */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white rounded-3xl border border-slate-200/80 p-5 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">Daily Reward Settings</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100 space-y-2.5">
                <div className="text-xs font-extrabold text-slate-900">Bangladesh (৳ BDT)</div>
                <label className="block text-[11px] text-slate-600">Base Reward (min 10)</label>
                <input
                  type="number"
                  min={10}
                  value={bdDailyBase}
                  onChange={(e) => setBdDailyBase(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono font-bold bg-white"
                />
                <label className="block text-[11px] text-slate-600">Streak Increment</label>
                <input
                  type="number"
                  min={0}
                  value={bdDailyInc}
                  onChange={(e) => setBdDailyInc(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono font-bold bg-white"
                />
                <button
                  type="button"
                  onClick={() => handleSaveDailyRewardConfig('BD')}
                  className="w-full h-9 rounded-lg bg-slate-900 text-white text-xs font-bold"
                >
                  Save BD Reward
                </button>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100 space-y-2.5">
                <div className="text-xs font-extrabold text-slate-900">India (₹ INR)</div>
                <label className="block text-[11px] text-slate-600">Base Reward (min 10)</label>
                <input
                  type="number"
                  min={10}
                  value={inDailyBase}
                  onChange={(e) => setInDailyBase(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono font-bold bg-white"
                />
                <label className="block text-[11px] text-slate-600">Streak Increment</label>
                <input
                  type="number"
                  min={0}
                  value={inDailyInc}
                  onChange={(e) => setInDailyInc(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono font-bold bg-white"
                />
                <button
                  type="button"
                  onClick={() => handleSaveDailyRewardConfig('IN')}
                  className="w-full h-9 rounded-lg bg-slate-900 text-white text-xs font-bold"
                >
                  Save IN Reward
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200/80 p-5 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">Promotions</h3>
            <form onSubmit={handleCreatePromotion} className="space-y-2.5">
              <input
                type="text"
                required
                value={promoTitle}
                onChange={(e) => setPromoTitle(e.target.value)}
                placeholder="Promotion title"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
              />
              <input
                type="text"
                value={promoSubtitle}
                onChange={(e) => setPromoSubtitle(e.target.value)}
                placeholder="Subtitle / description"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
              />
              <div className="flex gap-2">
                <select
                  value={promoBannerCountry}
                  onChange={(e) => setPromoBannerCountry(e.target.value as 'ALL' | CountryCode)}
                  className="h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold"
                >
                  <option value="ALL">All Countries</option>
                  <option value="BD">Bangladesh</option>
                  <option value="IN">India</option>
                </select>
                <button
                  type="submit"
                  className="flex-1 h-10 rounded-xl bg-slate-900 text-white text-xs font-bold"
                >
                  Publish Promotion
                </button>
              </div>
            </form>

            <div className="divide-y divide-slate-100 max-h-44 overflow-y-auto">
              {promotions.map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-bold text-slate-900">{p.title}</div>
                    <div className="text-[11px] text-slate-500">{p.country}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateDoc(doc(db, 'promotions', p.id), { active: !p.active })}
                      className="px-2 py-1 rounded bg-slate-100 text-[11px] font-bold"
                    >
                      {p.active ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteDoc(doc(db, 'promotions', p.id))}
                      className="p-1 text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* New Gift Code Dialog (Auto-generates 20-char alphanumeric code) */}
        {newPromoModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
            <form
              onSubmit={handleCreatePromoCode}
              className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-6 space-y-4 shadow-xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-slate-900">New Gift Code</h3>
                <button
                  type="button"
                  onClick={() => setNewPromoModalOpen(false)}
                  className="text-xs font-bold text-slate-500"
                >
                  Close
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">New Code (20 chars)</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={newCodeValue}
                    onChange={(e) => setNewCodeValue(e.target.value.toUpperCase())}
                    className="flex-1 h-11 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => setNewCodeValue(generate20CharPromoCode())}
                    className="px-3 rounded-xl bg-slate-100 text-slate-800 text-xs font-bold flex items-center gap-1"
                    title="Regenerate"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => copyVal(newCodeValue, 'modal_new_code')}
                    className="px-3 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1"
                  >
                    {copiedCode === 'modal_new_code' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>Copy</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Amount BD (৳)</label>
                  <input
                    type="number"
                    min={0}
                    value={promoAmtBD}
                    onChange={(e) => setPromoAmtBD(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Amount IN (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={promoAmtIN}
                    onChange={(e) => setPromoAmtIN(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Region</label>
                  <select
                    value={promoCountry}
                    onChange={(e) => setPromoCountry(e.target.value as 'ALL' | CountryCode)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold"
                  >
                    <option value="ALL">All Countries</option>
                    <option value="BD">Bangladesh</option>
                    <option value="IN">India</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Max Uses</label>
                  <input
                    type="number"
                    min={1}
                    value={promoMaxUses}
                    onChange={(e) => setPromoMaxUses(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full h-11 rounded-xl font-bold text-xs text-slate-950"
                style={{ background: 'linear-gradient(135deg, #FACC15 0%, #D99B00 100%)' }}
              >
                Create & Copy Code
              </button>
            </form>
          </div>
        )}
      </div>
    );
  }

  if (activeTab === 'support') {
    const visibleTickets = supportRequests.filter(
      (s) => countryFilter === 'ALL' || s.country === countryFilter
    );
    return (
      <div className="bg-white rounded-3xl border border-slate-200/80 p-5">
        <div className="flex items-center gap-2 mb-4">
          <Headphones className="w-5 h-5 text-slate-700" />
          <h3 className="text-base font-extrabold text-slate-900">Customer Service Queue</h3>
        </div>
        <div className="divide-y divide-slate-100">
          {visibleTickets.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">No customer service requests.</p>
          ) : (
            visibleTickets.map((req) => (
              <div key={req.id} className="py-4 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      {req.subject} · UID {req.numericUid} ({req.nickname})
                    </div>
                    <div className="text-xs text-slate-500">
                      {req.category} · {req.country} {req.orderNo ? `· Order ${req.orderNo}` : ''}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-extrabold ${
                      req.status === 'resolved'
                        ? 'text-[#16A34A]'
                        : req.status === 'rejected'
                          ? 'text-[#DC2626]'
                          : 'text-amber-600'
                    }`}
                  >
                    {req.status.toUpperCase()}
                  </span>
                </div>
                <p className="text-xs text-slate-700 bg-slate-50 p-3 rounded-xl">{req.message}</p>
                {req.screenshotDataUrl && (
                  <img
                    src={req.screenshotDataUrl}
                    alt="Attachment"
                    className="max-h-40 rounded-xl border border-slate-200"
                  />
                )}
                {req.status === 'pending' && (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={replyMap[req.id] || ''}
                      onChange={(e) => setReplyMap({ ...replyMap, [req.id]: e.target.value })}
                      placeholder="Reply note to user..."
                      className="flex-1 h-9 px-3 rounded-xl border border-slate-200 text-xs"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        await updateDoc(doc(db, 'supportRequests', req.id), {
                          status: 'resolved',
                          adminReply: replyMap[req.id] || 'Resolved by support.',
                          updatedAt: new Date().toISOString(),
                        });
                        await logAdminAction('RESOLVE_SUPPORT', req.id, req.country, req.subject);
                      }}
                      className="px-4 h-9 rounded-xl bg-[#16A34A] text-white text-xs font-bold"
                    >
                      Approve / Resolve
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await updateDoc(doc(db, 'supportRequests', req.id), {
                          status: 'rejected',
                          adminReply: replyMap[req.id] || 'Request declined.',
                          updatedAt: new Date().toISOString(),
                        });
                        await logAdminAction('REJECT_SUPPORT', req.id, req.country, req.subject);
                      }}
                      className="px-4 h-9 rounded-xl bg-red-600 text-white text-xs font-bold"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  // Platform Settings & Security Audit Logs
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <form
        onSubmit={handleSavePlatformSettings}
        className="lg:col-span-6 bg-white rounded-3xl border border-slate-200/80 p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Settings className="w-5 h-5 text-slate-700" />
          <h3 className="text-base font-extrabold text-slate-900">Platform Rates & Announcements</h3>
        </div>
        {settingsSaved && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800">
            Platform settings updated.
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">BD USDT Deposit (৳)</label>
            <input
              type="number"
              step="0.01"
              value={bdUsdtDep}
              onChange={(e) => setBdUsdtDep(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">BD USDT Withdraw (৳)</label>
            <input
              type="number"
              step="0.01"
              value={bdUsdtWd}
              onChange={(e) => setBdUsdtWd(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">IN USDT Deposit (₹)</label>
            <input
              type="number"
              step="0.01"
              value={inUsdtDep}
              onChange={(e) => setInUsdtDep(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">IN USDT Withdraw (₹)</label>
            <input
              type="number"
              step="0.01"
              value={inUsdtWd}
              onChange={(e) => setInUsdtWd(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Announcement (EN)</label>
          <input
            type="text"
            value={annEn}
            onChange={(e) => setAnnEn(e.target.value)}
            className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Announcement (BN বাংলা)</label>
          <input
            type="text"
            value={annBn}
            onChange={(e) => setAnnBn(e.target.value)}
            className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Announcement (HI हिन्दी)</label>
          <input
            type="text"
            value={annHi}
            onChange={(e) => setAnnHi(e.target.value)}
            className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
          />
        </div>

        <button
          type="submit"
          className="w-full h-11 rounded-xl bg-slate-900 text-white text-xs font-bold"
        >
          Save Platform Settings
        </button>
      </form>

      <div className="lg:col-span-6 bg-white rounded-3xl border border-slate-200/80 p-5">
        <h3 className="text-base font-extrabold text-slate-900 mb-3">Security Audit Logs (Immutable)</h3>
        <div className="divide-y divide-slate-100 max-h-[480px] overflow-y-auto">
          {auditLogs
            .filter((l) => countryFilter === 'ALL' || l.country === 'ALL' || l.country === countryFilter)
            .map((log) => (
              <div key={log.id} className="py-2.5 text-xs">
                <div className="flex justify-between font-bold text-slate-900">
                  <span>{log.action}</span>
                  <span className="font-mono text-slate-500">{log.country}</span>
                </div>
                <div className="text-slate-600 mt-0.5">{log.details}</div>
                <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                  {formatLocalTime(log.createdAt, countryFilter === 'IN' ? 'IN' : 'BD')} · {log.adminEmail}
                </div>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
};
