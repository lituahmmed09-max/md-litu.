import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  AlertTriangle,
  Award,
  Check,
  Clock,
  Copy,
  Gift,
  Headphones,
  Lock,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import {
  AVATAR_PRESETS,
  formatCurrency,
  formatLocalTime,
  generate20CharPromoCode,
  maskDisplayName,
  resolveAvatarUrl,
  round2,
} from '../../lib/constants';
import {
  buildLeaderboardPayload,
  buildSafeAppConfigPayload,
  buildWinningFeedPayload,
} from '../../lib/androidSync';
import {
  colorResultForNumber,
  colorResultToDots,
  getGameSpecByCode,
  getWingoPeriodInfo,
  resolveWingoOutcome,
  sizeResultForNumber,
  WINGO_GAMES,
  type AndroidColorResult,
  type GameCode,
} from '../../lib/wingoEngine';
import type {
  AdminLogDoc,
  AppConfigDoc,
  AuditLog,
  BetOrder,
  CountryCode,
  GameResultDoc,
  LanguageCode,
  LeaderboardDoc,
  PromoCode,
  PromotionItem,
  RoundOverrideDoc,
  SupportRequest,
  UserProfile,
  WingoGameCode,
  WinningFeedDoc,
} from '../../types/rwin';

interface OwnerSubPanelsProps {
  activeTab: 'trades' | 'games' | 'winning' | 'promos' | 'support' | 'settings';
  countryFilter: 'ALL' | CountryCode;
  adminUser: UserProfile;
  appConfig: AppConfigDoc;
  users: UserProfile[];
  bets: BetOrder[];
  roundOverrides: RoundOverrideDoc[];
  gameResults: GameResultDoc[];
  promoCodes: PromoCode[];
  promotions: PromotionItem[];
  winningFeedItems: WinningFeedDoc[];
  leaderboardItems: LeaderboardDoc[];
  supportRequests: SupportRequest[];
  adminLogs: (AdminLogDoc & AuditLog)[];
  onSuccess: (msg: string) => void;
  onError: (err: unknown, context: string) => void;
}

const WINNING_PREFIXES = [
  'Mem', 'HAB', 'RAK', 'TAN', 'SHA', 'NAZ', 'FAR', 'SIA',
  'ARI', 'MAH', 'JAH', 'RUB', 'SOH', 'TAS', 'ZAY', 'KHA',
  'IMR', 'SAJ', 'RIF', 'ASH', 'NOB', 'TOU', 'FAY', 'MAR',
] as const;

const WINNING_SUFFIXES = [
  'IRT', 'SBS', 'RRI', 'HBR', 'PIU', 'LAM', 'BD1', 'VIP',
  'PRO', 'WIN', 'K9P', '742', 'X18', 'M55', '309', 'W84',
  '905', '417', '628', '831', 'Z44', 'T62', 'N19', 'Q73',
] as const;

const WINNING_AMOUNTS = [
  78.40, 156.80, 192.08, 294.00, 300.00, 392.00, 490.00, 588.00,
  686.00, 784.00, 882.00, 980.00, 1176.00, 1470.00, 1568.00, 1960.00,
  2230.00, 2450.00, 2940.00, 3528.00, 4410.00, 5115.25, 6860.00, 8820.00,
] as const;

const WINNING_AVATAR_IDS = [
  'avatar://preset_1',
  'avatar://preset_2',
  'avatar://preset_3',
  'avatar://preset_4',
] as const;

const WINNING_GAME_CODES: WingoGameCode[] = [
  'WINGO_30S',
  'WINGO_1M',
  'WINGO_3M',
  'WINGO_5M',
];

function generateRandomWinningDraft(existingItems: WinningFeedDoc[]) {
  const existingNames = new Set(
    existingItems.map((i) => String(i.accountName || '').trim().toUpperCase())
  );
  const usedAmounts = new Set(
    existingItems.map((i) => round2(Number(i.winningAmount || 0)))
  );

  let accountName = '';
  for (let attempt = 0; attempt < 60; attempt++) {
    const p = WINNING_PREFIXES[Math.floor(Math.random() * WINNING_PREFIXES.length)];
    const s = WINNING_SUFFIXES[Math.floor(Math.random() * WINNING_SUFFIXES.length)];
    const candidate = `${p}***${s}`;
    if (!existingNames.has(candidate.toUpperCase())) {
      accountName = candidate;
      break;
    }
  }
  if (!accountName) {
    const p = WINNING_PREFIXES[Math.floor(Math.random() * WINNING_PREFIXES.length)];
    const s = WINNING_SUFFIXES[Math.floor(Math.random() * WINNING_SUFFIXES.length)];
    accountName = `${p}***${s}${Math.floor(10 + Math.random() * 89)}`;
  }

  const unusedAmounts = WINNING_AMOUNTS.filter((amt) => !usedAmounts.has(round2(amt)));
  let winningAmount: number;
  if (unusedAmounts.length > 0) {
    winningAmount = unusedAmounts[Math.floor(Math.random() * unusedAmounts.length)];
  } else {
    const base = WINNING_AMOUNTS[Math.floor(Math.random() * WINNING_AMOUNTS.length)];
    const delta = Math.round((Math.random() * 180 + 12) * 100) / 100;
    winningAmount = round2(base + delta);
  }

  const vipLevel = Math.floor(Math.random() * 5) + 1;
  const gameCode = WINNING_GAME_CODES[Math.floor(Math.random() * WINNING_GAME_CODES.length)];
  const avatarId: string = WINNING_AVATAR_IDS[Math.floor(Math.random() * WINNING_AVATAR_IDS.length)];
  const maxSort = existingItems.reduce((acc, item) => Math.max(acc, item.sortOrder || 0), 0);
  const sortOrder = Math.min(10000, maxSort + 1);

  return {
    accountName,
    winningAmount: String(winningAmount),
    vipLevel: String(vipLevel),
    gameCode,
    avatarId,
    sortOrder: String(sortOrder),
    enabled: true,
  };
}

const COLOR_BADGE_MAP: Record<string, string> = {
  GREEN: 'bg-[#16A34A] text-white',
  RED: 'bg-[#DC2626] text-white',
  VIOLET: 'bg-[#7C3AED] text-white',
};

export const OwnerSubPanels: React.FC<OwnerSubPanelsProps> = ({
  activeTab,
  countryFilter,
  adminUser,
  appConfig,
  users,
  bets,
  roundOverrides,
  gameResults,
  promoCodes,
  promotions,
  winningFeedItems,
  leaderboardItems,
  supportRequests,
  adminLogs,
  onSuccess,
  onError,
}) => {
  const [tickNow, setTickNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setTickNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // --- Live Trades State ---
  const [tradeGameCode, setTradeGameCode] = useState<GameCode>('WINGO_30S');
  const [historyDateFilter, setHistoryDateFilter] = useState('');

  // --- Round Control State ---
  const [controlGameCode, setControlGameCode] = useState<GameCode>('WINGO_30S');
  const [targetPeriodOffset, setTargetPeriodOffset] = useState<0 | 1>(0);
  const currentControlPeriod = getWingoPeriodInfo(controlGameCode, tickNow);
  const targetPeriodInfo = useMemo(() => {
    return getWingoPeriodInfo(
      controlGameCode,
      tickNow + targetPeriodOffset * currentControlPeriod.durationSec * 1000
    );
  }, [controlGameCode, currentControlPeriod.durationSec, targetPeriodOffset, tickNow]);

  const [lockNumber, setLockNumber] = useState<number>(2);
  const [lockColorResult, setLockColorResult] = useState<AndroidColorResult>('RED');
  const [lockSaving, setLockSaving] = useState(false);

  // --- Winning Information & Leaderboard State (1:1 Android Schema) ---
  const [winCat, setWinCat] = useState<'winning_info' | 'earnings_rank'>('winning_info');
  const [wfDraft, setWfDraft] = useState(() => generateRandomWinningDraft(winningFeedItems));
  const [wfSaving, setWfSaving] = useState(false);

  const todayUtcDate = new Date().toISOString().slice(0, 10);
  const [lbUserId, setLbUserId] = useState('');
  const [lbDisplayName, setLbDisplayName] = useState('');
  const [lbAvatarUrl, setLbAvatarUrl] = useState('avatar://preset_1');
  const [lbVipLevel, setLbVipLevel] = useState('1');
  const [lbDateKey, setLbDateKey] = useState(todayUtcDate);
  const [lbVolume, setLbVolume] = useState('5000');
  const [lbProfit, setLbProfit] = useState('1200');
  const [lbFullBalance, setLbFullBalance] = useState('15000');
  const [lbSaving, setLbSaving] = useState(false);

  useEffect(() => {
    if (activeTab === 'winning') {
      setWfDraft(generateRandomWinningDraft(winningFeedItems));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  // --- Promos & Gifts State ---
  const [newPromoModalOpen, setNewPromoModalOpen] = useState(false);
  const [newCodeValue, setNewCodeValue] = useState(() => generate20CharPromoCode());
  const [promoRewardAmount, setPromoRewardAmount] = useState('50');
  const [promoMaxUses, setPromoMaxUses] = useState('100');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const [bdDailyBase, setBdDailyBase] = useState(String(appConfig.dailyRewardBd));
  const [bdDailyStep, setBdDailyStep] = useState(String(appConfig.dailyRewardStepBd));
  const [inDailyBase, setInDailyBase] = useState(String(appConfig.dailyRewardIn));
  const [inDailyStep, setInDailyStep] = useState(String(appConfig.dailyRewardStepIn));

  const [promoTitle, setPromoTitle] = useState('');
  const [promoSubtitle, setPromoSubtitle] = useState('');
  const [promoCategory, setPromoCategory] = useState('Bonus');
  const [promoRewardAmt, setPromoRewardAmt] = useState('0');
  const [promoMinBet, setPromoMinBet] = useState('0');
  const [promoDetails, setPromoDetails] = useState('');

  // --- Support State ---
  const [replyMap, setReplyMap] = useState<Record<string, string>>({});

  // --- Platform Settings State ---
  const [bdUsdtDep, setBdUsdtDep] = useState(String(appConfig.usdtDepositRate));
  const [bdUsdtWd, setBdUsdtWd] = useState(String(appConfig.usdtWithdrawRate));
  const [inUsdtDep, setInUsdtDep] = useState(String(appConfig.usdtInrDepositRate));
  const [inUsdtWd, setInUsdtWd] = useState(String(appConfig.usdtInrWithdrawRate));
  const [announcement, setAnnouncement] = useState(appConfig.announcement);
  const [supportContact, setSupportContact] = useState(appConfig.supportContact);
  const [defaultLanguage, setDefaultLanguage] = useState<LanguageCode>(appConfig.defaultLanguage);
  const [realMoneyEnabled, setRealMoneyEnabled] = useState<boolean>(appConfig.realMoneyEnabled);
  const [demoModeBanner, setDemoModeBanner] = useState(appConfig.demoModeBanner);
  const [settingsSaving, setSettingsSaving] = useState(false);

  useEffect(() => {
    setBdDailyBase(String(appConfig.dailyRewardBd));
    setBdDailyStep(String(appConfig.dailyRewardStepBd));
    setInDailyBase(String(appConfig.dailyRewardIn));
    setInDailyStep(String(appConfig.dailyRewardStepIn));
    setBdUsdtDep(String(appConfig.usdtDepositRate));
    setBdUsdtWd(String(appConfig.usdtWithdrawRate));
    setInUsdtDep(String(appConfig.usdtInrDepositRate));
    setInUsdtWd(String(appConfig.usdtInrWithdrawRate));
    setAnnouncement(appConfig.announcement);
    setSupportContact(appConfig.supportContact);
    setDefaultLanguage(appConfig.defaultLanguage);
    setRealMoneyEnabled(appConfig.realMoneyEnabled);
    setDemoModeBanner(appConfig.demoModeBanner);
  }, [appConfig]);

  const overrideMap = useMemo(() => {
    const map: Record<string, RoundOverrideDoc> = {};
    roundOverrides.forEach((o) => {
      map[o.roundId || o.id] = o;
    });
    return map;
  }, [roundOverrides]);

  const resultMap = useMemo(() => {
    const map: Record<string, GameResultDoc> = {};
    gameResults.forEach((r) => {
      map[r.roundId || r.id] = r;
    });
    return map;
  }, [gameResults]);

  const filteredBets = useMemo(() => {
    return bets.filter((b) => countryFilter === 'ALL' || b.country === countryFilter);
  }, [bets, countryFilter]);

  const liveTradePeriod = getWingoPeriodInfo(tradeGameCode, tickNow);
  const livePeriodBets = useMemo(() => {
    return filteredBets.filter(
      (b) => b.gameCode === tradeGameCode && b.periodId === liveTradePeriod.periodId
    );
  }, [filteredBets, liveTradePeriod.periodId, tradeGameCode]);

  const poolStats = useMemo(() => {
    const keys = ['BIG', 'SMALL', 'GREEN', 'RED', 'VIOLET', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
    const map: Record<string, { total: number; users: Set<string>; bets: BetOrder[] }> = {};
    for (const k of keys) map[k] = { total: 0, users: new Set(), bets: [] };

    const userSides: Record<string, { big: boolean; small: boolean; nickname: string; numericUid: string }> = {};
    for (const b of livePeriodBets) {
      const sel = String(b.selection || '-').toUpperCase();
      const stake = Number(b.stakeAmount || b.amount || 0);
      const uKey = String(b.userId || b.uid || b.id);
      if (!map[sel]) map[sel] = { total: 0, users: new Set(), bets: [] };
      map[sel].total += stake;
      map[sel].users.add(uKey);
      map[sel].bets.push(b);

      if (!userSides[uKey]) {
        userSides[uKey] = {
          big: false,
          small: false,
          nickname: String(b.nickname || 'Player'),
          numericUid: String(b.numericUid || '-'),
        };
      }
      if (sel === 'BIG') userSides[uKey].big = true;
      if (sel === 'SMALL') userSides[uKey].small = true;
    }

    const dualAlerts = Object.entries(userSides)
      .filter(([, v]) => v.big && v.small)
      .map(([uid, v]) => ({ uid, ...v }));

    return { map, dualAlerts };
  }, [livePeriodBets]);

  const historicalBets = useMemo(() => {
    if (!historyDateFilter) return filteredBets.slice(0, 50);
    return filteredBets.filter((b) => String(b.createdAt || '').startsWith(historyDateFilter));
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

  const addAdminLogToBatch = (
    batch: ReturnType<typeof writeBatch>,
    action: string,
    targetType: string,
    targetId: string,
    details: string
  ) => {
    const logRef = doc(collection(db, 'adminLogs'));
    batch.set(logRef, {
      adminUid: adminUser.uid,
      adminEmail: adminUser.email,
      action,
      targetType,
      targetId,
      details,
      createdAt: serverTimestamp(),
    });
  };

  // --- Handlers ---
  const handleLockRoundOutcome = async (e: React.FormEvent) => {
    e.preventDefault();
    setLockSaving(true);
    try {
      const roundId = targetPeriodInfo.roundId;
      const sizeResult = sizeResultForNumber(lockNumber);
      const batch = writeBatch(db);
      batch.set(doc(db, 'roundOverrides', roundId), {
        roundId,
        gameCode: controlGameCode,
        periodId: targetPeriodInfo.periodId,
        winningNumber: lockNumber,
        sizeResult,
        colorResult: lockColorResult,
        setByAdminUid: adminUser.uid,
        updatedAt: serverTimestamp(),
      });
      addAdminLogToBatch(
        batch,
        'LOCK_ROUND_OUTCOME',
        'roundOverride',
        roundId,
        `Locked ${controlGameCode} ${targetPeriodInfo.periodId} -> #${lockNumber} (${sizeResult}, ${lockColorResult})`
      );
      await batch.commit();
      onSuccess(`Locked ${targetPeriodInfo.periodId} -> #${lockNumber} (${sizeResult}, ${lockColorResult}).`);
    } catch (err) {
      onError(err, `roundOverrides/${targetPeriodInfo.roundId}`);
    } finally {
      setLockSaving(false);
    }
  };

  const handleClearRoundOverride = async (roundId: string) => {
    setLockSaving(true);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'roundOverrides', roundId));
      addAdminLogToBatch(
        batch,
        'CLEAR_ROUND_OVERRIDE',
        'roundOverride',
        roundId,
        `Cleared manual override for ${roundId} (reverted to AUTO HASH)`
      );
      await batch.commit();
      onSuccess(`Cleared override for ${roundId}. Outcome reverted to AUTO HASH.`);
    } catch (err) {
      onError(err, `roundOverrides/${roundId}`);
    } finally {
      setLockSaving(false);
    }
  };

  const handleShuffleWinningDraft = () => {
    setWfDraft(generateRandomWinningDraft(winningFeedItems));
  };

  const handleSelectUserForWinningFeed = (uid: string) => {
    const matched = users.find((u) => u.uid === uid);
    if (!matched) return;
    setWfDraft((prev) => ({
      ...prev,
      accountName: maskDisplayName(matched.nickname || matched.email || 'Player'),
      vipLevel: String(Math.min(10, Math.max(1, matched.vipLevel || 1))),
      avatarId: matched.avatarUrl || 'avatar://preset_1',
    }));
  };

  const handleAddWinningFeed = async (e: React.FormEvent) => {
    e.preventDefault();
    setWfSaving(true);
    const docRef = doc(collection(db, 'winningFeed'));
    try {
      const payload = buildWinningFeedPayload(
        {
          accountName: wfDraft.accountName,
          avatarId: wfDraft.avatarId,
          vipLevel: Number(wfDraft.vipLevel) || 1,
          gameCode: wfDraft.gameCode,
          winningAmount: Number(wfDraft.winningAmount) || 0,
          enabled: wfDraft.enabled,
          sortOrder: Number(wfDraft.sortOrder) || 0,
        },
        true
      );
      const batch = writeBatch(db);
      batch.set(docRef, payload);
      addAdminLogToBatch(
        batch,
        'ADD_WINNING_FEED',
        'winningFeed',
        docRef.id,
        `${wfDraft.accountName} · ${wfDraft.gameCode} · ${wfDraft.winningAmount}`
      );
      await batch.commit();
      onSuccess(`Added ${wfDraft.accountName} to Winning Information.`);
      const nextExisting = [
        ...winningFeedItems,
        {
          id: docRef.id,
          accountName: wfDraft.accountName,
          avatarId: wfDraft.avatarId,
          vipLevel: Math.min(10, Math.max(1, Math.trunc(Number(wfDraft.vipLevel) || 1))),
          gameCode: wfDraft.gameCode,
          winningAmount: round2(Number(wfDraft.winningAmount) || 0),
          enabled: wfDraft.enabled,
          sortOrder: Math.max(0, Math.trunc(Number(wfDraft.sortOrder) || 0)),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ];
      setWfDraft(generateRandomWinningDraft(nextExisting));
    } catch (err) {
      onError(err, 'winningFeed');
    } finally {
      setWfSaving(false);
    }
  };

  const handleToggleWinningFeed = async (item: WinningFeedDoc) => {
    try {
      const payload = buildWinningFeedPayload(
        {
          accountName: item.accountName,
          avatarId: item.avatarId,
          vipLevel: item.vipLevel,
          gameCode: item.gameCode,
          winningAmount: item.winningAmount,
          enabled: !item.enabled,
          sortOrder: item.sortOrder,
        },
        false
      );
      const batch = writeBatch(db);
      batch.update(doc(db, 'winningFeed', item.id), payload);
      addAdminLogToBatch(
        batch,
        'TOGGLE_WINNING_FEED',
        'winningFeed',
        item.id,
        `${item.accountName} enabled=${!item.enabled}`
      );
      await batch.commit();
      onSuccess(`${item.accountName} ${!item.enabled ? 'enabled' : 'hidden'}.`);
    } catch (err) {
      onError(err, `winningFeed/${item.id}`);
    }
  };

  const handleDeleteWinningFeed = async (item: WinningFeedDoc) => {
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'winningFeed', item.id));
      addAdminLogToBatch(
        batch,
        'DELETE_WINNING_FEED',
        'winningFeed',
        item.id,
        `Deleted ${item.accountName}`
      );
      await batch.commit();
      onSuccess(`Deleted ${item.accountName} from Winning Information.`);
    } catch (err) {
      onError(err, `winningFeed/${item.id}`);
    }
  };

  const handleSelectUserForLeaderboard = (uid: string) => {
    const matched = users.find((u) => u.uid === uid);
    if (!matched) return;
    setLbUserId(matched.uid);
    setLbDisplayName(matched.nickname || matched.email || 'Player');
    setLbAvatarUrl(matched.avatarUrl || 'avatar://preset_1');
    setLbVipLevel(String(Math.min(10, Math.max(0, matched.vipLevel || 0))));
    setLbFullBalance(String(round2(matched.balance || 0)));
  };

  const handleEditLeaderboardEntry = (entry: LeaderboardDoc) => {
    setLbUserId(entry.userId);
    setLbDisplayName(entry.displayName);
    setLbAvatarUrl(entry.avatarUrl);
    setLbVipLevel(String(entry.vipLevel));
    setLbDateKey(entry.dateKey);
    setLbVolume(String(entry.todayTradeVolume));
    setLbProfit(String(entry.todayProfit));
    setLbFullBalance(String(entry.fullBalance));
  };

  const handleSaveLeaderboard = async (e: React.FormEvent) => {
    e.preventDefault();
    setLbSaving(true);
    const targetUid = lbUserId.trim();
    try {
      const payload = buildLeaderboardPayload({
        userId: targetUid,
        displayName: lbDisplayName,
        avatarUrl: lbAvatarUrl,
        vipLevel: Number(lbVipLevel) || 0,
        dateKey: lbDateKey,
        todayTradeVolume: Number(lbVolume) || 0,
        todayProfit: Number(lbProfit) || 0,
        fullBalance: Number(lbFullBalance) || 0,
      });
      const batch = writeBatch(db);
      batch.set(doc(db, 'leaderboard', targetUid), payload);
      addAdminLogToBatch(
        batch,
        'UPSERT_LEADERBOARD',
        'leaderboard',
        targetUid,
        `${lbDisplayName.trim()} · Vol ${lbVolume} · Bal ${lbFullBalance}`
      );
      await batch.commit();
      onSuccess(`Saved leaderboard entry for ${maskDisplayName(lbDisplayName)}.`);
      setLbUserId('');
      setLbDisplayName('');
    } catch (err) {
      onError(err, `leaderboard/${targetUid || 'entry'}`);
    } finally {
      setLbSaving(false);
    }
  };

  const handleDeleteLeaderboard = async (entry: LeaderboardDoc) => {
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'leaderboard', entry.id));
      addAdminLogToBatch(
        batch,
        'DELETE_LEADERBOARD',
        'leaderboard',
        entry.id,
        `Deleted leaderboard entry ${entry.displayName} (${entry.userId})`
      );
      await batch.commit();
      onSuccess(`Deleted ${maskDisplayName(entry.displayName)} from leaderboard.`);
    } catch (err) {
      onError(err, `leaderboard/${entry.id}`);
    }
  };

  const handleCreateGiftCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = newCodeValue.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,30}$/.test(code)) {
      onError(new Error('Gift code must be 3–30 characters (A-Z, 0-9, _, -).'), 'giftCodes');
      return;
    }
    const rewardAmount = round2(Number(promoRewardAmount));
    if (!Number.isFinite(rewardAmount) || rewardAmount <= 0 || rewardAmount > 50000) {
      onError(new Error('Reward amount must be > 0 and <= 50,000.'), 'giftCodes');
      return;
    }
    const maxUses = Math.trunc(Number(promoMaxUses));
    if (!Number.isFinite(maxUses) || maxUses < 1 || maxUses > 100000) {
      onError(new Error('Max uses must be an integer between 1 and 100,000.'), 'giftCodes');
      return;
    }
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'giftCodes', code), {
        code,
        rewardAmount,
        maxUses,
        usedCount: 0,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      addAdminLogToBatch(
        batch,
        'CREATE_GIFT_CODE',
        'giftCode',
        code,
        `Reward ${rewardAmount} x${maxUses}`
      );
      await batch.commit();
      await copyVal(code, code);
      setNewPromoModalOpen(false);
      setNewCodeValue(generate20CharPromoCode());
      onSuccess(`Gift code ${code} created & copied.`);
    } catch (err) {
      onError(err, `giftCodes/${code}`);
    }
  };

  const handleDeleteGiftCode = async (code: string) => {
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'giftCodes', code));
      addAdminLogToBatch(batch, 'DELETE_GIFT_CODE', 'giftCode', code, `Deleted gift code ${code}`);
      await batch.commit();
      onSuccess(`Deleted gift code ${code}.`);
    } catch (err) {
      onError(err, `giftCodes/${code}`);
    }
  };

  const handleSaveDailyRewardConfig = async (target: CountryCode) => {
    try {
      const baseVal = Math.max(10, Number(target === 'BD' ? bdDailyBase : inDailyBase) || 10);
      const stepVal = Math.max(0, Number(target === 'BD' ? bdDailyStep : inDailyStep) || 0);
      const patch: Partial<AppConfigDoc> =
        target === 'BD'
          ? { dailyRewardBd: baseVal, dailyRewardStepBd: stepVal }
          : { dailyRewardIn: baseVal, dailyRewardStepIn: stepVal };

      const payload = buildSafeAppConfigPayload(appConfig, patch);
      const batch = writeBatch(db);
      batch.set(doc(db, 'settings', 'app_config'), payload);
      addAdminLogToBatch(
        batch,
        'UPDATE_DAILY_REWARD',
        'settings',
        'app_config',
        `${target} daily check-in base=${baseVal}, step=+${stepVal}`
      );
      await batch.commit();
      onSuccess(`Saved ${target} daily reward configuration (Base ${baseVal}, Step +${stepVal}).`);
    } catch (err) {
      onError(err, 'settings/app_config');
    }
  };

  const handleCreatePromotion = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = promoTitle.trim();
    if (!title) return;
    try {
      const subtitle = promoSubtitle.trim() || 'Limited time platform campaign.';
      const category = promoCategory.trim() || 'Bonus';
      const rewardAmount = Math.max(0, round2(Number(promoRewardAmt) || 0));
      const minBetRequired = Math.max(0, round2(Number(promoMinBet) || 0));
      const details = promoDetails.trim();
      const promoRef = doc(collection(db, 'promotions'));
      const batch = writeBatch(db);
      batch.set(promoRef, {
        title,
        subtitle,
        category,
        rewardAmount,
        minBetRequired,
        details,
        enabled: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      addAdminLogToBatch(batch, 'CREATE_PROMOTION', 'promotion', promoRef.id, title);
      await batch.commit();
      setPromoTitle('');
      setPromoSubtitle('');
      setPromoDetails('');
      setPromoRewardAmt('0');
      setPromoMinBet('0');
      onSuccess('Promotion published.');
    } catch (err) {
      onError(err, 'promotions');
    }
  };

  const handleTogglePromotion = async (p: PromotionItem) => {
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'promotions', p.id), {
        enabled: !p.active,
        updatedAt: serverTimestamp(),
      });
      addAdminLogToBatch(batch, 'TOGGLE_PROMOTION', 'promotion', p.id, `${p.title} enabled=${!p.active}`);
      await batch.commit();
      onSuccess(`Promotion "${p.title}" updated.`);
    } catch (err) {
      onError(err, `promotions/${p.id}`);
    }
  };

  const handleDeletePromotion = async (p: PromotionItem) => {
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'promotions', p.id));
      addAdminLogToBatch(batch, 'DELETE_PROMOTION', 'promotion', p.id, `Deleted ${p.title}`);
      await batch.commit();
      onSuccess(`Deleted promotion "${p.title}".`);
    } catch (err) {
      onError(err, `promotions/${p.id}`);
    }
  };

  const handleResolveSupport = async (req: SupportRequest, nextStatus: 'RESOLVED' | 'REJECTED') => {
    try {
      const reply =
        (replyMap[req.id] || '').trim() ||
        (nextStatus === 'RESOLVED' ? 'Resolved by support.' : 'Request declined.');
      const batch = writeBatch(db);
      batch.update(doc(db, 'serviceRequests', req.id), {
        status: nextStatus,
        adminRemarks: reply,
        processedBy: adminUser.uid,
        updatedAt: serverTimestamp(),
      });
      addAdminLogToBatch(
        batch,
        nextStatus === 'RESOLVED' ? 'RESOLVE_SUPPORT' : 'REJECT_SUPPORT',
        'serviceRequest',
        req.id,
        `${req.subject} -> ${nextStatus}: ${reply}`
      );
      await batch.commit();
      onSuccess(`Ticket ${req.subject} marked ${nextStatus}.`);
    } catch (err) {
      onError(err, `serviceRequests/${req.id}`);
    }
  };

  const handleSavePlatformSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsSaving(true);
    try {
      const payload = buildSafeAppConfigPayload(appConfig, {
        usdtDepositRate: Math.max(1, Number(bdUsdtDep) || appConfig.usdtDepositRate),
        usdtWithdrawRate: Math.max(1, Number(bdUsdtWd) || appConfig.usdtWithdrawRate),
        usdtInrDepositRate: Math.max(1, Number(inUsdtDep) || appConfig.usdtInrDepositRate),
        usdtInrWithdrawRate: Math.max(1, Number(inUsdtWd) || appConfig.usdtInrWithdrawRate),
        announcement: announcement.trim(),
        supportContact: supportContact.trim(),
        defaultLanguage,
        realMoneyEnabled,
        demoModeBanner: demoModeBanner.trim(),
      });

      const batch = writeBatch(db);
      batch.set(doc(db, 'settings', 'app_config'), payload);
      addAdminLogToBatch(
        batch,
        'UPDATE_PLATFORM_SETTINGS',
        'settings',
        'app_config',
        `Updated USDT rates (BD ${bdUsdtDep}/${bdUsdtWd}, IN ${inUsdtDep}/${inUsdtWd}), language=${defaultLanguage}, realMoney=${realMoneyEnabled}`
      );
      await batch.commit();
      onSuccess('Saved platform settings to settings/app_config.');
    } catch (err) {
      onError(err, 'settings/app_config');
    } finally {
      setSettingsSaving(false);
    }
  };

  // --- Render Active Tab ---
  if (activeTab === 'trades') {
    const activeSpec = WINGO_GAMES.find((g) => g.gameCode === tradeGameCode) || WINGO_GAMES[0];
    return (
      <div className="space-y-5">
        <div className="bg-white rounded-3xl border border-slate-200/80 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Live Pool Breakdown · Period {liveTradePeriod.periodId}
              </h3>
              <p className="text-xs text-slate-500">
                {livePeriodBets.length} live orders in {activeSpec.label} · {liveTradePeriod.remainingSec}s remaining
              </p>
            </div>
            <div className="flex gap-1.5 flex-wrap">
              {WINGO_GAMES.map((g) => (
                <button
                  key={g.gameCode}
                  type="button"
                  onClick={() => setTradeGameCode(g.gameCode)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                    tradeGameCode === g.gameCode ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {g.shortLabel}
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
                  UID {a.numericUid} ({a.nickname}) placed both BIG & SMALL in {liveTradePeriod.periodId}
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
                      <div key={b.id} className="text-[10px] font-mono text-slate-600 flex justify-between gap-1">
                        <span className="truncate">{b.numericUid} {b.nickname}</span>
                        <span className="shrink-0">{formatCurrency(b.stakeAmount || b.amount, b.country)}</span>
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
            <h3 className="text-base font-extrabold text-slate-900">Historical Trade Feed ({historicalBets.length})</h3>
            <input
              type="date"
              value={historyDateFilter}
              onChange={(e) => setHistoryDateFilter(e.target.value)}
              className="h-9 px-3 rounded-xl border border-slate-200 text-xs font-mono text-slate-800"
            />
          </div>
          <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
            {historicalBets.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">No trade orders recorded yet.</p>
            ) : (
              historicalBets.map((b) => {
                const statusStr = String(b.status || 'PENDING').toUpperCase();
                const gameLabel = String(b.gameCode || b.interval || 'WINGO_30S').toUpperCase();
                const selLabel = String(b.selection || '-').toUpperCase();
                const stake = Number(b.stakeAmount || b.amount || 0);
                return (
                  <div key={b.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                    <div>
                      <span className="font-mono font-bold text-slate-900">UID {b.numericUid || '-'}</span>{' '}
                      <span className="text-slate-600">({b.nickname || 'Player'})</span> ·{' '}
                      <span className="font-bold text-slate-900">{gameLabel}</span> ·{' '}
                      <span className="font-mono text-slate-600">{b.periodId || '-'}</span> ·{' '}
                      <span className="font-bold">{b.betType}: {selLabel}</span>
                    </div>
                    <div className="flex items-center gap-2 font-mono font-bold">
                      <span className="text-slate-900">{formatCurrency(stake, b.country)}</span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] ${
                          statusStr === 'WON'
                            ? 'bg-emerald-50 text-[#16A34A]'
                            : statusStr === 'LOST'
                              ? 'bg-red-50 text-[#DC2626]'
                              : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {statusStr}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    );
  }

  if (activeTab === 'games') {
    const targetOverride = overrideMap[targetPeriodInfo.roundId] || null;
    const targetStored = resultMap[targetPeriodInfo.roundId] || null;
    const upcomingOutcome = resolveWingoOutcome(
      controlGameCode,
      targetPeriodInfo.periodId,
      targetOverride,
      targetStored
    );
    const isOwnerLocked = upcomingOutcome.source === 'OWNER_LOCKED';

    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form
          onSubmit={handleLockRoundOutcome}
          className="lg:col-span-7 bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Lock className="w-5 h-5 text-[#CA8A04]" />
              <div>
                <h3 className="text-base font-extrabold text-slate-900">WinGo Live Round Control</h3>
                <p className="text-xs text-slate-500">
                  Synced with Android SHA-256 engine & `roundOverrides/{'{roundId}'}`
                </p>
              </div>
            </div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-100 text-xs font-mono font-bold text-slate-900">
              <Clock className="w-3.5 h-3.5 text-[#CA8A04]" />
              <span>{currentControlPeriod.remainingSec}s</span>
            </div>
          </div>

          {/* Game Selector */}
          <div className="grid grid-cols-4 gap-2">
            {WINGO_GAMES.map((g) => (
              <button
                key={g.gameCode}
                type="button"
                onClick={() => setControlGameCode(g.gameCode)}
                className={`py-2 rounded-xl text-xs font-bold ${
                  controlGameCode === g.gameCode ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {g.shortLabel}
              </button>
            ))}
          </div>

          {/* Current / Next Period Selector */}
          <div className="grid grid-cols-2 gap-2.5">
            {([0, 1] as const).map((off) => {
              const p = getWingoPeriodInfo(
                controlGameCode,
                tickNow + off * currentControlPeriod.durationSec * 1000
              );
              const hasOverride = Boolean(overrideMap[p.roundId]);
              return (
                <button
                  key={off}
                  type="button"
                  onClick={() => setTargetPeriodOffset(off)}
                  className={`p-3 rounded-2xl border text-left transition-colors ${
                    targetPeriodOffset === off ? 'border-[#D99B00] bg-amber-50' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                    <span>{off === 0 ? 'Current Period' : 'Next Period (+1)'}</span>
                    {hasOverride && (
                      <span className="text-[10px] font-extrabold text-amber-700">LOCKED</span>
                    )}
                  </div>
                  <div className="text-xs font-mono font-extrabold text-slate-900 mt-0.5">{p.periodId}</div>
                </button>
              );
            })}
          </div>

          {/* Live Upcoming Outcome Preview Card */}
          <div
            className={`rounded-2xl border p-4 space-y-2.5 ${
              isOwnerLocked ? 'bg-amber-50/70 border-amber-300' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-700">
                Live Upcoming Outcome Preview · <span className="font-mono">{upcomingOutcome.periodId}</span>
              </div>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-extrabold ${
                  isOwnerLocked
                    ? 'bg-amber-200/80 text-amber-950'
                    : 'bg-emerald-100 text-[#16A34A]'
                }`}
              >
                {isOwnerLocked ? <Lock className="w-3 h-3" /> : <Sparkles className="w-3 h-3" />}
                {isOwnerLocked ? 'OWNER LOCKED' : 'AUTO HASH RESULT'}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-slate-900 text-[#FACC15] font-mono text-xl font-extrabold flex items-center justify-center">
                  {upcomingOutcome.winningNumber}
                </div>
                <div>
                  <div className="text-sm font-extrabold text-slate-900">
                    #{upcomingOutcome.winningNumber} · {upcomingOutcome.sizeResult}
                  </div>
                  <div className="flex items-center gap-1.5 mt-1">
                    {upcomingOutcome.colors.map((c) => (
                      <span
                        key={c}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${COLOR_BADGE_MAP[c] || 'bg-slate-700 text-white'}`}
                      >
                        {c}
                      </span>
                    ))}
                    <span className="text-[11px] font-mono text-slate-500">
                      ({upcomingOutcome.colorResult})
                    </span>
                  </div>
                </div>
              </div>

              {isOwnerLocked && (
                <button
                  type="button"
                  disabled={lockSaving}
                  onClick={() => handleClearRoundOverride(targetPeriodInfo.roundId)}
                  className="px-3 h-9 rounded-xl bg-white border border-red-200 text-red-700 hover:bg-red-50 text-xs font-bold flex items-center gap-1.5"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Clear Override</span>
                </button>
              )}
            </div>
          </div>

          {/* Number Picker */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              Select Winning Number (0–9) — Size: <span className="font-mono font-bold">{sizeResultForNumber(lockNumber)}</span>
            </label>
            <div className="grid grid-cols-5 gap-2">
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    setLockNumber(n);
                    setLockColorResult(colorResultForNumber(n));
                  }}
                  className={`h-10 rounded-xl font-mono font-extrabold text-sm border transition-colors ${
                    lockNumber === n
                      ? 'bg-slate-900 text-[#FACC15] border-slate-900'
                      : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {n} ({sizeResultForNumber(n)[0]})
                </button>
              ))}
            </div>
          </div>

          {/* Color Result Picker */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Color Result</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['GREEN', 'RED', 'GREEN_VIOLET', 'RED_VIOLET'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setLockColorResult(c)}
                  className={`h-10 rounded-xl text-[11px] font-bold border ${
                    lockColorResult === c
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 text-slate-700 bg-white'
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
            className="w-full h-11 rounded-xl font-bold text-xs text-slate-950 shadow-xs disabled:opacity-60"
            style={{ background: 'linear-gradient(135deg, #FACC15 0%, #D99B00 100%)' }}
          >
            {lockSaving ? 'Saving...' : `Lock / Save Outcome for ${targetPeriodInfo.periodId}`}
          </button>
        </form>

        {/* Active Overrides & Recent Game Results */}
        <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#16A34A]" />
            <h3 className="text-base font-extrabold text-slate-900">Active Overrides & Results</h3>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-600">
              Active Round Overrides ({roundOverrides.length})
            </div>
            {roundOverrides.length === 0 ? (
              <p className="text-xs text-slate-400 py-3 bg-slate-50 rounded-xl text-center">
                No manual round overrides locked.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-52 overflow-y-auto border border-slate-100 rounded-2xl px-3">
                {roundOverrides.map((ov) => (
                  <div key={ov.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-mono font-bold text-slate-900">{ov.roundId}</div>
                      <div className="text-[11px] text-slate-500">
                        #{ov.winningNumber} · {ov.sizeResult} · {ov.colorResult}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleClearRoundOverride(ov.id)}
                      className="px-2.5 py-1 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 text-[11px] font-bold"
                    >
                      Clear
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="text-xs font-bold text-slate-600">
              Recent Settled Game Results ({gameResults.length})
            </div>
            <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
              {gameResults.slice(0, 15).map((r) => (
                <div key={r.id} className="py-2 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-mono font-bold text-slate-900">{r.roundId}</div>
                    <div className="text-[11px] text-slate-400">{r.source || 'AUTO_HASH'}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-extrabold text-slate-900">#{r.winningNumber}</span>
                    <span className="text-[11px] font-bold text-slate-600">{r.sizeResult}</span>
                    <div className="flex gap-1">
                      {colorResultToDots(r.colorResult).map((c) => (
                        <span
                          key={c}
                          className={`w-2.5 h-2.5 rounded-full ${
                            c === 'GREEN' ? 'bg-[#16A34A]' : c === 'RED' ? 'bg-[#DC2626]' : 'bg-[#7C3AED]'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (activeTab === 'winning') {
    const activeCountry: CountryCode = countryFilter === 'IN' ? 'IN' : 'BD';
    const sortedWinningFeed = [...winningFeedItems].sort(
      (a, b) => a.sortOrder - b.sortOrder || b.updatedAt.localeCompare(a.updatedAt)
    );
    const sortedLeaderboard = [...leaderboardItems].sort(
      (a, b) => b.todayTradeVolume - a.todayTradeVolume || b.fullBalance - a.fullBalance
    );

    return (
      <div className="space-y-4">
        {/* Sub-mode Toggle */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setWinCat('winning_info')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
              winCat === 'winning_info'
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            Winning Information (`winningFeed` · {winningFeedItems.length})
          </button>
          <button
            type="button"
            onClick={() => setWinCat('earnings_rank')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
              winCat === 'earnings_rank'
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            Today&apos;s Earnings Chart (`leaderboard` · {leaderboardItems.length})
          </button>
        </div>

        {winCat === 'winning_info' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <form
              onSubmit={handleAddWinningFeed}
              className="lg:col-span-5 bg-white rounded-3xl border border-slate-200/80 p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Award className="w-5 h-5 text-[#CA8A04]" />
                  <h3 className="text-base font-extrabold text-slate-900">Add Winning Information</h3>
                </div>
                <button
                  type="button"
                  onClick={handleShuffleWinningDraft}
                  className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-xs font-bold flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>New / Shuffle</span>
                </button>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Quick-fill from Registered User (optional)
                </label>
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) handleSelectUserForWinningFeed(e.target.value);
                  }}
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs bg-slate-50"
                >
                  <option value="">-- Pick player to auto-mask name --</option>
                  {users.slice(0, 60).map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.nickname} ({u.numericUid}) · VIP {u.vipLevel}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Account Name</label>
                  <input
                    type="text"
                    required
                    value={wfDraft.accountName}
                    onChange={(e) => setWfDraft((p) => ({ ...p, accountName: e.target.value }))}
                    placeholder="Mem***IRT"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Winning Amount</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={wfDraft.winningAmount}
                    onChange={(e) => setWfDraft((p) => ({ ...p, winningAmount: e.target.value }))}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Game Market</label>
                  <select
                    value={wfDraft.gameCode}
                    onChange={(e) =>
                      setWfDraft((p) => ({ ...p, gameCode: e.target.value as WingoGameCode }))
                    }
                    className="w-full h-10 px-2.5 rounded-xl border border-slate-200 text-xs font-bold"
                  >
                    {WINGO_GAMES.map((g) => (
                      <option key={g.gameCode} value={g.gameCode}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">VIP (1–10)</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    required
                    value={wfDraft.vipLevel}
                    onChange={(e) => setWfDraft((p) => ({ ...p, vipLevel: e.target.value }))}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Sort Order</label>
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    required
                    value={wfDraft.sortOrder}
                    onChange={(e) => setWfDraft((p) => ({ ...p, sortOrder: e.target.value }))}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1.5">Avatar Preset</label>
                <div className="grid grid-cols-4 gap-2">
                  {WINNING_AVATAR_IDS.map((presetId, idx) => {
                    const selected = wfDraft.avatarId === presetId;
                    return (
                      <button
                        key={presetId}
                        type="button"
                        onClick={() => setWfDraft((p) => ({ ...p, avatarId: presetId }))}
                        className={`p-2 rounded-xl border flex flex-col items-center gap-1 transition-colors ${
                          selected ? 'border-[#D99B00] bg-amber-50' : 'border-slate-200 bg-white'
                        }`}
                      >
                        <img
                          src={resolveAvatarUrl(presetId)}
                          alt={`Preset ${idx + 1}`}
                          className="w-8 h-8 rounded-lg object-cover"
                        />
                        <span className="text-[10px] font-mono font-bold text-slate-700">#{idx + 1}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                <span className="text-xs font-bold text-slate-800">Enabled on Home Ticker</span>
                <input
                  type="checkbox"
                  checked={wfDraft.enabled}
                  onChange={(e) => setWfDraft((p) => ({ ...p, enabled: e.target.checked }))}
                  className="w-4 h-4 accent-slate-900"
                />
              </label>

              <button
                type="submit"
                disabled={wfSaving}
                className="w-full h-11 rounded-xl font-bold text-xs text-slate-950 shadow-xs disabled:opacity-60"
                style={{ background: 'linear-gradient(135deg, #FACC15 0%, #D99B00 100%)' }}
              >
                {wfSaving ? 'Saving...' : 'Publish Winning Feed Entry'}
              </button>
            </form>

            <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200/80 p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-extrabold text-slate-900">
                  Live Winning Feed ({sortedWinningFeed.length})
                </h3>
                <span className="text-[11px] text-slate-400 font-mono">
                  Rolls 5 cards upward on Home
                </span>
              </div>
              <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
                {sortedWinningFeed.length === 0 ? (
                  <p className="text-xs text-slate-400 py-8 text-center">No winning feed entries yet.</p>
                ) : (
                  sortedWinningFeed.map((item) => {
                    const spec = getGameSpecByCode(item.gameCode);
                    return (
                      <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={resolveAvatarUrl(item.avatarId)}
                            alt={item.accountName}
                            className="w-9 h-9 rounded-xl object-cover border border-slate-200 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-bold text-slate-900 truncate">
                                {item.accountName}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-mono font-bold">
                                VIP {item.vipLevel}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-mono font-bold">
                                {spec.shortLabel}
                              </span>
                              <span className="text-[10px] font-mono text-slate-400">
                                #{item.sortOrder}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">{spec.label}</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-mono font-extrabold text-[#16A34A]">
                            {formatCurrency(item.winningAmount, activeCountry)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleToggleWinningFeed(item)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                              item.enabled
                                ? 'bg-emerald-50 text-[#16A34A]'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {item.enabled ? 'Enabled' : 'Hidden'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteWinningFeed(item)}
                            className="p-1.5 rounded-lg text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <form
              onSubmit={handleSaveLeaderboard}
              className="lg:col-span-5 bg-white rounded-3xl border border-slate-200/80 p-5 space-y-3.5"
            >
              <div className="flex items-center gap-2">
                <Award className="w-5 h-5 text-[#CA8A04]" />
                <h3 className="text-base font-extrabold text-slate-900">
                  Manage Leaderboard (`leaderboard/{'{userId}'}`)
                </h3>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Pick Registered Player (fills UID, name, VIP & balance)
                </label>
                <select
                  value={users.some((u) => u.uid === lbUserId) ? lbUserId : ''}
                  onChange={(e) => {
                    if (e.target.value) handleSelectUserForLeaderboard(e.target.value);
                  }}
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs bg-slate-50"
                >
                  <option value="">-- Select Registered User --</option>
                  {users.slice(0, 80).map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.nickname} (UID {u.numericUid}) · {formatCurrency(u.balance, u.country)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    User ID (Doc Key)
                  </label>
                  <input
                    type="text"
                    required
                    value={lbUserId}
                    onChange={(e) => setLbUserId(e.target.value)}
                    placeholder="Firebase Auth UID"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Display Name (masked on Home)
                  </label>
                  <input
                    type="text"
                    required
                    value={lbDisplayName}
                    onChange={(e) => setLbDisplayName(e.target.value)}
                    placeholder="Player full name"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold"
                  />
                </div>
              </div>

              {lbDisplayName.trim() && (
                <div className="text-[11px] text-slate-500 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-100">
                  Home preview:{' '}
                  <strong className="font-mono text-slate-900">{maskDisplayName(lbDisplayName)}</strong>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">VIP (0–10)</label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    required
                    value={lbVipLevel}
                    onChange={(e) => setLbVipLevel(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Date Key (YYYY-MM-DD)
                  </label>
                  <input
                    type="date"
                    required
                    value={lbDateKey}
                    onChange={(e) => setLbDateKey(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Today Volume</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={lbVolume}
                    onChange={(e) => setLbVolume(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Today Profit</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={lbProfit}
                    onChange={(e) => setLbProfit(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Full Balance</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={lbFullBalance}
                    onChange={(e) => setLbFullBalance(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1.5">Avatar</label>
                <div className="grid grid-cols-4 gap-2">
                  {AVATAR_PRESETS.map((preset, idx) => {
                    const presetUri = `avatar://preset_${idx + 1}`;
                    const selected = lbAvatarUrl === presetUri || lbAvatarUrl === preset.url;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setLbAvatarUrl(presetUri)}
                        className={`p-2 rounded-xl border flex flex-col items-center gap-1 transition-colors ${
                          selected ? 'border-[#D99B00] bg-amber-50' : 'border-slate-200 bg-white'
                        }`}
                      >
                        <img
                          src={preset.url}
                          alt={preset.label}
                          className="w-8 h-8 rounded-lg object-cover"
                        />
                        <span className="text-[10px] font-mono font-bold text-slate-700">#{idx + 1}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                disabled={lbSaving}
                className="w-full h-11 rounded-xl font-bold text-xs text-slate-950 shadow-xs disabled:opacity-60"
                style={{ background: 'linear-gradient(135deg, #FACC15 0%, #D99B00 100%)' }}
              >
                {lbSaving ? 'Saving...' : 'Save Leaderboard Entry'}
              </button>
            </form>

            <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200/80 p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-extrabold text-slate-900">
                  Today&apos;s Earnings Leaderboard ({sortedLeaderboard.length})
                </h3>
                <span className="text-[11px] text-slate-400 font-mono">
                  Sorted by todayTradeVolume desc
                </span>
              </div>
              <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
                {sortedLeaderboard.length === 0 ? (
                  <p className="text-xs text-slate-400 py-8 text-center">No leaderboard entries yet.</p>
                ) : (
                  sortedLeaderboard.map((entry, idx) => (
                    <div key={entry.id} className="py-3 flex items-center justify-between gap-3">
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
                          alt={entry.displayName}
                          className="w-8 h-8 rounded-xl object-cover border border-slate-200 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-slate-900 truncate">
                              {maskDisplayName(entry.displayName)}
                            </span>
                            <span className="text-[10px] text-slate-400 truncate">
                              ({entry.displayName})
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-mono font-bold">
                              VIP {entry.vipLevel}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                            Vol {formatCurrency(entry.todayTradeVolume, activeCountry)} · {entry.dateKey}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-mono font-extrabold text-slate-900">
                          {formatCurrency(entry.fullBalance, activeCountry)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleEditLeaderboardEntry(entry)}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-800"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteLeaderboard(entry)}
                          className="p-1.5 rounded-lg text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (activeTab === 'promos') {
    const visibleCodes = promoCodes;
    return (
      <div className="space-y-5">
        {/* Gift Code Manager */}
        <div className="bg-white rounded-3xl border border-slate-200/80 p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Gift className="w-5 h-5 text-[#7C3AED]" />
              <h3 className="text-base font-extrabold text-slate-900">Gift / Promo Code Manager (`giftCodes`)</h3>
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
              <p className="text-xs text-slate-400 py-6 text-center">No gift codes created yet.</p>
            ) : (
              visibleCodes.map((c) => {
                const rewardVal = c.rewardAmount ?? c.amountBD;
                return (
                  <div key={c.code} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-mono font-extrabold text-slate-900">{c.code}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Reward: {rewardVal} · Uses: {c.usedCount}/{c.maxUses} · {c.active ? 'Active' : 'Inactive'}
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
                        onClick={() => handleDeleteGiftCode(c.code)}
                        className="px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Daily Reward Settings (BD & IN separate) + Promotions */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white rounded-3xl border border-slate-200/80 p-5 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">Daily Check-In Reward Settings</h3>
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
                <label className="block text-[11px] text-slate-600">Streak Step (+ per day)</label>
                <input
                  type="number"
                  min={0}
                  value={bdDailyStep}
                  onChange={(e) => setBdDailyStep(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono font-bold bg-white"
                />
                <button
                  type="button"
                  onClick={() => handleSaveDailyRewardConfig('BD')}
                  className="w-full h-9 rounded-lg bg-slate-900 text-white text-xs font-bold"
                >
                  Save BD Daily Reward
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
                <label className="block text-[11px] text-slate-600">Streak Step (+ per day)</label>
                <input
                  type="number"
                  min={0}
                  value={inDailyStep}
                  onChange={(e) => setInDailyStep(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono font-bold bg-white"
                />
                <button
                  type="button"
                  onClick={() => handleSaveDailyRewardConfig('IN')}
                  className="w-full h-9 rounded-lg bg-slate-900 text-white text-xs font-bold"
                >
                  Save IN Daily Reward
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200/80 p-5 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">Promotions</h3>
            <form onSubmit={handleCreatePromotion} className="space-y-2.5">
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={promoTitle}
                  onChange={(e) => setPromoTitle(e.target.value)}
                  placeholder="Promotion title"
                  className="col-span-2 h-10 px-3 rounded-xl border border-slate-200 text-xs"
                />
                <input
                  type="text"
                  value={promoCategory}
                  onChange={(e) => setPromoCategory(e.target.value)}
                  placeholder="Category"
                  className="h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold"
                />
              </div>
              <input
                type="text"
                value={promoSubtitle}
                onChange={(e) => setPromoSubtitle(e.target.value)}
                placeholder="Subtitle / description"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Reward Amount</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={promoRewardAmt}
                    onChange={(e) => setPromoRewardAmt(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Min Bet Required</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={promoMinBet}
                    onChange={(e) => setPromoMinBet(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
                  />
                </div>
              </div>
              <input
                type="text"
                value={promoDetails}
                onChange={(e) => setPromoDetails(e.target.value)}
                placeholder="Campaign rules / details (optional)"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
              />
              <button
                type="submit"
                className="w-full h-10 rounded-xl bg-slate-900 text-white text-xs font-bold"
              >
                Publish Promotion
              </button>
            </form>

            <div className="divide-y divide-slate-100 max-h-44 overflow-y-auto">
              {promotions.map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">{p.title}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {p.category || 'Bonus'}
                      {p.rewardAmount ? ` · Reward ${p.rewardAmount}` : ''}
                      {p.minBetRequired ? ` · Min Bet ${p.minBetRequired}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleTogglePromotion(p)}
                      className={`px-2 py-1 rounded text-[11px] font-bold ${
                        p.active ? 'bg-emerald-50 text-[#16A34A]' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {p.active ? 'Enabled' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeletePromotion(p)}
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

        {/* New Gift Code Dialog */}
        {newPromoModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
            <form
              onSubmit={handleCreateGiftCode}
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
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Gift Code (3–30 chars)</label>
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Reward Amount *</label>
                  <input
                    type="number"
                    min={0.01}
                    max={50000}
                    step="any"
                    required
                    value={promoRewardAmount}
                    onChange={(e) => setPromoRewardAmount(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Max Uses *</label>
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    step={1}
                    required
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
          <h3 className="text-base font-extrabold text-slate-900">Customer Service Queue (`serviceRequests`)</h3>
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
                      req.status === 'RESOLVED'
                        ? 'text-[#16A34A]'
                        : req.status === 'REJECTED'
                          ? 'text-[#DC2626]'
                          : 'text-amber-600'
                    }`}
                  >
                    {req.status}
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
                {req.adminReply && req.status !== 'PENDING' && (
                  <div className="text-xs text-slate-600 font-semibold">Reply: {req.adminReply}</div>
                )}
                {req.status === 'PENDING' && (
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
                      onClick={() => handleResolveSupport(req, 'RESOLVED')}
                      className="px-4 h-9 rounded-xl bg-[#16A34A] text-white text-xs font-bold"
                    >
                      Approve / Resolve
                    </button>
                    <button
                      type="button"
                      onClick={() => handleResolveSupport(req, 'REJECTED')}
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

  // Platform Settings & Admin Logs
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <form
        onSubmit={handleSavePlatformSettings}
        className="lg:col-span-6 bg-white rounded-3xl border border-slate-200/80 p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Settings className="w-5 h-5 text-slate-700" />
          <h3 className="text-base font-extrabold text-slate-900">
            Platform Settings (`settings/app_config`)
          </h3>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">BD USDT Deposit Rate (৳/$1)</label>
            <input
              type="number"
              step="0.01"
              value={bdUsdtDep}
              onChange={(e) => setBdUsdtDep(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">BD USDT Withdraw Rate (৳/$1)</label>
            <input
              type="number"
              step="0.01"
              value={bdUsdtWd}
              onChange={(e) => setBdUsdtWd(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">IN USDT Deposit Rate (₹/$1)</label>
            <input
              type="number"
              step="0.01"
              value={inUsdtDep}
              onChange={(e) => setInUsdtDep(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">IN USDT Withdraw Rate (₹/$1)</label>
            <input
              type="number"
              step="0.01"
              value={inUsdtWd}
              onChange={(e) => setInUsdtWd(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Default Language</label>
            <select
              value={defaultLanguage}
              onChange={(e) => setDefaultLanguage(e.target.value as LanguageCode)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold"
            >
              <option value="EN">EN</option>
              <option value="BN">BN</option>
              <option value="HI">HI</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Support Contact</label>
            <input
              type="text"
              value={supportContact}
              onChange={(e) => setSupportContact(e.target.value)}
              placeholder="@rwin_support or email"
              className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Platform Announcement</label>
          <textarea
            rows={2}
            value={announcement}
            onChange={(e) => setAnnouncement(e.target.value)}
            className="w-full p-3 rounded-xl border border-slate-200 text-xs"
          />
        </div>

        <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
          <span className="text-xs font-bold text-slate-800">Real Money Trading Enabled</span>
          <input
            type="checkbox"
            checked={realMoneyEnabled}
            onChange={(e) => setRealMoneyEnabled(e.target.checked)}
            className="w-4 h-4 accent-slate-900"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Demo Mode Banner (optional)</label>
          <input
            type="text"
            value={demoModeBanner}
            onChange={(e) => setDemoModeBanner(e.target.value)}
            className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
          />
        </div>

        <button
          type="submit"
          disabled={settingsSaving}
          className="w-full h-11 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-60"
        >
          {settingsSaving ? 'Saving...' : 'Save Platform Settings'}
        </button>
      </form>

      <div className="lg:col-span-6 bg-white rounded-3xl border border-slate-200/80 p-5">
        <h3 className="text-base font-extrabold text-slate-900 mb-3">
          Admin Audit Logs (`adminLogs`)
        </h3>
        <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
          {adminLogs.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">No admin logs recorded yet.</p>
          ) : (
            adminLogs
              .filter((l) => countryFilter === 'ALL' || l.country === 'ALL' || l.country === countryFilter)
              .map((log) => (
                <div key={log.id} className="py-2.5 text-xs">
                  <div className="flex justify-between gap-2 font-bold text-slate-900">
                    <span>{log.action}</span>
                    <span className="font-mono text-slate-500 text-[11px] truncate max-w-[160px]">
                      {log.targetType ? `${log.targetType}: ` : ''}{log.targetId}
                    </span>
                  </div>
                  <div className="text-slate-600 mt-0.5">{log.details}</div>
                  <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                    {formatLocalTime(log.createdAt, countryFilter === 'IN' ? 'IN' : 'BD')} · {log.adminEmail}
                  </div>
                </div>
              ))
          )}
        </div>
      </div>
    </div>
  );
};
