import React, { useEffect, useState } from 'react';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  deleteUser,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Check, Eye, EyeOff, Globe, Lock, Mail, Ticket } from 'lucide-react';
import { auth, db } from '../lib/firebase';
import {
  AVATAR_PRESETS,
  BRAND_LOGO_URL,
  generateNumericUid,
  generateUserInviteCode,
  OWNER_EMAIL,
} from '../lib/constants';
import { getSecondaryLanguageForCountry, getTranslations } from '../lib/i18n';
import { hashLoginPassword } from '../lib/androidSync';
import type { CountryCode, LanguageCode } from '../types/rwin';

interface AuthScreenProps {
  initialRefCode?: string;
  onAuthComplete: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ initialRefCode = '', onAuthComplete }) => {
  const [mode, setMode] = useState<'login' | 'register'>(initialRefCode ? 'register' : 'login');
  const [country, setCountry] = useState<CountryCode>('BD');
  const [language, setLanguage] = useState<LanguageCode>('EN');

  // Login state
  const [loginEmail, setLoginEmail] = useState(() => localStorage.getItem('rwin_remember_email') || '');
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberPassword, setRememberPassword] = useState(
    () => localStorage.getItem('rwin_remember_flag') !== 'false'
  );
  const [showLoginPass, setShowLoginPass] = useState(false);

  // Register state
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [inviteCode, setInviteCode] = useState(initialRefCode.toUpperCase());
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [showRegPass, setShowRegPass] = useState(false);
  const [showRegConfirm, setShowRegConfirm] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  useEffect(() => {
    if (initialRefCode) {
      setInviteCode(initialRefCode.toUpperCase());
      setMode('register');
    }
  }, [initialRefCode]);

  const t = getTranslations(language);
  const secondaryLang = getSecondaryLanguageForCountry(country);

  const handleCountryChange = (nextCountry: CountryCode) => {
    setCountry(nextCountry);
    if (language !== 'EN') {
      setLanguage(nextCountry === 'BD' ? 'BN' : 'HI');
    }
  };

  const ensureOwnerAdminRecord = async (uid: string, email: string) => {
    const cleanEmail = email.toLowerCase();
    if (cleanEmail !== OWNER_EMAIL.toLowerCase()) return;
    try {
      const adminRef = doc(db, 'adminUsers', uid);
      const snap = await getDoc(adminRef);
      if (!snap.exists()) {
        await setDoc(adminRef, {
          uid,
          email: cleanEmail,
          role: 'SUPER_ADMIN',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-fatal if already present
    }
  };

  const handleResetPassword = async () => {
    setErrorMsg('');
    setInfoMsg('');
    const email = loginEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      setErrorMsg('Enter your Gmail address above first to receive a password reset link.');
      return;
    }
    setResetBusy(true);
    try {
      await sendPasswordResetEmail(auth, email);
      setInfoMsg(
        `Password reset link sent to ${email}. Check your Gmail inbox (and Spam folder), set your password, then log in.`
      );
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/user-not-found') {
        setErrorMsg('No account found for this Gmail. Please switch to Register to create your account.');
      } else if (code === 'auth/too-many-requests') {
        setErrorMsg('Too many reset requests. Please wait a few minutes before trying again.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to send password reset email.');
      }
    } finally {
      setResetBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    const email = loginEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      setErrorMsg('Please enter a valid Gmail address.');
      return;
    }
    if (loginPassword.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      await setPersistence(auth, rememberPassword ? browserLocalPersistence : browserSessionPersistence);
      if (rememberPassword) {
        localStorage.setItem('rwin_remember_email', email);
        localStorage.setItem('rwin_remember_flag', 'true');
      } else {
        localStorage.removeItem('rwin_remember_email');
        localStorage.setItem('rwin_remember_flag', 'false');
      }

      const cred = await signInWithEmailAndPassword(auth, email, loginPassword);
      onAuthComplete();

      // Non-blocking background initialization only if user/wallet docs are actually missing
      void (async () => {
        try {
          const [userSnap, walletSnap] = await Promise.all([
            getDoc(doc(db, 'users', cred.user.uid)),
            getDoc(doc(db, 'wallets', cred.user.uid)),
          ]);
          const writes: Promise<unknown>[] = [];
          if (!userSnap.exists()) {
            const numericUid = generateNumericUid();
            const ownCode = generateUserInviteCode();
            const rawName = (email.split('@')[0] || 'Player').replace(/[^a-zA-Z0-9_ ]/g, '').slice(0, 20);
            const safeDisplayName = rawName.length >= 2 ? rawName : `RWIN${numericUid.slice(-4)}`;
            const pwdHash = await hashLoginPassword(cred.user.uid, loginPassword);
            writes.push(
              setDoc(doc(db, 'users', cred.user.uid), {
                userId: cred.user.uid,
                rwinId: numericUid,
                displayName: safeDisplayName,
                email,
                photoUrl: AVATAR_PRESETS[0].url,
                vipLevel: 0,
                referralCode: ownCode,
                status: 'ACTIVE',
                language,
                country,
                checkInStreak: 0,
                profileCompleted: false,
                loginPasswordHash: pwdHash,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              }),
              setDoc(doc(db, 'referralCodes', ownCode), {
                code: ownCode,
                ownerUid: cred.user.uid,
                createdAt: serverTimestamp(),
              })
            );
          }
          if (!walletSnap.exists()) {
            writes.push(
              setDoc(doc(db, 'wallets', cred.user.uid), {
                userId: cred.user.uid,
                availableBalance: 0,
                lockedBalance: 0,
                vaultBalance: 0,
                totalBalance: 0,
                totalDeposit: 0,
                totalWithdrawal: 0,
                totalProfit: 0,
                totalLoss: 0,
                totalBetVolume: 0,
                withdrawTurnoverRequired: 0,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
          }
          if (writes.length > 0) await Promise.all(writes);
          await ensureOwnerAdminRecord(cred.user.uid, email);
        } catch (bgErr) {
          console.warn('Background login sync skipped:', bgErr);
        }
      })();
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setErrorMsg(
          'Email/Password Sign-In is disabled in Firebase Console. Enable Authentication -> Sign-in method -> Email/Password.'
        );
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setErrorMsg(
          'Invalid Gmail or password. If you created your account in the Android app or with Google, tap "Forgot / Set Password?" below (or Register if new).'
        );
      } else if (code === 'auth/too-many-requests') {
        setErrorMsg('Too many login attempts. Please wait a few minutes or use "Forgot / Set Password?" below.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to log in.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const email = regEmail.trim().toLowerCase();
    const cleanedInvite = inviteCode.trim().toUpperCase();
    const isOwnerEmail = email === OWNER_EMAIL.toLowerCase();

    if (!email || !email.includes('@')) {
      setErrorMsg('Please enter a valid Gmail address.');
      return;
    }
    if (regPassword.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    if (!isOwnerEmail && !cleanedInvite) {
      setErrorMsg('Invite code is required.');
      return;
    }
    if (!privacyAccepted) {
      setErrorMsg('Please accept the Terms & Privacy Policy.');
      return;
    }

    setSubmitting(true);
    try {
      await setPersistence(auth, browserLocalPersistence);
      const cred = await createUserWithEmailAndPassword(auth, email, regPassword);

      let referrerUid: string | undefined;

      if (cleanedInvite) {
        try {
          const refCodeSnap = await getDoc(doc(db, 'referralCodes', cleanedInvite));
          if (refCodeSnap.exists() && refCodeSnap.data()?.active !== false && refCodeSnap.data()?.ownerUid) {
            referrerUid = String(refCodeSnap.data()?.ownerUid || '');
          } else {
            const legacySnap = await getDoc(doc(db, 'inviteCodes', cleanedInvite));
            if (legacySnap.exists() && legacySnap.data()?.active !== false && legacySnap.data()?.ownerUid) {
              referrerUid = String(legacySnap.data()?.ownerUid || '');
            } else if (!isOwnerEmail) {
              await deleteUser(cred.user);
              setErrorMsg('Invalid or inactive invite code.');
              setSubmitting(false);
              return;
            }
          }
        } catch (lookupErr) {
          if (!isOwnerEmail) {
            await deleteUser(cred.user);
            setErrorMsg('Unable to verify invite code.');
            setSubmitting(false);
            return;
          }
          console.warn('Invite lookup skipped for owner', lookupErr);
        }
      }

      const numericUid = generateNumericUid();
      const ownCode = generateUserInviteCode();
      const defaultNickname = email.split('@')[0].replace(/[^a-zA-Z0-9_ ]/g, '').slice(0, 20) || `Player${numericUid.slice(-4)}`;
      const safeNickname = defaultNickname.length >= 2 ? defaultNickname : `RWIN${numericUid.slice(-4)}`;
      const pwdHash = await hashLoginPassword(cred.user.uid, regPassword);

      try {
        await setDoc(doc(db, 'users', cred.user.uid), {
          userId: cred.user.uid,
          rwinId: numericUid,
          displayName: safeNickname,
          email,
          photoUrl: AVATAR_PRESETS[0].url,
          vipLevel: 0,
          referralCode: ownCode,
          ...(referrerUid ? { referredBy: referrerUid } : {}),
          status: 'ACTIVE',
          language,
          country,
          checkInStreak: 0,
          profileCompleted: false,
          loginPasswordHash: pwdHash,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await setDoc(doc(db, 'wallets', cred.user.uid), {
          userId: cred.user.uid,
          availableBalance: 0,
          lockedBalance: 0,
          vaultBalance: 0,
          totalBalance: 0,
          totalDeposit: 0,
          totalWithdrawal: 0,
          totalProfit: 0,
          totalLoss: 0,
          totalBetVolume: 0,
          withdrawTurnoverRequired: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await setDoc(doc(db, 'referralCodes', ownCode), {
          code: ownCode,
          ownerUid: cred.user.uid,
          createdAt: serverTimestamp(),
        });

        if (referrerUid) {
          const refDocId = `${referrerUid}_${cred.user.uid}`;
          await setDoc(doc(db, 'referrals', refDocId), {
            referrerId: referrerUid,
            referredUserId: cred.user.uid,
            referredNumericUid: numericUid,
            referredDisplayName: safeNickname,
            tier: 1,
            totalCommission: 0,
            createdAt: serverTimestamp(),
          });
        }

        await ensureOwnerAdminRecord(cred.user.uid, email);
        onAuthComplete();
      } catch (writeErr) {
        setErrorMsg(writeErr instanceof Error ? writeErr.message : 'Unable to save user profile.');
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/email-already-in-use') {
        setErrorMsg('This Gmail is already registered. Please log in instead.');
      } else if (code === 'auth/operation-not-allowed') {
        setErrorMsg(
          'Email/Password Sign-In is disabled in Firebase Console. Enable Authentication -> Sign-in method -> Email/Password.'
        );
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Registration failed.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7FB] flex flex-col">
      {/* Golden-yellow gradient header */}
      <div
        className="w-full pt-8 pb-20 px-4 sm:px-6 text-slate-950"
        style={{ background: 'linear-gradient(135deg, #F5B800 0%, #D99B00 100%)' }}
      >
        <div className="max-w-lg mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src={BRAND_LOGO_URL}
              alt="RWIN emblem"
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-xl object-cover bg-white p-0.5 shadow-sm"
            />
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-950 font-display">RWIN</h1>
              <p className="text-xs font-medium text-slate-900/80">{t.appTagline}</p>
            </div>
          </div>

          <div className="flex items-center gap-1 bg-white/85 backdrop-blur-sm rounded-lg p-1 border border-white/60">
            <Globe className="w-3.5 h-3.5 text-slate-700 ml-1.5" />
            <button
              type="button"
              onClick={() => setLanguage('EN')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                language === 'EN' ? 'bg-slate-900 text-white' : 'text-slate-700 hover:text-slate-950'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLanguage(secondaryLang.code)}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                language === secondaryLang.code ? 'bg-slate-900 text-white' : 'text-slate-700 hover:text-slate-950'
              }`}
            >
              {secondaryLang.label}
            </button>
          </div>
        </div>
      </div>

      {/* Rounded White Form Card */}
      <div className="flex-1 px-4 -mt-12 pb-12">
        <div className="max-w-lg mx-auto bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden">
          {/* Mode Switcher */}
          <div className="grid grid-cols-2 border-b border-slate-100 bg-slate-50/70 p-1.5 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg('');
                setInfoMsg('');
              }}
              className={`py-3 text-sm font-bold rounded-2xl transition-all text-center ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-sm border border-slate-200/70'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {t.login}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setErrorMsg('');
                setInfoMsg('');
              }}
              className={`py-3 text-sm font-bold rounded-2xl transition-all text-center ${
                mode === 'register'
                  ? 'bg-white text-slate-900 shadow-sm border border-slate-200/70'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {t.register}
            </button>
          </div>

          <div className="p-6 sm:p-8">
            {errorMsg && (
              <div className="mb-5 rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-medium text-red-700">
                {errorMsg}
              </div>
            )}
            {infoMsg && (
              <div className="mb-5 rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-medium text-emerald-800">
                {infoMsg}
              </div>
            )}

            {mode === 'login' ? (
              <form onSubmit={handleLogin} className="space-y-4">
                <div className="text-center pb-2">
                  <h2 className="text-lg font-bold text-slate-900">{t.login}</h2>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.gmailLabel}</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder={t.gmailPlaceholder}
                      className="w-full h-12 pl-10 pr-4 rounded-xl border border-slate-200 bg-slate-50/50 text-sm text-slate-900 focus:bg-white focus:border-[#EAB308] focus:outline-none transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.passwordLabel}</label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showLoginPass ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder={t.passwordPlaceholder}
                      className="w-full h-12 pl-10 pr-11 rounded-xl border border-slate-200 bg-slate-50/50 text-sm text-slate-900 focus:bg-white focus:border-[#EAB308] focus:outline-none transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPass(!showLoginPass)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                      aria-label="Toggle password visibility"
                    >
                      {showLoginPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberPassword}
                      onChange={(e) => setRememberPassword(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 accent-[#D99B00]"
                    />
                    <span className="text-xs font-medium text-slate-600">{t.rememberPassword}</span>
                  </label>
                  <button
                    type="button"
                    disabled={resetBusy}
                    onClick={handleResetPassword}
                    className="text-xs font-bold text-[#B45309] hover:text-slate-900 underline-offset-2 hover:underline disabled:opacity-50"
                  >
                    {resetBusy ? 'Sending...' : t.forgotPassword}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-12 mt-2 rounded-xl font-bold text-sm text-slate-950 shadow-sm hover:brightness-95 active:scale-[0.99] transition-all disabled:opacity-60"
                  style={{ background: 'linear-gradient(135deg, #FACC15 0%, #D99B00 100%)' }}
                >
                  {submitting ? 'Signing in...' : t.login}
                </button>
              </form>
            ) : (
              <form onSubmit={handleRegister} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.countryLabel}</label>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleCountryChange('BD')}
                      className={`h-12 px-3 rounded-xl border text-left transition-all flex items-center justify-between ${
                        country === 'BD'
                          ? 'border-[#D99B00] bg-amber-50/70 text-slate-900 font-bold'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      <span className="text-sm">Bangladesh (৳ BDT)</span>
                      {country === 'BD' && <Check className="w-4 h-4 text-[#D99B00] shrink-0" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCountryChange('IN')}
                      className={`h-12 px-3 rounded-xl border text-left transition-all flex items-center justify-between ${
                        country === 'IN'
                          ? 'border-[#D99B00] bg-amber-50/70 text-slate-900 font-bold'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      <span className="text-sm">India (₹ INR)</span>
                      {country === 'IN' && <Check className="w-4 h-4 text-[#D99B00] shrink-0" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.gmailLabel}</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder={t.gmailPlaceholder}
                      className="w-full h-12 pl-10 pr-4 rounded-xl border border-slate-200 bg-slate-50/50 text-sm text-slate-900 focus:bg-white focus:border-[#EAB308] focus:outline-none transition-colors"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.passwordLabel}</label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type={showRegPass ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder={t.passwordPlaceholder}
                        className="w-full h-12 pl-10 pr-10 rounded-xl border border-slate-200 bg-slate-50/50 text-sm text-slate-900 focus:bg-white focus:border-[#EAB308] focus:outline-none transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPass(!showRegPass)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                        aria-label="Toggle password visibility"
                      >
                        {showRegPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.confirmPasswordLabel}</label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type={showRegConfirm ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={regConfirmPassword}
                        onChange={(e) => setRegConfirmPassword(e.target.value)}
                        placeholder={t.confirmPasswordLabel}
                        className="w-full h-12 pl-10 pr-10 rounded-xl border border-slate-200 bg-slate-50/50 text-sm text-slate-900 focus:bg-white focus:border-[#EAB308] focus:outline-none transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegConfirm(!showRegConfirm)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                        aria-label="Toggle confirm password visibility"
                      >
                        {showRegConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.inviteCodeLabel}</label>
                  <div className="relative">
                    <Ticket className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                      placeholder={t.inviteCodePlaceholder}
                      className="w-full h-12 pl-10 pr-4 rounded-xl border border-slate-200 bg-slate-50/50 text-sm font-mono uppercase text-slate-900 focus:bg-white focus:border-[#EAB308] focus:outline-none transition-colors"
                    />
                  </div>
                </div>

                <label className="flex items-start gap-2.5 cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={privacyAccepted}
                    onChange={(e) => setPrivacyAccepted(e.target.checked)}
                    className="w-4 h-4 mt-0.5 rounded border-slate-300 accent-[#D99B00]"
                  />
                  <span className="text-xs text-slate-600 leading-relaxed">{t.privacyAgreement}</span>
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-12 mt-2 rounded-xl font-bold text-sm text-slate-950 shadow-sm hover:brightness-95 active:scale-[0.99] transition-all disabled:opacity-60"
                  style={{ background: 'linear-gradient(135deg, #FACC15 0%, #D99B00 100%)' }}
                >
                  {submitting ? 'Creating account...' : t.register}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
