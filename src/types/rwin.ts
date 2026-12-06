export type CountryCode = 'BD' | 'IN';
export type CurrencyCode = 'BDT' | 'INR';
export type LanguageCode = 'EN' | 'BN' | 'HI';
export type UserRole = 'user' | 'SUPER_ADMIN';
export type UserStatus = 'active' | 'suspended';
export type WingoInterval = '30s' | '1m' | '3m' | '5m';
export type WingoGameCode = 'WINGO_30S' | 'WINGO_1M' | 'WINGO_3M' | 'WINGO_5M';
export type WingoColor = 'GREEN' | 'RED' | 'VIOLET';
export type WingoSize = 'BIG' | 'SMALL';
export type PaymentMethod = 'bkash' | 'nagad' | 'upi' | 'bank' | 'usdt';
export type AndroidPaymentMethod = 'NAGAD' | 'BKASH' | 'UPI' | 'BANK' | 'USDT';

export interface SavedPayoutAccount {
  id: string;
  method: PaymentMethod;
  accountNumber: string;
  accountMeta?: string;
  createdAt: string;
}

export interface WithdrawalAccountDoc {
  id: string;
  method: AndroidPaymentMethod;
  accountNumber: string;
  accountLabel: string;
  createdAt: string;
}

export interface WalletDoc {
  userId: string;
  availableBalance: number;
  lockedBalance: number;
  vaultBalance: number;
  totalBalance: number;
  totalDeposit: number;
  totalWithdrawal: number;
  totalProfit: number;
  totalLoss: number;
  totalBetVolume: number;
  withdrawTurnoverRequired: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface AppConfigDoc {
  platformName: string;
  announcement: string;
  supportContact: string;
  defaultLanguage: LanguageCode;
  realMoneyEnabled: boolean;
  demoModeBanner: string;
  usdtWalletSubtitle: string;
  walletAllowBkash: boolean;
  walletAllowNagad: boolean;
  walletAllowUsdt: boolean;
  walletAllowUpi: boolean;
  walletAllowBank: boolean;
  usdtDepositRate: number;
  usdtWithdrawRate: number;
  bkashMinWithdraw: number;
  bkashMaxWithdraw: number;
  nagadMinWithdraw: number;
  nagadMaxWithdraw: number;
  usdtMinWithdraw: number;
  usdtMaxWithdraw: number;
  usdtInrDepositRate: number;
  usdtInrWithdrawRate: number;
  upiMinWithdraw: number;
  upiMaxWithdraw: number;
  bankMinWithdraw: number;
  bankMaxWithdraw: number;
  usdtInrMinWithdraw: number;
  usdtInrMaxWithdraw: number;
  dailyRewardBd: number;
  dailyRewardIn: number;
  dailyRewardStepBd: number;
  dailyRewardStepIn: number;
  maxMobileWalletsPerUser: number;
  maxUsdtWalletsPerUser: number;
  maxIndiaWalletsPerUser: number;
  dailyWithdrawLimitBd: number;
  dailyWithdrawLimitIn: number;
  updatedAt?: string;
}

export interface PaymentMethodDoc {
  id: string;
  method: AndroidPaymentMethod;
  country: 'BD' | 'IN' | 'ALL';
  channel: string;
  accountNumber: string;
  instructions: string;
  minDeposit: number;
  maxDeposit: number;
  enabled: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface RoundOverrideDoc {
  id: string;
  roundId: string;
  gameCode: WingoGameCode;
  periodId: string;
  winningNumber: number;
  sizeResult: WingoSize;
  colorResult: 'GREEN' | 'RED' | 'GREEN_VIOLET' | 'RED_VIOLET';
  setByAdminUid?: string;
  updatedAt?: string;
}

export interface GameResultDoc {
  id: string;
  roundId: string;
  gameCode: WingoGameCode;
  periodId: string;
  winningNumber: number;
  sizeResult: WingoSize;
  colorResult: 'GREEN' | 'RED' | 'GREEN_VIOLET' | 'RED_VIOLET';
  source?: string;
  proofHash?: string;
  settledAt?: string;
  updatedAt?: string;
}

export interface AdminLogDoc {
  id: string;
  adminUid: string;
  adminEmail: string;
  action: string;
  targetType?: string;
  targetId: string;
  details: string;
  createdAt: string;
}

export interface GiftCodeDoc {
  id: string;
  code: string;
  amountBD: number;
  amountIN: number;
  country: 'ALL' | 'BD' | 'IN';
  maxUses: number;
  usedCount: number;
  active: boolean;
  createdAt: string;
}

export interface WinningFeedDoc {
  id: string;
  accountName: string;
  avatarId: string;
  vipLevel: number;
  gameCode: WingoGameCode;
  winningAmount: number;
  enabled: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface LeaderboardDoc {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string;
  vipLevel: number;
  dateKey: string;
  todayTradeVolume: number;
  todayProfit: number;
  fullBalance: number;
  updatedAt: string;
}

export interface ServiceRequestDoc {
  id: string;
  userId: string;
  numericUid: string;
  nickname: string;
  country: CountryCode;
  category: string;
  subject: string;
  message: string;
  orderNo?: string;
  screenshotDataUrl?: string;
  status: 'PENDING' | 'RESOLVED' | 'REJECTED';
  adminReply?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserProfile {
  uid: string;
  numericUid: string;
  email: string;
  nickname: string;
  avatarUrl?: string;
  country: CountryCode;
  currency: CurrencyCode;
  language?: LanguageCode;
  role: UserRole;
  status: UserStatus;
  inviteCode: string;
  referredBy?: string;
  referredByUid?: string;
  referredByCode?: string;
  referralChain?: string[];
  profileCompleted?: boolean;
  balance: number;
  lockedBalance?: number;
  vaultBalance: number;
  totalBalance?: number;
  turnoverRequired: number;
  totalDeposit?: number;
  totalWithdraw?: number;
  totalBet?: number;
  totalProfit?: number;
  vipLevel: number;
  dailyCheckInLastDate?: string;
  dailyCheckInStreak?: number;
  todayWithdrawDate?: string;
  todayWithdrawCount?: number;
  lockedWalletFullName?: string;
  walletNameChangeAllowed?: boolean;
  savedAccounts?: SavedPayoutAccount[];
  createdAt: string;
  updatedAt: string;
}

export interface NotificationDoc {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: string;
  read: boolean;
  createdAt: string;
}

export interface InviteCodeRecord {
  code: string;
  ownerUid: string;
  ownerNumericUid: string;
  referralChain?: string[];
  active: boolean;
  createdAt: string;
}

export interface ReferralRecord {
  id: string;
  referrerId?: string;
  referrerUid: string;
  referredUserId?: string;
  referredUid: string;
  referredNumericUid: string;
  referredDisplayName?: string;
  referredNickname: string;
  country: CountryCode;
  vipLevel: number;
  tier?: number;
  totalCommission: number;
  createdAt: string;
}

export interface CommissionRecord {
  id: string;
  referrerUid: string;
  referredUid: string;
  referredNumericUid: string;
  country: CountryCode;
  currency: CurrencyCode;
  tier: 1 | 2 | 3;
  betAmount: number;
  amount: number;
  status: 'pending' | 'claimed';
  createdAt: string;
  claimedAt?: string;
}

export interface PaymentChannelConfig {
  docId?: string;
  method: PaymentMethod;
  androidMethod: AndroidPaymentMethod;
  label: string;
  channel: string;
  country: 'BD' | 'IN' | 'ALL';
  enabled: boolean;
  accountNumber: string;
  accountName: string;
  extraInfo?: string;
  minDeposit: number;
  maxDeposit: number;
  minWithdraw: number;
  maxWithdraw: number;
}

export interface PlatformCountryConfig {
  id: CountryCode;
  country: CountryCode;
  currency: CurrencyCode;
  currencySymbol: '৳' | '₹';
  usdtDepositRate: number;
  usdtWithdrawRate: number;
  dailyRewardBase: number;
  dailyRewardStreakIncrement: number;
  maxDailyWithdrawals: number;
  channels: PaymentChannelConfig[];
  updatedAt: string;
}

export interface PlatformGlobalConfig {
  id: 'global';
  announcement: string;
  announcementBn: string;
  announcementHi: string;
  multipliers: {
    green: number;
    red: number;
    violet: number;
    greenViolet: number;
    redViolet: number;
    big: number;
    small: number;
    number: number;
  };
  commissionRates: {
    tier1: number;
    tier2: number;
    tier3: number;
  };
  updatedAt: string;
}

export interface WingoRound {
  id: string;
  gameCode: WingoGameCode;
  interval: WingoInterval;
  periodId: string;
  status: 'open' | 'locked' | 'settled';
  lockedByOwner: boolean;
  number: number;
  size: WingoSize;
  colors: WingoColor[];
  colorResult?: 'GREEN' | 'RED' | 'GREEN_VIOLET' | 'RED_VIOLET';
  source?: string;
  proofHash?: string;
  settledAt?: string;
  updatedAt: string;
}

export interface BetOrder {
  id: string;
  userId: string;
  uid: string;
  numericUid: string;
  nickname: string;
  country: CountryCode;
  currency: CurrencyCode;
  gameCode: WingoGameCode;
  interval: WingoInterval;
  periodId: string;
  roundId: string;
  betType: string;
  selection: string;
  baseAmount: number;
  multiplier: number;
  stakeAmount: number;
  amount: number;
  fee: number;
  contractAmount: number;
  payoutRate: number;
  potentialGrossPayout: number;
  grossPayout: number;
  netProfit: number;
  status: 'PENDING' | 'WON' | 'LOST';
  settled: boolean;
  payout: number;
  winningNumber?: number;
  winningSize?: WingoSize;
  winningColor?: string;
  resultNumber?: number;
  resultSize?: WingoSize;
  resultColors?: WingoColor[];
  createdAt: string;
  updatedAt?: string;
  settledAt?: string;
}

export interface DepositOrder {
  id: string;
  orderNo: string;
  userId: string;
  uid: string;
  numericUid: string;
  nickname: string;
  country: CountryCode;
  currency: CurrencyCode;
  method: PaymentMethod;
  channel?: string;
  amount: number;
  usdAmount?: number;
  exchangeRate?: number;
  txId: string;
  receiptSummary?: string;
  receiptDataUrl?: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  creditedAmount?: number;
  adminNote?: string;
  processedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WithdrawalOrder {
  id: string;
  orderNo: string;
  userId: string;
  uid: string;
  numericUid: string;
  nickname: string;
  country: CountryCode;
  currency: CurrencyCode;
  method: PaymentMethod;
  amount: number;
  usdAmount?: number;
  exchangeRate?: number;
  accountNumber: string;
  accountMeta?: string;
  status: 'PENDING' | 'PAID' | 'REJECTED';
  adminNote?: string;
  processedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WalletTransaction {
  id: string;
  userId: string;
  uid: string;
  numericUid: string;
  country: CountryCode;
  currency: CurrencyCode;
  type: string;
  direction: 'CREDIT' | 'DEBIT' | 'INFO';
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  title: string;
  note?: string;
  referenceId?: string;
  refId?: string;
  createdAt: string;
}

export interface PromoCode {
  code: string;
  rewardAmount?: number;
  amountBD: number;
  amountIN: number;
  country: 'ALL' | 'BD' | 'IN';
  maxUses: number;
  usedCount: number;
  active: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface PromotionItem {
  id: string;
  title: string;
  subtitle: string;
  category?: string;
  rewardAmount?: number;
  minBetRequired?: number;
  details?: string;
  country: 'ALL' | 'BD' | 'IN';
  active: boolean;
  enabled?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface WinningShowcaseItem {
  id: string;
  category: 'winning_info' | 'earnings_rank';
  displayName: string;
  market: string;
  amount: number;
  country: CountryCode;
  rank: number;
  active: boolean;
  createdAt: string;
}

export interface SupportRequest {
  id: string;
  userId: string;
  uid: string;
  numericUid: string;
  nickname: string;
  country: CountryCode;
  category: string;
  subject: string;
  message: string;
  orderNo?: string;
  screenshotDataUrl?: string;
  status: 'PENDING' | 'RESOLVED' | 'REJECTED';
  adminReply?: string;
  processedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  adminUid: string;
  adminEmail: string;
  action: string;
  targetType?: string;
  targetId: string;
  country: 'ALL' | 'BD' | 'IN';
  details: string;
  createdAt: string;
}
