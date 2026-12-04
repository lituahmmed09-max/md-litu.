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
    green: 2,
    red: 2,
    violet: 4.5,
    greenViolet: 1.5,
    redViolet: 1.5,
    big: 2,
    small: 2,
    number: 9,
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
      method: 'bkash',
      label: 'bKash',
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
      method: 'nagad',
      label: 'Nagad',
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
      method: 'usdt',
      label: 'USDT (TRC-20)',
      enabled: true,
      accountNumber: 'TRWIN8x9kP2mVq7cN4dL5sZ3wY6tG1hJ9',
      accountName: 'TRC-20 Treasury',
      extraInfo: 'TRON Network Only',
      minDeposit: 1220,
      maxDeposit: 500000,
      minWithdraw: 1200,
      maxWithdraw: 500000,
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
      method: 'upi',
      label: 'UPI',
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
      method: 'bank',
      label: 'Bank Transfer',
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
      method: 'usdt',
      label: 'USDT (TRC-20)',
      enabled: true,
      accountNumber: 'TRWIN8x9kP2mVq7cN4dL5sZ3wY6tG1hJ9',
      accountName: 'TRC-20 Treasury',
      extraInfo: 'TRON Network Only',
      minDeposit: 880,
      maxDeposit: 500000,
      minWithdraw: 860,
      maxWithdraw: 500000,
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

export const VIP_TIERS = Array.from({ length: 11 }, (_, level) => ({
  level,
  name: `VIP ${level}`,
  requiredTurnover: level === 0 ? 0 : level * level * 2500,
  dailyBonusBoost: level * 5,
  rebateRate: Number((0.05 + level * 0.04).toFixed(2)),
  levelUpBonus: level === 0 ? 0 : level * 150,
}));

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

export function maskDisplayName(name: string): string {
  const clean = (name || 'Player').trim();
  if (clean.length <= 6) {
    return `${clean.slice(0, 3)}***${clean.slice(-1)}`;
  }
  return `${clean.slice(0, 3)}***${clean.slice(-3)}`;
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

export function getUtcPeriodInfo(interval: WingoInterval, nowMs: number = Date.now()) {
  const durationSec = INTERVAL_SECONDS[interval];
  const durationMs = durationSec * 1000;
  const epochIndex = Math.floor(nowMs / durationMs);
  const roundEndMs = (epochIndex + 1) * durationMs;
  const remainingSec = Math.max(0, Math.ceil((roundEndMs - nowMs) / 1000));
  const d = new Date(epochIndex * durationMs);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const dayStartMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const indexInDay = Math.floor((epochIndex * durationMs - dayStartMs) / durationMs) + 1;
  const intervalCode = interval === '30s' ? '1' : interval === '1m' ? '2' : interval === '3m' ? '3' : '4';
  const periodId = `${yyyy}${mm}${dd}${intervalCode}${String(indexInDay).padStart(4, '0')}`;
  const roundId = `${interval}_${periodId}`;
  return {
    periodId,
    roundId,
    remainingSec,
    epochIndex,
    durationSec,
    roundEndMs,
  };
}

export function deterministicNumberForPeriod(periodId: string, interval: WingoInterval): number {
  const seedStr = `${interval}_${periodId}_RWIN`;
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % 10;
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
  const uid = String(raw.uid || docId || '');
  const email = String(raw.email || fallbackEmail || '').toLowerCase();
  const isOwner = email === OWNER_EMAIL.toLowerCase() || raw.role === 'SUPER_ADMIN';
  const country: CountryCode = raw.country === 'IN' ? 'IN' : 'BD';
  const currency = country === 'IN' ? 'INR' : 'BDT';

  let fallbackNumeric = String(raw.numericUid || raw.publicUid || raw.uidNumber || raw.memberId || '');
  if (!/^[0-9]{7,12}$/.test(fallbackNumeric)) {
    let h = 0;
    for (let i = 0; i < uid.length; i++) {
      h = (h * 31 + uid.charCodeAt(i)) >>> 0;
    }
    fallbackNumeric = String(1000000 + (h % 8999999));
  }

  const inviteCode = String(raw.inviteCode || raw.referralCode || `RW${fallbackNumeric.slice(-6)}`).toUpperCase();
  const rawNickname = String(
    raw.nickname || raw.displayName || raw.name || (email ? email.split('@')[0] : '') || 'Player'
  ).trim();
  const nickname = (rawNickname.length >= 2 ? rawNickname : `RWIN${fallbackNumeric.slice(-4)}`).slice(0, 40);

  return {
    uid,
    numericUid: fallbackNumeric,
    email,
    nickname,
    avatarUrl: typeof raw.avatarUrl === 'string' && raw.avatarUrl ? raw.avatarUrl : AVATAR_PRESETS[0].url,
    country,
    currency,
    language: raw.language === 'BN' || raw.language === 'HI' || raw.language === 'EN' ? raw.language : 'EN',
    role: isOwner ? 'SUPER_ADMIN' : 'user',
    status: raw.status === 'suspended' ? 'suspended' : 'active',
    inviteCode,
    ...(raw.referredByUid ? { referredByUid: String(raw.referredByUid) } : {}),
    ...(raw.referredByCode ? { referredByCode: String(raw.referredByCode) } : {}),
    referralChain: Array.isArray(raw.referralChain) ? raw.referralChain.map(String) : [],
    balance: Number(raw.balance ?? raw.walletBalance ?? 0) || 0,
    vaultBalance: Number(raw.vaultBalance ?? raw.safeBalance ?? 0) || 0,
    turnoverRequired: Number(raw.turnoverRequired ?? 0) || 0,
    totalDeposit: Number(raw.totalDeposit ?? 0) || 0,
    totalWithdraw: Number(raw.totalWithdraw ?? 0) || 0,
    totalBet: Number(raw.totalBet ?? 0) || 0,
    vipLevel: Math.min(10, Math.max(0, Number(raw.vipLevel ?? 0) || 0)),
    dailyCheckInLastDate: typeof raw.dailyCheckInLastDate === 'string' ? raw.dailyCheckInLastDate : undefined,
    dailyCheckInStreak: Number(raw.dailyCheckInStreak ?? 0) || 0,
    todayWithdrawDate: typeof raw.todayWithdrawDate === 'string' ? raw.todayWithdrawDate : undefined,
    todayWithdrawCount: Number(raw.todayWithdrawCount ?? 0) || 0,
    savedAccounts: Array.isArray(raw.savedAccounts) ? raw.savedAccounts : [],
    createdAt: safeToDate(raw.createdAt).toISOString(),
    updatedAt: safeToDate(raw.updatedAt).toISOString(),
  };
}

