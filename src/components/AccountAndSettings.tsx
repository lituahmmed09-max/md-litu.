import React, { useEffect, useState } from 'react';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  linkWithPopup,
  reauthenticateWithCredential,
  unlink,
  updatePassword,
} from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Bell,
  BookOpen,
  Check,
  ChevronRight,
  Copy,
  Crown,
  Gift,
  Globe,
  Headphones,
  History,
  Info,
  Landmark,
  Lock,
  LogOut,
  Megaphone,
  MessageSquare,
  Receipt,
  RefreshCw,
  Settings,
  Shield,
  Ticket,
  Upload,
  Vault,
  Wallet,
  X,
} from 'lucide-react';
import { auth, db, performExplicitSignOut } from '../lib/firebase';
import {
  AVATAR_PRESETS,
  formatCurrency,
  formatLocalTime,
  isOwnerAdminEmail,
  normalizeEmail,
  resolveAvatarUrl,
} from '../lib/constants';
import {
  compressImageToDataUrl,
  hashLoginPassword,
  normalizeServiceRequest,
  updateUserDocWithRepair,
} from '../lib/androidSync';
import { getSecondaryLanguageForCountry, getTranslations } from '../lib/i18n';
import type { LanguageCode, SupportRequest, UserProfile } from '../types/rwin';

interface AccountAndSettingsProps {
  user: UserProfile;
  language: LanguageCode;
  announcementText?: string;
  onChangeLanguage: (lang: LanguageCode) => void;
  onOpenOwnerConsole: () => void;
  onOpenWalletMode?: (mode: 'overview' | 'deposit' | 'withdraw' | 'ledger') => void;
  onOpenRewardsPanel?: (panel: 'daily' | 'vault' | 'gift') => void;
  onOpenActivitySubTab?: (sub: 'game' | 'bets' | 'ledger' | 'stats') => void;
  onOpenNotifications?: () => void;
  initialView?: 'overview' | 'support';
}

export const AccountAndSettings: React.FC<AccountAndSettingsProps> = ({
  user,
  language,
  announcementText,
  onChangeLanguage,
  onOpenOwnerConsole,
  onOpenWalletMode,
  onOpenRewardsPanel,
  onOpenActivitySubTab,
  onOpenNotifications,
  initialView = 'overview',
}) => {
  const t = getTranslations(language);
  const secondaryLang = getSecondaryLanguageForCountry(user.country);
  const activeEmail = user.email || auth.currentUser?.email || '';
  const isOwner =
    isOwnerAdminEmail(activeEmail) || user.role === 'SUPER_ADMIN';

  const [section, setSection] = useState<'overview' | 'settings' | 'support'>(initialView);
  const [infoModal, setInfoModal] = useState<'guide' | 'about' | 'announcement' | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (initialView === 'support') setSection('support');
  }, [initialView]);

  // Settings Center state
  const [nickname, setNickname] = useState(user.nickname || 'Player');
  const [selectedAvatar, setSelectedAvatar] = useState(user.avatarUrl || AVATAR_PRESETS[0].url);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [settingsMsg, setSettingsMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPass, setSavingPass] = useState(false);
  const [linkingGoogle, setLinkingGoogle] = useState(false);
  const [providerTick, setProviderTick] = useState(0);
  const [copiedUid, setCopiedUid] = useState(false);

  // Support ticket state
  const [supportCategory, setSupportCategory] = useState<string>('deposit_issue');
  const [supportSubject, setSupportSubject] = useState('');
  const [supportOrderNo, setSupportOrderNo] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportScreenshot, setSupportScreenshot] = useState('');
  const [supportBusy, setSupportBusy] = useState(false);
  const [supportMsg, setSupportMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [myTickets, setMyTickets] = useState<SupportRequest[]>([]);

  useEffect(() => {
    setNickname(user.nickname || 'Player');
    setSelectedAvatar(resolveAvatarUrl(user.avatarUrl || AVATAR_PRESETS[0].url));
  }, [user.avatarUrl, user.nickname]);

  useEffect(() => {
    setSettingsMsg(null);
    setSupportMsg(null);
  }, [section]);

  useEffect(() => {
    const uid = user?.uid;
    if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) return;
    let active = true;
    const unsub = onSnapshot(
      query(collection(db, 'serviceRequests'), where('userId', '==', uid)),
      (snap) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        setMyTickets(
          snap.docs
            .map((d) => normalizeServiceRequest(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        );
      },
      (err) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        console.warn('serviceRequests listener warning:', err);
      }
    );
    return () => {
      active = false;
      unsub();
    };
  }, [user?.uid]);

  const handleCopyUid = async () => {
    try {
      await navigator.clipboard.writeText(user.numericUid);
      setCopiedUid(true);
      window.setTimeout(() => setCopiedUid(false), 1500);
    } catch {
      // ignore
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nickname.trim();
    if (trimmed.length < 2 || trimmed.length > 40) {
      setSettingsMsg({ type: 'err', text: 'Nickname must be 2 to 40 characters.' });
      return;
    }
    setSavingProfile(true);
    setSettingsMsg(null);
    try {
      await updateUserDocWithRepair(
        user.uid,
        {
          displayName: trimmed,
          photoUrl: selectedAvatar,
          language,
          profileCompleted: true,
        },
        user.email
      );
      setSettingsMsg({ type: 'ok', text: 'Profile updated successfully.' });
    } catch (err) {
      setSettingsMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save profile.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsMsg(null);
    if (!auth.currentUser || !user.email) return;
    if (newPassword.length < 6) {
      setSettingsMsg({ type: 'err', text: 'New password must be at least 6 characters.' });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setSettingsMsg({ type: 'err', text: 'New passwords do not match.' });
      return;
    }

    setSavingPass(true);
    try {
      const cred = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(auth.currentUser, cred);
      await updatePassword(auth.currentUser, newPassword);
      const pwdHash = await hashLoginPassword(user.uid, newPassword);
      await updateUserDocWithRepair(
        user.uid,
        { loginPasswordHash: pwdHash },
        user.email
      );
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setSettingsMsg({ type: 'ok', text: 'Login password updated successfully.' });
    } catch (err: unknown) {
      setSettingsMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to change password.',
      });
    } finally {
      setSavingPass(false);
    }
  };

  const hasGoogleLinked = Boolean(
    providerTick >= 0 && auth.currentUser?.providerData?.some((p) => p.providerId === 'google.com')
  );

  const handleLinkGoogleAccount = async () => {
    setSettingsMsg(null);
    if (!auth.currentUser) return;
    setLinkingGoogle(true);
    try {
      const provider = new GoogleAuthProvider();
      const expected = normalizeEmail(activeEmail);
      provider.setCustomParameters({
        prompt: 'select_account',
        ...(expected ? { login_hint: expected } : {}),
      });
      const result = await linkWithPopup(auth.currentUser, provider);
      const linkedGoogle = result.user.providerData.find((p) => p.providerId === 'google.com');
      const linkedEmail = normalizeEmail(linkedGoogle?.email || result.user.email);
      if (expected && linkedEmail && linkedEmail !== expected) {
        await unlink(result.user, 'google.com');
        setSettingsMsg({
          type: 'err',
          text: `Google account (${linkedEmail}) does not match active Gmail (${expected}). Unlinked for safety.`,
        });
        return;
      }
      setProviderTick((v) => v + 1);
      setSettingsMsg({
        type: 'ok',
        text: 'Google Sign-In linked to this UID. Web and Android Google Sign-In will now share the exact same account.',
      });
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/credential-already-in-use') {
        setSettingsMsg({
          type: 'err',
          text: 'This Google account is already attached to a separate UID. Ask the Owner to merge duplicate Gmails in Owner Panel -> Users.',
        });
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setSettingsMsg({ type: 'err', text: 'Google linking popup was closed.' });
      } else {
        setSettingsMsg({
          type: 'err',
          text: err instanceof Error ? err.message : 'Unable to link Google account.',
        });
      }
    } finally {
      setLinkingGoogle(false);
    }
  };

  const handleScreenshotSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file, 320000);
      setSupportScreenshot(compressed);
    } catch (err) {
      setSupportMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to process image.',
      });
    }
  };

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supportSubject.trim() || !supportMessage.trim()) return;
    setSupportBusy(true);
    setSupportMsg(null);
    try {
      await setDoc(doc(collection(db, 'serviceRequests')), {
        userId: user.uid,
        userDisplayName: user.nickname,
        numericUid: user.numericUid,
        country: user.country,
        category: supportCategory,
        subject: supportSubject.trim(),
        message: supportMessage.trim(),
        ...(supportOrderNo.trim() ? { orderNo: supportOrderNo.trim() } : {}),
        ...(supportScreenshot ? { screenshotDataUrl: supportScreenshot } : {}),
        status: 'PENDING',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSupportSubject('');
      setSupportOrderNo('');
      setSupportMessage('');
      setSupportScreenshot('');
      setSupportMsg({ type: 'ok', text: 'Support ticket submitted. Our team will review shortly.' });
    } catch (err) {
      setSupportMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit support request.',
      });
    } finally {
      setSupportBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* ================= OVERVIEW (00:10-00:12) ================= */}
      {section === 'overview' && (
        <div className="space-y-4">
          {/* Golden Top Profile Banner */}
          <div
            className="-mx-3 sm:mx-0 sm:rounded-3xl px-4 pt-5 pb-14 text-slate-950 shadow-sm"
            style={{ background: 'linear-gradient(135deg, #FACC15 0%, #F59E0B 100%)' }}
          >
            <div className="flex items-center gap-3.5">
              <img
                src={resolveAvatarUrl(user.avatarUrl)}
                alt={user.nickname}
                referrerPolicy="no-referrer"
                className="w-15 h-15 rounded-full object-cover border-2 border-white shadow-sm bg-white shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-base font-black text-slate-950 truncate">{user.nickname}</span>
                  <span className="px-2 py-0.5 rounded-full bg-slate-900 text-[#FACC15] text-[10px] font-extrabold">
                    VIP {user.vipLevel}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-white/40 text-slate-950 text-[10px] font-bold">
                    {user.country} · {user.currency}
                  </span>
                </div>

                <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-950/15 text-xs font-mono font-bold text-slate-950">
                  <span>UID | {user.numericUid}</span>
                  <button type="button" onClick={handleCopyUid} aria-label="Copy UID">
                    {copiedUid ? <Check className="w-3 h-3 text-[#16A34A]" /> : <Copy className="w-3 h-3" />}
                  </button>
                </div>

                <div className="text-[11px] font-semibold text-slate-900/85 mt-1 truncate">
                  {activeEmail || 'No Gmail linked'}
                </div>
              </div>
            </div>
          </div>

          {/* Floating White Total Balance + 4 Colored Shortcut Icons */}
          <div className="-mt-11 bg-white rounded-3xl border border-slate-200/80 p-4 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-slate-500">Total balance</div>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-2xl font-black font-mono tabular-nums text-slate-900">
                    {formatCurrency(user.balance, user.country)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setRefreshing(true);
                      window.setTimeout(() => setRefreshing(false), 500);
                    }}
                    className="text-slate-400 hover:text-slate-800"
                  >
                    <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => onOpenWalletMode?.('overview')}
                className="flex flex-col items-center gap-1.5"
              >
                <span className="w-10 h-10 rounded-2xl bg-red-50 text-[#EF4444] flex items-center justify-center">
                  <Wallet className="w-5 h-5" />
                </span>
                <span className="text-[11px] font-bold text-slate-700">{t.wallet}</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenWalletMode?.('deposit')}
                className="flex flex-col items-center gap-1.5"
              >
                <span className="w-10 h-10 rounded-2xl bg-amber-50 text-[#F59E0B] flex items-center justify-center">
                  <ArrowDownLeft className="w-5 h-5" />
                </span>
                <span className="text-[11px] font-bold text-slate-700">{t.deposit}</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenWalletMode?.('withdraw')}
                className="flex flex-col items-center gap-1.5"
              >
                <span className="w-10 h-10 rounded-2xl bg-blue-50 text-[#3B82F6] flex items-center justify-center">
                  <ArrowUpRight className="w-5 h-5" />
                </span>
                <span className="text-[11px] font-bold text-slate-700">{t.withdraw}</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenRewardsPanel?.('daily')}
                className="flex flex-col items-center gap-1.5"
              >
                <span className="w-10 h-10 rounded-2xl bg-emerald-50 text-[#10B981] flex items-center justify-center">
                  <Crown className="w-5 h-5" />
                </span>
                <span className="text-[11px] font-bold text-slate-700">VIP</span>
              </button>
            </div>
          </div>

          {/* Admin Panel Dark Card (Owner Only) */}
          {isOwner && (
            <button
              type="button"
              onClick={onOpenOwnerConsole}
              className="w-full rounded-2xl p-3.5 text-left flex items-center justify-between gap-3 shadow-sm"
              style={{ background: 'linear-gradient(135deg, #1E2430 0%, #2C3344 100%)' }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#FACC15] text-slate-950 flex items-center justify-center shrink-0">
                  <Shield className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-extrabold text-[#FACC15]">Admin Panel</div>
                  <div className="text-[11px] text-slate-300 truncate">
                    Users, Deposits, Withdraws, Trades &amp; Round Control
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[#FACC15] shrink-0" />
            </button>
          )}

          {/* Safe Card */}
          <button
            type="button"
            onClick={() => onOpenRewardsPanel?.('vault')}
            className="w-full bg-white rounded-3xl border border-slate-200/80 p-4 text-left shadow-2xs hover:border-amber-300 transition-colors"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-amber-100 text-[#D97706] flex items-center justify-center">
                  <Vault className="w-4 h-4" />
                </span>
                <span className="text-sm font-extrabold text-slate-900">Safe</span>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-[#D97706] text-xs font-mono font-extrabold">
                {formatCurrency(user.vaultBalance || 0, user.country)}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">
              Store funds securely in your Safe Vault away from live market risk. Transfer anytime.
            </p>
          </button>

          {/* 2x2 Quick History Grid */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onOpenActivitySubTab?.('bets')}
              className="bg-white rounded-2xl border border-slate-200/80 p-3.5 flex items-center gap-2.5 text-left hover:border-amber-300 shadow-2xs"
            >
              <span className="w-9 h-9 rounded-xl bg-amber-50 text-[#D97706] flex items-center justify-center shrink-0">
                <History className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-slate-900 truncate">Game History</div>
                <div className="text-[10px] text-slate-400 truncate">My game history</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onOpenActivitySubTab?.('ledger')}
              className="bg-white rounded-2xl border border-slate-200/80 p-3.5 flex items-center gap-2.5 text-left hover:border-amber-300 shadow-2xs"
            >
              <span className="w-9 h-9 rounded-xl bg-emerald-50 text-[#16A34A] flex items-center justify-center shrink-0">
                <Receipt className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-slate-900 truncate">Transaction</div>
                <div className="text-[10px] text-slate-400 truncate">My transaction</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onOpenWalletMode?.('deposit')}
              className="bg-white rounded-2xl border border-slate-200/80 p-3.5 flex items-center gap-2.5 text-left hover:border-amber-300 shadow-2xs"
            >
              <span className="w-9 h-9 rounded-xl bg-rose-50 text-[#EF4444] flex items-center justify-center shrink-0">
                <Wallet className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-slate-900 truncate">{t.deposit}</div>
                <div className="text-[10px] text-slate-400 truncate">My deposit history</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onOpenWalletMode?.('withdraw')}
              className="bg-white rounded-2xl border border-slate-200/80 p-3.5 flex items-center gap-2.5 text-left hover:border-amber-300 shadow-2xs"
            >
              <span className="w-9 h-9 rounded-xl bg-blue-50 text-[#3B82F6] flex items-center justify-center shrink-0">
                <Landmark className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-slate-900 truncate">{t.withdraw}</div>
                <div className="text-[10px] text-slate-400 truncate">My withdraw</div>
              </div>
            </button>
          </div>

          {/* Menu List */}
          <div className="bg-white rounded-3xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden shadow-2xs">
            <button
              type="button"
              onClick={onOpenNotifications}
              className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-slate-50/70"
            >
              <div className="flex items-center gap-3">
                <Bell className="w-4 h-4 text-[#F59E0B]" />
                <span className="text-xs sm:text-sm font-bold text-slate-800">Notifications</span>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </button>

            <button
              type="button"
              onClick={() => onOpenRewardsPanel?.('daily')}
              className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-slate-50/70"
            >
              <div className="flex items-center gap-3">
                <Gift className="w-4 h-4 text-[#F59E0B]" />
                <span className="text-xs sm:text-sm font-bold text-slate-800">Gifts</span>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </button>

            <button
              type="button"
              onClick={() => onOpenRewardsPanel?.('gift')}
              className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-slate-50/70"
            >
              <div className="flex items-center gap-3">
                <Ticket className="w-4 h-4 text-[#F59E0B]" />
                <span className="text-xs sm:text-sm font-bold text-slate-800">
                  My Gift Codes &amp; Coupons
                </span>
              </div>
              <div className="flex items-center gap-1 text-xs font-bold text-[#D97706]">
                <span>Redeem</span>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => onOpenActivitySubTab?.('stats')}
              className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-slate-50/70"
            >
              <div className="flex items-center gap-3">
                <BarChart3 className="w-4 h-4 text-[#F59E0B]" />
                <span className="text-xs sm:text-sm font-bold text-slate-800">Game statistics</span>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </button>

            <button
              type="button"
              onClick={() => setSection('settings')}
              className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-slate-50/70"
            >
              <div className="flex items-center gap-3">
                <Globe className="w-4 h-4 text-[#F59E0B]" />
                <span className="text-xs sm:text-sm font-bold text-slate-800">{t.language}</span>
              </div>
              <div className="flex items-center gap-1 text-xs text-slate-500 font-semibold">
                <span>
                  {language === 'EN' ? 'English' : secondaryLang.label}
                </span>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </div>
            </button>
          </div>

          {/* Service Center 3x2 Grid */}
          <div className="bg-white rounded-3xl border border-slate-200/80 p-4 space-y-3 shadow-2xs">
            <h3 className="text-xs font-extrabold text-slate-900">Service center</h3>
            <div className="grid grid-cols-3 gap-3 text-center">
              <button
                type="button"
                onClick={() => setSection('settings')}
                className="py-2 rounded-2xl hover:bg-slate-50 flex flex-col items-center gap-1.5"
              >
                <span className="w-9 h-9 rounded-xl bg-amber-50 text-[#D97706] flex items-center justify-center">
                  <Settings className="w-4 h-4" />
                </span>
                <span className="text-[11px] font-bold text-slate-700">{t.settings}</span>
              </button>

              <button
                type="button"
                onClick={() => setSection('support')}
                className="py-2 rounded-2xl hover:bg-slate-50 flex flex-col items-center gap-1.5"
              >
                <span className="w-9 h-9 rounded-xl bg-amber-50 text-[#D97706] flex items-center justify-center">
                  <MessageSquare className="w-4 h-4" />
                </span>
                <span className="text-[11px] font-bold text-slate-700">Feedback</span>
              </button>

              <button
                type="button"
                onClick={() => setInfoModal('announcement')}
                className="py-2 rounded-2xl hover:bg-slate-50 flex flex-col items-center gap-1.5"
              >
                <span className="w-9 h-9 rounded-xl bg-amber-50 text-[#D97706] flex items-center justify-center">
                  <Megaphone className="w-4 h-4" />
                </span>
                <span className="text-[11px] font-bold text-slate-700">Announcement</span>
              </button>

              <button
                type="button"
                onClick={() => setSection('support')}
                className="py-2 rounded-2xl hover:bg-slate-50 flex flex-col items-center gap-1.5"
              >
                <span className="w-9 h-9 rounded-xl bg-amber-50 text-[#D97706] flex items-center justify-center">
                  <Headphones className="w-4 h-4" />
                </span>
                <span className="text-[11px] font-bold text-slate-700">Customer Service</span>
              </button>

              <button
                type="button"
                onClick={() => setInfoModal('guide')}
                className="py-2 rounded-2xl hover:bg-slate-50 flex flex-col items-center gap-1.5"
              >
                <span className="w-9 h-9 rounded-xl bg-amber-50 text-[#D97706] flex items-center justify-center">
                  <BookOpen className="w-4 h-4" />
                </span>
                <span className="text-[11px] font-bold text-slate-700">Beginner&apos;s Guide</span>
              </button>

              <button
                type="button"
                onClick={() => setInfoModal('about')}
                className="py-2 rounded-2xl hover:bg-slate-50 flex flex-col items-center gap-1.5"
              >
                <span className="w-9 h-9 rounded-xl bg-amber-50 text-[#D97706] flex items-center justify-center">
                  <Info className="w-4 h-4" />
                </span>
                <span className="text-[11px] font-bold text-slate-700">About us</span>
              </button>
            </div>
          </div>

          {/* Outlined Red Sign Out Button */}
          <button
            type="button"
            onClick={() => {
              void performExplicitSignOut();
            }}
            className="w-full h-11 rounded-full bg-white border border-red-200 hover:bg-red-50 text-[#DC2626] text-xs font-extrabold flex items-center justify-center gap-2 transition-colors shadow-2xs"
          >
            <LogOut className="w-4 h-4" />
            <span>{t.logout}</span>
          </button>
        </div>
      )}

      {/* ================= SETTINGS CENTER ================= */}
      {section === 'settings' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2.5 bg-white rounded-2xl border border-slate-200/80 px-4 py-3">
            <button
              type="button"
              onClick={() => setSection('overview')}
              className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-800"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <h2 className="text-base font-extrabold text-slate-900">{t.settings}</h2>
          </div>

          {settingsMsg && (
            <div
              className={`rounded-2xl px-4 py-3 text-xs font-semibold border ${
                settingsMsg.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {settingsMsg.text}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <form
              onSubmit={handleSaveProfile}
              className="bg-white rounded-3xl border border-slate-200/80 p-5 space-y-4"
            >
              <h3 className="text-sm font-extrabold text-slate-900">Profile &amp; Preferences</h3>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-2">{t.changeAvatar}</label>
                <div className="grid grid-cols-4 gap-2">
                  {AVATAR_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setSelectedAvatar(preset.url)}
                      className={`p-1.5 rounded-2xl border transition-all flex flex-col items-center gap-1 ${
                        resolveAvatarUrl(selectedAvatar) === preset.url
                          ? 'border-[#F59E0B] bg-amber-50/70'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <img
                        src={preset.url}
                        alt={preset.label}
                        referrerPolicy="no-referrer"
                        className="w-11 h-11 rounded-full object-cover"
                      />
                      <span className="text-[10px] font-semibold text-slate-700 truncate max-w-full">
                        {preset.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Numeric UID &amp; Active Gmail</label>
                <div className="px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-mono font-bold text-slate-900">UID | {user.numericUid}</span>
                    <button
                      type="button"
                      onClick={handleCopyUid}
                      className="text-xs font-bold text-[#D97706] flex items-center gap-1"
                    >
                      {copiedUid ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedUid ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <div className="text-[11px] font-mono text-slate-600 truncate">
                    Gmail: {activeEmail || 'Not set'} · Auth UID: {user.uid}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.editNickname}</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={40}
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-[#F59E0B] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.language}</label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => onChangeLanguage('EN')}
                    className={`h-11 rounded-xl border text-xs font-bold ${
                      language === 'EN'
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    English (EN)
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeLanguage(secondaryLang.code)}
                    className={`h-11 rounded-xl border text-xs font-bold ${
                      language === secondaryLang.code
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    {secondaryLang.label} ({secondaryLang.code})
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={savingProfile}
                className="w-full h-11 rounded-full font-extrabold text-xs text-slate-950 shadow-xs"
                style={{ background: 'linear-gradient(135deg, #FACC15 0%, #F59E0B 100%)' }}
              >
                {savingProfile ? 'Saving...' : 'Save Profile'}
              </button>
            </form>

            {/* Change Password */}
            <form
              onSubmit={handleChangePassword}
              className="bg-white rounded-3xl border border-slate-200/80 p-5 space-y-4"
            >
              <div className="flex items-center gap-2.5">
                <Lock className="w-5 h-5 text-slate-700" />
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">Security Information</h3>
                  <p className="text-xs text-slate-500">{t.changePassword}</p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Current Password</label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-[#F59E0B] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">New Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-[#F59E0B] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Confirm New Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-[#F59E0B] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={savingPass}
                className="w-full h-11 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors disabled:opacity-50"
              >
                {savingPass ? 'Updating Password...' : t.changePassword}
              </button>

              <div className="pt-3 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-600">Google Sign-In Sync</span>
                  <span
                    className={`font-bold ${
                      hasGoogleLinked ? 'text-[#16A34A]' : 'text-amber-600'
                    }`}
                  >
                    {hasGoogleLinked ? 'Linked' : 'Not linked'}
                  </span>
                </div>
                {!hasGoogleLinked && (
                  <button
                    type="button"
                    disabled={linkingGoogle}
                    onClick={handleLinkGoogleAccount}
                    className="w-full h-10 rounded-full border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-bold transition-colors disabled:opacity-50"
                  >
                    {linkingGoogle ? 'Linking Google...' : 'Link Google Account to This UID'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= CUSTOMER SERVICE / FEEDBACK ================= */}
      {section === 'support' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2.5 bg-white rounded-2xl border border-slate-200/80 px-4 py-3">
            <button
              type="button"
              onClick={() => setSection('overview')}
              className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-800"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <h2 className="text-base font-extrabold text-slate-900">{t.customerService}</h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <form
              onSubmit={handleSubmitTicket}
              className="lg:col-span-6 bg-white rounded-3xl border border-slate-200/80 p-5 space-y-4"
            >
              {supportMsg && (
                <div
                  className={`rounded-2xl px-4 py-3 text-xs font-semibold border ${
                    supportMsg.type === 'ok'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-700'
                  }`}
                >
                  {supportMsg.text}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Request Type</label>
                <select
                  value={supportCategory}
                  onChange={(e) => setSupportCategory(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm text-slate-900 bg-white focus:border-[#F59E0B] focus:outline-none"
                >
                  <option value="deposit_issue">Deposit Issue</option>
                  <option value="withdraw_issue">Withdrawal Issue</option>
                  <option value="wallet_modify">Wallet / Account Modification</option>
                  <option value="general">General Inquiry</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Subject</label>
                  <input
                    type="text"
                    required
                    value={supportSubject}
                    onChange={(e) => setSupportSubject(e.target.value)}
                    placeholder="Brief summary"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-[#F59E0B] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Order No. (Optional)</label>
                  <input
                    type="text"
                    value={supportOrderNo}
                    onChange={(e) => setSupportOrderNo(e.target.value)}
                    placeholder="RC... or WD..."
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-sm font-mono text-slate-900 focus:border-[#F59E0B] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Details</label>
                <textarea
                  rows={4}
                  required
                  value={supportMessage}
                  onChange={(e) => setSupportMessage(e.target.value)}
                  placeholder="Describe your request clearly..."
                  className="w-full p-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-[#F59E0B] focus:outline-none"
                />
              </div>

              <div>
                <label className="flex items-center justify-center gap-2 h-11 px-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 hover:bg-slate-100 cursor-pointer text-xs font-semibold text-slate-700">
                  <Upload className="w-4 h-4" />
                  <span>{supportScreenshot ? 'Screenshot attached' : 'Attach Screenshot (Optional)'}</span>
                  <input type="file" accept="image/*" onChange={handleScreenshotSelect} className="hidden" />
                </label>
              </div>

              <button
                type="submit"
                disabled={supportBusy}
                className="w-full h-11 rounded-full font-extrabold text-xs text-slate-950 transition-colors disabled:opacity-50"
                style={{ background: 'linear-gradient(135deg, #FACC15 0%, #F59E0B 100%)' }}
              >
                {supportBusy ? 'Submitting...' : 'Submit Ticket'}
              </button>
            </form>

            <div className="lg:col-span-6 bg-white rounded-3xl border border-slate-200/80 p-5">
              <h3 className="text-sm font-extrabold text-slate-900 mb-4">My Support Requests</h3>
              <div className="divide-y divide-slate-100">
                {myTickets.length === 0 ? (
                  <p className="text-xs text-slate-400 py-8 text-center">No support requests submitted.</p>
                ) : (
                  myTickets.map((tk) => (
                    <div key={tk.id} className="py-3 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">{tk.subject}</span>
                        <span
                          className={`text-xs font-bold ${
                            tk.status === 'RESOLVED'
                              ? 'text-[#16A34A]'
                              : tk.status === 'REJECTED'
                                ? 'text-[#DC2626]'
                                : 'text-amber-600'
                          }`}
                        >
                          {tk.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">{tk.message}</p>
                      {tk.adminReply && (
                        <div className="mt-1.5 rounded-xl bg-slate-50 border border-slate-200/70 p-2.5 text-xs text-slate-800">
                          <strong>Support Reply:</strong> {tk.adminReply}
                        </div>
                      )}
                      <div className="text-[11px] font-mono text-slate-400">
                        {formatLocalTime(tk.createdAt, user.country)}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Service Center Info Modals */}
      {infoModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-5 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {infoModal === 'guide'
                  ? "Beginner's Guide"
                  : infoModal === 'about'
                    ? 'About RWIN'
                    : 'Platform Announcement'}
              </h3>
              <button
                type="button"
                onClick={() => setInfoModal(null)}
                className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-600 space-y-2 leading-relaxed">
              {infoModal === 'guide' && (
                <>
                  <p>1. Fund your account from Deposit using Nagad, bKash, UPI, Bank, or USDT (TRC-20).</p>
                  <p>2. Open any WinGo market (30sec, 1Min, 3Min, or 5Min) and choose a Color, Number (0–9), or Big/Small.</p>
                  <p>3. Winnings settle automatically when the timer reaches zero.</p>
                </>
              )}
              {infoModal === 'about' && (
                <>
                  <p>RWIN is a synchronized WinGo trading and rewards platform supporting Bangladesh (BDT) and India (INR) markets with verifiable SHA-256 round hashes.</p>
                  <p>Version 2.4 · 24/7 Customer Desk &amp; Safe Vault enabled.</p>
                </>
              )}
              {infoModal === 'announcement' && (
                <p>{announcementText || 'Welcome to RWIN Live WinGo Trading.'}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setInfoModal(null)}
              className="w-full h-10 rounded-full bg-[#FACC15] text-slate-950 text-xs font-extrabold"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
