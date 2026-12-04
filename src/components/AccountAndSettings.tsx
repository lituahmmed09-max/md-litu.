import React, { useEffect, useState } from 'react';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  signOut,
  updatePassword,
} from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Check,
  Copy,
  Headphones,
  Lock,
  LogOut,
  Settings,
  Shield,
  Upload,
  UserCheck,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { AVATAR_PRESETS, formatCurrency, formatLocalTime, OWNER_EMAIL } from '../lib/constants';
import { getSecondaryLanguageForCountry, getTranslations } from '../lib/i18n';
import type { LanguageCode, SupportRequest, UserProfile } from '../types/rwin';

interface AccountAndSettingsProps {
  user: UserProfile;
  language: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
  onOpenOwnerConsole: () => void;
  initialView?: 'overview' | 'support';
}

export const AccountAndSettings: React.FC<AccountAndSettingsProps> = ({
  user,
  language,
  onChangeLanguage,
  onOpenOwnerConsole,
  initialView = 'overview',
}) => {
  const t = getTranslations(language);
  const secondaryLang = getSecondaryLanguageForCountry(user.country);
  const isOwner = (user.email || '').toLowerCase() === OWNER_EMAIL.toLowerCase() || user.role === 'SUPER_ADMIN';

  const [section, setSection] = useState<'overview' | 'settings' | 'support'>(initialView);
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
  const [copiedUid, setCopiedUid] = useState(false);

  // Support ticket state
  const [supportCategory, setSupportCategory] = useState<SupportRequest['category']>('deposit_issue');
  const [supportSubject, setSupportSubject] = useState('');
  const [supportOrderNo, setSupportOrderNo] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportScreenshot, setSupportScreenshot] = useState('');
  const [supportBusy, setSupportBusy] = useState(false);
  const [supportMsg, setSupportMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [myTickets, setMyTickets] = useState<SupportRequest[]>([]);

  useEffect(() => {
    setNickname(user.nickname || 'Player');
    setSelectedAvatar(user.avatarUrl || AVATAR_PRESETS[0].url);
  }, [user.avatarUrl, user.nickname]);

  useEffect(() => {
    const uid = user?.uid || auth.currentUser?.uid;
    if (!auth.currentUser || !uid) return;
    const unsub = onSnapshot(
      query(
        collection(db, 'supportRequests'),
        where('uid', '==', uid),
        orderBy('createdAt', 'desc'),
        limit(25)
      ),
      (snap) => setMyTickets(snap.docs.map((d) => d.data() as SupportRequest)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'supportRequests')
    );
    return () => unsub();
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
      await updateDoc(doc(db, 'users', user.uid), {
        nickname: trimmed,
        avatarUrl: selectedAvatar,
        updatedAt: new Date().toISOString(),
      });
      setSettingsMsg({ type: 'ok', text: 'Profile updated successfully.' });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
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

  const handleScreenshotSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxDim = 800;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const r = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * r);
          height = Math.round(height * r);
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          setSupportScreenshot(canvas.toDataURL('image/jpeg', 0.65));
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supportSubject.trim() || !supportMessage.trim()) return;
    setSupportBusy(true);
    setSupportMsg(null);
    try {
      const now = new Date().toISOString();
      const id = `sup_${user.uid.slice(0, 6)}_${Date.now()}`;
      const payload: SupportRequest = {
        id,
        uid: user.uid,
        numericUid: user.numericUid,
        nickname: user.nickname,
        country: user.country,
        category: supportCategory,
        subject: supportSubject.trim(),
        message: supportMessage.trim(),
        ...(supportOrderNo.trim() ? { orderNo: supportOrderNo.trim() } : {}),
        ...(supportScreenshot ? { screenshotDataUrl: supportScreenshot } : {}),
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(doc(db, 'supportRequests', id), payload);
      setSupportSubject('');
      setSupportOrderNo('');
      setSupportMessage('');
      setSupportScreenshot('');
      setSupportMsg({ type: 'ok', text: 'Support ticket submitted. Our team will review shortly.' });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'supportRequests');
    } finally {
      setSupportBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Account Profile Header */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <img
            src={user.avatarUrl || AVATAR_PRESETS[0].url}
            alt={user.nickname}
            referrerPolicy="no-referrer"
            className="w-16 h-16 rounded-2xl object-cover border border-slate-200 bg-slate-50 shrink-0"
          />
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-extrabold text-slate-900">{user.nickname}</h2>
              <span className="text-xs font-bold text-[#CA8A04]">VIP {user.vipLevel}</span>
            </div>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-xs font-mono text-slate-600">UID {user.numericUid}</span>
              <button
                type="button"
                onClick={handleCopyUid}
                className="text-xs font-semibold text-slate-700 hover:text-slate-950 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100"
              >
                {copiedUid ? <Check className="w-3 h-3 text-[#16A34A]" /> : <Copy className="w-3 h-3" />}
                <span>{copiedUid ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="text-xs text-slate-500 mt-1">
              {user.email} · {user.country === 'BD' ? 'Bangladesh (৳ BDT)' : 'India (₹ INR)'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isOwner && (
            <button
              type="button"
              onClick={onOpenOwnerConsole}
              className="px-4 py-2.5 rounded-xl font-bold text-xs text-slate-950 flex items-center gap-1.5 shadow-xs"
              style={{ background: 'linear-gradient(135deg, #FACC15 0%, #D99B00 100%)' }}
            >
              <Shield className="w-4 h-4" />
              <span>{t.ownerPanel}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5"
          >
            <LogOut className="w-4 h-4" />
            <span>{t.logout}</span>
          </button>
        </div>
      </div>

      {/* Sub-Navigation */}
      <div className="flex items-center gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200/80 w-fit">
        <button
          type="button"
          onClick={() => setSection('overview')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
            section === 'overview' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <UserCheck className="w-3.5 h-3.5" />
          <span>Overview</span>
        </button>
        <button
          type="button"
          onClick={() => setSection('settings')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
            section === 'settings' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Settings className="w-3.5 h-3.5" />
          <span>{t.settings}</span>
        </button>
        <button
          type="button"
          onClick={() => setSection('support')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
            section === 'support' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Headphones className="w-3.5 h-3.5" />
          <span>{t.customerService}</span>
        </button>
      </div>

      {/* Overview */}
      {section === 'overview' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
            <div className="text-xs text-slate-500">{t.totalBalance}</div>
            <div className="text-lg font-extrabold font-mono text-slate-900 mt-1">
              {formatCurrency(user.balance, user.country)}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
            <div className="text-xs text-slate-500">{t.safeVault}</div>
            <div className="text-lg font-extrabold font-mono text-slate-900 mt-1">
              {formatCurrency(user.vaultBalance || 0, user.country)}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
            <div className="text-xs text-slate-500">Total Trading Volume</div>
            <div className="text-lg font-extrabold font-mono text-slate-900 mt-1">
              {formatCurrency(user.totalBet || 0, user.country)}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
            <div className="text-xs text-slate-500">Turnover Required</div>
            <div className="text-lg font-extrabold font-mono text-slate-900 mt-1">
              {formatCurrency(user.turnoverRequired || 0, user.country)}
            </div>
          </div>
        </div>
      )}

      {/* Settings Center (Avatar/Logo, Nickname, Numeric UID, Security Information -> Change Login Password, Language — NO Bind Mailbox) */}
      {section === 'settings' && (
        <div className="space-y-5">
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

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Profile, Avatar/Logo, Nickname, Numeric UID & Language */}
            <form
              onSubmit={handleSaveProfile}
              className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 space-y-5"
            >
              <h3 className="text-base font-extrabold text-slate-900">Profile & Preferences</h3>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-2">{t.changeAvatar}</label>
                <div className="grid grid-cols-4 gap-2.5">
                  {AVATAR_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setSelectedAvatar(preset.url)}
                      className={`p-1.5 rounded-2xl border transition-all flex flex-col items-center gap-1 ${
                        selectedAvatar === preset.url
                          ? 'border-[#D99B00] bg-amber-50/70'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <img
                        src={preset.url}
                        alt={preset.label}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-xl object-cover"
                      />
                      <span className="text-[10px] font-semibold text-slate-700 truncate max-w-full">
                        {preset.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Numeric UID</label>
                <div className="h-11 px-4 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between">
                  <span className="text-sm font-mono font-bold text-slate-900">{user.numericUid}</span>
                  <button
                    type="button"
                    onClick={handleCopyUid}
                    className="text-xs font-bold text-[#CA8A04] flex items-center gap-1"
                  >
                    {copiedUid ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedUid ? 'Copied' : 'Copy'}</span>
                  </button>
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
                  className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-[#EAB308] focus:outline-none"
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
                className="w-full h-11 rounded-xl font-bold text-xs text-slate-950 shadow-xs"
                style={{ background: 'linear-gradient(135deg, #FACC15 0%, #D99B00 100%)' }}
              >
                {savingProfile ? 'Saving...' : 'Save Profile'}
              </button>
            </form>

            {/* Security Information -> Change Login Password */}
            <form
              onSubmit={handleChangePassword}
              className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center gap-2.5">
                <Lock className="w-5 h-5 text-slate-700" />
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">Security Information</h3>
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
                  className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-[#EAB308] focus:outline-none"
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
                  className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-[#EAB308] focus:outline-none"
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
                  className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-[#EAB308] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={savingPass}
                className="w-full h-11 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors disabled:opacity-50"
              >
                {savingPass ? 'Updating Password...' : t.changePassword}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Customer Service */}
      {section === 'support' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleSubmitTicket}
            className="lg:col-span-6 bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 space-y-4"
          >
            <h3 className="text-base font-extrabold text-slate-900">{t.customerService}</h3>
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
                onChange={(e) => setSupportCategory(e.target.value as SupportRequest['category'])}
                className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm text-slate-900 bg-white focus:border-[#EAB308] focus:outline-none"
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
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-[#EAB308] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Order No. (Optional)</label>
                <input
                  type="text"
                  value={supportOrderNo}
                  onChange={(e) => setSupportOrderNo(e.target.value)}
                  placeholder="RC... or WD..."
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-sm font-mono text-slate-900 focus:border-[#EAB308] focus:outline-none"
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
                className="w-full p-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-[#EAB308] focus:outline-none"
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
              className="w-full h-11 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors disabled:opacity-50"
            >
              {supportBusy ? 'Submitting...' : 'Submit Ticket'}
            </button>
          </form>

          <div className="lg:col-span-6 bg-white rounded-3xl border border-slate-200/80 p-5">
            <h3 className="text-base font-extrabold text-slate-900 mb-4">My Support Requests</h3>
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
                          tk.status === 'resolved'
                            ? 'text-[#16A34A]'
                            : tk.status === 'rejected'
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
      )}
    </div>
  );
};
