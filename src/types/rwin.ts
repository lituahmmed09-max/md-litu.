export type CountryCode = 'BD' | 'IN';
export type CurrencyCode = 'BDT' | 'INR';
export type LanguageCode = 'EN' | 'BN' | 'HI';
export type UserRole = 'user' | 'SUPER_ADMIN';
export type UserStatus = 'active' | 'suspended';
export type WingoInterval = '30s' | '1m' | '3m' | '5m';
export type WingoColor = 'GREEN' | 'RED' | 'VIOLET';
export type WingoSize = 'BIG' | 'SMALL';
export type PaymentMethod = 'bkash' | 'nagad' | 'upi' | 'bank' | 'usdt';

export interface SavedPayoutAccount {
  id: string;
  method: PaymentMethod;
  accountNumber: string;
  accountMeta?: string;
  createdAt: string;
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
  referredByUid?: string;
  referredByCode?: string;
  referralChain?: string[];
  balance: number;
  vaultBalance: number;
  turnoverRequired: number;
  totalDeposit?: number;
  totalWithdraw?: number;
  totalBet?: number;
  vipLevel: number;
  dailyCheckInLastDate?: string;
  dailyCheckInStreak?: number;
  todayWithdrawDate?: string;
  todayWithdrawCount?: number;
  savedAccounts?: SavedPayoutAccount[];
  createdAt: string;
  updatedAt: string;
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
  referrerUid: string;
  referredUid: string;
  referredNumericUid: string;
  referredNickname: string;
  country: CountryCode;
  vipLevel: number;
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
  method: PaymentMethod;
  label: string;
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
  interval: WingoInterval;
  periodId: string;
  status: 'open' | 'locked' | 'settled';
  lockedByOwner: boolean;
  number: number;
  size: WingoSize;
  colors: WingoColor[];
  settledAt?: string;
  updatedAt: string;
}

export interface BetOrder {
  id: string;
  uid: string;
  numericUid: string;
  nickname: string;
  country: CountryCode;
  currency: CurrencyCode;
  interval: WingoInterval;
  periodId: string;
  roundId: string;
  betType: 'COLOR' | 'SIZE' | 'NUMBER';
  selection: string;
  amount: number;
  fee: number;
  contractAmount: number;
  multiplier: number;
  status: 'pending' | 'won' | 'lost';
  payout: number;
  resultNumber?: number;
  resultSize?: WingoSize;
  resultColors?: WingoColor[];
  createdAt: string;
  settledAt?: string;
}

export interface DepositOrder {
  id: string;
  orderNo: string;
  uid: string;
  numericUid: string;
  nickname: string;
  country: CountryCode;
  currency: CurrencyCode;
  method: PaymentMethod;
  amount: number;
  usdAmount?: number;
  txId: string;
  receiptDataUrl?: string;
  status: 'pending' | 'approved' | 'rejected';
  creditedAmount?: number;
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WithdrawalOrder {
  id: string;
  orderNo: string;
  uid: string;
  numericUid: string;
  nickname: string;
  country: CountryCode;
  currency: CurrencyCode;
  method: PaymentMethod;
  amount: number;
  usdAmount?: number;
  accountNumber: string;
  accountMeta?: string;
  status: 'pending' | 'paid' | 'rejected';
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WalletTransaction {
  id: string;
  uid: string;
  numericUid: string;
  country: CountryCode;
  currency: CurrencyCode;
  type:
    | 'deposit'
    | 'withdraw'
    | 'withdraw_refund'
    | 'bet'
    | 'win'
    | 'daily_reward'
    | 'promo_code'
    | 'vault_in'
    | 'vault_out'
    | 'commission'
    | 'admin_adjust';
  amount: number;
  balanceAfter: number;
  title: string;
  refId?: string;
  createdAt: string;
}

export interface PromoCode {
  code: string;
  amountBD: number;
  amountIN: number;
  country: 'ALL' | 'BD' | 'IN';
  maxUses: number;
  usedCount: number;
  active: boolean;
  createdAt: string;
}

export interface PromotionItem {
  id: string;
  title: string;
  subtitle: string;
  country: 'ALL' | 'BD' | 'IN';
  active: boolean;
  createdAt: string;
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
  uid: string;
  numericUid: string;
  nickname: string;
  country: CountryCode;
  category: 'deposit_issue' | 'withdraw_issue' | 'wallet_modify' | 'general';
  subject: string;
  message: string;
  orderNo?: string;
  screenshotDataUrl?: string;
  status: 'pending' | 'resolved' | 'rejected';
  adminReply?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  adminUid: string;
  adminEmail: string;
  action: string;
  targetId: string;
  country: 'ALL' | 'BD' | 'IN';
  details: string;
  createdAt: string;
}
