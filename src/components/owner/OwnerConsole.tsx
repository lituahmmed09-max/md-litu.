import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Plus,
  Search,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { auth, db } from '../../lib/firebase';
import {
  formatCurrency,
  formatLocalTime,
  formatUsd,
  isOwnerAdminEmail,
  normalizeEmail,
  normalizeUserProfile,
  round2,
} from '../../lib/constants';
import {
  buildPaymentMethodPayload,
  buildSafeAppConfigPayload,
  mergeUserWithWallet,
  normalizeAdminLog,
  normalizeBet,
  normalizeDeposit,
  normalizeGameResult,
  normalizeGiftCode,
  normalizeRoundOverride,
  normalizeServiceRequest,
  normalizeWalletDoc,
  normalizeWithdrawal,
  updateUserDocWithRepair,
} from '../../lib/androidSync';
import { OwnerSubPanels } from './OwnerSubPanels';
import type {
  AdminLogDoc,
  AndroidPaymentMethod,
  AppConfigDoc,
  AuditLog,
  BetOrder,
  CountryCode,
  DepositOrder,
  GameResultDoc,
  LeaderboardDoc,
  PaymentMethodDoc,
  PlatformCountryConfig,
  PlatformGlobalConfig,
  PromoCode,
  PromotionItem,
  RoundOverrideDoc,
  SupportRequest,
  UserProfile,
  WalletDoc,
  WinningFeedDoc,
  WithdrawalOrder,
} from '../../types/rwin';

interface OwnerConsoleProps {
  adminUser: UserProfile;
  appConfig: AppConfigDoc;
  paymentMethods: PaymentMethodDoc[];
  gamesConfig?: Record<string, Record<string, unknown>>;
  globalConfig: PlatformGlobalConfig;
  bdConfig: PlatformCountryConfig;
  inConfig: PlatformCountryConfig;
  promotions: PromotionItem[];
  winningFeedItems: WinningFeedDoc[];
  leaderboardItems: LeaderboardDoc[];
  onExit: () => void;
}

type OwnerTab =
  | 'dashboard'
  | 'users'
  | 'deposits'
  | 'withdrawals'
  | 'trades'
  | 'games'
  | 'winning'
  | 'promos'
  | 'support'
  | 'settings';

interface PaymentMethodDraft {
  id: string;
  isExisting: boolean;
  method: AndroidPaymentMethod;
  country: 'BD' | 'IN' | 'ALL';
  channel: string;
  accountNumber: string;
  instructions: string;
  minDeposit: string;
  maxDeposit: string;
  enabled: boolean;
}

const DEFAULT_CHANNEL_TEMPLATES: PaymentMethodDraft[] = [
  {
    id: 'bd_bkash',
    isExisting: false,
    method: 'BKASH',
    country: 'BD',
    channel: 'Send Money',
    accountNumber: '01700000000',
    instructions: 'Send Money / Cash Out and enter TrxID.',
    minDeposit: '200',
    maxDeposit: '50000',
    enabled: true,
  },
  {
    id: 'bd_nagad',
    isExisting: false,
    method: 'NAGAD',
    country: 'BD',
    channel: 'Send Money',
    accountNumber: '01800000000',
    instructions: 'Send Money and enter TrxID.',
    minDeposit: '200',
    maxDeposit: '50000',
    enabled: true,
  },
  {
    id: 'all_usdt',
    isExisting: false,
    method: 'USDT',
    country: 'ALL',
    channel: 'TRC20',
    accountNumber: 'TRWIN8x9kP2mVq7cN4dL5sZ3wY6tG1hJ9',
    instructions: 'TRON TRC-20 network only. Enter amount in USD.',
    minDeposit: '10',
    maxDeposit: '5000',
    enabled: true,
  },
  {
    id: 'in_upi',
    isExisting: false,
    method: 'UPI',
    country: 'IN',
    channel: 'UPI',
    accountNumber: 'rwinpay@okicici',
    instructions: 'GPay / PhonePe / Paytm and enter UTR.',
    minDeposit: '200',
    maxDeposit: '50000',
    enabled: true,
  },
  {
    id: 'in_bank',
    isExisting: false,
    method: 'BANK',
    country: 'IN',
    channel: 'IMPS/NEFT',
    accountNumber: '409001829310',
    instructions: 'IFSC: HDFC0001204 · IMPS/NEFT transfer.',
    minDeposit: '500',
    maxDeposit: '200000',
    enabled: true,
  },
];

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    const code = (err as { code?: string }).code;
    return code ? `${code}: ${err.message}` : err.message;
  }
  return String(err || 'Unknown Firestore error');
}

const CANONICAL_USER_FIELDS = [
  'userId',
  'rwinId',
  'referralCode',
  'createdAt',
  'vipLevel',
  'checkInStreak',
] as const;

function hasCanonicalUserFields(data: Record<string, unknown> | undefined | null): boolean {
  if (!data) return false;
  return CANONICAL_USER_FIELDS.every((k) => data[k] !== undefined && data[k] !== null);
}

export const OwnerConsole: React.FC<OwnerConsoleProps> = ({
  adminUser,
  appConfig,
  paymentMethods,
  promotions,
  winningFeedItems,
  leaderboardItems,
  onExit,
}) => {
  const [activeTab, setActiveTab] = useState<OwnerTab>('dashboard');
  const [countryFilter, setCountryFilter] = useState<'ALL' | CountryCode>('ALL');
  const [clockTick, setClockTick] = useState(() => new Date());

  // Visible feedback banner (never swallow errors silently)
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [adminDocConfirmed, setAdminDocConfirmed] = useState(false);

  useEffect(() => {
    setBannerError(null);
    setBannerSuccess(null);
  }, [activeTab]);

  const showSuccess = (msg: string) => {
    setBannerError(null);
    setBannerSuccess(msg);
  };

  const showError = (err: unknown, context: string) => {
    const msg = extractErrorMessage(err);
    console.error(`OwnerConsole error (${context}):`, err);
    setBannerSuccess(null);
    setBannerError(`${context}: ${msg}`);
  };

  // Live collections
  const [rawUsers, setRawUsers] = useState<UserProfile[]>([]);
  const [walletsById, setWalletsById] = useState<Record<string, WalletDoc>>({});
  const [rawDeposits, setRawDeposits] = useState<{ id: string; raw: Record<string, unknown> }[]>([]);
  const [rawWithdrawals, setRawWithdrawals] = useState<{ id: string; raw: Record<string, unknown> }[]>([]);
  const [rawBets, setRawBets] = useState<{ id: string; raw: Record<string, unknown> }[]>([]);
  const [roundOverrides, setRoundOverrides] = useState<RoundOverrideDoc[]>([]);
  const [gameResults, setGameResults] = useState<GameResultDoc[]>([]);
  const [giftCodes, setGiftCodes] = useState<PromoCode[]>([]);
  const [rawServiceRequests, setRawServiceRequests] = useState<{ id: string; raw: Record<string, unknown> }[]>([]);
  const [adminLogs, setAdminLogs] = useState<(AdminLogDoc & AuditLog)[]>([]);

  // Users state & Balance Adjustment / Manage Modals
  const [userSearch, setUserSearch] = useState('');
  const [adjustUser, setAdjustUser] = useState<UserProfile | null>(null);
  const [adjustMode, setAdjustMode] = useState<'add' | 'deduct'>('add');
  const [adjustAmount, setAdjustAmount] = useState('0');
  const [adjustTurnover, setAdjustTurnover] = useState('0');
  const [adjustNote, setAdjustNote] = useState('');
  const [adjustSaving, setAdjustSaving] = useState(false);
  const [adjustModalError, setAdjustModalError] = useState<string | null>(null);
  const [manageUser, setManageUser] = useState<UserProfile | null>(null);
  const [manageVipLevel, setManageVipLevel] = useState('0');
  const [manageCountry, setManageCountry] = useState<CountryCode>('BD');
  const [manageSaving, setManageSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showDuplicatesOnly, setShowDuplicatesOnly] = useState(false);
  const [mergeModal, setMergeModal] = useState<{
    email: string;
    group: UserProfile[];
    sourceUid: string;
    targetUid: string;
  } | null>(null);
  const [mergeSaving, setMergeSaving] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);

  // Deposits / Withdrawals Queue state
  const [creditInputMap, setCreditInputMap] = useState<Record<string, string>>({});
  const [selectedDepIds, setSelectedDepIds] = useState<string[]>([]);
  const [selectedWdIds, setSelectedWdIds] = useState<string[]>([]);

  // Deposit Channels Editor (Requirement 1)
  const [channelCountryFilter, setChannelCountryFilter] = useState<CountryCode>('BD');
  const [channelDrafts, setChannelDrafts] = useState<PaymentMethodDraft[]>(DEFAULT_CHANNEL_TEMPLATES);
  const [channelsSaving, setChannelsSaving] = useState(false);
  const [newChannelOpen, setNewChannelOpen] = useState(false);
  const [newChannelForm, setNewChannelForm] = useState<{
    method: AndroidPaymentMethod;
    country: 'BD' | 'IN' | 'ALL';
    channel: string;
    accountNumber: string;
    instructions: string;
    minDeposit: string;
    maxDeposit: string;
    enabled: boolean;
  }>({
    method: 'BKASH',
    country: 'BD',
    channel: 'Send Money',
    accountNumber: '',
    instructions: '',
    minDeposit: '200',
    maxDeposit: '50000',
    enabled: true,
  });

  // Withdraw Limits & Rules Editor (Requirement 2)
  const [rulesCountryTab, setRulesCountryTab] = useState<CountryCode>('BD');
  const [rulesForm, setRulesForm] = useState(() => ({
    walletAllowBkash: appConfig.walletAllowBkash,
    walletAllowNagad: appConfig.walletAllowNagad,
    walletAllowUsdt: appConfig.walletAllowUsdt,
    walletAllowUpi: appConfig.walletAllowUpi,
    walletAllowBank: appConfig.walletAllowBank,
    bkashMinWithdraw: String(appConfig.bkashMinWithdraw),
    bkashMaxWithdraw: String(appConfig.bkashMaxWithdraw),
    nagadMinWithdraw: String(appConfig.nagadMinWithdraw),
    nagadMaxWithdraw: String(appConfig.nagadMaxWithdraw),
    usdtMinWithdraw: String(appConfig.usdtMinWithdraw),
    usdtMaxWithdraw: String(appConfig.usdtMaxWithdraw),
    upiMinWithdraw: String(appConfig.upiMinWithdraw),
    upiMaxWithdraw: String(appConfig.upiMaxWithdraw),
    bankMinWithdraw: String(appConfig.bankMinWithdraw),
    bankMaxWithdraw: String(appConfig.bankMaxWithdraw),
    usdtInrMinWithdraw: String(appConfig.usdtInrMinWithdraw),
    usdtInrMaxWithdraw: String(appConfig.usdtInrMaxWithdraw),
    maxMobileWalletsPerUser: String(appConfig.maxMobileWalletsPerUser),
    maxUsdtWalletsPerUser: String(appConfig.maxUsdtWalletsPerUser),
    maxIndiaWalletsPerUser: String(appConfig.maxIndiaWalletsPerUser),
    dailyWithdrawLimitBd: String(appConfig.dailyWithdrawLimitBd),
    dailyWithdrawLimitIn: String(appConfig.dailyWithdrawLimitIn),
  }));
  const [rulesSaving, setRulesSaving] = useState(false);

  useEffect(() => {
    setRulesForm({
      walletAllowBkash: appConfig.walletAllowBkash,
      walletAllowNagad: appConfig.walletAllowNagad,
      walletAllowUsdt: appConfig.walletAllowUsdt,
      walletAllowUpi: appConfig.walletAllowUpi,
      walletAllowBank: appConfig.walletAllowBank,
      bkashMinWithdraw: String(appConfig.bkashMinWithdraw),
      bkashMaxWithdraw: String(appConfig.bkashMaxWithdraw),
      nagadMinWithdraw: String(appConfig.nagadMinWithdraw),
      nagadMaxWithdraw: String(appConfig.nagadMaxWithdraw),
      usdtMinWithdraw: String(appConfig.usdtMinWithdraw),
      usdtMaxWithdraw: String(appConfig.usdtMaxWithdraw),
      upiMinWithdraw: String(appConfig.upiMinWithdraw),
      upiMaxWithdraw: String(appConfig.upiMaxWithdraw),
      bankMinWithdraw: String(appConfig.bankMinWithdraw),
      bankMaxWithdraw: String(appConfig.bankMaxWithdraw),
      usdtInrMinWithdraw: String(appConfig.usdtInrMinWithdraw),
      usdtInrMaxWithdraw: String(appConfig.usdtInrMaxWithdraw),
      maxMobileWalletsPerUser: String(appConfig.maxMobileWalletsPerUser),
      maxUsdtWalletsPerUser: String(appConfig.maxUsdtWalletsPerUser),
      maxIndiaWalletsPerUser: String(appConfig.maxIndiaWalletsPerUser),
      dailyWithdrawLimitBd: String(appConfig.dailyWithdrawLimitBd),
      dailyWithdrawLimitIn: String(appConfig.dailyWithdrawLimitIn),
    });
  }, [appConfig]);

  // Sync live paymentMethods docs into editable drafts
  useEffect(() => {
    if (paymentMethods.length > 0) {
      setChannelDrafts(
        paymentMethods.map((pm) => ({
          id: pm.id,
          isExisting: true,
          method: pm.method,
          country: pm.country,
          channel: pm.channel,
          accountNumber: pm.accountNumber,
          instructions: pm.instructions ?? '',
          minDeposit: String(pm.minDeposit),
          maxDeposit: String(pm.maxDeposit),
          enabled: pm.enabled,
        }))
      );
    } else {
      setChannelDrafts(DEFAULT_CHANNEL_TEMPLATES);
    }
  }, [paymentMethods]);

  useEffect(() => {
    const id = window.setInterval(() => setClockTick(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const uid = adminUser.uid;
    if (!uid || auth.currentUser?.uid !== uid) {
      setAdminDocConfirmed(false);
      return;
    }
    let active = true;
    const email = normalizeEmail(auth.currentUser?.email || adminUser.email);

    const unsubAdmin = onSnapshot(
      doc(db, 'adminUsers', uid),
      (snap) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        if (snap.exists()) {
          setAdminDocConfirmed(true);
        } else {
          setAdminDocConfirmed(false);
          if (isOwnerAdminEmail(email)) {
            void setDoc(doc(db, 'adminUsers', uid), {
              uid,
              email,
              role: 'SUPER_ADMIN',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }).catch((err) => console.warn('OwnerConsole adminUsers bootstrap warning:', err));
          }
        }
      },
      (err) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        setAdminDocConfirmed(false);
        console.warn('OwnerConsole adminUsers snapshot warning:', err);
      }
    );

    return () => {
      active = false;
      unsubAdmin();
    };
  }, [adminUser.uid, adminUser.email]);

  useEffect(() => {
    const uid = adminUser.uid;
    if (!uid || auth.currentUser?.uid !== uid || !adminDocConfirmed) return;
    let active = true;

    const unsubs = [
      onSnapshot(
        query(collection(db, 'users'), limit(300)),
        (snap) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          const list = snap.docs
            .map((d) => normalizeUserProfile(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          setRawUsers(list);
        },
        (err) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          console.warn('Owner users snapshot warning:', err);
        }
      ),
      onSnapshot(
        query(collection(db, 'wallets'), limit(300)),
        (snap) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          const map: Record<string, WalletDoc> = {};
          snap.docs.forEach((d) => {
            map[d.id] = normalizeWalletDoc(d.id, d.data() as Record<string, unknown>);
          });
          setWalletsById(map);
        },
        (err) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          console.warn('Owner wallets snapshot warning:', err);
        }
      ),
      onSnapshot(
        query(collection(db, 'deposits'), limit(200)),
        (snap) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          setRawDeposits(snap.docs.map((d) => ({ id: d.id, raw: d.data() as Record<string, unknown> })));
        },
        (err) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          console.warn('Owner deposits snapshot warning:', err);
        }
      ),
      onSnapshot(
        query(collection(db, 'withdrawals'), limit(200)),
        (snap) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          setRawWithdrawals(snap.docs.map((d) => ({ id: d.id, raw: d.data() as Record<string, unknown> })));
        },
        (err) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          console.warn('Owner withdrawals snapshot warning:', err);
        }
      ),
      onSnapshot(
        query(collection(db, 'bets'), limit(250)),
        (snap) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          setRawBets(snap.docs.map((d) => ({ id: d.id, raw: d.data() as Record<string, unknown> })));
        },
        (err) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          console.warn('Owner bets snapshot warning:', err);
        }
      ),
      onSnapshot(
        collection(db, 'roundOverrides'),
        (snap) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          setRoundOverrides(
            snap.docs
              .map((d) => normalizeRoundOverride(d.id, d.data() as Record<string, unknown>))
              .sort((a, b) => b.periodId.localeCompare(a.periodId))
          );
        },
        (err) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          console.warn('Owner roundOverrides snapshot warning:', err);
        }
      ),
      onSnapshot(
        query(collection(db, 'gameResults'), limit(100)),
        (snap) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          setGameResults(
            snap.docs
              .map((d) => normalizeGameResult(d.id, d.data() as Record<string, unknown>))
              .sort((a, b) => b.periodId.localeCompare(a.periodId))
          );
        },
        (err) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          console.warn('Owner gameResults snapshot warning:', err);
        }
      ),
      onSnapshot(
        collection(db, 'giftCodes'),
        (snap) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          setGiftCodes(
            snap.docs
              .map((d) => normalizeGiftCode(d.id, d.data() as Record<string, unknown>))
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          );
        },
        (err) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          console.warn('Owner giftCodes snapshot warning:', err);
        }
      ),
      onSnapshot(
        query(collection(db, 'serviceRequests'), limit(150)),
        (snap) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          setRawServiceRequests(snap.docs.map((d) => ({ id: d.id, raw: d.data() as Record<string, unknown> })));
        },
        (err) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          console.warn('Owner serviceRequests snapshot warning:', err);
        }
      ),
      onSnapshot(
        query(collection(db, 'adminLogs'), limit(150)),
        (snap) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          setAdminLogs(
            snap.docs
              .map((d) => normalizeAdminLog(d.id, d.data() as Record<string, unknown>))
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          );
        },
        (err) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          console.warn('Owner adminLogs snapshot warning:', err);
        }
      ),
    ];
    return () => {
      active = false;
      unsubs.forEach((u) => u());
    };
  }, [adminDocConfirmed, adminUser.uid]);

  // Merge users + live walletsById so every user row reflects true wallet balance/turnover
  const users = useMemo(
    () => rawUsers.map((u) => mergeUserWithWallet(u, walletsById[u.uid])),
    [rawUsers, walletsById]
  );

  const usersById = useMemo(() => {
    const map: Record<string, UserProfile> = {};
    users.forEach((u) => {
      map[u.uid] = u;
    });
    return map;
  }, [users]);

  const deposits = useMemo<DepositOrder[]>(
    () =>
      rawDeposits
        .map((d) => normalizeDeposit(d.id, d.raw, usersById))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [rawDeposits, usersById]
  );

  const withdrawals = useMemo<WithdrawalOrder[]>(
    () =>
      rawWithdrawals
        .map((w) => normalizeWithdrawal(w.id, w.raw, usersById))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [rawWithdrawals, usersById]
  );

  const bets = useMemo<BetOrder[]>(
    () =>
      rawBets
        .map((b) => normalizeBet(b.id, b.raw, usersById))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [rawBets, usersById]
  );

  const supportRequests = useMemo<SupportRequest[]>(
    () =>
      rawServiceRequests
        .map((s) => normalizeServiceRequest(s.id, s.raw, usersById))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [rawServiceRequests, usersById]
  );

  const bdtClock = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(clockTick);

  const istClock = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(clockTick);

  const pendingDepCount = deposits.filter((d) => d.status === 'PENDING').length;
  const pendingWdCount = withdrawals.filter((w) => w.status === 'PENDING').length;
  const pendingSupCount = supportRequests.filter((s) => s.status === 'PENDING').length;
  const totalPendingAlerts = pendingDepCount + pendingWdCount + pendingSupCount;

  const usersByNormalizedEmail = useMemo(() => {
    const map: Record<string, UserProfile[]> = {};
    users.forEach((u) => {
      const key = normalizeEmail(u.email);
      if (!key) return;
      if (!map[key]) map[key] = [];
      map[key].push(u);
    });
    return map;
  }, [users]);

  const duplicateEmailSet = useMemo(() => {
    const set = new Set<string>();
    Object.entries(usersByNormalizedEmail).forEach(([email, list]) => {
      if (list.length >= 2) set.add(email);
    });
    return set;
  }, [usersByNormalizedEmail]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    const list = users.filter((u) => {
      if (countryFilter !== 'ALL' && u.country !== countryFilter) return false;
      if (showDuplicatesOnly && !duplicateEmailSet.has(normalizeEmail(u.email))) return false;
      if (!q) return true;
      return (
        (u.nickname || '').toLowerCase().includes(q) ||
        (u.numericUid || '').includes(q) ||
        (u.uid || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.inviteCode || '').toLowerCase().includes(q)
      );
    });
    if (showDuplicatesOnly) {
      return [...list].sort((a, b) => {
        const emailCmp = normalizeEmail(a.email).localeCompare(normalizeEmail(b.email));
        if (emailCmp !== 0) return emailCmp;
        const aTotal = (a.balance || 0) + (a.vaultBalance || 0) + (a.lockedBalance || 0);
        const bTotal = (b.balance || 0) + (b.vaultBalance || 0) + (b.lockedBalance || 0);
        return bTotal - aTotal;
      });
    }
    return list;
  }, [countryFilter, duplicateEmailSet, showDuplicatesOnly, userSearch, users]);

  const filteredDeposits = useMemo(
    () => deposits.filter((d) => countryFilter === 'ALL' || d.country === countryFilter),
    [countryFilter, deposits]
  );

  const filteredWithdrawals = useMemo(
    () => withdrawals.filter((w) => countryFilter === 'ALL' || w.country === countryFilter),
    [countryFilter, withdrawals]
  );

  const copyText = async (val: string, key: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // ignore
    }
  };

  // --- Requirement 3: Adjust / Add / Deduct User Balance & Turnover ---
  const handleSaveUserAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustUser) return;
    setAdjustModalError(null);

    const amount = round2(Math.max(0, Number(adjustAmount) || 0));
    const newTurnover = round2(Math.max(0, Number(adjustTurnover) || 0));
    const isAdd = adjustMode === 'add';
    const noteText = adjustNote.trim();

    if (!Number.isFinite(amount) || amount < 0) {
      setAdjustModalError('Amount must be >= 0.');
      return;
    }
    if (!Number.isFinite(newTurnover) || newTurnover < 0) {
      setAdjustModalError('Turnover required must be >= 0.');
      return;
    }

    setAdjustSaving(true);
    try {
      const targetUid = adjustUser.uid;
      await runTransaction(db, async (tx) => {
        const wRef = doc(db, 'wallets', targetUid);
        const wSnap = await tx.get(wRef);
        const wData = wSnap.exists() ? (wSnap.data() as Record<string, unknown>) : {};

        const availBefore = round2(Number(wData.availableBalance ?? 0));
        const lockedBalance = round2(Number(wData.lockedBalance ?? 0));
        const vaultBalance = round2(Number(wData.vaultBalance ?? 0));
        const totalBefore = round2(
          wData.totalBalance !== undefined
            ? Number(wData.totalBalance)
            : availBefore + lockedBalance + vaultBalance
        );

        const availAfter = isAdd ? round2(availBefore + amount) : round2(availBefore - amount);
        if (availAfter < 0) {
          throw new Error(
            `Cannot deduct ${amount}: user available balance is only ${availBefore}.`
          );
        }
        const totalAfter = round2(availAfter + lockedBalance + vaultBalance);
        const turnoverAfter = round2(newTurnover);

        if (wSnap.exists()) {
          tx.update(wRef, {
            availableBalance: availAfter,
            totalBalance: totalAfter,
            withdrawTurnoverRequired: turnoverAfter,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(wRef, {
            userId: targetUid,
            availableBalance: availAfter,
            lockedBalance: 0,
            vaultBalance: 0,
            totalBalance: totalAfter,
            totalDeposit: 0,
            totalWithdrawal: 0,
            totalProfit: 0,
            totalLoss: 0,
            totalBetVolume: 0,
            withdrawTurnoverRequired: turnoverAfter,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (amount > 0) {
          const txRef = doc(collection(db, 'transactions'));
          tx.set(txRef, {
            userId: targetUid,
            type: isAdd ? 'ADMIN_CREDIT' : 'ADMIN_DEBIT',
            direction: isAdd ? 'CREDIT' : 'DEBIT',
            amount,
            balanceBefore: totalBefore,
            balanceAfter: totalAfter,
            referenceId: adminUser.uid,
            note: noteText || `Owner ${isAdd ? 'credit' : 'debit'} (${amount})`,
            createdAt: serverTimestamp(),
          });
        }

        const logRef = doc(collection(db, 'adminLogs'));
        tx.set(logRef, {
          adminUid: adminUser.uid,
          adminEmail: adminUser.email,
          action: isAdd ? 'ADMIN_WALLET_CREDIT' : 'ADMIN_WALLET_DEBIT',
          targetType: 'wallet',
          targetId: targetUid,
          details: `UID ${adjustUser.numericUid}: ${isAdd ? '+' : '-'}${amount}, avail ${availBefore} -> ${availAfter}, turnover -> ${turnoverAfter}${noteText ? ` | ${noteText}` : ''}`,
          createdAt: serverTimestamp(),
        });
      });

      const label = amount > 0 ? `${isAdd ? 'Added' : 'Deducted'} ${formatCurrency(amount, adjustUser.country)}` : 'Updated turnover';
      showSuccess(`${label} for UID ${adjustUser.numericUid} (${adjustUser.nickname}).`);
      setAdjustUser(null);
    } catch (err) {
      const msg = extractErrorMessage(err);
      setAdjustModalError(msg);
      showError(err, `Adjust wallet (${adjustUser.uid})`);
    } finally {
      setAdjustSaving(false);
    }
  };

  const handleToggleSuspend = async (u: UserProfile) => {
    const nextStatus = u.status === 'active' ? 'SUSPENDED' : 'ACTIVE';
    try {
      await updateUserDocWithRepair(u.uid, { status: nextStatus }, u.email);
      await setDoc(doc(collection(db, 'adminLogs')), {
        adminUid: adminUser.uid,
        adminEmail: adminUser.email,
        action: 'TOGGLE_USER_STATUS',
        targetType: 'user',
        targetId: u.uid,
        details: `UID ${u.numericUid} -> ${nextStatus}`,
        createdAt: serverTimestamp(),
      });
      showSuccess(`User ${u.numericUid} status set to ${nextStatus}.`);
    } catch (err) {
      showError(err, `users/${u.uid}`);
    }
  };

  const handleSaveUserManage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manageUser) return;
    setManageSaving(true);
    try {
      const nextVip = Math.min(10, Math.max(0, Math.trunc(Number(manageVipLevel) || 0)));
      const nextCountry: CountryCode = manageCountry === 'IN' ? 'IN' : 'BD';
      await updateUserDocWithRepair(
        manageUser.uid,
        {
          vipLevel: nextVip,
          country: nextCountry,
        },
        manageUser.email
      );
      await setDoc(doc(collection(db, 'adminLogs')), {
        adminUid: adminUser.uid,
        adminEmail: adminUser.email,
        action: 'UPDATE_USER_PROFILE',
        targetType: 'user',
        targetId: manageUser.uid,
        details: `UID ${manageUser.numericUid}: VIP ${nextVip}, Country ${nextCountry}`,
        createdAt: serverTimestamp(),
      });
      showSuccess(`Updated UID ${manageUser.numericUid} (VIP ${nextVip}, ${nextCountry}).`);
      setManageUser(null);
    } catch (err) {
      showError(err, `Manage user (${manageUser.uid})`);
    } finally {
      setManageSaving(false);
    }
  };

  const handleUnlockWalletName = async (u: UserProfile) => {
    setManageSaving(true);
    try {
      await updateUserDocWithRepair(
        u.uid,
        { walletNameChangeAllowed: true },
        u.email
      );
      await setDoc(doc(collection(db, 'adminLogs')), {
        adminUid: adminUser.uid,
        adminEmail: adminUser.email,
        action: 'UNLOCK_WALLET_NAME',
        targetType: 'user',
        targetId: u.uid,
        details: `Unlocked wallet holder name change for UID ${u.numericUid}`,
        createdAt: serverTimestamp(),
      });
      showSuccess(`Unlocked wallet holder name change for UID ${u.numericUid}.`);
      setManageUser((prev) =>
        prev && prev.uid === u.uid ? { ...prev, walletNameChangeAllowed: true } : prev
      );
    } catch (err) {
      showError(err, `Unlock wallet name (${u.uid})`);
    } finally {
      setManageSaving(false);
    }
  };

  const openMergeDuplicateModal = (u: UserProfile) => {
    const emailKey = normalizeEmail(u.email);
    const group = usersByNormalizedEmail[emailKey] || [];
    if (group.length < 2) return;
    const getTotalBal = (p: UserProfile) =>
      round2((p.balance || 0) + (p.vaultBalance || 0) + (p.lockedBalance || 0));
    const sorted = [...group].sort((a, b) => {
      const diff = getTotalBal(b) - getTotalBal(a);
      if (Math.abs(diff) > 0.001) return diff;
      return (a.createdAt || '').localeCompare(b.createdAt || '');
    });
    const defaultSource = sorted[0];
    const defaultTarget =
      sorted.find((p) => p.uid !== defaultSource.uid && p.status === 'active') ||
      sorted.find((p) => p.uid !== defaultSource.uid) ||
      sorted[1];
    setMergeError(null);
    setMergeModal({
      email: emailKey,
      group: sorted,
      sourceUid: defaultSource.uid,
      targetUid: defaultTarget.uid,
    });
  };

  const handleConfirmMergeDuplicate = async () => {
    if (!mergeModal || mergeSaving) return;
    const { sourceUid, targetUid, email, group } = mergeModal;
    if (!sourceUid || !targetUid || sourceUid === targetUid) {
      setMergeError('Source and Target accounts must be two different UIDs.');
      return;
    }

    const srcProfile = group.find((p) => p.uid === sourceUid) || usersById[sourceUid];
    const tgtProfile = group.find((p) => p.uid === targetUid) || usersById[targetUid];

    setMergeSaving(true);
    setMergeError(null);
    try {
      const mergedSummary = await runTransaction(db, async (tx) => {
        const srcUserRef = doc(db, 'users', sourceUid);
        const tgtUserRef = doc(db, 'users', targetUid);
        const srcWalletRef = doc(db, 'wallets', sourceUid);
        const tgtWalletRef = doc(db, 'wallets', targetUid);

        const [srcUserSnap, tgtUserSnap, srcWalletSnap, tgtWalletSnap] = await Promise.all([
          tx.get(srcUserRef),
          tx.get(tgtUserRef),
          tx.get(srcWalletRef),
          tx.get(tgtWalletRef),
        ]);

        const srcWalletData = srcWalletSnap.exists()
          ? (srcWalletSnap.data() as Record<string, unknown>)
          : {};
        const tgtWalletData = tgtWalletSnap.exists()
          ? (tgtWalletSnap.data() as Record<string, unknown>)
          : {};

        const srcAvail = round2(Math.max(0, Number(srcWalletData.availableBalance ?? 0) || 0));
        const srcLocked = round2(Math.max(0, Number(srcWalletData.lockedBalance ?? 0) || 0));
        const srcVault = round2(Math.max(0, Number(srcWalletData.vaultBalance ?? 0) || 0));
        const srcTotal = round2(
          srcWalletData.totalBalance !== undefined
            ? Math.max(0, Number(srcWalletData.totalBalance) || 0)
            : srcAvail + srcLocked + srcVault
        );
        const srcDeposit = round2(Math.max(0, Number(srcWalletData.totalDeposit ?? 0) || 0));
        const srcWithdrawal = round2(Math.max(0, Number(srcWalletData.totalWithdrawal ?? 0) || 0));
        const srcProfit = round2(Number(srcWalletData.totalProfit ?? 0) || 0);
        const srcLoss = round2(Math.max(0, Number(srcWalletData.totalLoss ?? 0) || 0));
        const srcBetVol = round2(Math.max(0, Number(srcWalletData.totalBetVolume ?? 0) || 0));
        const srcTurnover = round2(Math.max(0, Number(srcWalletData.withdrawTurnoverRequired ?? 0) || 0));

        const tgtAvail = round2(Math.max(0, Number(tgtWalletData.availableBalance ?? 0) || 0));
        const tgtLocked = round2(Math.max(0, Number(tgtWalletData.lockedBalance ?? 0) || 0));
        const tgtVault = round2(Math.max(0, Number(tgtWalletData.vaultBalance ?? 0) || 0));
        const tgtTotalBefore = round2(
          tgtWalletData.totalBalance !== undefined
            ? Math.max(0, Number(tgtWalletData.totalBalance) || 0)
            : tgtAvail + tgtLocked + tgtVault
        );

        const nextTgtAvail = round2(tgtAvail + srcAvail + srcLocked);
        const nextTgtVault = round2(tgtVault + srcVault);
        const nextTgtTotal = round2(nextTgtAvail + tgtLocked + nextTgtVault);
        const nextTgtDeposit = round2(Math.max(0, Number(tgtWalletData.totalDeposit ?? 0) || 0) + srcDeposit);
        const nextTgtWithdrawal = round2(Math.max(0, Number(tgtWalletData.totalWithdrawal ?? 0) || 0) + srcWithdrawal);
        const nextTgtProfit = round2((Number(tgtWalletData.totalProfit ?? 0) || 0) + srcProfit);
        const nextTgtLoss = round2(Math.max(0, Number(tgtWalletData.totalLoss ?? 0) || 0) + srcLoss);
        const nextTgtBetVol = round2(Math.max(0, Number(tgtWalletData.totalBetVolume ?? 0) || 0) + srcBetVol);
        const nextTgtTurnover = round2(
          Math.max(0, Number(tgtWalletData.withdrawTurnoverRequired ?? 0) || 0) + srcTurnover
        );

        if (tgtWalletSnap.exists()) {
          tx.update(tgtWalletRef, {
            availableBalance: nextTgtAvail,
            vaultBalance: nextTgtVault,
            totalBalance: nextTgtTotal,
            totalDeposit: nextTgtDeposit,
            totalWithdrawal: nextTgtWithdrawal,
            totalProfit: nextTgtProfit,
            totalLoss: nextTgtLoss,
            totalBetVolume: nextTgtBetVol,
            withdrawTurnoverRequired: nextTgtTurnover,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(tgtWalletRef, {
            userId: targetUid,
            availableBalance: nextTgtAvail,
            lockedBalance: tgtLocked,
            vaultBalance: nextTgtVault,
            totalBalance: nextTgtTotal,
            totalDeposit: nextTgtDeposit,
            totalWithdrawal: nextTgtWithdrawal,
            totalProfit: nextTgtProfit,
            totalLoss: nextTgtLoss,
            totalBetVolume: nextTgtBetVol,
            withdrawTurnoverRequired: nextTgtTurnover,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (srcWalletSnap.exists()) {
          tx.update(srcWalletRef, {
            availableBalance: 0,
            lockedBalance: 0,
            vaultBalance: 0,
            totalBalance: 0,
            withdrawTurnoverRequired: 0,
            updatedAt: serverTimestamp(),
          });
        }

        const srcUserRaw = srcUserSnap.exists()
          ? (srcUserSnap.data() as Record<string, unknown>)
          : undefined;
        const tgtUserRaw = tgtUserSnap.exists()
          ? (tgtUserSnap.data() as Record<string, unknown>)
          : undefined;

        if (tgtUserSnap.exists() && hasCanonicalUserFields(tgtUserRaw)) {
          const tgtPatch: Record<string, unknown> = {};
          const srcVip = Math.min(10, Math.max(0, Math.trunc(Number(srcUserRaw?.vipLevel ?? 0) || 0)));
          const tgtVip = Math.min(10, Math.max(0, Math.trunc(Number(tgtUserRaw?.vipLevel ?? 0) || 0)));
          if (srcVip > tgtVip) {
            tgtPatch.vipLevel = srcVip;
          }
          const srcLockedName = String(srcUserRaw?.lockedWalletFullName || '').trim();
          const tgtLockedName = String(tgtUserRaw?.lockedWalletFullName || '').trim();
          if (!tgtLockedName && srcLockedName.length >= 2) {
            tgtPatch.lockedWalletFullName = srcLockedName;
            tgtPatch.walletNameChangeAllowed = false;
          }
          if (Object.keys(tgtPatch).length > 0) {
            tgtPatch.updatedAt = serverTimestamp();
            tx.update(tgtUserRef, tgtPatch);
          }
        }

        if (srcUserSnap.exists() && hasCanonicalUserFields(srcUserRaw)) {
          tx.update(srcUserRef, {
            status: 'SUSPENDED',
            updatedAt: serverTimestamp(),
          });
        }

        if (srcTotal > 0) {
          tx.set(doc(collection(db, 'transactions')), {
            userId: sourceUid,
            type: 'ADMIN_DEBIT',
            direction: 'DEBIT',
            amount: srcTotal,
            balanceBefore: srcTotal,
            balanceAfter: 0,
            referenceId: targetUid,
            note: `Duplicate Gmail (${email}) merged into UID ${tgtProfile?.numericUid || targetUid}`,
            createdAt: serverTimestamp(),
          });
          tx.set(doc(collection(db, 'transactions')), {
            userId: targetUid,
            type: 'ADMIN_CREDIT',
            direction: 'CREDIT',
            amount: srcTotal,
            balanceBefore: tgtTotalBefore,
            balanceAfter: nextTgtTotal,
            referenceId: sourceUid,
            note: `Merged duplicate Gmail (${email}) from UID ${srcProfile?.numericUid || sourceUid}`,
            createdAt: serverTimestamp(),
          });
        }

        const currencyCountry = tgtProfile?.country || srcProfile?.country || 'BD';
        tx.set(doc(collection(db, 'notifications')), {
          userId: targetUid,
          title: 'Account Balance Merged',
          message:
            srcTotal > 0
              ? `${formatCurrency(srcTotal, currencyCountry)} from duplicate UID ${srcProfile?.numericUid || sourceUid} (${email}) has been merged into your active account.`
              : `Duplicate account UID ${srcProfile?.numericUid || sourceUid} (${email}) has been merged into your active account.`,
          type: 'ANNOUNCEMENT',
          read: false,
          createdAt: serverTimestamp(),
        });

        tx.set(doc(collection(db, 'adminLogs')), {
          adminUid: adminUser.uid,
          adminEmail: adminUser.email,
          action: 'MERGE_DUPLICATE_ACCOUNT',
          targetType: 'user',
          targetId: targetUid,
          details: `Merged duplicate ${email}: source ${srcProfile?.numericUid || sourceUid} (${sourceUid}, bal ${srcTotal}) -> target ${tgtProfile?.numericUid || targetUid} (${targetUid}, new bal ${nextTgtTotal})`,
          createdAt: serverTimestamp(),
        });

        return { srcTotal, nextTgtTotal, currencyCountry };
      });

      showSuccess(
        `Merged ${formatCurrency(mergedSummary.srcTotal, mergedSummary.currencyCountry)} from UID ${srcProfile?.numericUid || sourceUid} into UID ${tgtProfile?.numericUid || targetUid}.`
      );
      setMergeModal(null);
    } catch (err) {
      const msg = extractErrorMessage(err);
      setMergeError(msg);
      showError(err, `Merge duplicate (${email})`);
    } finally {
      setMergeSaving(false);
    }
  };

  // --- Deposit Actions ---
  const handleApproveDeposit = async (dep: DepositOrder) => {
    const customAmt = round2(Number(creditInputMap[dep.id] ?? dep.amount));
    if (!Number.isFinite(customAmt) || customAmt <= 0) {
      showError(new Error('Approved credit amount must be > 0.'), `deposits/${dep.id}`);
      return;
    }
    try {
      await runTransaction(db, async (tx) => {
        const depRef = doc(db, 'deposits', dep.id);
        const wRef = doc(db, 'wallets', dep.userId);
        const [dSnap, wSnap] = await Promise.all([tx.get(depRef), tx.get(wRef)]);
        if (!dSnap.exists()) throw new Error('Deposit document not found.');
        const dData = dSnap.data() as Record<string, unknown>;
        if (String(dData.status || '').toUpperCase() !== 'PENDING') {
          throw new Error('Deposit is no longer PENDING.');
        }

        const wData = wSnap.exists() ? (wSnap.data() as Record<string, unknown>) : {};
        const availBefore = round2(Number(wData.availableBalance ?? 0));
        const lockedBalance = round2(Number(wData.lockedBalance ?? 0));
        const vaultBalance = round2(Number(wData.vaultBalance ?? 0));
        const totalBefore = round2(
          wData.totalBalance !== undefined
            ? Number(wData.totalBalance)
            : availBefore + lockedBalance + vaultBalance
        );
        const availAfter = round2(availBefore + customAmt);
        const totalAfter = round2(availAfter + lockedBalance + vaultBalance);
        const totalDepositAfter = round2(Number(wData.totalDeposit ?? 0) + customAmt);
        const turnoverAfter = round2(Number(wData.withdrawTurnoverRequired ?? 0) + customAmt);

        tx.update(depRef, {
          status: 'APPROVED',
          approvedAmount: customAmt,
          adminRemarks: 'Approved by admin',
          processedBy: adminUser.uid,
          updatedAt: serverTimestamp(),
        });

        if (wSnap.exists()) {
          tx.update(wRef, {
            availableBalance: availAfter,
            totalBalance: totalAfter,
            totalDeposit: totalDepositAfter,
            withdrawTurnoverRequired: turnoverAfter,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(wRef, {
            userId: dep.userId,
            availableBalance: availAfter,
            lockedBalance: 0,
            vaultBalance: 0,
            totalBalance: totalAfter,
            totalDeposit: totalDepositAfter,
            totalWithdrawal: 0,
            totalProfit: 0,
            totalLoss: 0,
            totalBetVolume: 0,
            withdrawTurnoverRequired: turnoverAfter,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        tx.set(doc(collection(db, 'transactions')), {
          userId: dep.userId,
          type: 'DEPOSIT',
          direction: 'CREDIT',
          amount: customAmt,
          balanceBefore: totalBefore,
          balanceAfter: totalAfter,
          referenceId: dep.id,
          note: `Deposit Approved ${dep.orderNo}`,
          createdAt: serverTimestamp(),
        });

        tx.set(doc(collection(db, 'notifications')), {
          userId: dep.userId,
          title: 'Deposit Approved',
          message: `Your deposit ${dep.orderNo} of ${formatCurrency(customAmt, dep.country)} has been approved and credited.`,
          type: 'DEPOSIT',
          read: false,
          createdAt: serverTimestamp(),
        });

        tx.set(doc(collection(db, 'adminLogs')), {
          adminUid: adminUser.uid,
          adminEmail: adminUser.email,
          action: 'APPROVE_DEPOSIT',
          targetType: 'deposit',
          targetId: dep.id,
          details: `${dep.orderNo} credited ${customAmt} to UID ${dep.numericUid}`,
          createdAt: serverTimestamp(),
        });
      });
      showSuccess(`Approved deposit ${dep.orderNo} (+${formatCurrency(customAmt, dep.country)}).`);
    } catch (err) {
      showError(err, `Approve deposit ${dep.orderNo}`);
    }
  };

  const handleRejectDeposit = async (dep: DepositOrder) => {
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'deposits', dep.id), {
        status: 'REJECTED',
        approvedAmount: 0,
        adminRemarks: 'Rejected by admin',
        processedBy: adminUser.uid,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, 'notifications')), {
        userId: dep.userId,
        title: 'Deposit Rejected',
        message: `Your deposit ${dep.orderNo} was rejected by admin.`,
        type: 'DEPOSIT',
        read: false,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, 'adminLogs')), {
        adminUid: adminUser.uid,
        adminEmail: adminUser.email,
        action: 'REJECT_DEPOSIT',
        targetType: 'deposit',
        targetId: dep.id,
        details: `${dep.orderNo} rejected`,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      showSuccess(`Rejected deposit ${dep.orderNo}.`);
    } catch (err) {
      showError(err, `Reject deposit ${dep.orderNo}`);
    }
  };

  const handleDeleteDeposits = async (ids: string[]) => {
    if (ids.length === 0) return;
    try {
      const batch = writeBatch(db);
      ids.forEach((id) => batch.delete(doc(db, 'deposits', id)));
      batch.set(doc(collection(db, 'adminLogs')), {
        adminUid: adminUser.uid,
        adminEmail: adminUser.email,
        action: 'DELETE_DEPOSITS',
        targetType: 'deposit',
        targetId: ids.join(','),
        details: `Deleted ${ids.length} deposit record(s)`,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setSelectedDepIds((prev) => prev.filter((id) => !ids.includes(id)));
      showSuccess(`Deleted ${ids.length} deposit record(s).`);
    } catch (err) {
      showError(err, 'Delete deposits');
    }
  };

  // --- Withdrawal Actions ---
  const handleMarkWithdrawPaid = async (wd: WithdrawalOrder) => {
    try {
      await runTransaction(db, async (tx) => {
        const wdRef = doc(db, 'withdrawals', wd.id);
        const wRef = doc(db, 'wallets', wd.userId);
        const [wSnap, walSnap] = await Promise.all([tx.get(wdRef), tx.get(wRef)]);
        if (!wSnap.exists()) throw new Error('Withdrawal document not found.');
        const wData = wSnap.data() as Record<string, unknown>;
        if (String(wData.status || '').toUpperCase() !== 'PENDING') {
          throw new Error('Withdrawal is no longer PENDING.');
        }

        const wdAmt = round2(Number(wData.amount ?? wd.amount));
        tx.update(wdRef, {
          status: 'PAID',
          adminRemarks: 'Paid by admin',
          processedBy: adminUser.uid,
          updatedAt: serverTimestamp(),
        });

        if (walSnap.exists()) {
          const wal = walSnap.data() as Record<string, unknown>;
          const avail = round2(Number(wal.availableBalance ?? 0));
          const lockedBefore = round2(Number(wal.lockedBalance ?? 0));
          const vault = round2(Number(wal.vaultBalance ?? 0));
          const lockedAfter = Math.max(0, round2(lockedBefore - wdAmt));
          const totalAfter = round2(avail + lockedAfter + vault);
          tx.update(wRef, {
            lockedBalance: lockedAfter,
            totalBalance: totalAfter,
            totalWithdrawal: round2(Number(wal.totalWithdrawal ?? 0) + wdAmt),
            updatedAt: serverTimestamp(),
          });
        }

        tx.set(doc(collection(db, 'notifications')), {
          userId: wd.userId,
          title: 'Withdrawal Paid',
          message: `Your withdrawal ${wd.orderNo} of ${formatCurrency(wdAmt, wd.country)} has been paid.`,
          type: 'WITHDRAWAL',
          read: false,
          createdAt: serverTimestamp(),
        });

        tx.set(doc(collection(db, 'adminLogs')), {
          adminUid: adminUser.uid,
          adminEmail: adminUser.email,
          action: 'APPROVE_WITHDRAWAL',
          targetType: 'withdrawal',
          targetId: wd.id,
          details: `${wd.orderNo} marked PAID (${wdAmt})`,
          createdAt: serverTimestamp(),
        });
      });
      showSuccess(`Marked withdrawal ${wd.orderNo} as PAID.`);
    } catch (err) {
      showError(err, `Mark withdrawal paid ${wd.orderNo}`);
    }
  };

  const handleRejectWithdrawal = async (wd: WithdrawalOrder) => {
    try {
      await runTransaction(db, async (tx) => {
        const wdRef = doc(db, 'withdrawals', wd.id);
        const wRef = doc(db, 'wallets', wd.userId);
        const [wSnap, walSnap] = await Promise.all([tx.get(wdRef), tx.get(wRef)]);
        if (!wSnap.exists()) throw new Error('Withdrawal document not found.');
        const wData = wSnap.data() as Record<string, unknown>;
        if (String(wData.status || '').toUpperCase() !== 'PENDING') {
          throw new Error('Withdrawal is no longer PENDING.');
        }

        const refundAmt = round2(Number(wData.amount ?? wd.amount));
        const wal = walSnap.exists() ? (walSnap.data() as Record<string, unknown>) : {};
        const availBefore = round2(Number(wal.availableBalance ?? 0));
        const lockedBefore = round2(Number(wal.lockedBalance ?? 0));
        const vaultBalance = round2(Number(wal.vaultBalance ?? 0));
        const totalBefore = round2(
          wal.totalBalance !== undefined
            ? Number(wal.totalBalance)
            : availBefore + lockedBefore + vaultBalance
        );
        const availAfter = round2(availBefore + refundAmt);
        const lockedAfter = Math.max(0, round2(lockedBefore - refundAmt));
        const totalAfter = round2(availAfter + lockedAfter + vaultBalance);

        tx.update(wdRef, {
          status: 'REJECTED',
          adminRemarks: 'Rejected & refunded',
          processedBy: adminUser.uid,
          updatedAt: serverTimestamp(),
        });

        if (walSnap.exists()) {
          tx.update(wRef, {
            availableBalance: availAfter,
            lockedBalance: lockedAfter,
            totalBalance: totalAfter,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(wRef, {
            userId: wd.userId,
            availableBalance: availAfter,
            lockedBalance: 0,
            vaultBalance: 0,
            totalBalance: totalAfter,
            totalDeposit: 0,
            totalWithdrawal: 0,
            totalProfit: 0,
            totalLoss: 0,
            totalBetVolume: 0,
            withdrawTurnoverRequired: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        tx.set(doc(collection(db, 'transactions')), {
          userId: wd.userId,
          type: 'WITHDRAWAL_REFUND',
          direction: 'CREDIT',
          amount: refundAmt,
          balanceBefore: totalBefore,
          balanceAfter: totalAfter,
          referenceId: wd.id,
          note: `Withdrawal Refund ${wd.orderNo}`,
          createdAt: serverTimestamp(),
        });

        tx.set(doc(collection(db, 'notifications')), {
          userId: wd.userId,
          title: 'Withdrawal Rejected',
          message: `Your withdrawal ${wd.orderNo} was rejected and ${formatCurrency(refundAmt, wd.country)} was refunded to your wallet.`,
          type: 'WITHDRAWAL',
          read: false,
          createdAt: serverTimestamp(),
        });

        tx.set(doc(collection(db, 'adminLogs')), {
          adminUid: adminUser.uid,
          adminEmail: adminUser.email,
          action: 'REJECT_WITHDRAWAL',
          targetType: 'withdrawal',
          targetId: wd.id,
          details: `${wd.orderNo} rejected & refunded ${refundAmt}`,
          createdAt: serverTimestamp(),
        });
      });
      showSuccess(`Rejected withdrawal ${wd.orderNo} and refunded ${formatCurrency(wd.amount, wd.country)}.`);
    } catch (err) {
      showError(err, `Reject withdrawal ${wd.orderNo}`);
    }
  };

  const handleDeleteWithdrawals = async (ids: string[]) => {
    if (ids.length === 0) return;
    try {
      const batch = writeBatch(db);
      ids.forEach((id) => batch.delete(doc(db, 'withdrawals', id)));
      batch.set(doc(collection(db, 'adminLogs')), {
        adminUid: adminUser.uid,
        adminEmail: adminUser.email,
        action: 'DELETE_WITHDRAWALS',
        targetType: 'withdrawal',
        targetId: ids.join(','),
        details: `Deleted ${ids.length} withdrawal record(s)`,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setSelectedWdIds((prev) => prev.filter((id) => !ids.includes(id)));
      showSuccess(`Deleted ${ids.length} withdrawal record(s).`);
    } catch (err) {
      showError(err, 'Delete withdrawals');
    }
  };

  // --- Requirement 1: Save Deposit Channels (`paymentMethods/{docId}`) ---
  const visibleChannelDrafts = useMemo(
    () =>
      channelDrafts.filter(
        (ch) => ch.country === channelCountryFilter || ch.country === 'ALL'
      ),
    [channelCountryFilter, channelDrafts]
  );

  const handleSaveDepositChannels = async () => {
    if (visibleChannelDrafts.length === 0) return;
    setChannelsSaving(true);
    try {
      const batch = writeBatch(db);
      const savedNames: string[] = [];

      for (const ch of visibleChannelDrafts) {
        const isCreate = !ch.isExisting;
        const payload = buildPaymentMethodPayload(
          {
            method: ch.method,
            country: ch.country,
            channel: ch.channel,
            accountNumber: ch.accountNumber,
            instructions: ch.instructions ?? '',
            minDeposit: Number(ch.minDeposit),
            maxDeposit: Number(ch.maxDeposit),
            enabled: ch.enabled,
          },
          isCreate
        );

        const pmRef = doc(db, 'paymentMethods', ch.id);
        if (isCreate) {
          batch.set(pmRef, payload);
        } else {
          batch.update(pmRef, payload);
        }
        savedNames.push(`${ch.method}(${ch.country})`);
      }

      batch.set(doc(collection(db, 'adminLogs')), {
        adminUid: adminUser.uid,
        adminEmail: adminUser.email,
        action: 'UPDATE_PAYMENT_METHODS',
        targetType: 'paymentMethods',
        targetId: channelCountryFilter,
        details: `Updated deposit channels for ${channelCountryFilter}: ${savedNames.join(', ')}`,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      showSuccess(`Saved ${visibleChannelDrafts.length} ${channelCountryFilter} deposit channel(s) to paymentMethods.`);
    } catch (err) {
      showError(err, `Save deposit channels (${channelCountryFilter})`);
    } finally {
      setChannelsSaving(false);
    }
  };

  const handleCreatePaymentMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    setChannelsSaving(true);
    try {
      const payload = buildPaymentMethodPayload(
        {
          method: newChannelForm.method,
          country: newChannelForm.country,
          channel: newChannelForm.channel,
          accountNumber: newChannelForm.accountNumber,
          instructions: newChannelForm.instructions ?? '',
          minDeposit: Number(newChannelForm.minDeposit),
          maxDeposit: Number(newChannelForm.maxDeposit),
          enabled: newChannelForm.enabled,
        },
        true
      );
      const pmRef = doc(collection(db, 'paymentMethods'));
      const batch = writeBatch(db);
      batch.set(pmRef, payload);
      batch.set(doc(collection(db, 'adminLogs')), {
        adminUid: adminUser.uid,
        adminEmail: adminUser.email,
        action: 'CREATE_PAYMENT_METHOD',
        targetType: 'paymentMethods',
        targetId: pmRef.id,
        details: `Created ${newChannelForm.method} (${newChannelForm.country}) ${newChannelForm.accountNumber}`,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setNewChannelOpen(false);
      setNewChannelForm((prev) => ({ ...prev, accountNumber: '', instructions: '' }));
      showSuccess(`Created new ${newChannelForm.method} deposit channel.`);
    } catch (err) {
      showError(err, 'Create payment method');
    } finally {
      setChannelsSaving(false);
    }
  };

  // --- Requirement 2: Save Withdraw Limits & Rules (`settings/app_config`) ---
  const handleSaveWithdrawRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setRulesSaving(true);
    try {
      const parseStrictInt = (v: string, min: number, max: number, label: string): number => {
        const parsed = parseInt(String(v), 10);
        if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
          throw new Error(`${label} must be an integer between ${min} and ${max}.`);
        }
        return Math.trunc(parsed);
      };

      const parsePos = (v: string, label: string): number => {
        const num = round2(Number(v));
        if (!Number.isFinite(num) || num <= 0) {
          throw new Error(`${label} must be greater than 0.`);
        }
        return num;
      };

      const bkashMin = parsePos(rulesForm.bkashMinWithdraw, 'bKash Min Withdraw');
      const bkashMax = parsePos(rulesForm.bkashMaxWithdraw, 'bKash Max Withdraw');
      const nagadMin = parsePos(rulesForm.nagadMinWithdraw, 'Nagad Min Withdraw');
      const nagadMax = parsePos(rulesForm.nagadMaxWithdraw, 'Nagad Max Withdraw');
      const usdtMin = parsePos(rulesForm.usdtMinWithdraw, 'BD USDT Min Withdraw ($)');
      const usdtMax = parsePos(rulesForm.usdtMaxWithdraw, 'BD USDT Max Withdraw ($)');
      const upiMin = parsePos(rulesForm.upiMinWithdraw, 'UPI Min Withdraw');
      const upiMax = parsePos(rulesForm.upiMaxWithdraw, 'UPI Max Withdraw');
      const bankMin = parsePos(rulesForm.bankMinWithdraw, 'Bank Min Withdraw');
      const bankMax = parsePos(rulesForm.bankMaxWithdraw, 'Bank Max Withdraw');
      const usdtInrMin = parsePos(rulesForm.usdtInrMinWithdraw, 'IN USDT Min Withdraw ($)');
      const usdtInrMax = parsePos(rulesForm.usdtInrMaxWithdraw, 'IN USDT Max Withdraw ($)');

      if (bkashMax < bkashMin || nagadMax < nagadMin || usdtMax < usdtMin || upiMax < upiMin || bankMax < bankMin || usdtInrMax < usdtInrMin) {
        throw new Error('Max withdraw limit must be >= Min withdraw limit for every method.');
      }

      const payload = buildSafeAppConfigPayload(appConfig, {
        walletAllowBkash: rulesForm.walletAllowBkash,
        walletAllowNagad: rulesForm.walletAllowNagad,
        walletAllowUsdt: rulesForm.walletAllowUsdt,
        walletAllowUpi: rulesForm.walletAllowUpi,
        walletAllowBank: rulesForm.walletAllowBank,
        bkashMinWithdraw: bkashMin,
        bkashMaxWithdraw: bkashMax,
        nagadMinWithdraw: nagadMin,
        nagadMaxWithdraw: nagadMax,
        usdtMinWithdraw: usdtMin,
        usdtMaxWithdraw: usdtMax,
        upiMinWithdraw: upiMin,
        upiMaxWithdraw: upiMax,
        bankMinWithdraw: bankMin,
        bankMaxWithdraw: bankMax,
        usdtInrMinWithdraw: usdtInrMin,
        usdtInrMaxWithdraw: usdtInrMax,
        maxMobileWalletsPerUser: parseStrictInt(rulesForm.maxMobileWalletsPerUser, 0, 10, 'Max Mobile Wallets'),
        maxUsdtWalletsPerUser: parseStrictInt(rulesForm.maxUsdtWalletsPerUser, 0, 10, 'Max USDT Wallets'),
        maxIndiaWalletsPerUser: parseStrictInt(rulesForm.maxIndiaWalletsPerUser, 0, 10, 'Max India Wallets'),
        dailyWithdrawLimitBd: parseStrictInt(rulesForm.dailyWithdrawLimitBd, 0, 100, 'BD Daily Withdraw Limit'),
        dailyWithdrawLimitIn: parseStrictInt(rulesForm.dailyWithdrawLimitIn, 0, 100, 'IN Daily Withdraw Limit'),
      });

      const batch = writeBatch(db);
      batch.set(doc(db, 'settings', 'app_config'), payload);
      batch.set(doc(collection(db, 'adminLogs')), {
        adminUid: adminUser.uid,
        adminEmail: adminUser.email,
        action: 'UPDATE_WITHDRAW_RULES',
        targetType: 'settings',
        targetId: 'app_config',
        details: `Updated withdraw limits & rules (BD limit ${payload.dailyWithdrawLimitBd}/day, IN limit ${payload.dailyWithdrawLimitIn}/day, USDT BD $${usdtMin}-$${usdtMax}, IN $${usdtInrMin}-$${usdtInrMax})`,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      showSuccess('Saved Withdraw Limits & Rules to settings/app_config.');
    } catch (err) {
      showError(err, 'Save Withdraw Limits & Rules');
    } finally {
      setRulesSaving(false);
    }
  };

  const tabs: { id: OwnerTab; label: string }[] = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'users', label: 'Users' },
    { id: 'deposits', label: `Deposits (${pendingDepCount})` },
    { id: 'withdrawals', label: `Withdrawals (${pendingWdCount})` },
    { id: 'trades', label: 'Live Trades' },
    { id: 'games', label: 'Round Control' },
    { id: 'winning', label: 'Winning & Rank' },
    { id: 'promos', label: 'Promos & Gifts' },
    { id: 'support', label: `Support (${pendingSupCount})` },
    { id: 'settings', label: 'Settings & Logs' },
  ];

  const kpiDepositTotal = filteredDeposits
    .filter((d) => d.status === 'APPROVED')
    .reduce((s, d) => s + (d.creditedAmount ?? d.amount), 0);
  const kpiWithdrawTotal = filteredWithdrawals
    .filter((w) => w.status === 'PAID')
    .reduce((s, w) => s + w.amount, 0);
  const kpiTradeTotal = bets
    .filter((b) => countryFilter === 'ALL' || b.country === countryFilter)
    .reduce((s, b) => s + (b.stakeAmount || b.amount || 0), 0);

  return (
    <div className="min-h-screen bg-[#F6F7FB] pb-16">
      {/* Owner Console Top Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onExit}
              className="h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-800 flex items-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>App</span>
            </button>
            <div>
              <h1 className="text-base font-extrabold text-slate-900">RWIN Owner Console</h1>
              <div className="flex items-center gap-3 text-[11px] font-mono text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" /> BDT {bdtClock}
                </span>
                <span>·</span>
                <span>IST {istClock}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex bg-slate-100 p-1 rounded-xl text-xs font-bold">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'BD', label: 'Bangladesh (৳)' },
                  { id: 'IN', label: 'India (₹)' },
                ] as const
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCountryFilter(c.id)}
                  className={`px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap ${
                    countryFilter === c.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                if (pendingDepCount > 0) setActiveTab('deposits');
                else if (pendingWdCount > 0) setActiveTab('withdrawals');
                else if (pendingSupCount > 0) setActiveTab('support');
              }}
              className="relative h-9 px-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-center gap-1.5 text-xs font-bold"
            >
              <Bell className="w-4 h-4 text-[#CA8A04]" />
              <span className="font-mono">{totalPendingAlerts}</span>
            </button>
          </div>
        </div>

        <div className="max-w-7xl mx-auto mt-3 flex gap-1.5 overflow-x-auto pb-1">
          {tabs.map((tb) => (
            <button
              key={tb.id}
              type="button"
              onClick={() => setActiveTab(tb.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
                activeTab === tb.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100/80 text-slate-600 hover:text-slate-900'
              }`}
            >
              {tb.label}
            </button>
          ))}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-5">
        {/* Global Owner Feedback Banners */}
        {bannerError && (
          <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 flex items-start justify-between gap-3 text-xs text-red-800">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span className="font-semibold break-all">{bannerError}</span>
            </div>
            <button type="button" onClick={() => setBannerError(null)} className="text-red-500 hover:text-red-800">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {bannerSuccess && (
          <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 flex items-center justify-between gap-3 text-xs text-emerald-800">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#16A34A]" />
              <span className="font-semibold">{bannerSuccess}</span>
            </div>
            <button type="button" onClick={() => setBannerSuccess(null)} className="text-emerald-600 hover:text-emerald-900">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* 1. Dashboard */}
        {activeTab === 'dashboard' && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200/80 p-5">
                <div className="text-xs font-semibold text-slate-500">Registered Users</div>
                <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1">
                  {filteredUsers.length}
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200/80 p-5">
                <div className="text-xs font-semibold text-slate-500">Approved Deposits</div>
                <div className="text-2xl font-extrabold font-mono text-[#16A34A] mt-1">
                  {countryFilter === 'ALL'
                    ? kpiDepositTotal.toLocaleString('en-US')
                    : formatCurrency(kpiDepositTotal, countryFilter)}
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200/80 p-5">
                <div className="text-xs font-semibold text-slate-500">Paid Withdrawals</div>
                <div className="text-2xl font-extrabold font-mono text-[#DC2626] mt-1">
                  {countryFilter === 'ALL'
                    ? kpiWithdrawTotal.toLocaleString('en-US')
                    : formatCurrency(kpiWithdrawTotal, countryFilter)}
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200/80 p-5">
                <div className="text-xs font-semibold text-slate-500">Trading Volume</div>
                <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1">
                  {countryFilter === 'ALL'
                    ? kpiTradeTotal.toLocaleString('en-US')
                    : formatCurrency(kpiTradeTotal, countryFilter)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <button
                type="button"
                onClick={() => setActiveTab('deposits')}
                className="bg-white rounded-2xl border border-slate-200/80 p-5 text-left hover:border-[#EAB308]"
              >
                <div className="text-xs text-slate-500">Pending Deposits</div>
                <div className="text-xl font-extrabold font-mono text-amber-600 mt-1">{pendingDepCount}</div>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('withdrawals')}
                className="bg-white rounded-2xl border border-slate-200/80 p-5 text-left hover:border-[#EAB308]"
              >
                <div className="text-xs text-slate-500">Pending Withdrawals</div>
                <div className="text-xl font-extrabold font-mono text-amber-600 mt-1">{pendingWdCount}</div>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('support')}
                className="bg-white rounded-2xl border border-slate-200/80 p-5 text-left hover:border-[#EAB308]"
              >
                <div className="text-xs text-slate-500">Pending Support Tickets</div>
                <div className="text-xl font-extrabold font-mono text-amber-600 mt-1">{pendingSupCount}</div>
              </button>
            </div>
          </div>
        )}

        {/* 2. Users */}
        {activeTab === 'users' && (
          <div className="bg-white rounded-3xl border border-slate-200/80 p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-2">
                  <Users className="w-5 h-5 text-slate-700" />
                  <h3 className="text-base font-extrabold text-slate-900">
                    Registered Users ({filteredUsers.length})
                  </h3>
                </div>
                <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setShowDuplicatesOnly(false)}
                    className={`px-3 h-7 rounded-lg text-[11px] font-bold transition-colors ${
                      !showDuplicatesOnly
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    All Users ({users.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDuplicatesOnly(true)}
                    className={`px-3 h-7 rounded-lg text-[11px] font-bold transition-colors flex items-center gap-1 ${
                      showDuplicatesOnly
                        ? 'bg-amber-600 text-white'
                        : duplicateEmailSet.size > 0
                          ? 'bg-amber-100 text-amber-900 hover:bg-amber-200'
                          : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>Duplicate Gmails ({duplicateEmailSet.size})</span>
                  </button>
                </div>
              </div>
              <div className="relative w-full lg:w-80">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search UID, Auth UID, name, email, or invite..."
                  className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 text-xs"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-slate-500 font-semibold">
                    <th className="py-2.5 pr-3">User / UID</th>
                    <th className="py-2.5 px-3">Country</th>
                    <th className="py-2.5 px-3">Invite Code</th>
                    <th className="py-2.5 px-3">Wallet / Turnover</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 pl-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredUsers.map((u) => {
                    const emailKey = normalizeEmail(u.email);
                    const duplicateGroup = emailKey ? usersByNormalizedEmail[emailKey] || [] : [];
                    const isDuplicateEmail = duplicateGroup.length >= 2;
                    return (
                      <tr key={u.uid} className="hover:bg-slate-50/70">
                        <td className="py-3 pr-3">
                          <div className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                            <span>{u.nickname}</span>
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-mono font-bold">
                              VIP {u.vipLevel}
                            </span>
                            {isDuplicateEmail && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-bold">
                                Duplicate Gmail ({duplicateGroup.length} UIDs)
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-slate-500">UID {u.numericUid} · {u.email}</div>
                          <div className="font-mono text-[10px] text-slate-400">
                            Auth UID: {u.uid}
                          </div>
                          {u.lockedWalletFullName && (
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              Wallet Holder: <span className="font-semibold text-slate-700">{u.lockedWalletFullName}</span>{' '}
                              {u.walletNameChangeAllowed ? '(Unlocked)' : '(Locked)'}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 font-bold">{u.country} ({u.currency})</td>
                        <td className="py-3 px-3">
                          <div className="inline-flex items-center gap-1.5">
                            <span className="font-mono font-bold text-slate-900">{u.inviteCode}</span>
                            <button
                              type="button"
                              onClick={() => copyText(u.inviteCode, `inv_${u.uid}`)}
                              className="p-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
                              title="Copy Invite Code"
                            >
                              {copiedKey === `inv_${u.uid}` ? (
                                <Check className="w-3 h-3 text-[#16A34A]" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono">
                          <div className="font-bold text-slate-900">
                            Avail: {formatCurrency(u.balance, u.country)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Vault: {formatCurrency(u.vaultBalance || 0, u.country)} · Turn: {formatCurrency(u.turnoverRequired || 0, u.country)}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`font-bold ${
                              u.status === 'active' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                            }`}
                          >
                            {u.status === 'active' ? 'ACTIVE' : 'SUSPENDED'}
                          </span>
                        </td>
                        <td className="py-3 pl-3 text-right space-x-1.5 whitespace-nowrap">
                          {isDuplicateEmail && (
                            <button
                              type="button"
                              onClick={() => openMergeDuplicateModal(u)}
                              className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold"
                            >
                              Merge Duplicate
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setAdjustUser(u);
                              setAdjustMode('add');
                              setAdjustAmount('0');
                              setAdjustTurnover(String(u.turnoverRequired || 0));
                              setAdjustNote('');
                              setAdjustModalError(null);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white font-bold"
                          >
                            Adjust
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setManageUser(u);
                              setManageVipLevel(String(u.vipLevel || 0));
                              setManageCountry(u.country);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold"
                          >
                            Manage
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleSuspend(u)}
                            className={`px-2.5 py-1.5 rounded-lg font-bold ${
                              u.status === 'active'
                                ? 'bg-red-50 text-red-700'
                                : 'bg-emerald-50 text-[#16A34A]'
                            }`}
                          >
                            {u.status === 'active' ? 'Suspend' : 'Activate'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {adjustUser && (
              <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
                <form
                  onSubmit={handleSaveUserAdjustment}
                  className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-6 space-y-4 shadow-xl"
                >
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      Adjust Wallet · {adjustUser.nickname}
                    </h3>
                    <p className="text-xs font-mono text-slate-500 mt-0.5">
                      UID {adjustUser.numericUid} · Current Avail: {formatCurrency(adjustUser.balance, adjustUser.country)}
                    </p>
                  </div>

                  {adjustModalError && (
                    <div className="rounded-xl bg-red-50 border border-red-200 p-2.5 text-xs text-red-700 font-semibold break-all">
                      {adjustModalError}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setAdjustMode('add')}
                      className={`h-9 rounded-lg text-xs font-bold ${
                        adjustMode === 'add' ? 'bg-[#16A34A] text-white' : 'text-slate-600'
                      }`}
                    >
                      + Add Balance
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdjustMode('deduct')}
                      className={`h-9 rounded-lg text-xs font-bold ${
                        adjustMode === 'deduct' ? 'bg-[#DC2626] text-white' : 'text-slate-600'
                      }`}
                    >
                      - Deduct Balance
                    </button>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Amount ({adjustUser.currency})
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={adjustAmount}
                      onChange={(e) => setAdjustAmount(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm font-mono font-bold"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Set Withdraw Turnover Required ({adjustUser.currency})
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={adjustTurnover}
                      onChange={(e) => setAdjustTurnover(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm font-mono font-bold"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Admin Note (optional)
                    </label>
                    <input
                      type="text"
                      value={adjustNote}
                      onChange={(e) => setAdjustNote(e.target.value)}
                      placeholder="Bonus, correction, manual settlement..."
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                    />
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setAdjustUser(null)}
                      className="flex-1 h-10 rounded-xl bg-slate-100 text-xs font-bold"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={adjustSaving}
                      className="flex-1 h-10 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-60"
                    >
                      {adjustSaving ? 'Applying...' : 'Apply'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {manageUser && (
              <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
                <form
                  onSubmit={handleSaveUserManage}
                  className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-6 space-y-4 shadow-xl"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900">
                        Manage User · {manageUser.nickname}
                      </h3>
                      <p className="text-xs font-mono text-slate-500 mt-0.5">
                        UID {manageUser.numericUid} · {manageUser.email}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setManageUser(null)}
                      className="text-xs font-bold text-slate-500"
                    >
                      Close
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        VIP Level (0–10)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={10}
                        step={1}
                        value={manageVipLevel}
                        onChange={(e) => setManageVipLevel(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Region / Country
                      </label>
                      <select
                        value={manageCountry}
                        onChange={(e) => setManageCountry(e.target.value as CountryCode)}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold"
                      >
                        <option value="BD">Bangladesh (BD / ৳)</option>
                        <option value="IN">India (IN / ₹)</option>
                      </select>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-600">Locked Wallet Holder Name</span>
                      <span className="font-bold text-slate-900">
                        {manageUser.lockedWalletFullName || 'Not set'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">
                        {manageUser.walletNameChangeAllowed
                          ? 'Unlocked for next wallet save'
                          : 'Locked to holder name'}
                      </span>
                      <button
                        type="button"
                        disabled={manageSaving || manageUser.walletNameChangeAllowed}
                        onClick={() => handleUnlockWalletName(manageUser)}
                        className="px-3 h-8 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 text-xs font-bold flex items-center gap-1 disabled:opacity-50"
                      >
                        <Unlock className="w-3.5 h-3.5" />
                        <span>{manageUser.walletNameChangeAllowed ? 'Unlocked' : 'Unlock Name'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setManageUser(null)}
                      className="flex-1 h-10 rounded-xl bg-slate-100 text-xs font-bold"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={manageSaving}
                      className="flex-1 h-10 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-60"
                    >
                      {manageSaving ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {mergeModal && (() => {
              const sourceAcc =
                mergeModal.group.find((p) => p.uid === mergeModal.sourceUid) || mergeModal.group[0];
              const targetAcc =
                mergeModal.group.find((p) => p.uid === mergeModal.targetUid) || mergeModal.group[1];
              const srcTotalBal = sourceAcc
                ? round2((sourceAcc.balance || 0) + (sourceAcc.vaultBalance || 0) + (sourceAcc.lockedBalance || 0))
                : 0;
              const tgtTotalBal = targetAcc
                ? round2((targetAcc.balance || 0) + (targetAcc.vaultBalance || 0) + (targetAcc.lockedBalance || 0))
                : 0;
              return (
                <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
                  <div className="max-w-xl w-full bg-white rounded-3xl border border-slate-200 p-6 space-y-4 shadow-xl">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-base font-extrabold text-slate-900">
                          Merge Duplicate Gmail Accounts
                        </h3>
                        <p className="text-xs font-mono text-slate-500 mt-0.5 break-all">
                          {mergeModal.email} · {mergeModal.group.length} linked UIDs found
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => !mergeSaving && setMergeModal(null)}
                        className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:text-slate-900"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {mergeError && (
                      <div className="rounded-xl bg-red-50 border border-red-200 p-2.5 text-xs text-red-700 font-semibold break-all">
                        {mergeError}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-2xl bg-red-50/60 border border-red-200 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-extrabold uppercase tracking-wider text-red-700">
                            Source Account (Will Zero)
                          </span>
                        </div>
                        {mergeModal.group.length > 2 && (
                          <select
                            value={mergeModal.sourceUid}
                            onChange={(e) => {
                              const nextSrc = e.target.value;
                              setMergeModal((prev) => {
                                if (!prev) return prev;
                                const nextTgt =
                                  prev.targetUid === nextSrc
                                    ? prev.group.find((p) => p.uid !== nextSrc)?.uid || prev.targetUid
                                    : prev.targetUid;
                                return { ...prev, sourceUid: nextSrc, targetUid: nextTgt };
                              });
                            }}
                            className="w-full h-8 px-2 rounded-lg border border-red-200 bg-white text-[11px] font-mono font-bold"
                          >
                            {mergeModal.group.map((p) => (
                              <option key={p.uid} value={p.uid}>
                                UID {p.numericUid} ({p.uid.slice(0, 8)}...)
                              </option>
                            ))}
                          </select>
                        )}
                        {sourceAcc && (
                          <div className="space-y-1 text-xs">
                            <div className="font-bold text-slate-900">
                              {sourceAcc.nickname} · VIP {sourceAcc.vipLevel}
                            </div>
                            <div className="font-mono text-[11px] text-slate-600">
                              UID {sourceAcc.numericUid} ({sourceAcc.status.toUpperCase()})
                            </div>
                            <div className="font-mono text-[10px] text-slate-500 break-all">
                              Auth UID: {sourceAcc.uid}
                            </div>
                            <div className="pt-1 border-t border-red-200/70 font-mono font-bold text-slate-900">
                              Avail: {formatCurrency(sourceAcc.balance, sourceAcc.country)}
                            </div>
                            <div className="font-mono text-[11px] text-slate-600">
                              Vault: {formatCurrency(sourceAcc.vaultBalance || 0, sourceAcc.country)} · Total: {formatCurrency(srcTotalBal, sourceAcc.country)}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#16A34A]">
                            Target Account (Will Keep)
                          </span>
                        </div>
                        {mergeModal.group.length > 2 && (
                          <select
                            value={mergeModal.targetUid}
                            onChange={(e) => {
                              const nextTgt = e.target.value;
                              setMergeModal((prev) => {
                                if (!prev) return prev;
                                const nextSrc =
                                  prev.sourceUid === nextTgt
                                    ? prev.group.find((p) => p.uid !== nextTgt)?.uid || prev.sourceUid
                                    : prev.sourceUid;
                                return { ...prev, sourceUid: nextSrc, targetUid: nextTgt };
                              });
                            }}
                            className="w-full h-8 px-2 rounded-lg border border-emerald-200 bg-white text-[11px] font-mono font-bold"
                          >
                            {mergeModal.group.map((p) => (
                              <option key={p.uid} value={p.uid}>
                                UID {p.numericUid} ({p.uid.slice(0, 8)}...)
                              </option>
                            ))}
                          </select>
                        )}
                        {targetAcc && (
                          <div className="space-y-1 text-xs">
                            <div className="font-bold text-slate-900">
                              {targetAcc.nickname} · VIP {targetAcc.vipLevel}
                            </div>
                            <div className="font-mono text-[11px] text-slate-600">
                              UID {targetAcc.numericUid} ({targetAcc.status.toUpperCase()})
                            </div>
                            <div className="font-mono text-[10px] text-slate-500 break-all">
                              Auth UID: {targetAcc.uid}
                            </div>
                            <div className="pt-1 border-t border-emerald-200/70 font-mono font-bold text-slate-900">
                              Avail: {formatCurrency(targetAcc.balance, targetAcc.country)}
                            </div>
                            <div className="font-mono text-[11px] text-slate-600">
                              Vault: {formatCurrency(targetAcc.vaultBalance || 0, targetAcc.country)} · Total: {formatCurrency(tgtTotalBal, targetAcc.country)}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex justify-center">
                      <button
                        type="button"
                        disabled={mergeSaving}
                        onClick={() =>
                          setMergeModal((prev) =>
                            prev
                              ? { ...prev, sourceUid: prev.targetUid, targetUid: prev.sourceUid }
                              : prev
                          )
                        }
                        className="px-3.5 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        <span>Swap Source &lt;-&gt; Target</span>
                      </button>
                    </div>

                    <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-950 space-y-1">
                      <p className="font-bold">Atomic Merge Summary:</p>
                      <p>
                        Transfers all available, locked, and vault balances plus deposit/withdraw/bet stats from Source UID{' '}
                        <span className="font-mono font-bold">{sourceAcc?.numericUid}</span> into Target UID{' '}
                        <span className="font-mono font-bold">{targetAcc?.numericUid}</span>.
                      </p>
                      <p className="text-[11px] text-amber-800">
                        Resulting Target total balance:{' '}
                        <span className="font-mono font-bold">
                          {formatCurrency(round2(srcTotalBal + tgtTotalBal), targetAcc?.country || 'BD')}
                        </span>
                        . Source wallet will be zeroed and suspended (audit logs & transactions recorded).
                      </p>
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={mergeSaving}
                        onClick={() => setMergeModal(null)}
                        className="flex-1 h-10 rounded-xl bg-slate-100 text-xs font-bold"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={mergeSaving || !sourceAcc || !targetAcc || sourceAcc.uid === targetAcc.uid}
                        onClick={handleConfirmMergeDuplicate}
                        className="flex-1 h-10 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold disabled:opacity-60"
                      >
                        {mergeSaving ? 'Merging...' : 'Confirm Merge Accounts'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* 3. Deposits + Deposit Channels Editor */}
        {activeTab === 'deposits' && (
          <div className="space-y-5">
            <div className="bg-white rounded-3xl border border-slate-200/80 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-extrabold text-slate-900">Deposit Orders</h3>
                {selectedDepIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleDeleteDeposits(selectedDepIds)}
                    className="px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-bold flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Selected ({selectedDepIds.length})</span>
                  </button>
                )}
              </div>

              <div className="divide-y divide-slate-100">
                {filteredDeposits.length === 0 ? (
                  <p className="text-xs text-slate-400 py-8 text-center">No deposits found.</p>
                ) : (
                  filteredDeposits.map((dep) => {
                    const isFinished = dep.status !== 'PENDING';
                    return (
                      <div key={dep.id} className="py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="flex items-start gap-3">
                          {isFinished && (
                            <input
                              type="checkbox"
                              checked={selectedDepIds.includes(dep.id)}
                              onChange={(e) => {
                                if (e.target.checked) setSelectedDepIds([...selectedDepIds, dep.id]);
                                else setSelectedDepIds(selectedDepIds.filter((id) => id !== dep.id));
                              }}
                              className="mt-1 w-4 h-4 accent-slate-900"
                            />
                          )}
                          <div>
                            <div className="text-xs font-mono font-bold text-slate-900">
                              {dep.orderNo} · {dep.method.toUpperCase()} · {dep.country}
                              {dep.usdAmount ? ` · ${formatUsd(dep.usdAmount)}` : ''}
                            </div>
                            <div className="text-xs text-slate-600 mt-0.5">
                              UID {dep.numericUid} ({dep.nickname}) · TxID: <span className="font-mono">{dep.txId}</span>
                            </div>
                            <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                              {formatLocalTime(dep.createdAt, dep.country)}
                            </div>
                            {dep.receiptDataUrl && (
                              <img
                                src={dep.receiptDataUrl}
                                alt="Receipt"
                                className="mt-2 max-h-28 rounded-xl border border-slate-200"
                              />
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {dep.status === 'PENDING' ? (
                            <>
                              <input
                                type="number"
                                step="any"
                                value={creditInputMap[dep.id] ?? String(dep.amount)}
                                onChange={(e) =>
                                  setCreditInputMap({ ...creditInputMap, [dep.id]: e.target.value })
                                }
                                className="w-28 h-9 px-2.5 rounded-xl border border-slate-200 text-xs font-mono font-bold"
                              />
                              <button
                                type="button"
                                onClick={() => handleApproveDeposit(dep)}
                                className="px-3.5 h-9 rounded-xl bg-[#16A34A] text-white text-xs font-bold"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRejectDeposit(dep)}
                                className="px-3.5 h-9 rounded-xl bg-red-600 text-white text-xs font-bold"
                              >
                                Reject
                              </button>
                            </>
                          ) : (
                            <>
                              <span
                                className={`text-xs font-extrabold ${
                                  dep.status === 'APPROVED' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                                }`}
                              >
                                {dep.status} · {formatCurrency(dep.creditedAmount ?? dep.amount, dep.country)}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleDeleteDeposits([dep.id])}
                                className="p-2 rounded-xl bg-red-50 text-red-700 hover:bg-red-100"
                                title="Delete record"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Requirement 1: Deposit Channels Editor (`paymentMethods/{docId}`) with USDT in USD ($) */}
            <div className="bg-white rounded-3xl border border-slate-200/80 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    Deposit Channels (`paymentMethods`)
                  </h3>
                  <p className="text-xs text-slate-500">
                    USDT (TRC-20) Min/Max deposits are configured in USD ($).
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex bg-slate-100 p-1 rounded-xl text-xs font-bold">
                    {(['BD', 'IN'] as const).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setChannelCountryFilter(c)}
                        className={`px-3 py-1 rounded-lg ${
                          channelCountryFilter === c ? 'bg-slate-900 text-white' : 'text-slate-600'
                        }`}
                      >
                        {c === 'BD' ? 'Bangladesh (৳)' : 'India (₹)'}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setNewChannelOpen(true)}
                    className="px-3 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-900 flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Channel</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {visibleChannelDrafts.map((ch) => {
                  const isUsdt = ch.method === 'USDT';
                  const unitLabel = isUsdt ? 'USD ($)' : ch.country === 'IN' ? 'INR (₹)' : 'BDT (৳)';
                  const updateDraft = (patch: Partial<PaymentMethodDraft>) => {
                    setChannelDrafts((prev) =>
                      prev.map((item) => (item.id === ch.id ? { ...item, ...patch } : item))
                    );
                  };

                  return (
                    <div key={ch.id} className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-xs font-extrabold text-slate-900">
                            {isUsdt ? 'USDT (TRC-20)' : ch.method}
                          </span>
                          <span className="ml-1.5 text-[10px] font-mono text-slate-500">
                            {ch.country}
                          </span>
                        </div>
                        <label className="text-[11px] flex items-center gap-1 font-bold">
                          <input
                            type="checkbox"
                            checked={ch.enabled}
                            onChange={(e) => updateDraft({ enabled: e.target.checked })}
                          />
                          Enabled
                        </label>
                      </div>

                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Channel Label</label>
                        <input
                          type="text"
                          value={ch.channel}
                          onChange={(e) => updateDraft({ channel: e.target.value })}
                          className="w-full h-8 px-2.5 rounded-lg border border-slate-200 text-xs bg-white"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Account / Address</label>
                        <input
                          type="text"
                          value={ch.accountNumber}
                          onChange={(e) => updateDraft({ accountNumber: e.target.value })}
                          placeholder="Account / UPI / TRC20 Address"
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Instructions</label>
                        <input
                          type="text"
                          value={ch.instructions}
                          onChange={(e) => updateDraft({ instructions: e.target.value })}
                          placeholder="Instructions shown to user"
                          className="w-full h-8 px-2.5 rounded-lg border border-slate-200 text-xs bg-white"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                            Min Dep ({unitLabel})
                          </label>
                          <input
                            type="number"
                            step="any"
                            value={ch.minDeposit}
                            onChange={(e) => updateDraft({ minDeposit: e.target.value })}
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                            Max Dep ({unitLabel})
                          </label>
                          <input
                            type="number"
                            step="any"
                            value={ch.maxDeposit}
                            onChange={(e) => updateDraft({ maxDeposit: e.target.value })}
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={channelsSaving}
                onClick={handleSaveDepositChannels}
                className="px-5 h-10 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-60"
              >
                {channelsSaving ? 'Saving...' : `Save ${channelCountryFilter} Deposit Channels`}
              </button>
            </div>

            {newChannelOpen && (
              <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
                <form
                  onSubmit={handleCreatePaymentMethod}
                  className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-6 space-y-3.5 shadow-xl"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-extrabold text-slate-900">Add Deposit Channel</h3>
                    <button
                      type="button"
                      onClick={() => setNewChannelOpen(false)}
                      className="text-xs font-bold text-slate-500"
                    >
                      Close
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Method</label>
                      <select
                        value={newChannelForm.method}
                        onChange={(e) => {
                          const m = e.target.value as AndroidPaymentMethod;
                          setNewChannelForm((prev) => ({
                            ...prev,
                            method: m,
                            channel: m === 'USDT' ? 'TRC20' : m,
                            country: m === 'USDT' ? 'ALL' : m === 'UPI' || m === 'BANK' ? 'IN' : 'BD',
                          }));
                        }}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold"
                      >
                        <option value="BKASH">BKASH</option>
                        <option value="NAGAD">NAGAD</option>
                        <option value="USDT">USDT (TRC-20)</option>
                        <option value="UPI">UPI</option>
                        <option value="BANK">BANK</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Country</label>
                      <select
                        value={newChannelForm.country}
                        onChange={(e) => setNewChannelForm((prev) => ({ ...prev, country: e.target.value as 'BD' | 'IN' | 'ALL' }))}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold"
                      >
                        <option value="BD">BD</option>
                        <option value="IN">IN</option>
                        <option value="ALL">ALL</option>
                      </select>
                    </div>
                  </div>
                  <input
                    type="text"
                    required
                    value={newChannelForm.channel}
                    onChange={(e) => setNewChannelForm((prev) => ({ ...prev, channel: e.target.value }))}
                    placeholder="Channel label (e.g. Send Money / TRC20)"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                  />
                  <input
                    type="text"
                    required
                    value={newChannelForm.accountNumber}
                    onChange={(e) => setNewChannelForm((prev) => ({ ...prev, accountNumber: e.target.value }))}
                    placeholder="Account / UPI / Wallet address (min 3 chars)"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                  <input
                    type="text"
                    value={newChannelForm.instructions}
                    onChange={(e) => setNewChannelForm((prev) => ({ ...prev, instructions: e.target.value }))}
                    placeholder="Instructions (optional)"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                  />
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Min Dep ({newChannelForm.method === 'USDT' ? '$' : newChannelForm.country === 'IN' ? '₹' : '৳'})
                      </label>
                      <input
                        type="number"
                        step="any"
                        required
                        value={newChannelForm.minDeposit}
                        onChange={(e) => setNewChannelForm((prev) => ({ ...prev, minDeposit: e.target.value }))}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Max Dep ({newChannelForm.method === 'USDT' ? '$' : newChannelForm.country === 'IN' ? '₹' : '৳'})
                      </label>
                      <input
                        type="number"
                        step="any"
                        required
                        value={newChannelForm.maxDeposit}
                        onChange={(e) => setNewChannelForm((prev) => ({ ...prev, maxDeposit: e.target.value }))}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={channelsSaving}
                    className="w-full h-11 rounded-xl bg-slate-900 text-white text-xs font-bold"
                  >
                    Create Channel
                  </button>
                </form>
              </div>
            )}
          </div>
        )}

        {/* 4. Withdrawals + Limits & Rules Editor (Requirement 2) */}
        {activeTab === 'withdrawals' && (
          <div className="space-y-5">
            <div className="bg-white rounded-3xl border border-slate-200/80 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-extrabold text-slate-900">Withdrawal Queue</h3>
                {selectedWdIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleDeleteWithdrawals(selectedWdIds)}
                    className="px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-bold flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Selected ({selectedWdIds.length})</span>
                  </button>
                )}
              </div>

              <div className="divide-y divide-slate-100">
                {filteredWithdrawals.length === 0 ? (
                  <p className="text-xs text-slate-400 py-8 text-center">No withdrawals found.</p>
                ) : (
                  filteredWithdrawals.map((wd) => {
                    const isFinished = wd.status !== 'PENDING';
                    return (
                      <div key={wd.id} className="py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="flex items-start gap-3">
                          {isFinished && (
                            <input
                              type="checkbox"
                              checked={selectedWdIds.includes(wd.id)}
                              onChange={(e) => {
                                if (e.target.checked) setSelectedWdIds([...selectedWdIds, wd.id]);
                                else setSelectedWdIds(selectedWdIds.filter((id) => id !== wd.id));
                              }}
                              className="mt-1 w-4 h-4 accent-slate-900"
                            />
                          )}
                          <div>
                            <div className="text-xs font-mono font-bold text-slate-900">
                              {wd.orderNo} · {wd.method.toUpperCase()} · {formatCurrency(wd.amount, wd.country)}
                              {wd.usdAmount ? ` (${formatUsd(wd.usdAmount)})` : ''}
                            </div>
                            <div className="text-xs text-slate-600 mt-0.5">
                              UID {wd.numericUid} ({wd.nickname}) · Acc:{' '}
                              <span className="font-mono font-bold">{wd.accountNumber}</span>{' '}
                              {wd.accountMeta ? `(${wd.accountMeta})` : ''}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                              {formatLocalTime(wd.createdAt, wd.country)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {wd.status === 'PENDING' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleMarkWithdrawPaid(wd)}
                                className="px-3.5 h-9 rounded-xl bg-[#16A34A] text-white text-xs font-bold"
                              >
                                Mark Paid
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRejectWithdrawal(wd)}
                                className="px-3.5 h-9 rounded-xl bg-red-600 text-white text-xs font-bold"
                              >
                                Reject & Refund
                              </button>
                            </>
                          ) : (
                            <>
                              <span
                                className={`text-xs font-extrabold ${
                                  wd.status === 'PAID' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                                }`}
                              >
                                {wd.status}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleDeleteWithdrawals([wd.id])}
                                className="p-2 rounded-xl bg-red-50 text-red-700 hover:bg-red-100"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Requirement 2: Withdraw Limits & Rules (`settings/app_config`) */}
            <form
              onSubmit={handleSaveWithdrawRules}
              className="bg-white rounded-3xl border border-slate-200/80 p-5 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    Withdraw Limits & Rules (`settings/app_config`)
                  </h3>
                  <p className="text-xs text-slate-500">
                    USDT (TRC-20) withdraw min/max are configured in USD ($).
                  </p>
                </div>
                <div className="flex bg-slate-100 p-1 rounded-xl text-xs font-bold">
                  {(['BD', 'IN'] as const).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setRulesCountryTab(c)}
                      className={`px-3 py-1 rounded-lg ${
                        rulesCountryTab === c ? 'bg-slate-900 text-white' : 'text-slate-600'
                      }`}
                    >
                      {c === 'BD' ? 'Bangladesh (৳)' : 'India (₹)'}
                    </button>
                  ))}
                </div>
              </div>

              {rulesCountryTab === 'BD' ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-slate-900">bKash (৳ BDT)</span>
                        <label className="text-[11px] flex items-center gap-1 font-bold">
                          <input
                            type="checkbox"
                            checked={rulesForm.walletAllowBkash}
                            onChange={(e) => setRulesForm((p) => ({ ...p, walletAllowBkash: e.target.checked }))}
                          />
                          Allow
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] text-slate-500">Min (৳)</label>
                          <input
                            type="number"
                            step="any"
                            value={rulesForm.bkashMinWithdraw}
                            onChange={(e) => setRulesForm((p) => ({ ...p, bkashMinWithdraw: e.target.value }))}
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500">Max (৳)</label>
                          <input
                            type="number"
                            step="any"
                            value={rulesForm.bkashMaxWithdraw}
                            onChange={(e) => setRulesForm((p) => ({ ...p, bkashMaxWithdraw: e.target.value }))}
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-slate-900">Nagad (৳ BDT)</span>
                        <label className="text-[11px] flex items-center gap-1 font-bold">
                          <input
                            type="checkbox"
                            checked={rulesForm.walletAllowNagad}
                            onChange={(e) => setRulesForm((p) => ({ ...p, walletAllowNagad: e.target.checked }))}
                          />
                          Allow
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] text-slate-500">Min (৳)</label>
                          <input
                            type="number"
                            step="any"
                            value={rulesForm.nagadMinWithdraw}
                            onChange={(e) => setRulesForm((p) => ({ ...p, nagadMinWithdraw: e.target.value }))}
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500">Max (৳)</label>
                          <input
                            type="number"
                            step="any"
                            value={rulesForm.nagadMaxWithdraw}
                            onChange={(e) => setRulesForm((p) => ({ ...p, nagadMaxWithdraw: e.target.value }))}
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-slate-900">USDT (TRC-20) ($)</span>
                        <label className="text-[11px] flex items-center gap-1 font-bold">
                          <input
                            type="checkbox"
                            checked={rulesForm.walletAllowUsdt}
                            onChange={(e) => setRulesForm((p) => ({ ...p, walletAllowUsdt: e.target.checked }))}
                          />
                          Allow
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold text-amber-900">Min Withdraw (USD $)</label>
                          <input
                            type="number"
                            step="any"
                            value={rulesForm.usdtMinWithdraw}
                            onChange={(e) => setRulesForm((p) => ({ ...p, usdtMinWithdraw: e.target.value }))}
                            className="w-full h-9 px-2.5 rounded-lg border border-amber-300 text-xs font-mono bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-amber-900">Max Withdraw (USD $)</label>
                          <input
                            type="number"
                            step="any"
                            value={rulesForm.usdtMaxWithdraw}
                            onChange={(e) => setRulesForm((p) => ({ ...p, usdtMaxWithdraw: e.target.value }))}
                            className="w-full h-9 px-2.5 rounded-lg border border-amber-300 text-xs font-mono bg-white"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-slate-900">UPI (₹ INR)</span>
                        <label className="text-[11px] flex items-center gap-1 font-bold">
                          <input
                            type="checkbox"
                            checked={rulesForm.walletAllowUpi}
                            onChange={(e) => setRulesForm((p) => ({ ...p, walletAllowUpi: e.target.checked }))}
                          />
                          Allow
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] text-slate-500">Min (₹)</label>
                          <input
                            type="number"
                            step="any"
                            value={rulesForm.upiMinWithdraw}
                            onChange={(e) => setRulesForm((p) => ({ ...p, upiMinWithdraw: e.target.value }))}
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500">Max (₹)</label>
                          <input
                            type="number"
                            step="any"
                            value={rulesForm.upiMaxWithdraw}
                            onChange={(e) => setRulesForm((p) => ({ ...p, upiMaxWithdraw: e.target.value }))}
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-slate-900">Bank Transfer (₹ INR)</span>
                        <label className="text-[11px] flex items-center gap-1 font-bold">
                          <input
                            type="checkbox"
                            checked={rulesForm.walletAllowBank}
                            onChange={(e) => setRulesForm((p) => ({ ...p, walletAllowBank: e.target.checked }))}
                          />
                          Allow
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] text-slate-500">Min (₹)</label>
                          <input
                            type="number"
                            step="any"
                            value={rulesForm.bankMinWithdraw}
                            onChange={(e) => setRulesForm((p) => ({ ...p, bankMinWithdraw: e.target.value }))}
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500">Max (₹)</label>
                          <input
                            type="number"
                            step="any"
                            value={rulesForm.bankMaxWithdraw}
                            onChange={(e) => setRulesForm((p) => ({ ...p, bankMaxWithdraw: e.target.value }))}
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-slate-900">USDT (TRC-20) ($)</span>
                        <label className="text-[11px] flex items-center gap-1 font-bold">
                          <input
                            type="checkbox"
                            checked={rulesForm.walletAllowUsdt}
                            onChange={(e) => setRulesForm((p) => ({ ...p, walletAllowUsdt: e.target.checked }))}
                          />
                          Allow
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold text-amber-900">Min Withdraw (USD $)</label>
                          <input
                            type="number"
                            step="any"
                            value={rulesForm.usdtInrMinWithdraw}
                            onChange={(e) => setRulesForm((p) => ({ ...p, usdtInrMinWithdraw: e.target.value }))}
                            className="w-full h-9 px-2.5 rounded-lg border border-amber-300 text-xs font-mono bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-amber-900">Max Withdraw (USD $)</label>
                          <input
                            type="number"
                            step="any"
                            value={rulesForm.usdtInrMaxWithdraw}
                            onChange={(e) => setRulesForm((p) => ({ ...p, usdtInrMaxWithdraw: e.target.value }))}
                            className="w-full h-9 px-2.5 rounded-lg border border-amber-300 text-xs font-mono bg-white"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Integer Quotas & Daily Limits */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">BD Daily Limit (0..100)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    value={rulesForm.dailyWithdrawLimitBd}
                    onChange={(e) => setRulesForm((p) => ({ ...p, dailyWithdrawLimitBd: e.target.value }))}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">IN Daily Limit (0..100)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    value={rulesForm.dailyWithdrawLimitIn}
                    onChange={(e) => setRulesForm((p) => ({ ...p, dailyWithdrawLimitIn: e.target.value }))}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Max Mobile Wallets</label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    step={1}
                    value={rulesForm.maxMobileWalletsPerUser}
                    onChange={(e) => setRulesForm((p) => ({ ...p, maxMobileWalletsPerUser: e.target.value }))}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Max USDT Wallets</label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    step={1}
                    value={rulesForm.maxUsdtWalletsPerUser}
                    onChange={(e) => setRulesForm((p) => ({ ...p, maxUsdtWalletsPerUser: e.target.value }))}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Max India Wallets</label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    step={1}
                    value={rulesForm.maxIndiaWalletsPerUser}
                    onChange={(e) => setRulesForm((p) => ({ ...p, maxIndiaWalletsPerUser: e.target.value }))}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono font-bold"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={rulesSaving}
                className="px-5 h-10 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-60"
              >
                {rulesSaving ? 'Saving...' : 'Save Withdraw Limits & Rules'}
              </button>
            </form>
          </div>
        )}

        {/* Tabs 5-10 */}
        {(activeTab === 'trades' ||
          activeTab === 'games' ||
          activeTab === 'winning' ||
          activeTab === 'promos' ||
          activeTab === 'support' ||
          activeTab === 'settings') && (
          <OwnerSubPanels
            activeTab={activeTab}
            countryFilter={countryFilter}
            adminUser={adminUser}
            appConfig={appConfig}
            users={users}
            bets={bets}
            roundOverrides={roundOverrides}
            gameResults={gameResults}
            promoCodes={giftCodes}
            promotions={promotions}
            winningFeedItems={winningFeedItems}
            leaderboardItems={leaderboardItems}
            supportRequests={supportRequests}
            adminLogs={adminLogs}
            onSuccess={showSuccess}
            onError={showError}
          />
        )}
      </main>
    </div>
  );
};
