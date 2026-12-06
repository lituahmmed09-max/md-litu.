import { serverTimestamp, type FieldValue } from 'firebase/firestore';
import {
  DEFAULT_BD_CONFIG,
  DEFAULT_IN_CONFIG,
  round2,
  safeToDate,
} from './constants';
import {
  colorResultForNumber,
  colorResultToDots,
  gameCodeToInterval,
  intervalToGameCode,
  sizeResultForNumber,
  type AndroidColorResult,
  type GameCode,
} from './wingoEngine';
import type {
  AdminLogDoc,
  AndroidPaymentMethod,
  AppConfigDoc,
  AuditLog,
  BetOrder,
  CountryCode,
  DepositOrder,
  GameResultDoc,
  LanguageCode,
  LeaderboardDoc,
  PaymentChannelConfig,
  PaymentMethod,
  PaymentMethodDoc,
  PlatformCountryConfig,
  PromoCode,
  RoundOverrideDoc,
  SupportRequest,
  UserProfile,
  WalletDoc,
  WalletTransaction,
  WingoGameCode,
  WinningFeedDoc,
  WinningShowcaseItem,
  WithdrawalAccountDoc,
  WithdrawalOrder,
} from '../types/rwin';

export const DEFAULT_APP_CONFIG: AppConfigDoc = {
  platformName: 'RWIN',
  announcement: 'Welcome to RWIN Live WinGo Trading. Instant settlement across 30s, 1m, 3m & 5m markets.',
  supportContact: '',
  defaultLanguage: 'EN',
  realMoneyEnabled: true,
  demoModeBanner: '',
  usdtWalletSubtitle: 'USDT (TRC-20)',
  walletAllowBkash: true,
  walletAllowNagad: true,
  walletAllowUsdt: true,
  walletAllowUpi: true,
  walletAllowBank: true,
  usdtDepositRate: 122,
  usdtWithdrawRate: 120,
  bkashMinWithdraw: 500,
  bkashMaxWithdraw: 25000,
  nagadMinWithdraw: 500,
  nagadMaxWithdraw: 25000,
  usdtMinWithdraw: 10,
  usdtMaxWithdraw: 5000,
  usdtInrDepositRate: 88,
  usdtInrWithdrawRate: 86,
  upiMinWithdraw: 300,
  upiMaxWithdraw: 50000,
  bankMinWithdraw: 500,
  bankMaxWithdraw: 100000,
  usdtInrMinWithdraw: 10,
  usdtInrMaxWithdraw: 5000,
  dailyRewardBd: 10,
  dailyRewardIn: 10,
  dailyRewardStepBd: 5,
  dailyRewardStepIn: 5,
  maxMobileWalletsPerUser: 3,
  maxUsdtWalletsPerUser: 3,
  maxIndiaWalletsPerUser: 3,
  dailyWithdrawLimitBd: 3,
  dailyWithdrawLimitIn: 3,
};

function numOr(val: unknown, fallback: number): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function intRange(val: unknown, fallback: number, min: number, max: number): number {
  const n = Math.trunc(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function strOr(val: unknown, fallback: string): string {
  return typeof val === 'string' ? val : fallback;
}

function boolOr(val: unknown, fallback: boolean): boolean {
  return typeof val === 'boolean' ? val : fallback;
}

export function normalizeAppConfig(raw: Record<string, unknown> | undefined | null): AppConfigDoc {
  const r = raw || {};
  const lang = r.defaultLanguage === 'BN' || r.defaultLanguage === 'HI' || r.defaultLanguage === 'EN'
    ? r.defaultLanguage
    : DEFAULT_APP_CONFIG.defaultLanguage;

  return {
    platformName: strOr(r.platformName, DEFAULT_APP_CONFIG.platformName).trim() || 'RWIN',
    announcement: strOr(r.announcement, DEFAULT_APP_CONFIG.announcement),
    supportContact: strOr(r.supportContact, DEFAULT_APP_CONFIG.supportContact),
    defaultLanguage: lang,
    realMoneyEnabled: boolOr(r.realMoneyEnabled, DEFAULT_APP_CONFIG.realMoneyEnabled),
    demoModeBanner: strOr(r.demoModeBanner, DEFAULT_APP_CONFIG.demoModeBanner),
    usdtWalletSubtitle: strOr(r.usdtWalletSubtitle, DEFAULT_APP_CONFIG.usdtWalletSubtitle) || 'USDT (TRC-20)',
    walletAllowBkash: boolOr(r.walletAllowBkash, DEFAULT_APP_CONFIG.walletAllowBkash),
    walletAllowNagad: boolOr(r.walletAllowNagad, DEFAULT_APP_CONFIG.walletAllowNagad),
    walletAllowUsdt: boolOr(r.walletAllowUsdt, DEFAULT_APP_CONFIG.walletAllowUsdt),
    walletAllowUpi: boolOr(r.walletAllowUpi, DEFAULT_APP_CONFIG.walletAllowUpi),
    walletAllowBank: boolOr(r.walletAllowBank, DEFAULT_APP_CONFIG.walletAllowBank),
    usdtDepositRate: Math.max(1, numOr(r.usdtDepositRate, DEFAULT_APP_CONFIG.usdtDepositRate)),
    usdtWithdrawRate: Math.max(1, numOr(r.usdtWithdrawRate, DEFAULT_APP_CONFIG.usdtWithdrawRate)),
    bkashMinWithdraw: Math.max(1, numOr(r.bkashMinWithdraw, DEFAULT_APP_CONFIG.bkashMinWithdraw)),
    bkashMaxWithdraw: Math.max(1, numOr(r.bkashMaxWithdraw, DEFAULT_APP_CONFIG.bkashMaxWithdraw)),
    nagadMinWithdraw: Math.max(1, numOr(r.nagadMinWithdraw, DEFAULT_APP_CONFIG.nagadMinWithdraw)),
    nagadMaxWithdraw: Math.max(1, numOr(r.nagadMaxWithdraw, DEFAULT_APP_CONFIG.nagadMaxWithdraw)),
    usdtMinWithdraw: Math.max(1, numOr(r.usdtMinWithdraw, DEFAULT_APP_CONFIG.usdtMinWithdraw)),
    usdtMaxWithdraw: Math.max(1, numOr(r.usdtMaxWithdraw, DEFAULT_APP_CONFIG.usdtMaxWithdraw)),
    usdtInrDepositRate: Math.max(1, numOr(r.usdtInrDepositRate, DEFAULT_APP_CONFIG.usdtInrDepositRate)),
    usdtInrWithdrawRate: Math.max(1, numOr(r.usdtInrWithdrawRate, DEFAULT_APP_CONFIG.usdtInrWithdrawRate)),
    upiMinWithdraw: Math.max(1, numOr(r.upiMinWithdraw, DEFAULT_APP_CONFIG.upiMinWithdraw)),
    upiMaxWithdraw: Math.max(1, numOr(r.upiMaxWithdraw, DEFAULT_APP_CONFIG.upiMaxWithdraw)),
    bankMinWithdraw: Math.max(1, numOr(r.bankMinWithdraw, DEFAULT_APP_CONFIG.bankMinWithdraw)),
    bankMaxWithdraw: Math.max(1, numOr(r.bankMaxWithdraw, DEFAULT_APP_CONFIG.bankMaxWithdraw)),
    usdtInrMinWithdraw: Math.max(1, numOr(r.usdtInrMinWithdraw, DEFAULT_APP_CONFIG.usdtInrMinWithdraw)),
    usdtInrMaxWithdraw: Math.max(1, numOr(r.usdtInrMaxWithdraw, DEFAULT_APP_CONFIG.usdtInrMaxWithdraw)),
    dailyRewardBd: Math.max(10, numOr(r.dailyRewardBd, DEFAULT_APP_CONFIG.dailyRewardBd)),
    dailyRewardIn: Math.max(10, numOr(r.dailyRewardIn, DEFAULT_APP_CONFIG.dailyRewardIn)),
    dailyRewardStepBd: Math.max(0, numOr(r.dailyRewardStepBd, DEFAULT_APP_CONFIG.dailyRewardStepBd)),
    dailyRewardStepIn: Math.max(0, numOr(r.dailyRewardStepIn, DEFAULT_APP_CONFIG.dailyRewardStepIn)),
    maxMobileWalletsPerUser: intRange(r.maxMobileWalletsPerUser, DEFAULT_APP_CONFIG.maxMobileWalletsPerUser, 0, 10),
    maxUsdtWalletsPerUser: intRange(r.maxUsdtWalletsPerUser, DEFAULT_APP_CONFIG.maxUsdtWalletsPerUser, 0, 10),
    maxIndiaWalletsPerUser: intRange(r.maxIndiaWalletsPerUser, DEFAULT_APP_CONFIG.maxIndiaWalletsPerUser, 0, 10),
    dailyWithdrawLimitBd: intRange(r.dailyWithdrawLimitBd, DEFAULT_APP_CONFIG.dailyWithdrawLimitBd, 0, 100),
    dailyWithdrawLimitIn: intRange(r.dailyWithdrawLimitIn, DEFAULT_APP_CONFIG.dailyWithdrawLimitIn, 0, 100),
    ...(r.updatedAt ? { updatedAt: safeToDate(r.updatedAt).toISOString() } : {}),
  };
}

/**
 * Strictly builds the exact whitelisted payload for `settings/app_config`.
 * NEVER includes `createdAt` or any unknown keys.
 * Guarantees all 7 core fields + strict integer types for wallet/daily limits.
 */
export function buildSafeAppConfigPayload(
  existing: AppConfigDoc,
  patch: Partial<AppConfigDoc>
): Record<string, string | boolean | number | FieldValue> {
  const merged = normalizeAppConfig({ ...existing, ...patch });
  const safeLang: LanguageCode =
    merged.defaultLanguage === 'BN' || merged.defaultLanguage === 'HI' ? merged.defaultLanguage : 'EN';

  const bkashMin = Math.max(1, round2(merged.bkashMinWithdraw));
  const bkashMax = Math.max(bkashMin, round2(merged.bkashMaxWithdraw));
  const nagadMin = Math.max(1, round2(merged.nagadMinWithdraw));
  const nagadMax = Math.max(nagadMin, round2(merged.nagadMaxWithdraw));
  const usdtMin = Math.max(1, round2(merged.usdtMinWithdraw));
  const usdtMax = Math.max(usdtMin, round2(merged.usdtMaxWithdraw));
  const upiMin = Math.max(1, round2(merged.upiMinWithdraw));
  const upiMax = Math.max(upiMin, round2(merged.upiMaxWithdraw));
  const bankMin = Math.max(1, round2(merged.bankMinWithdraw));
  const bankMax = Math.max(bankMin, round2(merged.bankMaxWithdraw));
  const usdtInrMin = Math.max(1, round2(merged.usdtInrMinWithdraw));
  const usdtInrMax = Math.max(usdtInrMin, round2(merged.usdtInrMaxWithdraw));

  return {
    platformName: merged.platformName || 'RWIN',
    announcement: merged.announcement ?? '',
    supportContact: merged.supportContact ?? '',
    defaultLanguage: safeLang,
    realMoneyEnabled: Boolean(merged.realMoneyEnabled),
    demoModeBanner: merged.demoModeBanner ?? '',
    usdtWalletSubtitle: merged.usdtWalletSubtitle || 'USDT (TRC-20)',
    walletAllowBkash: Boolean(merged.walletAllowBkash),
    walletAllowNagad: Boolean(merged.walletAllowNagad),
    walletAllowUsdt: Boolean(merged.walletAllowUsdt),
    walletAllowUpi: Boolean(merged.walletAllowUpi),
    walletAllowBank: Boolean(merged.walletAllowBank),
    usdtDepositRate: Math.max(1, round2(merged.usdtDepositRate)),
    usdtWithdrawRate: Math.max(1, round2(merged.usdtWithdrawRate)),
    bkashMinWithdraw: bkashMin,
    bkashMaxWithdraw: bkashMax,
    nagadMinWithdraw: nagadMin,
    nagadMaxWithdraw: nagadMax,
    usdtMinWithdraw: usdtMin,
    usdtMaxWithdraw: usdtMax,
    usdtInrDepositRate: Math.max(1, round2(merged.usdtInrDepositRate)),
    usdtInrWithdrawRate: Math.max(1, round2(merged.usdtInrWithdrawRate)),
    upiMinWithdraw: upiMin,
    upiMaxWithdraw: upiMax,
    bankMinWithdraw: bankMin,
    bankMaxWithdraw: bankMax,
    usdtInrMinWithdraw: usdtInrMin,
    usdtInrMaxWithdraw: usdtInrMax,
    dailyRewardBd: Math.max(10, round2(merged.dailyRewardBd)),
    dailyRewardIn: Math.max(10, round2(merged.dailyRewardIn)),
    dailyRewardStepBd: Math.max(0, round2(merged.dailyRewardStepBd)),
    dailyRewardStepIn: Math.max(0, round2(merged.dailyRewardStepIn)),
    maxMobileWalletsPerUser: intRange(merged.maxMobileWalletsPerUser, 3, 0, 10),
    maxUsdtWalletsPerUser: intRange(merged.maxUsdtWalletsPerUser, 3, 0, 10),
    maxIndiaWalletsPerUser: intRange(merged.maxIndiaWalletsPerUser, 3, 0, 10),
    dailyWithdrawLimitBd: intRange(merged.dailyWithdrawLimitBd, 3, 0, 100),
    dailyWithdrawLimitIn: intRange(merged.dailyWithdrawLimitIn, 3, 0, 100),
    updatedAt: serverTimestamp(),
  };
}

export function normalizeAndroidMethod(method: unknown): AndroidPaymentMethod {
  const m = String(method || '').toUpperCase();
  if (m === 'NAGAD') return 'NAGAD';
  if (m === 'BKASH') return 'BKASH';
  if (m === 'UPI') return 'UPI';
  if (m === 'BANK') return 'BANK';
  return 'USDT';
}

export function androidMethodToLocal(method: AndroidPaymentMethod): PaymentMethod {
  return method.toLowerCase() as PaymentMethod;
}

export function normalizePaymentMethod(docId: string, raw: Record<string, unknown>): PaymentMethodDoc {
  const method = normalizeAndroidMethod(raw.method);
  const country = raw.country === 'IN' ? 'IN' : raw.country === 'ALL' ? 'ALL' : 'BD';
  const minDeposit = Math.max(1, round2(numOr(raw.minDeposit, method === 'USDT' ? 10 : 200)));
  const maxDeposit = Math.max(minDeposit, round2(numOr(raw.maxDeposit, method === 'USDT' ? 5000 : 50000)));
  return {
    id: docId,
    method,
    country,
    channel: String(raw.channel || (method === 'USDT' ? 'TRC20' : method)).trim() || method,
    accountNumber: String(raw.accountNumber || '').trim(),
    instructions: typeof raw.instructions === 'string' ? raw.instructions.slice(0, 500) : '',
    minDeposit,
    maxDeposit,
    enabled: raw.enabled !== false,
    ...(raw.createdAt ? { createdAt: safeToDate(raw.createdAt).toISOString() } : {}),
    ...(raw.updatedAt ? { updatedAt: safeToDate(raw.updatedAt).toISOString() } : {}),
  };
}

/**
 * Strictly builds `paymentMethods/{docId}` payload per Android Firestore rules.
 * NEVER sends `id` or extra keys; `createdAt` ONLY sent on create.
 */
export function buildPaymentMethodPayload(
  input: {
    method: AndroidPaymentMethod;
    country: 'BD' | 'IN' | 'ALL';
    channel: string;
    accountNumber: string;
    instructions?: string;
    minDeposit: number;
    maxDeposit: number;
    enabled: boolean;
  },
  isCreate: boolean
): Record<string, string | number | boolean | FieldValue> {
  const accountNumber = String(input.accountNumber || '').trim();
  if (accountNumber.length < 3 || accountNumber.length > 120) {
    throw new Error(`${input.method} account number must be between 3 and 120 characters.`);
  }
  const channel = String(input.channel || (input.method === 'USDT' ? 'TRC20' : input.method)).trim();
  if (!channel) {
    throw new Error(`${input.method} channel label cannot be empty.`);
  }
  const minDeposit = round2(Number(input.minDeposit));
  const maxDeposit = round2(Number(input.maxDeposit));
  if (!Number.isFinite(minDeposit) || minDeposit <= 0) {
    throw new Error(`${input.method} minimum deposit must be greater than 0.`);
  }
  if (!Number.isFinite(maxDeposit) || maxDeposit < minDeposit) {
    throw new Error(`${input.method} maximum deposit must be >= minimum deposit.`);
  }

  const instructions = String(input.instructions ?? '').slice(0, 500);

  const payload: Record<string, string | number | boolean | FieldValue> = {
    method: normalizeAndroidMethod(input.method),
    country: input.country === 'IN' ? 'IN' : input.country === 'ALL' ? 'ALL' : 'BD',
    channel,
    accountNumber,
    instructions,
    minDeposit,
    maxDeposit,
    enabled: Boolean(input.enabled),
    updatedAt: serverTimestamp(),
  };

  if (isCreate) {
    payload.createdAt = serverTimestamp();
  }

  return payload;
}

export function buildCountryConfigsFromAndroid(
  appConfig: AppConfigDoc,
  paymentMethods: PaymentMethodDoc[]
): { bdConfig: PlatformCountryConfig; inConfig: PlatformCountryConfig } {
  const findPm = (method: AndroidPaymentMethod, country: 'BD' | 'IN'): PaymentMethodDoc | undefined => {
    return (
      paymentMethods.find((p) => p.method === method && p.country === country) ||
      paymentMethods.find((p) => p.method === method && p.country === 'ALL') ||
      paymentMethods.find((p) => p.method === method)
    );
  };

  const toChannel = (
    fallback: PaymentChannelConfig,
    pm: PaymentMethodDoc | undefined,
    minWithdraw: number,
    maxWithdraw: number
  ): PaymentChannelConfig => ({
    docId: pm?.id || fallback.docId,
    method: fallback.method,
    androidMethod: fallback.androidMethod,
    label: fallback.label,
    channel: pm?.channel || fallback.channel,
    country: pm?.country || fallback.country,
    enabled: pm ? pm.enabled : fallback.enabled,
    accountNumber: pm?.accountNumber || fallback.accountNumber,
    accountName: pm?.channel || fallback.accountName,
    extraInfo: pm?.instructions !== undefined ? pm.instructions : fallback.extraInfo || '',
    minDeposit: pm?.minDeposit ?? fallback.minDeposit,
    maxDeposit: pm?.maxDeposit ?? fallback.maxDeposit,
    minWithdraw,
    maxWithdraw,
  });

  const bdBkash = findPm('BKASH', 'BD');
  const bdNagad = findPm('NAGAD', 'BD');
  const bdUsdt = findPm('USDT', 'BD');

  const inUpi = findPm('UPI', 'IN');
  const inBank = findPm('BANK', 'IN');
  const inUsdt = findPm('USDT', 'IN');

  const bdChannels: PaymentChannelConfig[] = [
    toChannel(
      DEFAULT_BD_CONFIG.channels[0],
      bdBkash,
      appConfig.bkashMinWithdraw,
      appConfig.bkashMaxWithdraw
    ),
    toChannel(
      DEFAULT_BD_CONFIG.channels[1],
      bdNagad,
      appConfig.nagadMinWithdraw,
      appConfig.nagadMaxWithdraw
    ),
    toChannel(
      DEFAULT_BD_CONFIG.channels[2],
      bdUsdt,
      appConfig.usdtMinWithdraw,
      appConfig.usdtMaxWithdraw
    ),
  ];

  const inChannels: PaymentChannelConfig[] = [
    toChannel(
      DEFAULT_IN_CONFIG.channels[0],
      inUpi,
      appConfig.upiMinWithdraw,
      appConfig.upiMaxWithdraw
    ),
    toChannel(
      DEFAULT_IN_CONFIG.channels[1],
      inBank,
      appConfig.bankMinWithdraw,
      appConfig.bankMaxWithdraw
    ),
    toChannel(
      DEFAULT_IN_CONFIG.channels[2],
      inUsdt,
      appConfig.usdtInrMinWithdraw,
      appConfig.usdtInrMaxWithdraw
    ),
  ];

  return {
    bdConfig: {
      id: 'BD',
      country: 'BD',
      currency: 'BDT',
      currencySymbol: '৳',
      usdtDepositRate: appConfig.usdtDepositRate,
      usdtWithdrawRate: appConfig.usdtWithdrawRate,
      dailyRewardBase: appConfig.dailyRewardBd,
      dailyRewardStreakIncrement: appConfig.dailyRewardStepBd,
      maxDailyWithdrawals: appConfig.dailyWithdrawLimitBd,
      channels: bdChannels,
      updatedAt: appConfig.updatedAt || new Date().toISOString(),
    },
    inConfig: {
      id: 'IN',
      country: 'IN',
      currency: 'INR',
      currencySymbol: '₹',
      usdtDepositRate: appConfig.usdtInrDepositRate,
      usdtWithdrawRate: appConfig.usdtInrWithdrawRate,
      dailyRewardBase: appConfig.dailyRewardIn,
      dailyRewardStreakIncrement: appConfig.dailyRewardStepIn,
      maxDailyWithdrawals: appConfig.dailyWithdrawLimitIn,
      channels: inChannels,
      updatedAt: appConfig.updatedAt || new Date().toISOString(),
    },
  };
}

export function normalizeWalletDoc(uid: string, raw: Record<string, unknown> | undefined | null): WalletDoc {
  const r = raw || {};
  const availableBalance = round2(numOr(r.availableBalance, 0));
  const lockedBalance = round2(numOr(r.lockedBalance, 0));
  const vaultBalance = round2(numOr(r.vaultBalance, 0));
  const totalBalance = round2(numOr(r.totalBalance, availableBalance + lockedBalance + vaultBalance));
  return {
    userId: String(r.userId || uid),
    availableBalance,
    lockedBalance,
    vaultBalance,
    totalBalance,
    totalDeposit: round2(numOr(r.totalDeposit, 0)),
    totalWithdrawal: round2(numOr(r.totalWithdrawal, 0)),
    totalProfit: round2(numOr(r.totalProfit, 0)),
    totalLoss: round2(numOr(r.totalLoss, 0)),
    totalBetVolume: Math.max(0, round2(numOr(r.totalBetVolume, 0))),
    withdrawTurnoverRequired: Math.max(0, round2(numOr(r.withdrawTurnoverRequired, 0))),
    ...(r.createdAt ? { createdAt: safeToDate(r.createdAt).toISOString() } : {}),
    ...(r.updatedAt ? { updatedAt: safeToDate(r.updatedAt).toISOString() } : {}),
  };
}

export function mergeUserWithWallet(
  user: UserProfile,
  wallet: WalletDoc | null | undefined
): UserProfile {
  if (!wallet) return user;
  return {
    ...user,
    balance: wallet.availableBalance,
    lockedBalance: wallet.lockedBalance,
    vaultBalance: wallet.vaultBalance,
    totalBalance: wallet.totalBalance,
    totalDeposit: wallet.totalDeposit,
    totalWithdraw: wallet.totalWithdrawal,
    totalProfit: wallet.totalProfit,
    turnoverRequired: wallet.withdrawTurnoverRequired,
  };
}

export function normalizeWithdrawalAccount(
  docId: string,
  raw: Record<string, unknown> | undefined | null
): WithdrawalAccountDoc {
  const r = raw || {};
  return {
    id: docId,
    method: normalizeAndroidMethod(r.method),
    accountNumber: String(r.accountNumber || '').trim(),
    accountLabel: String(r.accountLabel || r.accountMeta || '').trim(),
    createdAt: safeToDate(r.createdAt).toISOString(),
  };
}

export interface WingoPayoutRates {
  enabled: boolean;
  bigSmallPayoutRate: number;
  colorPayoutRate: number;
  violetPayoutRate: number;
  numberPayoutRate: number;
  colorVioletSplitRate: number;
}

export function getWingoPayoutRates(
  gameCode: string,
  gamesConfig?: Record<string, Record<string, unknown>>,
  fallbackMultipliers?: {
    big?: number;
    green?: number;
    violet?: number;
    number?: number;
  }
): WingoPayoutRates {
  const g = gamesConfig?.[gameCode] || gamesConfig?.[gameCode.toUpperCase()];
  const bigSmallPayoutRate = round2(
    Math.max(1.01, numOr(g?.bigSmallPayoutRate, fallbackMultipliers?.big ?? 1.96))
  );
  const colorPayoutRate = round2(
    Math.max(1.01, numOr(g?.colorPayoutRate, fallbackMultipliers?.green ?? 1.96))
  );
  const violetPayoutRate = round2(
    Math.max(1.01, numOr(g?.violetPayoutRate, fallbackMultipliers?.violet ?? 4.41))
  );
  const numberPayoutRate = round2(
    Math.max(1.01, numOr(g?.numberPayoutRate, fallbackMultipliers?.number ?? 8.82))
  );
  const colorVioletSplitRate = round2(1 + (colorPayoutRate - 1) * 0.5);

  return {
    enabled: g?.enabled !== false,
    bigSmallPayoutRate,
    colorPayoutRate,
    violetPayoutRate,
    numberPayoutRate,
    colorVioletSplitRate,
  };
}

export function normalizeRoundOverride(docId: string, raw: Record<string, unknown>): RoundOverrideDoc {
  const num = Math.max(0, Math.min(9, Math.trunc(numOr(raw.winningNumber ?? raw.number, 0))));
  const gameCodeRaw = String(raw.gameCode || docId.split('_').slice(0, 2).join('_') || 'WINGO_30S').toUpperCase();
  const gameCode: GameCode =
    gameCodeRaw === 'WINGO_1M' || gameCodeRaw === 'WINGO_3M' || gameCodeRaw === 'WINGO_5M'
      ? gameCodeRaw
      : 'WINGO_30S';
  const periodId = String(raw.periodId || docId.split('_').slice(2).join('') || '');
  const roundId = String(raw.roundId || docId);
  const sizeResult = raw.sizeResult === 'BIG' || raw.sizeResult === 'SMALL' ? raw.sizeResult : sizeResultForNumber(num);
  const colorRaw = String(raw.colorResult || '');
  const colorResult: AndroidColorResult =
    colorRaw === 'GREEN' || colorRaw === 'RED' || colorRaw === 'GREEN_VIOLET' || colorRaw === 'RED_VIOLET'
      ? colorRaw
      : colorResultForNumber(num);

  return {
    id: docId,
    roundId,
    gameCode,
    periodId,
    winningNumber: num,
    sizeResult,
    colorResult,
    ...(raw.setByAdminUid ? { setByAdminUid: String(raw.setByAdminUid) } : {}),
    ...(raw.updatedAt ? { updatedAt: safeToDate(raw.updatedAt).toISOString() } : {}),
  };
}

export function normalizeGameResult(docId: string, raw: Record<string, unknown>): GameResultDoc {
  const base = normalizeRoundOverride(docId, raw);
  return {
    id: docId,
    roundId: base.roundId,
    gameCode: base.gameCode,
    periodId: base.periodId,
    winningNumber: base.winningNumber,
    sizeResult: base.sizeResult,
    colorResult: base.colorResult,
    source: raw.source ? String(raw.source) : 'AUTO_HASH',
    ...(raw.proofHash ? { proofHash: String(raw.proofHash) } : {}),
    ...(raw.settledAt ? { settledAt: safeToDate(raw.settledAt).toISOString() } : {}),
    ...(raw.updatedAt ? { updatedAt: safeToDate(raw.updatedAt).toISOString() } : {}),
  };
}

export function normalizeBet(
  docId: string,
  raw: Record<string, unknown>,
  usersById?: Record<string, UserProfile>
): BetOrder {
  const userId = String(raw?.userId || raw?.uid || '');
  const matchedUser = usersById?.[userId];

  const gameCodeRaw = String(
    raw?.gameCode || (raw?.interval ? intervalToGameCode(String(raw.interval) as BetOrder['interval']) : 'WINGO_30S')
  ).toUpperCase();
  const gameCode: GameCode =
    gameCodeRaw === 'WINGO_1M' || gameCodeRaw === 'WINGO_3M' || gameCodeRaw === 'WINGO_5M'
      ? gameCodeRaw
      : 'WINGO_30S';
  const interval = gameCodeToInterval(gameCode);

  const country: CountryCode =
    raw?.country === 'IN' || matchedUser?.country === 'IN' ? 'IN' : 'BD';
  const currency = country === 'IN' ? 'INR' : 'BDT';

  const statusUpper = String(raw?.status || 'PENDING').toUpperCase();
  const status: BetOrder['status'] =
    statusUpper === 'WON' ? 'WON' : statusUpper === 'LOST' ? 'LOST' : 'PENDING';

  const betType = String(raw?.betType || 'BIG_SMALL').toUpperCase();
  const selection = String(raw?.selection || '-').toUpperCase();
  const stakeAmount = round2(numOr(raw?.stakeAmount ?? raw?.amount, 0));
  const multiplier = Math.max(1, Math.trunc(numOr(raw?.multiplier, 1)));
  const baseAmount = round2(numOr(raw?.baseAmount, stakeAmount / multiplier));
  const fee = round2(numOr(raw?.fee, stakeAmount * 0.02));
  const contractAmount = round2(numOr(raw?.contractAmount, stakeAmount - fee));
  const payoutRate = numOr(raw?.payoutRate, betType === 'NUMBER' ? 8.82 : selection === 'VIOLET' ? 4.41 : 1.96);
  const potentialGrossPayout = round2(numOr(raw?.potentialGrossPayout, stakeAmount * payoutRate));
  const grossPayout = round2(numOr(raw?.grossPayout ?? raw?.payout, 0));
  const netProfit = round2(numOr(raw?.netProfit, status === 'WON' ? grossPayout - stakeAmount : status === 'LOST' ? -stakeAmount : 0));

  const winningNumber =
    typeof raw?.winningNumber === 'number'
      ? raw.winningNumber
      : typeof raw?.resultNumber === 'number'
        ? raw.resultNumber
        : undefined;
  const winningSize =
    raw?.winningSize === 'BIG' || raw?.winningSize === 'SMALL'
      ? raw.winningSize
      : raw?.resultSize === 'BIG' || raw?.resultSize === 'SMALL'
        ? raw.resultSize
        : winningNumber !== undefined
          ? sizeResultForNumber(winningNumber)
          : undefined;
  const winningColor = raw?.winningColor ? String(raw.winningColor) : undefined;
  const resultColors = Array.isArray(raw?.resultColors)
    ? raw.resultColors.map(String) as BetOrder['resultColors']
    : winningColor
      ? colorResultToDots(winningColor)
      : winningNumber !== undefined
        ? colorResultToDots(colorResultForNumber(winningNumber))
        : undefined;

  return {
    id: String(raw?.id || docId),
    userId,
    uid: userId,
    numericUid: String(raw?.numericUid || matchedUser?.numericUid || userId.slice(0, 7) || '-'),
    nickname: String(raw?.nickname || matchedUser?.nickname || 'Player'),
    country,
    currency,
    gameCode,
    interval,
    periodId: String(raw?.periodId || ''),
    roundId: String(raw?.roundId || `${gameCode}_${String(raw?.periodId || '')}`),
    betType,
    selection,
    baseAmount,
    multiplier,
    stakeAmount,
    amount: stakeAmount,
    fee,
    contractAmount,
    payoutRate,
    potentialGrossPayout,
    grossPayout,
    netProfit,
    status,
    settled: Boolean(raw?.settled ?? status !== 'PENDING'),
    payout: grossPayout,
    winningNumber,
    winningSize,
    winningColor,
    resultNumber: winningNumber,
    resultSize: winningSize,
    resultColors,
    createdAt: safeToDate(raw?.createdAt).toISOString(),
    updatedAt: safeToDate(raw?.updatedAt ?? raw?.createdAt).toISOString(),
    ...(raw?.settledAt ? { settledAt: safeToDate(raw.settledAt).toISOString() } : {}),
  };
}

export function normalizeDeposit(
  docId: string,
  raw: Record<string, unknown>,
  usersById?: Record<string, UserProfile>
): DepositOrder {
  const userId = String(raw?.userId || raw?.uid || '');
  const matched = usersById?.[userId];
  const country: CountryCode = raw?.country === 'IN' || matched?.country === 'IN' ? 'IN' : 'BD';
  const currency = country === 'IN' ? 'INR' : 'BDT';
  const androidMethod = normalizeAndroidMethod(raw?.method);
  const statusUpper = String(raw?.status || 'PENDING').toUpperCase();
  const status: DepositOrder['status'] =
    statusUpper === 'APPROVED' ? 'APPROVED' : statusUpper === 'REJECTED' ? 'REJECTED' : 'PENDING';
  const amount = round2(numOr(raw?.amount, 0));

  return {
    id: String(raw?.id || docId),
    orderNo: String(raw?.orderNo || docId.slice(-10).toUpperCase()),
    userId,
    uid: userId,
    numericUid: String(raw?.numericUid || matched?.numericUid || '-'),
    nickname: String(raw?.nickname || matched?.nickname || 'Player'),
    country,
    currency,
    method: androidMethodToLocal(androidMethod),
    ...(raw?.channel ? { channel: String(raw.channel) } : {}),
    amount,
    ...(raw?.usdAmount !== undefined ? { usdAmount: round2(numOr(raw.usdAmount, 0)) } : {}),
    txId: String(raw?.trxId || raw?.txId || raw?.transactionId || raw?.reference || '-'),
    ...(raw?.receiptDataUrl || raw?.screenshotUrl
      ? { receiptDataUrl: String(raw.receiptDataUrl || raw.screenshotUrl) }
      : {}),
    status,
    ...(raw?.creditedAmount !== undefined ? { creditedAmount: round2(numOr(raw.creditedAmount, amount)) } : {}),
    ...(raw?.adminNote ? { adminNote: String(raw.adminNote) } : {}),
    createdAt: safeToDate(raw?.createdAt).toISOString(),
    updatedAt: safeToDate(raw?.updatedAt ?? raw?.createdAt).toISOString(),
  };
}

export function normalizeWithdrawal(
  docId: string,
  raw: Record<string, unknown>,
  usersById?: Record<string, UserProfile>
): WithdrawalOrder {
  const userId = String(raw?.userId || raw?.uid || '');
  const matched = usersById?.[userId];
  const country: CountryCode = raw?.country === 'IN' || matched?.country === 'IN' ? 'IN' : 'BD';
  const currency = country === 'IN' ? 'INR' : 'BDT';
  const androidMethod = normalizeAndroidMethod(raw?.method);
  const statusUpper = String(raw?.status || 'PENDING').toUpperCase();
  const status: WithdrawalOrder['status'] =
    statusUpper === 'PAID' || statusUpper === 'APPROVED' || statusUpper === 'COMPLETED'
      ? 'PAID'
      : statusUpper === 'REJECTED'
        ? 'REJECTED'
        : 'PENDING';

  return {
    id: String(raw?.id || docId),
    orderNo: String(raw?.orderNo || docId.slice(-10).toUpperCase()),
    userId,
    uid: userId,
    numericUid: String(raw?.numericUid || matched?.numericUid || '-'),
    nickname: String(raw?.nickname || matched?.nickname || 'Player'),
    country,
    currency,
    method: androidMethodToLocal(androidMethod),
    amount: round2(numOr(raw?.amount, 0)),
    ...(raw?.usdAmount !== undefined ? { usdAmount: round2(numOr(raw.usdAmount, 0)) } : {}),
    accountNumber: String(raw?.accountNumber || raw?.walletAddress || '-'),
    ...(raw?.accountMeta ? { accountMeta: String(raw.accountMeta) } : {}),
    status,
    ...(raw?.adminNote ? { adminNote: String(raw.adminNote) } : {}),
    createdAt: safeToDate(raw?.createdAt).toISOString(),
    updatedAt: safeToDate(raw?.updatedAt ?? raw?.createdAt).toISOString(),
  };
}

export function normalizeTransaction(
  docId: string,
  raw: Record<string, unknown>,
  fallbackCountry: CountryCode = 'BD'
): WalletTransaction {
  const userId = String(raw?.userId || raw?.uid || '');
  const country: CountryCode = raw?.country === 'IN' ? 'IN' : raw?.country === 'BD' ? 'BD' : fallbackCountry;
  const currency = country === 'IN' ? 'INR' : 'BDT';
  const type = String(raw?.type || 'OTHER').toUpperCase();
  const rawAmt = numOr(raw?.amount, 0);
  const dirUpper = String(raw?.direction || '').toUpperCase();
  const isDebit =
    dirUpper === 'DEBIT' ||
    rawAmt < 0 ||
    type === 'WITHDRAWAL' ||
    type === 'WITHDRAW' ||
    type === 'BET_STAKE' ||
    type === 'BET' ||
    type === 'ADMIN_DEBIT' ||
    type === 'VAULT_IN';

  const signedAmount = isDebit ? -Math.abs(rawAmt) : Math.abs(rawAmt);
  const note = String(raw?.note || raw?.title || type.replace(/_/g, ' '));

  return {
    id: String(raw?.id || docId),
    userId,
    uid: userId,
    numericUid: String(raw?.numericUid || ''),
    country,
    currency,
    type,
    direction: isDebit ? 'DEBIT' : 'CREDIT',
    amount: round2(signedAmount),
    balanceBefore: round2(numOr(raw?.balanceBefore, 0)),
    balanceAfter: round2(numOr(raw?.balanceAfter, 0)),
    title: note,
    note,
    referenceId: raw?.referenceId ? String(raw.referenceId) : raw?.refId ? String(raw.refId) : undefined,
    refId: raw?.referenceId ? String(raw.referenceId) : raw?.refId ? String(raw.refId) : undefined,
    createdAt: safeToDate(raw?.createdAt).toISOString(),
  };
}

export function normalizeServiceRequest(
  docId: string,
  raw: Record<string, unknown>,
  usersById?: Record<string, UserProfile>
): SupportRequest {
  const userId = String(raw?.userId || raw?.uid || '');
  const matched = usersById?.[userId];
  const country: CountryCode = raw?.country === 'IN' || matched?.country === 'IN' ? 'IN' : 'BD';
  const statusUpper = String(raw?.status || 'PENDING').toUpperCase();
  const status: SupportRequest['status'] =
    statusUpper === 'RESOLVED' || statusUpper === 'APPROVED'
      ? 'RESOLVED'
      : statusUpper === 'REJECTED'
        ? 'REJECTED'
        : 'PENDING';

  return {
    id: String(raw?.id || docId),
    userId,
    uid: userId,
    numericUid: String(raw?.numericUid || matched?.numericUid || '-'),
    nickname: String(raw?.nickname || matched?.nickname || 'Player'),
    country,
    category: String(raw?.category || 'general'),
    subject: String(raw?.subject || 'Support Request'),
    message: String(raw?.message || ''),
    ...(raw?.orderNo ? { orderNo: String(raw.orderNo) } : {}),
    ...(raw?.screenshotDataUrl ? { screenshotDataUrl: String(raw.screenshotDataUrl) } : {}),
    status,
    ...(raw?.adminReply ? { adminReply: String(raw.adminReply) } : {}),
    createdAt: safeToDate(raw?.createdAt).toISOString(),
    updatedAt: safeToDate(raw?.updatedAt ?? raw?.createdAt).toISOString(),
  };
}

export function normalizeAdminLog(docId: string, raw: Record<string, unknown>): AdminLogDoc & AuditLog {
  const action = String(raw?.action || 'ADMIN_ACTION');
  const details = String(raw?.details || '');
  const targetId = String(raw?.targetId || '-');
  const countryRaw = String(raw?.country || 'ALL').toUpperCase();
  const country: 'ALL' | CountryCode = countryRaw === 'BD' ? 'BD' : countryRaw === 'IN' ? 'IN' : 'ALL';
  return {
    id: docId,
    adminUid: String(raw?.adminUid || ''),
    adminEmail: String(raw?.adminEmail || ''),
    action,
    targetType: raw?.targetType ? String(raw.targetType) : undefined,
    targetId,
    country,
    details,
    createdAt: safeToDate(raw?.createdAt).toISOString(),
  };
}

export function normalizeGiftCode(docId: string, raw: Record<string, unknown>): PromoCode {
  const code = String(raw?.code || docId).toUpperCase();
  const countryRaw = String(raw?.country || 'ALL').toUpperCase();
  const country: 'ALL' | 'BD' | 'IN' = countryRaw === 'BD' ? 'BD' : countryRaw === 'IN' ? 'IN' : 'ALL';
  const amountBD = numOr(raw?.amountBD ?? raw?.rewardAmount ?? raw?.amount, 0);
  const amountIN = numOr(raw?.amountIN ?? raw?.rewardAmountIn ?? raw?.rewardAmount ?? raw?.amount, amountBD);
  return {
    code,
    amountBD,
    amountIN,
    country,
    maxUses: Math.max(1, Math.trunc(numOr(raw?.maxUses, 100))),
    usedCount: Math.max(0, Math.trunc(numOr(raw?.usedCount, 0))),
    active: raw?.active !== false && raw?.enabled !== false,
    createdAt: safeToDate(raw?.createdAt).toISOString(),
  };
}

export function normalizeShowcaseEntry(
  docId: string,
  raw: Record<string, unknown>,
  defaultCategory: 'winning_info' | 'earnings_rank'
): WinningShowcaseItem {
  const cat =
    raw?.category === 'earnings_rank' || raw?.category === 'winning_info'
      ? raw.category
      : defaultCategory;
  return {
    id: String(raw?.id || docId),
    category: cat,
    displayName: String(raw?.accountName || raw?.displayName || raw?.nickname || raw?.playerName || 'Player'),
    market: String(raw?.market || raw?.gameCode || raw?.gameName || 'WinGo 30sec'),
    amount: round2(numOr(raw?.winningAmount ?? raw?.fullBalance ?? raw?.amount ?? raw?.earning ?? raw?.winAmount, 0)),
    country: raw?.country === 'IN' ? 'IN' : 'BD',
    rank: Math.max(1, Math.trunc(numOr(raw?.sortOrder ?? raw?.rank, 1))),
    active: raw?.enabled !== false && raw?.active !== false,
    createdAt: safeToDate(raw?.createdAt ?? raw?.updatedAt).toISOString(),
  };
}

function normalizeGameCodeValue(raw: unknown): WingoGameCode {
  const upper = String(raw || '').toUpperCase();
  if (upper === 'WINGO_1M' || upper.includes('1M')) return 'WINGO_1M';
  if (upper === 'WINGO_3M' || upper.includes('3M')) return 'WINGO_3M';
  if (upper === 'WINGO_5M' || upper.includes('5M')) return 'WINGO_5M';
  return 'WINGO_30S';
}

export function normalizeWinningFeedItem(docId: string, raw: Record<string, unknown>): WinningFeedDoc {
  const accountName = String(raw?.accountName || raw?.displayName || raw?.name || 'Mem***WIN').trim() || 'Mem***WIN';
  const avatarId = String(raw?.avatarId || raw?.avatarUrl || 'avatar://preset_1').trim() || 'avatar://preset_1';
  const vipLevel = intRange(raw?.vipLevel, 1, 1, 10);
  const gameCode = normalizeGameCodeValue(raw?.gameCode || raw?.market);
  const winningAmount = Math.max(0.01, round2(numOr(raw?.winningAmount ?? raw?.amount, 100)));
  const enabled = typeof raw?.enabled === 'boolean' ? raw.enabled : raw?.active !== false;
  const sortOrder = intRange(raw?.sortOrder ?? raw?.rank, 0, 0, 10000);
  const createdAt = safeToDate(raw?.createdAt ?? raw?.updatedAt).toISOString();
  const updatedAt = safeToDate(raw?.updatedAt ?? raw?.createdAt).toISOString();

  return {
    id: docId,
    accountName,
    avatarId,
    vipLevel,
    gameCode,
    winningAmount,
    enabled,
    sortOrder,
    createdAt,
    updatedAt,
  };
}

export function buildWinningFeedPayload(
  input: {
    accountName: string;
    avatarId: string;
    vipLevel: number;
    gameCode: WingoGameCode;
    winningAmount: number;
    enabled: boolean;
    sortOrder: number;
  },
  isCreate: boolean
): Record<string, string | number | boolean | FieldValue> {
  const accountName = String(input.accountName || '').trim();
  if (!accountName) {
    throw new Error('Account name is required.');
  }
  const winningAmount = round2(Number(input.winningAmount));
  if (!Number.isFinite(winningAmount) || winningAmount <= 0) {
    throw new Error('Winning amount must be greater than 0.');
  }

  const payload: Record<string, string | number | boolean | FieldValue> = {
    accountName,
    avatarId: String(input.avatarId || 'avatar://preset_1').trim() || 'avatar://preset_1',
    vipLevel: intRange(input.vipLevel, 1, 1, 10),
    gameCode: normalizeGameCodeValue(input.gameCode),
    winningAmount,
    enabled: Boolean(input.enabled),
    sortOrder: intRange(input.sortOrder, 0, 0, 10000),
    updatedAt: serverTimestamp(),
  };

  if (isCreate) {
    payload.createdAt = serverTimestamp();
  }

  return payload;
}

export function normalizeLeaderboardEntry(docId: string, raw: Record<string, unknown>): LeaderboardDoc {
  const userId = String(raw?.userId || docId).trim() || docId;
  const displayName = String(raw?.displayName || raw?.accountName || raw?.nickname || 'Player').trim() || 'Player';
  const avatarUrl = String(raw?.avatarUrl || raw?.avatarId || 'avatar://preset_1').trim() || 'avatar://preset_1';
  const vipLevel = intRange(raw?.vipLevel, 0, 0, 10);
  const dateKeyRaw = String(raw?.dateKey || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(dateKeyRaw) ? dateKeyRaw : new Date().toISOString().slice(0, 10);
  const todayTradeVolume = Math.max(0, round2(numOr(raw?.todayTradeVolume, 0)));
  const todayProfit = round2(numOr(raw?.todayProfit, 0));
  const fullBalance = Math.max(0, round2(numOr(raw?.fullBalance ?? raw?.amount, 0)));
  const updatedAt = safeToDate(raw?.updatedAt ?? raw?.createdAt).toISOString();

  return {
    id: docId,
    userId,
    displayName,
    avatarUrl,
    vipLevel,
    dateKey,
    todayTradeVolume,
    todayProfit,
    fullBalance,
    updatedAt,
  };
}

/**
 * Strictly builds `leaderboard/{userId}` payload per Android Firestore rules.
 * NEVER includes `createdAt`.
 */
export function buildLeaderboardPayload(input: {
  userId: string;
  displayName: string;
  avatarUrl: string;
  vipLevel: number;
  dateKey: string;
  todayTradeVolume: number;
  todayProfit: number;
  fullBalance: number;
}): Record<string, string | number | FieldValue> {
  const userId = String(input.userId || '').trim();
  const displayName = String(input.displayName || '').trim();
  if (!userId) throw new Error('User ID is required for leaderboard entry.');
  if (!displayName) throw new Error('Display name is required for leaderboard entry.');
  const dateKey = String(input.dateKey || new Date().toISOString().slice(0, 10)).trim();
  if (dateKey.length !== 10) throw new Error('dateKey must be YYYY-MM-DD (10 chars).');

  const todayTradeVolume = Math.max(0, round2(Number(input.todayTradeVolume) || 0));
  const todayProfit = round2(Number(input.todayProfit) || 0);
  const fullBalance = Math.max(0, round2(Number(input.fullBalance) || 0));

  return {
    userId,
    displayName,
    avatarUrl: String(input.avatarUrl || 'avatar://preset_1').trim() || 'avatar://preset_1',
    vipLevel: intRange(input.vipLevel, 0, 0, 10),
    dateKey,
    todayTradeVolume,
    todayProfit,
    fullBalance,
    updatedAt: serverTimestamp(),
  };
}
