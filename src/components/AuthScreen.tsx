import React, { useEffect, useState } from 'react';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  deleteUser,
  GoogleAuthProvider,
  isSignInWithEmailLink,
  sendPasswordResetEmail,
  sendSignInLinkToEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithEmailLink,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Check, Eye, EyeOff, Globe, Lock, Mail, Ticket } from 'lucide-react';
import {
  auth,
  clearExplicitSignOut,
  clearPendingExpectedEmail,
  consumePendingAuthError,
  db,
  markExplicitSignOut,
  setPendingAuthError,
  setPendingExpectedEmail,
} from '../lib/firebase';
import {
  AVATAR_PRESETS,
  BRAND_LOGO_URL,
  generateNumericUid,
  generateUserInviteCode,
  isOwnerAdminEmail,
  normalizeEmail,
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
  const [loginEmailEdited, setLoginEmailEdited] = useState(false);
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
  const [googleBusy, setGoogleBusy] = useState(false);
  const [linkBusy, setLinkBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  useEffect(() => {
    const pendingErr = consumePendingAuthError();
    if (pendingErr) {
      setErrorMsg(pendingErr);
    }
  }, []);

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
    const cleanEmail = normalizeEmail(email);
    if (!isOwnerAdminEmail(cleanEmail)) return;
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

  const bootstrapUserAndWalletIfMissing = async (
    uid: string,
    email: string,
    options?: { passwordHash?: string; displayNameHint?: string; photoUrlHint?: string; referrerUid?: string }
  ) => {
    const cleanEmail = normalizeEmail(email);
    const [userSnap, walletSnap] = await Promise.all([
      getDoc(doc(db, 'users', uid)),
      getDoc(doc(db, 'wallets', uid)),
    ]);
    const writes: Promise<unknown>[] = [];
    let createdNumericUid = '';
    let createdDisplayName = '';

    if (!userSnap.exists()) {
      const numericUid = generateNumericUid();
      const ownCode = generateUserInviteCode();
      const baseHint = (options?.displayNameHint || cleanEmail.split('@')[0] || 'Player')
        .replace(/[^a-zA-Z0-9_ ]/g, '')
        .trim()
        .slice(0, 20);
      const safeDisplayName = baseHint.length >= 2 ? baseHint : `RWIN${numericUid.slice(-4)}`;
      createdNumericUid = numericUid;
      createdDisplayName = safeDisplayName;

      writes.push(
        setDoc(doc(db, 'users', uid), {
          userId: uid,
          rwinId: numericUid,
          displayName: safeDisplayName,
          email: cleanEmail,
          photoUrl: options?.photoUrlHint || AVATAR_PRESETS[0].url,
          vipLevel: 0,
          referralCode: ownCode,
          ...(options?.referrerUid ? { referredBy: options.referrerUid } : {}),
          status: 'ACTIVE',
          language,
          country,
          checkInStreak: 0,
          profileCompleted: false,
          ...(options?.passwordHash ? { loginPasswordHash: options.passwordHash } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        setDoc(doc(db, 'referralCodes', ownCode), {
          code: ownCode,
          ownerUid: uid,
          createdAt: serverTimestamp(),
        })
      );
      if (options?.referrerUid) {
        writes.push(
          setDoc(doc(db, 'referrals', `${options.referrerUid}_${uid}`), {
            referrerId: options.referrerUid,
            referredUserId: uid,
            referredNumericUid: numericUid,
            referredDisplayName: safeDisplayName,
            tier: 1,
            totalCommission: 0,
            createdAt: serverTimestamp(),
          })
        );
      }
    }

    if (!walletSnap.exists()) {
      writes.push(
        setDoc(doc(db, 'wallets', uid), {
          userId: uid,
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

    if (writes.length > 0) {
      await Promise.all(writes);
    }
    await ensureOwnerAdminRecord(uid, cleanEmail);
    return { createdNumericUid, createdDisplayName };
  };

  // Handle Firebase Passwordless Email Link completion with strict Gmail match
  useEffect(() => {
    if (!isSignInWithEmailLink(auth, window.location.href)) return;
    const savedExpected = normalizeEmail(localStorage.getItem('rwin_email_link_for'));
    const typedHint = normalizeEmail(loginEmail);
    const expectedEmail = savedExpected || typedHint;
    if (!expectedEmail || !expectedEmail.includes('@')) {
      setErrorMsg('Enter the exact Gmail address you requested the sign-in link for, then open the link again.');
      return;
    }

    let cancelled = false;
    void (async () => {
      setSubmitting(true);
      setErrorMsg('');
      try {
        clearExplicitSignOut();
        setPendingExpectedEmail(expectedEmail);
        await setPersistence(auth, rememberPassword ? browserLocalPersistence : browserSessionPersistence);
        const cred = await signInWithEmailLink(auth, expectedEmail, window.location.href);
        const actualEmail = normalizeEmail(cred.user.email);
        if (!actualEmail || actualEmail !== expectedEmail) {
          const msg = `Account mismatch: signed in as ${actualEmail || 'unknown'}, expected ${expectedEmail}. Signed out instead of opening a different account.`;
          markExplicitSignOut();
          clearPendingExpectedEmail();
          setPendingAuthError(msg);
          await signOut(auth);
          if (!cancelled) setErrorMsg(msg);
          return;
        }
        clearPendingExpectedEmail();
        localStorage.removeItem('rwin_email_link_for');
        localStorage.setItem('rwin_remember_email', actualEmail);
        window.history.replaceState({}, document.title, window.location.pathname);
        onAuthComplete();
        void bootstrapUserAndWalletIfMissing(cred.user.uid, actualEmail, {
          displayNameHint: cred.user.displayName || '',
          photoUrlHint: cred.user.photoURL || '',
        }).catch((e) => console.warn('Email link profile sync skipped:', e));
      } catch (err) {
        markExplicitSignOut();
        clearPendingExpectedEmail();
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to complete email link sign-in.');
        }
      } finally {
        if (!cancelled) setSubmitting(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleResetPassword = async () => {
    setErrorMsg('');
    setInfoMsg('');
    const email = normalizeEmail(loginEmail);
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

  const handleSendPasswordlessLink = async () => {
    setErrorMsg('');
    setInfoMsg('');
    const email = normalizeEmail(loginEmail);
    if (!email || !email.includes('@')) {
      setErrorMsg('Enter your Gmail address above first to receive a sign-in link.');
      return;
    }
    setLinkBusy(true);
    try {
      await sendSignInLinkToEmail(auth, email, {
        url: `${window.location.origin}${window.location.pathname}`,
        handleCodeInApp: true,
      });
      localStorage.setItem('rwin_email_link_for', email);
      setInfoMsg(`One-tap sign-in link sent to ${email}. Open the link in your Gmail to log in.`);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setErrorMsg('Email link sign-in is disabled in Firebase Console. Use Google Sign-In or Password.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to send sign-in link.');
      }
    } finally {
      setLinkBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    setInfoMsg('');
    const typedExpected = normalizeEmail(
      mode === 'register' ? regEmail : loginEmailEdited ? loginEmail : ''
    );
    if (typedExpected && !typedExpected.includes('@')) {
      setErrorMsg('Please enter a valid Gmail address or clear the field before using Google Sign-In.');
      return;
    }

    setGoogleBusy(true);
    try {
      clearExplicitSignOut();
      setPendingExpectedEmail(typedExpected);
      await setPersistence(auth, rememberPassword ? browserLocalPersistence : browserSessionPersistence);

      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({
        prompt: 'select_account',
        ...(typedExpected ? { login_hint: typedExpected } : {}),
      });

      const cred = await signInWithPopup(auth, provider);
      const actualEmail = normalizeEmail(cred.user.email);

      if (!actualEmail) {
        const msg = 'Google account did not return a verified email address. Signed out for safety.';
        markExplicitSignOut();
        clearPendingExpectedEmail();
        setPendingAuthError(msg);
        await signOut(auth);
        setErrorMsg(msg);
        return;
      }

      if (typedExpected && actualEmail !== typedExpected) {
        const msg = `Gmail mismatch: Google signed in with ${actualEmail}, but you entered ${typedExpected}. Signed out instead of opening a different account.`;
        markExplicitSignOut();
        clearPendingExpectedEmail();
        setPendingAuthError(msg);
        await signOut(auth);
        setErrorMsg(msg);
        return;
      }

      clearPendingExpectedEmail();
      if (rememberPassword) {
        localStorage.setItem('rwin_remember_email', actualEmail);
        localStorage.setItem('rwin_remember_flag', 'true');
      }

      // Check invite code only if Register mode AND user doc does not already exist
      let referrerUid: string | undefined;
      const cleanedInvite = inviteCode.trim().toUpperCase();
      const existingUserSnap = await getDoc(doc(db, 'users', cred.user.uid));
      if (!existingUserSnap.exists() && cleanedInvite) {
        try {
          const refCodeSnap = await getDoc(doc(db, 'referralCodes', cleanedInvite));
          if (refCodeSnap.exists() && refCodeSnap.data()?.active !== false && refCodeSnap.data()?.ownerUid) {
            referrerUid = String(refCodeSnap.data()?.ownerUid || '');
          } else {
            const legacySnap = await getDoc(doc(db, 'inviteCodes', cleanedInvite));
            if (legacySnap.exists() && legacySnap.data()?.active !== false && legacySnap.data()?.ownerUid) {
              referrerUid = String(legacySnap.data()?.ownerUid || '');
            }
          }
        } catch {
          // Non-fatal for Google Sign-In
        }
      }

      onAuthComplete();
      void bootstrapUserAndWalletIfMissing(cred.user.uid, actualEmail, {
        displayNameHint: cred.user.displayName || '',
        photoUrlHint: cred.user.photoURL || '',
        referrerUid,
      }).catch((bgErr) => console.warn('Background Google sync skipped:', bgErr));
    } catch (err: unknown) {
      clearPendingExpectedEmail();
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMsg('Google Sign-In popup was closed before completing.');
      } else if (code === 'auth/account-exists-with-different-credential') {
        setErrorMsg(
          'This Gmail already exists with Email/Password. Log in with your password and link Google in Account -> Settings.'
        );
      } else if (code === 'auth/operation-not-allowed') {
        setErrorMsg('Google Sign-In is not enabled in Firebase Authentication settings.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in with Google.');
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    const email = normalizeEmail(loginEmail);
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
      clearExplicitSignOut();
      setPendingExpectedEmail(email);
      await setPersistence(auth, rememberPassword ? browserLocalPersistence : browserSessionPersistence);
      if (rememberPassword) {
        localStorage.setItem('rwin_remember_email', email);
        localStorage.setItem('rwin_remember_flag', 'true');
      } else {
        localStorage.removeItem('rwin_remember_email');
        localStorage.setItem('rwin_remember_flag', 'false');
      }

      const cred = await signInWithEmailAndPassword(auth, email, loginPassword);
      const actualEmail = normalizeEmail(cred.user.email);
      if (!actualEmail || actualEmail !== email) {
        const msg = `Gmail mismatch: signed in as ${actualEmail || 'unknown'}, expected ${email}. Signed out instead of opening a different account.`;
        markExplicitSignOut();
        clearPendingExpectedEmail();
        setPendingAuthError(msg);
        await signOut(auth);
        setErrorMsg(msg);
        return;
      }

      clearPendingExpectedEmail();
      onAuthComplete();

      const pwdHash = await hashLoginPassword(cred.user.uid, loginPassword);
      void bootstrapUserAndWalletIfMissing(cred.user.uid, actualEmail, {
        passwordHash: pwdHash,
      }).catch((bgErr) => console.warn('Background login sync skipped:', bgErr));
    } catch (err: unknown) {
      clearPendingExpectedEmail();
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
          'Invalid Gmail or password. If you created your account in the Android app with Google, tap "Continue with Google" below or "Forgot / Set Password?".'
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

    const email = normalizeEmail(regEmail);
    const cleanedInvite = inviteCode.trim().toUpperCase();
    const isOwnerEmail = isOwnerAdminEmail(email);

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
      clearExplicitSignOut();
      setPendingExpectedEmail(email);
      await setPersistence(auth, browserLocalPersistence);
      const cred = await createUserWithEmailAndPassword(auth, email, regPassword);
      const actualEmail = normalizeEmail(cred.user.email);
      if (actualEmail && actualEmail !== email) {
        const msg = `Gmail mismatch: created account for ${actualEmail}, expected ${email}.`;
        markExplicitSignOut();
        clearPendingExpectedEmail();
        await signOut(auth);
        setErrorMsg(msg);
        setSubmitting(false);
        return;
      }
      clearPendingExpectedEmail();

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
      clearPendingExpectedEmail();
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/email-already-in-use') {
        setErrorMsg('This Gmail is already registered. Please log in or tap "Continue with Google" instead.');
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
                      onChange={(e) => {
                        setLoginEmail(e.target.value);
                        setLoginEmailEdited(true);
                      }}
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
                  disabled={submitting || googleBusy}
                  className="w-full h-12 mt-2 rounded-xl font-bold text-sm text-slate-950 shadow-sm hover:brightness-95 active:scale-[0.99] transition-all disabled:opacity-60"
                  style={{ background: 'linear-gradient(135deg, #FACC15 0%, #D99B00 100%)' }}
                >
                  {submitting ? 'Signing in...' : t.login}
                </button>

                <div className="relative py-1 flex items-center justify-center">
                  <span className="h-px bg-slate-200 flex-1" />
                  <span className="px-3 text-[11px] font-semibold text-slate-400 uppercase">or</span>
                  <span className="h-px bg-slate-200 flex-1" />
                </div>

                <button
                  type="button"
                  disabled={googleBusy || submitting}
                  onClick={handleGoogleSignIn}
                  className="w-full h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                    />
                  </svg>
                  <span>{googleBusy ? 'Connecting Google...' : 'Continue with Google (Syncs Android UID)'}</span>
                </button>

                <button
                  type="button"
                  disabled={linkBusy || submitting || googleBusy}
                  onClick={handleSendPasswordlessLink}
                  className="w-full py-1.5 text-[11px] font-semibold text-slate-500 hover:text-slate-900 underline-offset-2 hover:underline disabled:opacity-50"
                >
                  {linkBusy ? 'Sending sign-in link...' : 'Send passwordless sign-in link to Gmail'}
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
                  disabled={submitting || googleBusy}
                  className="w-full h-12 mt-2 rounded-xl font-bold text-sm text-slate-950 shadow-sm hover:brightness-95 active:scale-[0.99] transition-all disabled:opacity-60"
                  style={{ background: 'linear-gradient(135deg, #FACC15 0%, #D99B00 100%)' }}
                >
                  {submitting ? 'Creating account...' : t.register}
                </button>

                <button
                  type="button"
                  disabled={googleBusy || submitting}
                  onClick={handleGoogleSignIn}
                  className="w-full h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                    />
                  </svg>
                  <span>{googleBusy ? 'Connecting Google...' : 'Sign up / Continue with Google'}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
