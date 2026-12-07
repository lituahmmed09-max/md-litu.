import type {
  CountryCode,
  PlatformCountryConfig,
  PlatformGlobalConfig,
  UserProfile,
  WingoColor,
  WingoInterval,
  WingoSize,
  WinningShowcaseItem,
} from '../types/rwin';

export const OWNER_EMAIL = 'lituahmmed85@gmail.com';

export function normalizeEmail(email?: string | null): string {
  return String(email || '').trim().toLowerCase();
}

export function isOwnerAdminEmail(email?: string | null): boolean {
  return normalizeEmail(email) === OWNER_EMAIL.trim().toLowerCase();
}

export const BRAND_LOGO_URL = './src/assets/images/rwin_brand_emblem_1796407650507.jpg';
export const PROMO_BANNER_URL = './src/assets/images/promo_wingo_banner_1796407650719.jpg';

export const AVATAR_PRESETS = [
  {
    id: 'emblem',
    label: 'RWIN Crest',
    url: './src/assets/images/rwin_brand_emblem_1796407650507.jpg',
  },
  {
    id: 'tiger',
    label: 'Royal Tiger',
    url: './src/assets/images/avatar_bengal_tiger_1796407650693.jpg',
  },
  {
    id: 'crown',
    label: 'Emerald Crown',
    url: './src/assets/images/avatar_emerald_crown_1796407651807.jpg',
  },
  {
    id: 'lotus',
    label: 'Golden Lotus',
    url: './src/assets/images/avatar_lotus_crest_1796407651579.jpg',
  },
];

export const INTERVAL_SECONDS: Record<WingoInterval, number> = {
  '30s': 30,
  '1m': 60,
  '3m': 180,
  '5m': 300,
};

export const WINGO_MARKETS: { id: WingoInterval; label: string; shortLabel: string; seconds: number }[] = [
  { id: '30s', label: 'WinGo 30sec', shortLabel: '30S', seconds: 30 },
  { id: '1m', label: 'WinGo 1Min', shortLabel: '1M', seconds: 60 },
  { id: '3m', label: 'WinGo 3Min', shortLabel: '3M', seconds: 180 },
  { id: '5m', label: 'WinGo 5Min', shortLabel: '5M', seconds: 300 },
];

export const DEFAULT_GLOBAL_CONFIG: PlatformGlobalConfig = {
  id: 'global',
  announcement: 'Welcome to RWIN Live WinGo Trading. Instant settlement across 30s, 1m, 3m & 5m markets.',
  announcementBn: 'RWIN লাইভ WinGo ট্রেডিংয়ে স্বাগতম। ৩০সে, ১মি, ৩মি ও ৫মি মার্কেটে তাৎক্ষণিক সেটেলমেন্ট।',
  announcementHi: 'RWIN लाइव WinGo ट्रेडिंग में आपका स्वागत है। 30s, 1m, 3m और 5m मार्केट में तुरंत सेटलमेंट।',
  multipliers: {
    green: 1.96,
    red: 1.96,
    violet: 4.41,
    greenViolet: 1.48,
    redViolet: 1.48,
    big: 1.96,
    small: 1.96,
    number: 8.82,
  },
  commissionRates: {
    tier1: 0.03,
    tier2: 0.015,
    tier3: 0.005,
  },
  updatedAt: '2026-01-01T00:00:00.000Z',
};

export const DEFAULT_BD_CONFIG: PlatformCountryConfig = {
  id: 'BD',
  country: 'BD',
  currency: 'BDT',
  currencySymbol: '৳',
  usdtDepositRate: 122,
  usdtWithdrawRate: 120,
  dailyRewardBase: 10,
  dailyRewardStreakIncrement: 5,
  maxDailyWithdrawals: 3,
  channels: [
    {
      docId: 'bd_bkash',
      method: 'bkash',
      androidMethod: 'BKASH',
      label: 'bKash',
      channel: 'Send Money',
      country: 'BD',
      enabled: true,
      accountNumber: '01700000000',
      accountName: 'RWIN BD Merchant',
      extraInfo: 'Send Money / Cash Out',
      minDeposit: 200,
      maxDeposit: 50000,
      minWithdraw: 500,
      maxWithdraw: 25000,
    },
    {
      docId: 'bd_nagad',
      method: 'nagad',
      androidMethod: 'NAGAD',
      label: 'Nagad',
      channel: 'Send Money',
      country: 'BD',
      enabled: true,
      accountNumber: '01800000000',
      accountName: 'RWIN BD Agent',
      extraInfo: 'Send Money',
      minDeposit: 200,
      maxDeposit: 50000,
      minWithdraw: 500,
      maxWithdraw: 25000,
    },
    {
      docId: 'all_usdt',
      method: 'usdt',
      androidMethod: 'USDT',
      label: 'USDT (TRC-20)',
      channel: 'TRC20',
      country: 'ALL',
      enabled: true,
      accountNumber: 'TRWIN8x9kP2mVq7cN4dL5sZ3wY6tG1hJ9',
      accountName: 'TRC-20 Treasury',
      extraInfo: 'TRON Network Only',
      minDeposit: 10,
      maxDeposit: 5000,
      minWithdraw: 10,
      maxWithdraw: 5000,
    },
  ],
  updatedAt: '2026-01-01T00:00:00.000Z',
};

export const DEFAULT_IN_CONFIG: PlatformCountryConfig = {
  id: 'IN',
  country: 'IN',
  currency: 'INR',
  currencySymbol: '₹',
  usdtDepositRate: 88,
  usdtWithdrawRate: 86,
  dailyRewardBase: 10,
  dailyRewardStreakIncrement: 5,
  maxDailyWithdrawals: 3,
  channels: [
    {
      docId: 'in_upi',
      method: 'upi',
      androidMethod: 'UPI',
      label: 'UPI',
      channel: 'UPI',
      country: 'IN',
      enabled: true,
      accountNumber: 'rwinpay@okicici',
      accountName: 'RWIN IN Payments',
      extraInfo: 'GPay / PhonePe / Paytm',
      minDeposit: 200,
      maxDeposit: 50000,
      minWithdraw: 300,
      maxWithdraw: 50000,
    },
    {
      docId: 'in_bank',
      method: 'bank',
      androidMethod: 'BANK',
      label: 'Bank',
      channel: 'IMPS/NEFT',
      country: 'IN',
      enabled: true,
      accountNumber: '409001829310',
      accountName: 'RWIN India Escrow',
      extraInfo: 'IFSC: HDFC0001204 · IMPS/NEFT',
      minDeposit: 500,
      maxDeposit: 200000,
      minWithdraw: 500,
      maxWithdraw: 100000,
    },
    {
      docId: 'all_usdt',
      method: 'usdt',
      androidMethod: 'USDT',
      label: 'USDT (TRC-20)',
      channel: 'TRC20',
      country: 'ALL',
      enabled: true,
      accountNumber: 'TRWIN8x9kP2mVq7cN4dL5sZ3wY6tG1hJ9',
      accountName: 'TRC-20 Treasury',
      extraInfo: 'TRON Network Only',
      minDeposit: 10,
      maxDeposit: 5000,
      minWithdraw: 10,
      maxWithdraw: 5000,
    },
  ],
  updatedAt: '2026-01-01T00:00:00.000Z',
};

export const DEFAULT_SHOWCASE_ITEMS: WinningShowcaseItem[] = [
  {
    id: 'win_bd_1',
    category: 'winning_info',
    displayName: 'Tariqul Islam',
    market: 'WinGo 1Min',
    amount: 4850,
    country: 'BD',
    rank: 1,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'win_in_1',
    category: 'winning_info',
    displayName: 'Arjun Sharma',
    market: 'WinGo 30sec',
    amount: 7200,
    country: 'IN',
    rank: 2,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'win_bd_2',
    category: 'winning_info',
    displayName: 'Nusrat Jahan',
    market: 'WinGo 3Min',
    amount: 3150,
    country: 'BD',
    rank: 3,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'win_in_2',
    category: 'winning_info',
    displayName: 'Priya Verma',
    market: 'WinGo 5Min',
    amount: 5400,
    country: 'IN',
    rank: 4,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'rank_bd_1',
    category: 'earnings_rank',
    displayName: 'Mahmudul Hasan',
    market: 'WinGo 1Min',
    amount: 24500,
    country: 'BD',
    rank: 1,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'rank_bd_2',
    category: 'earnings_rank',
    displayName: 'Sabbir Ahmed',
    market: 'WinGo 30sec',
    amount: 18900,
    country: 'BD',
    rank: 2,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'rank_in_1',
    category: 'earnings_rank',
    displayName: 'Vikram Singh',
    market: 'WinGo 1Min',
    amount: 31200,
    country: 'IN',
    rank: 1,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'rank_in_2',
    category: 'earnings_rank',
    displayName: 'Ananya Patel',
    market: 'WinGo 30sec',
    amount: 22400,
    country: 'IN',
    rank: 2,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

export const VIP_THRESHOLDS = [
  0, 1000, 5000, 15000, 35000, 75000, 150000, 300000, 600000, 1200000, 2500000,
] as const;

export const VIP_TIERS = VIP_THRESHOLDS.map((requiredTurnover, level) => ({
  level,
  name: `VIP ${level}`,
  requiredTurnover,
  dailyBonusBoost: level * 5,
  rebateRate: Number((0.05 + level * 0.04).toFixed(2)),
  levelUpBonus: level === 0 ? 0 : level * 150,
}));

export function resolveAvatarUrl(avatarIdOrUrl?: string): string {
  const val = String(avatarIdOrUrl || '').trim();
  if (!val) return AVATAR_PRESETS[0].url;
  const presetMatch = /^avatar:\/\/preset_(\d+)$/i.exec(val);
  if (presetMatch) {
    const idx = Math.max(0, Math.min(AVATAR_PRESETS.length - 1, Number(presetMatch[1]) - 1));
    return AVATAR_PRESETS[idx].url;
  }
  return val;
}

export function round2(val: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function getCurrencySymbol(country: CountryCode): '৳' | '₹' {
  return country === 'BD' ? '৳' : '₹';
}

export function getTimezone(country: CountryCode): string {
  return country === 'BD' ? 'Asia/Dhaka' : 'Asia/Kolkata';
}

export function getTimezoneLabel(country: CountryCode): string {
  return country === 'BD' ? 'BDT' : 'IST';
}

export function getLocalDateString(country: CountryCode, date: Date = new Date()): string {
  const tz = getTimezone(country);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function safeToDate(val: unknown): Date {
  if (!val) return new Date();
  if (val instanceof Date) return val;
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate();
  }
  if (typeof val === 'object' && val !== null && 'seconds' in val && typeof (val as { seconds: number }).seconds === 'number') {
    return new Date((val as { seconds: number }).seconds * 1000);
  }
  const d = new Date(val as string | number);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

export function formatLocalTime(iso: unknown, country: CountryCode): string {
  try {
    const d = safeToDate(iso);
    return (
      new Intl.DateTimeFormat('en-GB', {
        timeZone: getTimezone(country === 'IN' ? 'IN' : 'BD'),
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(d) + ` ${getTimezoneLabel(country === 'IN' ? 'IN' : 'BD')}`
    );
  } catch {
    return String(iso || '');
  }
}

export function formatCurrency(amount: number | undefined | null, country: CountryCode): string {
  const safeAmt = Number(amount || 0);
  const sym = getCurrencySymbol(country === 'IN' ? 'IN' : 'BD');
  const formatted = safeAmt.toLocaleString('en-US', {
    minimumFractionDigits: safeAmt % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${sym}${formatted}`;
}

export function formatUsd(amount: number | undefined | null): string {
  const safeAmt = Number(amount || 0);
  const formatted = safeAmt.toLocaleString('en-US', {
    minimumFractionDigits: safeAmt % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `$${formatted}`;
}

export function maskDisplayName(name: string): string {
  const clean = (name || 'Player').trim() || 'Player';
  const len = clean.length;
  if (len > 6) {
    return `${clean.slice(0, 3)}${'*'.repeat(len - 6)}${clean.slice(-3)}`;
  }
  if (len >= 5) {
    return `${clean.slice(0, 2)}${'*'.repeat(len - 4)}${clean.slice(-2)}`;
  }
  if (len === 4) {
    return `${clean.slice(0, 1)}**${clean.slice(-1)}`;
  }
  return `${clean.slice(0, 1)}**`;
}

export function getColorsForNumber(num: number): WingoColor[] {
  if (num === 0) return ['RED', 'VIOLET'];
  if (num === 5) return ['GREEN', 'VIOLET'];
  if (num % 2 === 1) return ['GREEN'];
  return ['RED'];
}

export function getSizeForNumber(num: number): WingoSize {
  return num >= 5 ? 'BIG' : 'SMALL';
}

export function generateNumericUid(): string {
  const min = 1000000;
  const max = 99999999;
  return String(Math.floor(min + Math.random() * (max - min)));
}

export function generateUserInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'RW';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function generate20CharPromoCode(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let out = '';
  for (let i = 0; i < 20; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function normalizeUserProfile(
  docId: string,
  raw: Record<string, unknown>,
  fallbackEmail = ''
): UserProfile {
  const uid = String(raw.userId || raw.uid || docId || '');
  const email = normalizeEmail(String(raw.email || fallbackEmail || ''));
  const isOwner =
    isOwnerAdminEmail(email) ||
    String(raw.role || '').toUpperCase() === 'SUPER_ADMIN' ||
    String(raw.role || '').toUpperCase() === 'ADMIN' ||
    String(raw.role || '').toUpperCase() === 'OWNER';
  const country: CountryCode = raw.country === 'IN' ? 'IN' : 'BD';
  const currency = country === 'IN' ? 'INR' : 'BDT';

  let fallbackNumeric = String(
    raw.rwinId || raw.numericUid || raw.publicUid || raw.uidNumber || raw.memberId || ''
  );
  if (!/^[0-9]{6,12}$/.test(fallbackNumeric)) {
    let h = 0;
    for (let i = 0; i < uid.length; i++) {
      h = (h * 31 + uid.charCodeAt(i)) >>> 0;
    }
    fallbackNumeric = String(1000000 + (h % 8999999));
  }

  const inviteCode = String(
    raw.referralCode || raw.inviteCode || `RW${fallbackNumeric.slice(-6)}`
  ).toUpperCase();
  const rawNickname = String(
    raw.displayName || raw.nickname || raw.name || (email ? email.split('@')[0] : '') || 'Player'
  ).trim();
  const nickname = (rawNickname.length >= 2 ? rawNickname : `RWIN${fallbackNumeric.slice(-4)}`).slice(0, 40);
  const resolvedAvatar =
    typeof raw.photoUrl === 'string' && raw.photoUrl.trim()
      ? raw.photoUrl.trim()
      : typeof raw.avatarUrl === 'string' && raw.avatarUrl.trim()
        ? raw.avatarUrl.trim()
        : AVATAR_PRESETS[0].url;
  const resolvedReferredBy =
    typeof raw.referredBy === 'string' && raw.referredBy.trim()
      ? raw.referredBy.trim()
      : typeof raw.referredByUid === 'string' && raw.referredByUid.trim()
        ? raw.referredByUid.trim()
        : '';

  return {
    uid,
    numericUid: fallbackNumeric,
    email,
    nickname,
    avatarUrl: resolvedAvatar,
    country,
    currency,
    language: raw.language === 'BN' || raw.language === 'HI' || raw.language === 'EN' ? raw.language : 'EN',
    role: isOwner ? 'SUPER_ADMIN' : 'user',
    status: String(raw.status || '').toLowerCase() === 'suspended' ? 'suspended' : 'active',
    inviteCode,
    ...(resolvedReferredBy ? { referredBy: resolvedReferredBy, referredByUid: resolvedReferredBy } : {}),
    ...(raw.referredByCode ? { referredByCode: String(raw.referredByCode) } : {}),
    referralChain: Array.isArray(raw.referralChain) ? raw.referralChain.map(String) : [],
    profileCompleted: raw.profileCompleted === true,
    balance: Number(raw.availableBalance ?? raw.balance ?? raw.walletBalance ?? 0) || 0,
    lockedBalance: Number(raw.lockedBalance ?? 0) || 0,
    vaultBalance: Number(raw.vaultBalance ?? raw.safeBalance ?? 0) || 0,
    totalBalance: Number(raw.totalBalance ?? raw.balance ?? 0) || 0,
    turnoverRequired: Number(raw.withdrawTurnoverRequired ?? raw.turnoverRequired ?? 0) || 0,
    totalDeposit: Number(raw.totalDeposit ?? 0) || 0,
    totalWithdraw: Number(raw.totalWithdrawal ?? raw.totalWithdraw ?? 0) || 0,
    totalBet: Number(raw.totalBet ?? 0) || 0,
    totalProfit: Number(raw.totalProfit ?? 0) || 0,
    vipLevel: Math.min(10, Math.max(0, Math.trunc(Number(raw.vipLevel ?? 0) || 0))),
    dailyCheckInLastDate:
      typeof raw.lastCheckInDate === 'string'
        ? raw.lastCheckInDate
        : typeof raw.dailyCheckInLastDate === 'string'
          ? raw.dailyCheckInLastDate
          : undefined,
    dailyCheckInStreak: Math.trunc(Number(raw.checkInStreak ?? raw.dailyCheckInStreak ?? 0) || 0),
    todayWithdrawDate: typeof raw.todayWithdrawDate === 'string' ? raw.todayWithdrawDate : undefined,
    todayWithdrawCount: Math.trunc(Number(raw.todayWithdrawCount ?? 0) || 0),
    lockedWalletFullName:
      typeof raw.lockedWalletFullName === 'string' && raw.lockedWalletFullName.trim()
        ? raw.lockedWalletFullName.trim()
        : undefined,
    walletNameChangeAllowed: raw.walletNameChangeAllowed === true,
    savedAccounts: Array.isArray(raw.savedAccounts) ? raw.savedAccounts : [],
    createdAt: safeToDate(raw.createdAt).toISOString(),
    updatedAt: safeToDate(raw.updatedAt).toISOString(),
  };
}
