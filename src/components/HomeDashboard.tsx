import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Gift, Headphones, Megaphone, ShieldCheck, Ticket, TrendingUp } from 'lucide-react';
import {
  formatCurrency,
  maskDisplayName,
  PROMO_BANNER_URL,
  resolveAvatarUrl,
  WINGO_MARKETS,
} from '../lib/constants';
import { getGameSpecByCode } from '../lib/wingoEngine';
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
  onNavigateTab: (tab: 'home' | 'wingo' | 'wallet' | 'promo' | 'account') => void;
  onOpenWingoMarket: (interval: WingoInterval) => void;
  onOpenWalletMode: (mode: 'deposit' | 'withdraw') => void;
  onOpenRewardsPanel: (panel: 'daily' | 'vault' | 'gift') => void;
  onOpenSupport: () => void;
}

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  user,
  globalConfig,
  language,
  winningFeedItems,
  leaderboardItems,
  onOpenWingoMarket,
  onOpenWalletMode,
  onOpenRewardsPanel,
  onOpenSupport,
}) => {
  const t = getTranslations(language);
  const [tickerOffset, setTickerOffset] = useState(0);

  const announcementText =
    language === 'BN'
      ? globalConfig.announcementBn || globalConfig.announcement
      : language === 'HI'
        ? globalConfig.announcementHi || globalConfig.announcement
        : globalConfig.announcement;

  const activeWinningFeed = useMemo(() => {
    return winningFeedItems
      .filter((i) => i.enabled)
      .sort((a, b) => a.sortOrder - b.sortOrder || b.updatedAt.localeCompare(a.updatedAt));
  }, [winningFeedItems]);

  // Roll upward 5 cards at a time when there are more than 5 active winning feed items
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
      .filter((entry) => entry.todayTradeVolume > 0)
      .sort((a, b) => b.todayTradeVolume - a.todayTradeVolume || b.fullBalance - a.fullBalance);
  }, [leaderboardItems]);

  return (
    <div className="space-y-6">
      {/* Live Announcement Banner */}
      <div className="bg-white rounded-2xl border border-slate-200/80 px-4 py-3 flex items-center gap-3">
        <div className="w-8 h-8 rounded-xl bg-amber-100 text-[#CA8A04] flex items-center justify-center shrink-0">
          <Megaphone className="w-4 h-4" />
        </div>
        <p className="text-xs sm:text-sm font-medium text-slate-700 line-clamp-2">{announcementText}</p>
      </div>

      {/* Hero Split: Wallet Card + Promotional Highlight */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200/80 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-slate-500">{t.totalBalance}</span>
              <span className="text-xs font-mono text-slate-500">UID {user.numericUid}</span>
            </div>
            <div className="mt-2 text-3xl sm:text-4xl font-extrabold font-mono tabular-nums text-slate-900">
              {formatCurrency(user.balance, user.country)}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
              <span>
                Safe Vault:{' '}
                <strong className="font-mono text-slate-800">
                  {formatCurrency(user.vaultBalance || 0, user.country)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                VIP <strong className="font-mono text-slate-800">{user.vipLevel}</strong>
              </span>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onOpenWalletMode('deposit')}
              className="h-12 rounded-xl font-bold text-sm text-slate-950 flex items-center justify-center gap-2 shadow-xs hover:brightness-95 transition-all"
              style={{ background: 'linear-gradient(135deg, #FACC15 0%, #D99B00 100%)' }}
            >
              <ArrowDownLeft className="w-4 h-4" />
              <span>{t.deposit}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenWalletMode('withdraw')}
              className="h-12 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm flex items-center justify-center gap-2 transition-all"
            >
              <ArrowUpRight className="w-4 h-4" />
              <span>{t.withdraw}</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 relative rounded-3xl overflow-hidden border border-slate-200/80 bg-white min-h-[190px] flex flex-col justify-end p-6">
          <img
            src={PROMO_BANNER_URL}
            alt="RWIN Trading Highlight"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/35 to-transparent" />
          <div className="relative z-10 text-white">
            <div className="text-xs font-semibold text-[#FACC15]">RWIN Live Markets</div>
            <h2 className="text-xl font-extrabold font-display mt-0.5 text-balance">
              30s to 5m WinGo Color & Number Trading
            </h2>
            <button
              type="button"
              onClick={() => onOpenWingoMarket('30s')}
              className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FACC15] text-slate-950 text-xs font-bold hover:brightness-95 transition-all"
            >
              <span>Trade WinGo 30sec</span>
            </button>
          </div>
        </div>
      </div>

      {/* WinGo Market Cards */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-base font-extrabold text-slate-900">WinGo Markets</h3>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {WINGO_MARKETS.map((market, idx) => (
            <button
              key={market.id}
              type="button"
              onClick={() => onOpenWingoMarket(market.id)}
              className="bg-white rounded-2xl border border-slate-200/80 p-4 text-left hover:border-[#EAB308] hover:shadow-sm transition-all group"
            >
              <div className="flex items-center justify-between">
                <span
                  className={`w-10 h-10 rounded-xl font-mono font-extrabold text-xs flex items-center justify-center ${
                    idx === 0
                      ? 'bg-emerald-50 text-[#16A34A]'
                      : idx === 1
                        ? 'bg-amber-50 text-[#CA8A04]'
                        : idx === 2
                          ? 'bg-violet-50 text-[#7C3AED]'
                          : 'bg-red-50 text-[#DC2626]'
                  }`}
                >
                  {market.shortLabel}
                </span>
                <TrendingUp className="w-4 h-4 text-slate-300 group-hover:text-[#CA8A04] transition-colors" />
              </div>
              <div className="mt-3 font-bold text-sm text-slate-900">{market.label}</div>
              <div className="text-xs text-slate-500 mt-0.5">Every {market.seconds}s round</div>
            </button>
          ))}
        </div>
      </div>

      {/* Quick Action Tiles: Daily Reward, Safe Vault, Gift Code, Customer Service */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onOpenRewardsPanel('daily')}
          className="bg-white rounded-2xl border border-slate-200/80 p-4 text-left hover:border-[#EAB308] transition-all"
        >
          <div className="w-9 h-9 rounded-xl bg-amber-50 text-[#CA8A04] flex items-center justify-center mb-2.5">
            <Gift className="w-4 h-4" />
          </div>
          <div className="text-sm font-bold text-slate-900">{t.dailyReward}</div>
          <div className="text-xs text-slate-500 mt-0.5">7-day streak</div>
        </button>

        <button
          type="button"
          onClick={() => onOpenRewardsPanel('vault')}
          className="bg-white rounded-2xl border border-slate-200/80 p-4 text-left hover:border-[#EAB308] transition-all"
        >
          <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#16A34A] flex items-center justify-center mb-2.5">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div className="text-sm font-bold text-slate-900">{t.safeVault}</div>
          <div className="text-xs text-slate-500 mt-0.5 font-mono">
            {formatCurrency(user.vaultBalance || 0, user.country)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenRewardsPanel('gift')}
          className="bg-white rounded-2xl border border-slate-200/80 p-4 text-left hover:border-[#EAB308] transition-all"
        >
          <div className="w-9 h-9 rounded-xl bg-violet-50 text-[#7C3AED] flex items-center justify-center mb-2.5">
            <Ticket className="w-4 h-4" />
          </div>
          <div className="text-sm font-bold text-slate-900">{t.giftCode}</div>
          <div className="text-xs text-slate-500 mt-0.5">Instant redeem</div>
        </button>

        <button
          type="button"
          onClick={onOpenSupport}
          className="bg-white rounded-2xl border border-slate-200/80 p-4 text-left hover:border-[#EAB308] transition-all"
        >
          <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center mb-2.5">
            <Headphones className="w-4 h-4" />
          </div>
          <div className="text-sm font-bold text-slate-900">{t.customerService}</div>
          <div className="text-xs text-slate-500 mt-0.5">24/7 ticket desk</div>
        </button>
      </div>

      {/* Winning Information + Today's Earnings Chart (1:1 Android Sync) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Winning Information (`winningFeed`) */}
        <div className="bg-white rounded-3xl border border-slate-200/80 p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-extrabold text-slate-900">{t.winningInfo}</h3>
            {activeWinningFeed.length > 5 && (
              <span className="text-[11px] font-mono font-semibold text-slate-400">
                Live ({activeWinningFeed.length})
              </span>
            )}
          </div>
          <div className="space-y-2.5">
            {visibleWinningCards.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">No winning entries available.</p>
            ) : (
              visibleWinningCards.map((item, idx) => {
                const spec = getGameSpecByCode(item.gameCode);
                return (
                  <div
                    key={`${item.id}_${idx}`}
                    className="flex items-center justify-between py-2.5 px-3.5 rounded-2xl bg-slate-50/70 border border-slate-100 transition-all"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={resolveAvatarUrl(item.avatarId)}
                        alt={item.accountName}
                        referrerPolicy="no-referrer"
                        className="w-9 h-9 rounded-xl object-cover border border-slate-200 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-bold text-slate-900 truncate">
                            {item.accountName}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-mono font-bold shrink-0">
                            VIP {item.vipLevel}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-700 text-[10px] font-mono font-bold">
                            {spec.shortLabel}
                          </span>
                          <span className="text-xs text-slate-500">{spec.label}</span>
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0 ml-2">
                      <div className="text-sm font-extrabold font-mono tabular-nums text-[#16A34A]">
                        +{formatCurrency(item.winningAmount, user.country)}
                      </div>
                      <div className="text-[11px] text-slate-400">Winning amount</div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Today's Earnings Chart (`leaderboard`) */}
        <div className="bg-white rounded-3xl border border-slate-200/80 p-5">
          <h3 className="text-base font-extrabold text-slate-900 mb-4">{t.todaysEarnings}</h3>
          <div className="space-y-2.5">
            {earningsChart.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">No leaderboard entries available.</p>
            ) : (
              earningsChart.map((entry, idx) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between py-2.5 px-3.5 rounded-2xl bg-slate-50/70 border border-slate-100"
                >
                  <div className="flex items-center gap-3 min-w-0">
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
                      className="w-8 h-8 rounded-xl object-cover border border-slate-200 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 truncate">
                        {maskDisplayName(entry.displayName)}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        VIP {entry.vipLevel}
                      </div>
                    </div>
                  </div>
                  <div className="text-sm font-extrabold font-mono tabular-nums text-slate-900 shrink-0 ml-2">
                    {formatCurrency(entry.fullBalance, user.country)}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
