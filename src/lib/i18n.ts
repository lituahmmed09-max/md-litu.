import type { CountryCode, LanguageCode } from '../types/rwin';

type TranslationDict = {
  appTagline: string;
  login: string;
  register: string;
  gmailLabel: string;
  gmailPlaceholder: string;
  passwordLabel: string;
  passwordPlaceholder: string;
  confirmPasswordLabel: string;
  rememberPassword: string;
  forgotPassword: string;
  countryLabel: string;
  inviteCodeLabel: string;
  inviteCodePlaceholder: string;
  privacyAgreement: string;
  home: string;
  wingo: string;
  wallet: string;
  promo: string;
  account: string;
  ownerPanel: string;
  totalBalance: string;
  deposit: string;
  withdraw: string;
  dailyReward: string;
  safeVault: string;
  giftCode: string;
  customerService: string;
  winningInfo: string;
  todaysEarnings: string;
  period: string;
  timeRemaining: string;
  green: string;
  violet: string;
  red: string;
  big: string;
  small: string;
  gameHistory: string;
  chart: string;
  myHistory: string;
  placeTrade: string;
  betLocked: string;
  settings: string;
  changeAvatar: string;
  editNickname: string;
  changePassword: string;
  language: string;
  logout: string;
  directRefer: string;
  teamSize: string;
  totalCommission: string;
  commissionHistory: string;
  vipPrivileges: string;
};

const EN: TranslationDict = {
  appTagline: 'Live WinGo color & number trading',
  login: 'Log in',
  register: 'Register',
  gmailLabel: 'Gmail',
  gmailPlaceholder: 'Enter your Gmail address',
  passwordLabel: 'Password',
  passwordPlaceholder: 'Minimum 6 characters',
  confirmPasswordLabel: 'Confirm password',
  rememberPassword: 'Remember password',
  forgotPassword: 'Forgot / Set Password?',
  countryLabel: 'Country & Currency',
  inviteCodeLabel: 'Invite code',
  inviteCodePlaceholder: 'Enter invitation code',
  privacyAgreement: 'I agree to the RWIN Terms & Privacy Policy',
  home: 'Home',
  wingo: 'WinGo',
  wallet: 'Wallet',
  promo: 'Agency',
  account: 'Account',
  ownerPanel: 'Owner Console',
  totalBalance: 'Main Wallet Balance',
  deposit: 'Deposit',
  withdraw: 'Withdraw',
  dailyReward: 'Daily Reward',
  safeVault: 'Safe Vault',
  giftCode: 'Gift Code',
  customerService: 'Support',
  winningInfo: 'Winning Information',
  todaysEarnings: "Today's Earnings Chart",
  period: 'Period',
  timeRemaining: 'Time Remaining',
  green: 'Green',
  violet: 'Violet',
  red: 'Red',
  big: 'Big',
  small: 'Small',
  gameHistory: 'Game History',
  chart: 'Chart',
  myHistory: 'My History',
  placeTrade: 'Confirm Trade',
  betLocked: 'Round Locked',
  settings: 'Settings',
  changeAvatar: 'Change Avatar / Logo',
  editNickname: 'Edit Nickname',
  changePassword: 'Change Login Password',
  language: 'Language',
  logout: 'Sign Out',
  directRefer: 'Direct Refer',
  teamSize: 'Team Size',
  totalCommission: 'Total Commission',
  commissionHistory: 'Commission History',
  vipPrivileges: 'VIP 0–10 Privileges',
};

const BN: TranslationDict = {
  appTagline: 'লাইভ WinGo কালার ও নাম্বার ট্রেডিং',
  login: 'লগ ইন',
  register: 'রেজিস্টার',
  gmailLabel: 'জিমেইল',
  gmailPlaceholder: 'আপনার জিমেইল ঠিকানা লিখুন',
  passwordLabel: 'পাসওয়ার্ড',
  passwordPlaceholder: 'সর্বনিম্ন ৬ অক্ষর',
  confirmPasswordLabel: 'পাসওয়ার্ড নিশ্চিত করুন',
  rememberPassword: 'পাসওয়ার্ড মনে রাখুন',
  forgotPassword: 'পাসওয়ার্ড ভুলে গেছেন / রিসেট?',
  countryLabel: 'দেশ ও মুদ্রা',
  inviteCodeLabel: 'ইনভাইট কোড',
  inviteCodePlaceholder: 'ইনভাইট কোড লিখুন',
  privacyAgreement: 'আমি RWIN শর্তাবলী ও গোপনীয়তা নীতিতে সম্মত',
  home: 'হোম',
  wingo: 'WinGo',
  wallet: 'ওয়ালেট',
  promo: 'এজেন্সি',
  account: 'অ্যাকাউন্ট',
  ownerPanel: 'ওনার কনসোল',
  totalBalance: 'মেইন ওয়ালেট ব্যালেন্স',
  deposit: 'ডিপোজিট',
  withdraw: 'উইথড্র',
  dailyReward: 'দৈনিক পুরস্কার',
  safeVault: 'সেফ ভল্ট',
  giftCode: 'গিফট কোড',
  customerService: 'সাপোর্ট',
  winningInfo: 'বিজয়ী তথ্য',
  todaysEarnings: 'আজকের আয়ের তালিকা',
  period: 'পিরিয়ড',
  timeRemaining: 'বাকি সময়',
  green: 'সবুজ',
  violet: 'বেগুনি',
  red: 'লাল',
  big: 'বড়',
  small: 'ছোট',
  gameHistory: 'গেম ইতিহাস',
  chart: 'চার্ট',
  myHistory: 'আমার ইতিহাস',
  placeTrade: 'ট্রেড নিশ্চিত করুন',
  betLocked: 'রাউন্ড লক',
  settings: 'সেটিংস',
  changeAvatar: 'অ্যাভাটার / লোগো পরিবর্তন',
  editNickname: 'নিকনেম পরিবর্তন',
  changePassword: 'লগইন পাসওয়ার্ড পরিবর্তন',
  language: 'ভাষা',
  logout: 'সাইন আউট',
  directRefer: 'সরাসরি রেফার',
  teamSize: 'টিম সংখ্যা',
  totalCommission: 'মোট কমিশন',
  commissionHistory: 'কমিশনের ইতিহাস',
  vipPrivileges: 'VIP ০–১০ সুবিধা',
};

const HI: TranslationDict = {
  appTagline: 'लाइव WinGo कलर और नंबर ट्रेडिंग',
  login: 'लॉग इन',
  register: 'पंजीकरण',
  gmailLabel: 'जीमेल',
  gmailPlaceholder: 'अपना जीमेल पता दर्ज करें',
  passwordLabel: 'पासवर्ड',
  passwordPlaceholder: 'न्यूनतम 6 अक्षर',
  confirmPasswordLabel: 'पासवर्ड की पुष्टि करें',
  rememberPassword: 'पासवर्ड याद रखें',
  forgotPassword: 'पासवर्ड भूल गए / रीसेट करें?',
  countryLabel: 'देश और मुद्रा',
  inviteCodeLabel: 'आमंत्रण कोड',
  inviteCodePlaceholder: 'आमंत्रण कोड दर्ज करें',
  privacyAgreement: 'मैं RWIN नियम और गोपनीयता नीति से सहमत हूँ',
  home: 'होम',
  wingo: 'WinGo',
  wallet: 'वॉलेट',
  promo: 'एजेंसी',
  account: 'खाता',
  ownerPanel: 'ओनर कंसोल',
  totalBalance: 'मुख्य वॉलेट बैलेंस',
  deposit: 'जमा करें',
  withdraw: 'निकासी',
  dailyReward: 'दैनिक इनाम',
  safeVault: 'सेफ वॉल्ट',
  giftCode: 'गिफ्ट कोड',
  customerService: 'सहायता',
  winningInfo: 'विजेता जानकारी',
  todaysEarnings: 'आज की कमाई चार्ट',
  period: 'पीरियड',
  timeRemaining: 'शेष समय',
  green: 'हरा',
  violet: 'बैंगनी',
  red: 'लाल',
  big: 'बड़ा',
  small: 'छोटा',
  gameHistory: 'गेम इतिहास',
  chart: 'चार्ट',
  myHistory: 'मेरा इतिहास',
  placeTrade: 'ट्रेड की पुष्टि करें',
  betLocked: 'राउंड लॉक',
  settings: 'सेटिंग्स',
  changeAvatar: 'अवतार / लोगो बदलें',
  editNickname: 'उपनाम बदलें',
  changePassword: 'लॉगिन पासवर्ड बदलें',
  language: 'भाषा',
  logout: 'साइन आउट',
  directRefer: 'डायरेक्ट रेफर',
  teamSize: 'टीम संख्या',
  totalCommission: 'कुल कमीशन',
  commissionHistory: 'कमीशन इतिहास',
  vipPrivileges: 'VIP 0–10 लाभ',
};

export function getTranslations(lang: LanguageCode): TranslationDict {
  if (lang === 'BN') return BN;
  if (lang === 'HI') return HI;
  return EN;
}

export function getSecondaryLanguageForCountry(country: CountryCode): { code: LanguageCode; label: string } {
  return country === 'BD' ? { code: 'BN', label: 'বাংলা' } : { code: 'HI', label: 'हिन्दी' };
}
