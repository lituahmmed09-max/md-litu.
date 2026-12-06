import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Bell,
  ChevronRight,
  Clock,
  Crown,
  Flame,
  Gift,
  History,
  Landmark,
  Megaphone,
  Receipt,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sparkles,
  Trophy,
  Vault,
  Wallet,
} from 'lucide-react';
import {
  BRAND_LOGO_URL,
  formatCurrency,
  getCurrencySymbol,
  getLocalDateString,
  maskDisplayName,
  OWNER_EMAIL,
  resolveAvatarUrl,
} from '../lib/constants';
import { getGameSpecByCode, getWingoPeriodInfo, WINGO_GAMES } from '../lib/wingoEngine';
import { getTranslations } from '../lib/i18n';
import type {
  LanguageCode,
  LeaderboardDoc,
  PlatformGlobalConfig,
  UserProfile,
  WingoInterval,
  WinningFeedDoc,
} from '../types/rwin';

interface HomeDashboardProps {
  user: UserProfile;
  globalConfig: PlatformGlobalConfig;
  language: LanguageCode;
  winningFeedItems: WinningFeedDoc[];
  leaderboardItems: LeaderboardDoc[];
  onNavigateTab: (tab: 'home' | 'activity' | 'wingo' | 'wallet' | 'rewards' | 'promo' | 'account') => void;
  onOpenWingoMarket: (interval: WingoInterval) => void;
  onOpenWalletMode: (mode: 'overview' | 'deposit' | 'withdraw' | 'ledger') => void;
  onOpenRewardsPanel: (panel: 'daily' | 'vault' | 'gift') => void;
  onOpenActivitySubTab: (sub: 'game' | 'bets' | 'ledger' | 'stats') => void;
  onOpenNotifications: () => void;
  onOpenOwnerConsole: () => void;
  onOpenSupport: () => void;
}

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  user,
  globalConfig,
  language,
  winningFeedItems,
  leaderboardItems,
  onNavigateTab,
  onOpenWingoMarket,
  onOpenWalletMode,
  onOpenRewardsPanel,
  onOpenActivitySubTab,
  onOpenNotifications,
  onOpenOwnerConsole,
}) => {
  const t = getTranslations(language);
  const [tickerOffset, setTickerOffset] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | WingoInterval>('ALL');

  const isOwner =
    (user.email || '').toLowerCase() === OWNER_EMAIL.toLowerCase() || user.role === 'SUPER_ADMIN';

  const announcementText =
    language === 'BN'
      ? globalConfig.announcementBn || globalConfig.announcement
      : language === 'HI'
        ? globalConfig.announcementHi || globalConfig.announcement
        : globalConfig.announcement;

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const activeWinningFeed = useMemo(() => {
    return winningFeedItems
      .filter((i) => i.enabled)
      .sort((a, b) => a.sortOrder - b.sortOrder || b.updatedAt.localeCompare(a.updatedAt));
  }, [winningFeedItems]);

  useEffect(() => {
    if (activeWinningFeed.length <= 5) {
      setTickerOffset(0);
      return;
    }
    const id = window.setInterval(() => {
      setTickerOffset((prev) => (prev + 1) % activeWinningFeed.length);
    }, 3200);
    return () => window.clearInterval(id);
  }, [activeWinningFeed.length]);

  const visibleWinningCards = useMemo(() => {
    if (activeWinningFeed.length <= 5) return activeWinningFeed;
    const out: WinningFeedDoc[] = [];
    for (let i = 0; i < 5; i++) {
      out.push(activeWinningFeed[(tickerOffset + i) % activeWinningFeed.length]);
    }
    return out;
  }, [activeWinningFeed, tickerOffset]);

  const earningsChart = useMemo(() => {
    return leaderboardItems
      .filter((entry) => entry.todayTradeVolume > 0 || entry.fullBalance > 0)
      .sort((a, b) => b.todayTradeVolume - a.todayTradeVolume || b.fullBalance - a.fullBalance)
      .slice(0, 6);
  }, [leaderboardItems]);

  const todayStr = getLocalDateString(user.country);
  const claimedToday = user.dailyCheckInLastDate === todayStr;
  const streakDay = Math.max(0, Math.trunc(Number(user.dailyCheckInStreak || 0)));

  const handleRefreshBalance = () => {
    setRefreshing(true);
    window.setTimeout(() => setRefreshing(false), 600);
  };

  const marketGradients: Record<WingoInterval, { gradient: string; fullName: string }> = {
    '30s': { gradient: 'from-[#10B981] to-[#14B8A6]', fullName: 'Wingo 30 Seconds' },
    '1m': { gradient: 'from-[#22C55E] to-[#16A34A]', fullName: 'Wingo 1 Minute' },
    '3m': { gradient: 'from-[#0EA5E9] to-[#2563EB]', fullName: 'Wingo 3 Minutes' },
    '5m': { gradient: 'from-[#0D9488] to-[#059669]', fullName: 'Wingo 5 Minutes' },
  };

  const displayedMarkets =
    selectedCategory === 'ALL'
      ? WINGO_GAMES
      : WINGO_GAMES.filter((m) => m.interval === selectedCategory);

  return (
    <div className="space-y-4 pb-4">
      {/* Top Native Mobile Greeting Header */}
      <div className="lg:hidden flex items-center justify-between gap-2 pt-0.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={BRAND_LOGO_URL}
            alt="RWIN"
            referrerPolicy="no-referrer"
            className="w-9 h-9 rounded-full object-cover border-2 border-[#FACC15] shadow-xs shrink-0"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-base font-black font-display tracking-tight text-slate-900">
                RWIN
              </span>
              <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-extrabold">
                VIP {user.vipLevel}
              </span>
              <span className="px-1.5 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600 text-[10px] font-bold">
                {user.country} · {getCurrencySymbol(user.country)}
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 truncate">
              {user.nickname} · UID {user.numericUid}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isOwner && (
            <button
              type="button"
              onClick={onOpenOwnerConsole}
              className="w-9 h-9 rounded-full bg-amber-100 border border-amber-300 text-amber-900 flex items-center justify-center shadow-2xs"
              aria-label="Admin Panel"
            >
              <Shield className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenNotifications}
            className="relative w-9 h-9 rounded-full bg-white border border-slate-200/80 text-slate-700 flex items-center justify-center shadow-2xs hover:bg-slate-50"
            aria-label="Notifications"
          >
            <Bell className="w-4 h-4" />
            <span className="absolute top-2 right-2.5 w-1.5 h-1.5 rounded-full bg-[#EF4444]" />
          </button>
        </div>
      </div>

      {/* Live Announcement Ticker Strip */}
      <div className="bg-white rounded-2xl border border-slate-200/80 px-3.5 py-2.5 flex items-center gap-2.5 shadow-2xs">
        <div className="w-7 h-7 rounded-xl bg-amber-100 text-[#D97706] flex items-center justify-center shrink-0">
          <Megaphone className="w-3.5 h-3.5" />
        </div>
        <p className="text-xs font-medium text-slate-700 truncate flex-1">{announcementText}</p>
      </div>

      {/* Dark VIP Loyalty Banner */}
      <button
        type="button"
        onClick={() => onNavigateTab('rewards')}
        className="w-full rounded-2xl px-4 py-3.5 text-left flex items-center justify-between gap-3 shadow-sm transition-transform active:scale-[0.99]"
        style={{ background: 'linear-gradient(135deg, #1E2430 0%, #2B313F 100%)' }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-amber-400/15 border border-amber-400/30 text-[#FACC15] flex items-center justify-center shrink-0">
            <Crown className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] font-extrabold tracking-wider text-[#FACC15] uppercase">
              VIP LOYALTY • SAFE VAULT
            </div>
            <div className="text-sm font-extrabold text-white truncate">Special Loyalty Reward</div>
            <div className="text-[11px] text-slate-300 truncate">
              Level up VIP 1-10 &amp; protect funds in Safe Vault
            </div>
          </div>
        </div>
        <span className="px-3 py-1.5 rounded-xl bg-[#FACC15] text-slate-950 text-xs font-extrabold inline-flex items-center gap-0.5 shrink-0">
          <span>VIP</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </span>
      </button>

      {/* Golden Total Balance Hero Card */}
      <div
        className="rounded-3xl p-5 shadow-md text-white relative overflow-hidden"
        style={{ background: 'linear-gradient(135deg, #FBBF24 0%, #F59E0B 60%, #EA580C 145%)' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-white/90">
              <span>Total Balance</span>
              <button
                type="button"
                onClick={handleRefreshBalance}
                className="p-0.5 rounded-full hover:bg-white/20 transition-colors"
                aria-label="Refresh balance"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
            </div>
            <div className="mt-1 text-3xl sm:text-4xl font-black font-mono tabular-nums tracking-tight text-white drop-shadow-2xs">
              {formatCurrency(user.balance, user.country)}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab('rewards')}
            className="px-3 py-1.5 rounded-xl bg-white/95 text-amber-700 text-xs font-extrabold inline-flex items-center gap-1 shadow-xs shrink-0"
          >
            <Crown className="w-3.5 h-3.5 text-[#F59E0B]" />
            <span>VIP</span>
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onOpenWalletMode('withdraw')}
            className="h-11 rounded-2xl bg-white hover:bg-slate-50 text-slate-900 font-extrabold text-sm shadow-xs transition-all active:scale-[0.98]"
          >
            {t.withdraw}
          </button>
          <button
            type="button"
            onClick={() => onOpenWalletMode('deposit')}
            className="h-11 rounded-2xl bg-[#10B981] hover:bg-[#059669] text-white font-extrabold text-sm shadow-xs transition-all active:scale-[0.98]"
          >
            {t.deposit}
          </button>
        </div>
      </div>

      {/* Category Filter Icon Strip */}
      <div className="grid grid-cols-5 gap-2">
        {(
          [
            { id: 'ALL', label: 'ALL', icon: Flame },
            { id: '30s', label: '30sec', icon: Clock },
            { id: '1m', label: '1Min', icon: Clock },
            { id: '3m', label: '3Min', icon: Clock },
            { id: '5m', label: '5Min', icon: Clock },
          ] as const
        ).map((cat) => {
          const Icon = cat.icon;
          const active = selectedCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                setSelectedCategory(cat.id);
                if (cat.id !== 'ALL') {
                  onOpenWingoMarket(cat.id);
                }
              }}
              className={`rounded-2xl py-2.5 px-1 flex flex-col items-center justify-center gap-1 border transition-all ${
                active
                  ? 'bg-gradient-to-b from-[#FFEDD5] to-white border-[#F97316]/60 text-[#EA580C] shadow-xs'
                  : 'bg-white border-slate-200/80 text-slate-600 hover:border-amber-300'
              }`}
            >
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                  active ? 'bg-[#F97316] text-white' : 'bg-slate-100 text-slate-500'
                }`}
              >
                <Icon className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-bold leading-none">{cat.label}</span>
            </button>
          );
        })}
      </div>

      {/* Super Jackpot Showcase Card */}
      <div className="rounded-3xl bg-gradient-to-b from-[#FFF5DF] via-white to-white border border-amber-200/80 p-4 shadow-xs space-y-3">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-2xl bg-[#FACC15] text-slate-950 flex items-center justify-center shrink-0 shadow-2xs">
            <Crown className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-slate-900">Super Jackpot</h3>
            <p className="text-[11px] text-slate-600 leading-snug">
              Predict Winning Numbers &amp; Colors to Unlock Bonus Rewards
            </p>
            <div className="text-xs font-extrabold text-slate-900 mt-1">
              Highest Payout: <span className="text-[#EA580C]">8.82x Gross</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => onOpenWingoMarket('30s')}
            className="rounded-2xl p-3 text-left text-white bg-gradient-to-br from-[#EF4444] to-[#DC2626] shadow-xs hover:brightness-105 transition-all active:scale-[0.98]"
          >
            <span className="inline-block px-2 py-0.5 rounded-md bg-white/20 text-[10px] font-mono font-extrabold">
              8.82x
            </span>
            <div className="mt-3 text-xs font-extrabold leading-tight">Exact Number</div>
            <div className="text-[10px] text-white/85 mt-0.5">WinGo 30sec</div>
          </button>

          <button
            type="button"
            onClick={() => onOpenWingoMarket('1m')}
            className="rounded-2xl p-3 text-left text-white bg-gradient-to-br from-[#8B5CF6] to-[#7C3AED] shadow-xs hover:brightness-105 transition-all active:scale-[0.98]"
          >
            <span className="inline-block px-2 py-0.5 rounded-md bg-white/20 text-[10px] font-mono font-extrabold">
              4.41x
            </span>
            <div className="mt-3 text-xs font-extrabold leading-tight">Violet Split</div>
            <div className="text-[10px] text-white/85 mt-0.5">WinGo 1Min</div>
          </button>

          <button
            type="button"
            onClick={() => onOpenWingoMarket('3m')}
            className="rounded-2xl p-3 text-left text-white bg-gradient-to-br from-[#3B82F6] to-[#2563EB] shadow-xs hover:brightness-105 transition-all active:scale-[0.98]"
          >
            <span className="inline-block px-2 py-0.5 rounded-md bg-white/20 text-[10px] font-mono font-extrabold">
              1.96x
            </span>
            <div className="mt-3 text-xs font-extrabold leading-tight">Big / Small</div>
            <div className="text-[10px] text-white/85 mt-0.5">WinGo 3Min</div>
          </button>
        </div>

        <button
          type="button"
          onClick={() => onOpenWingoMarket('30s')}
          className="w-full h-11 rounded-2xl font-extrabold text-sm text-slate-950 shadow-xs hover:brightness-95 transition-all"
          style={{ background: 'linear-gradient(135deg, #FDE047 0%, #FACC15 55%, #F59E0B 100%)' }}
        >
          Look Super Jackpot
        </button>
      </div>

      {/* Wingo Big/Small Trading 2x2 Grid */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
              Wingo Big/Small Trading
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-extrabold">
              ALL 6
            </span>
          </div>
          <button
            type="button"
            onClick={() => onOpenWingoMarket('30s')}
            className="text-xs font-extrabold text-[#D97706] inline-flex items-center gap-0.5"
          >
            <span>Play Now</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {displayedMarkets.map((m) => {
            const pInfo = getWingoPeriodInfo(m.interval, nowMs);
            const mm = String(Math.floor(pInfo.remainingSec / 60)).padStart(2, '0');
            const ss = String(pInfo.remainingSec % 60).padStart(2, '0');
            const style = marketGradients[m.interval];
            return (
              <button
                key={m.gameCode}
                type="button"
                onClick={() => onOpenWingoMarket(m.interval)}
                className={`rounded-2xl p-3.5 text-left text-white bg-gradient-to-br ${style.gradient} shadow-sm hover:brightness-105 transition-all active:scale-[0.98]`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2 py-0.5 rounded-lg bg-white/25 text-[11px] font-mono font-extrabold">
                    {m.shortLabel}
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-black/20 text-[11px] font-mono font-bold tabular-nums inline-flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 animate-pulse" />
                    {mm}:{ss}
                  </span>
                </div>
                <div className="mt-4 text-sm font-extrabold leading-tight">{style.fullName}</div>
                <div className="text-[11px] font-mono text-white/85 mt-0.5">
                  #{pInfo.periodId.slice(-9)}
                </div>
              </button>
            );
          })}
        </div>

        {/* CHART + BONUS Split Mini Cards */}
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onOpenActivitySubTab('game')}
            className="rounded-2xl p-3.5 text-left bg-gradient-to-br from-[#ECFEFF] to-[#E0F2FE] border border-cyan-200/70 hover:border-cyan-300 transition-all"
          >
            <div className="flex items-center justify-between">
              <span className="px-2 py-0.5 rounded-md bg-cyan-600 text-white text-[10px] font-extrabold">
                CHART
              </span>
              <BarChart3 className="w-4 h-4 text-cyan-700" />
            </div>
            <div className="mt-2.5 text-sm font-extrabold text-slate-900">Trade Chart</div>
            <div className="text-[11px] text-slate-600">Live 100 rounds</div>
          </button>

          <button
            type="button"
            onClick={() => onOpenRewardsPanel('daily')}
            className="rounded-2xl p-3.5 text-left bg-gradient-to-br from-[#FFFBEB] to-[#FEF3C7] border border-amber-200/80 hover:border-amber-300 transition-all"
          >
            <div className="flex items-center justify-between">
              <span className="px-2 py-0.5 rounded-md bg-amber-500 text-slate-950 text-[10px] font-extrabold">
                BONUS
              </span>
              <Gift className="w-4 h-4 text-amber-700" />
            </div>
            <div className="mt-2.5 text-sm font-extrabold text-slate-900">Daily Rewards</div>
            <div className="text-[11px] text-slate-600">Streak &amp; VIP Safe</div>
          </button>
        </div>
      </div>

      {/* Winning Information (`winningFeed`) */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-1.5">
            <Trophy className="w-4 h-4 text-[#D97706]" />
            <span>{t.winningInfo}</span>
          </h3>
          {activeWinningFeed.length > 5 && (
            <span className="text-[11px] font-mono font-semibold text-slate-400">
              Live ({activeWinningFeed.length})
            </span>
          )}
        </div>

        <div className="space-y-2">
          {visibleWinningCards.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/70 p-6 text-center text-xs text-slate-400">
              No winning entries available.
            </div>
          ) : (
            visibleWinningCards.map((item, idx) => {
              const spec = getGameSpecByCode(item.gameCode);
              return (
                <div
                  key={`${item.id}_${idx}`}
                  className="rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2.5 border border-amber-200/70 shadow-2xs"
                  style={{
                    background: 'linear-gradient(90deg, #FFFFFF 0%, #FEF3C7 55%, #FDE68A 100%)',
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="relative shrink-0">
                      <img
                        src={resolveAvatarUrl(item.avatarId)}
                        alt={item.accountName}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover border-2 border-white shadow-xs"
                      />
                      <span className="absolute -bottom-1 -right-1 px-1 py-0.2 rounded bg-slate-900 text-[#FACC15] text-[8px] font-mono font-extrabold">
                        V{item.vipLevel}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">
                          {item.accountName}
                        </span>
                      </div>
                      <span className="inline-block mt-0.5 px-2 py-0.5 rounded-md bg-[#FACC15] text-slate-950 text-[10px] font-extrabold">
                        WinGo {spec.shortLabel}
                      </span>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-sm font-black font-mono tabular-nums text-[#16A34A]">
                      +{formatCurrency(item.winningAmount, user.country)}
                    </div>
                    <div className="text-[10px] font-semibold text-slate-500">Winning amount</div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Today's Earnings Chart (`leaderboard`) */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-4 shadow-xs">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900">{t.todaysEarnings}</h3>
          <button
            type="button"
            onClick={() => onOpenActivitySubTab('stats')}
            className="px-3 py-1 rounded-xl bg-[#FACC15] text-slate-950 text-[11px] font-extrabold"
          >
            Top Traders
          </button>
        </div>
        <div className="space-y-2">
          {earningsChart.length === 0 ? (
            <p className="text-xs text-slate-400 py-5 text-center">No leaderboard entries available.</p>
          ) : (
            earningsChart.map((entry, idx) => (
              <div
                key={entry.id}
                className="flex items-center justify-between py-2.5 px-3 rounded-2xl bg-slate-50/80 border border-slate-100"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`px-2 h-7 rounded-lg font-mono text-[11px] font-extrabold flex items-center justify-center shrink-0 ${
                      idx === 0
                        ? 'bg-[#FACC15] text-slate-950'
                        : idx === 1
                          ? 'bg-slate-200 text-slate-800'
                          : idx === 2
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    NO{idx + 1}
                  </span>
                  <img
                    src={resolveAvatarUrl(entry.avatarUrl)}
                    alt={maskDisplayName(entry.displayName)}
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                      {maskDisplayName(entry.displayName)}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500">VIP {entry.vipLevel}</div>
                  </div>
                </div>
                <div className="text-xs sm:text-sm font-extrabold font-mono tabular-nums text-slate-900 shrink-0 ml-2">
                  {formatCurrency(entry.fullBalance, user.country)}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Quick Action Cards (Daily Reward + Safe Vault) */}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onOpenRewardsPanel('daily')}
          className="bg-white rounded-2xl border border-slate-200/80 p-3.5 flex items-center justify-between text-left hover:border-amber-300 shadow-2xs"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-[#D97706] flex items-center justify-center shrink-0">
              <Gift className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-900 truncate">Daily Reward</div>
              <div className="text-[11px] font-semibold text-emerald-600">
                D{streakDay || 1} • {claimedToday ? 'Claimed' : 'Ready'}
              </div>
            </div>
          </div>
          <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onOpenRewardsPanel('vault')}
          className="bg-white rounded-2xl border border-slate-200/80 p-3.5 flex items-center justify-between text-left hover:border-amber-300 shadow-2xs"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#16A34A] flex items-center justify-center shrink-0">
              <Vault className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-900 truncate">Safe / Bonus Vault</div>
              <div className="text-[11px] font-mono font-bold text-slate-600 truncate">
                {formatCurrency(user.vaultBalance || 0, user.country)}
              </div>
            </div>
          </div>
          <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </button>
      </div>

      {/* 6 White Quick Tiles (3x2 Grid matching video 00:03) */}
      <div className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => onOpenActivitySubTab('bets')}
          className="bg-white rounded-2xl border border-slate-200/80 py-3.5 px-2 flex flex-col items-center gap-1.5 hover:border-amber-300 transition-all shadow-2xs"
        >
          <div className="w-9 h-9 rounded-xl bg-amber-50 text-[#D97706] flex items-center justify-center">
            <History className="w-4 h-4" />
          </div>
          <span className="text-[11px] font-bold text-slate-800 text-center leading-tight">
            Game History
          </span>
        </button>

        <button
          type="button"
          onClick={() => onOpenActivitySubTab('ledger')}
          className="bg-white rounded-2xl border border-slate-200/80 py-3.5 px-2 flex flex-col items-center gap-1.5 hover:border-amber-300 transition-all shadow-2xs"
        >
          <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <Receipt className="w-4 h-4" />
          </div>
          <span className="text-[11px] font-bold text-slate-800 text-center leading-tight truncate max-w-full">
            Transaction Hist...
          </span>
        </button>

        <button
          type="button"
          onClick={() => onOpenWalletMode('deposit')}
          className="bg-white rounded-2xl border border-slate-200/80 py-3.5 px-2 flex flex-col items-center gap-1.5 hover:border-amber-300 transition-all shadow-2xs"
        >
          <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#16A34A] flex items-center justify-center">
            <Wallet className="w-4 h-4" />
          </div>
          <span className="text-[11px] font-bold text-slate-800 text-center leading-tight">
            Deposit History
          </span>
        </button>

        <button
          type="button"
          onClick={() => onOpenWalletMode('withdraw')}
          className="bg-white rounded-2xl border border-slate-200/80 py-3.5 px-2 flex flex-col items-center gap-1.5 hover:border-amber-300 transition-all shadow-2xs"
        >
          <div className="w-9 h-9 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center">
            <Landmark className="w-4 h-4" />
          </div>
          <span className="text-[11px] font-bold text-slate-800 text-center leading-tight truncate max-w-full">
            Withdrawal Hist...
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenNotifications}
          className="bg-white rounded-2xl border border-slate-200/80 py-3.5 px-2 flex flex-col items-center gap-1.5 hover:border-amber-300 transition-all shadow-2xs"
        >
          <div className="w-9 h-9 rounded-xl bg-violet-50 text-[#7C3AED] flex items-center justify-center">
            <Bell className="w-4 h-4" />
          </div>
          <span className="text-[11px] font-bold text-slate-800 text-center leading-tight">
            Notifications
          </span>
        </button>

        <button
          type="button"
          onClick={() => onOpenRewardsPanel('gift')}
          className="bg-white rounded-2xl border border-slate-200/80 py-3.5 px-2 flex flex-col items-center gap-1.5 hover:border-amber-300 transition-all shadow-2xs"
        >
          <div className="w-9 h-9 rounded-xl bg-rose-50 text-[#DC2626] flex items-center justify-center">
            <Sparkles className="w-4 h-4" />
          </div>
          <span className="text-[11px] font-bold text-slate-800 text-center leading-tight">Gifts</span>
        </button>
      </div>

      {/* RWIN 18+ Disclaimer Card */}
      <div className="bg-white rounded-2xl border border-amber-200 overflow-hidden shadow-2xs">
        <div className="px-4 py-2.5 bg-[#FFFBEB] border-b border-amber-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#D97706]" />
            <span className="text-xs font-black tracking-wide text-slate-900">RWIN</span>
          </div>
          <span className="px-2 py-0.5 rounded-md border border-red-200 bg-red-50 text-[#DC2626] text-[10px] font-extrabold">
            18+
          </span>
        </div>
        <ul className="px-4 py-3 space-y-1.5 text-[11px] text-slate-600 list-disc pl-7">
          <li>The platform advocates fairness, justice, and open verification hashes for every WinGo round.</li>
          <li>All deposits, withdrawals, and instant settlements are recorded directly to your personal ledger.</li>
          <li>Please participate responsibly. Players must be 18+ to use real-money channels.</li>
        </ul>
      </div>
    </div>
  );
};
