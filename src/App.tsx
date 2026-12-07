import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User as FirebaseUser } from 'firebase/auth';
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
  Activity,
  Award,
  Bell,
  Gift,
  Globe,
  Home,
  Megaphone,
  Shield,
  TrendingUp,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  auth,
  clearPendingExpectedEmail,
  db,
  getPendingExpectedEmail,
  isExplicitSignOutMarked,
  markExplicitSignOut,
  performExplicitSignOut,
  setPendingAuthError,
} from './lib/firebase';
import {
  AVATAR_PRESETS,
  BRAND_LOGO_URL,
  DEFAULT_GLOBAL_CONFIG,
  formatCurrency,
  formatLocalTime,
  generateNumericUid,
  generateUserInviteCode,
  isOwnerAdminEmail,
  normalizeEmail,
  normalizeUserProfile,
  safeToDate,
} from './lib/constants';
import {
  buildCountryConfigsFromAndroid,
  DEFAULT_APP_CONFIG,
  mergeUserWithWallet,
  normalizeAppConfig,
  normalizeLeaderboardEntry,
  normalizePaymentMethod,
  normalizePromotion,
  normalizeWalletDoc,
  normalizeWinningFeedItem,
  normalizeWithdrawalAccount,
  updateUserDocWithRepair,
} from './lib/androidSync';
import { getSecondaryLanguageForCountry, getTranslations } from './lib/i18n';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthScreen } from './components/AuthScreen';
import { HomeDashboard } from './components/HomeDashboard';
import { ActivityAnalytics } from './components/ActivityAnalytics';
import { WingoArena } from './components/WingoArena';
import { WalletCenter } from './components/WalletCenter';
import { RewardsAndVip } from './components/RewardsAndVip';
import { PromotionScreen } from './components/PromotionScreen';
import { AccountAndSettings } from './components/AccountAndSettings';
import { OwnerConsole } from './components/owner/OwnerConsole';
import { SignalOverlayPanel } from './components/SignalOverlayPanel';
import type {
  AppConfigDoc,
  LanguageCode,
  LeaderboardDoc,
  NotificationDoc,
  PaymentMethodDoc,
  PlatformGlobalConfig,
  PromotionItem,
  UserProfile,
  WalletDoc,
  WingoInterval,
  WinningFeedDoc,
  WithdrawalAccountDoc,
} from './types/rwin';

type AppTab = 'home' | 'activity' | 'wingo' | 'wallet' | 'rewards' | 'promo' | 'account';

function detectSignalRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const hash = window.location.hash.toLowerCase();
  return (
    path === '/signal' ||
    path.startsWith('/signal/') ||
    params.get('mode') === 'signal' ||
    params.get('signal') === '1' ||
    hash.includes('signal')
  );
}

function RwinWorkspace() {
  const [isSignalRoute, setIsSignalRoute] = useState<boolean>(() => detectSignalRoute());
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [rawProfile, setRawProfile] = useState<UserProfile | null>(null);
  const [walletDoc, setWalletDoc] = useState<WalletDoc | null>(null);
  const [withdrawalAccounts, setWithdrawalAccounts] = useState<WithdrawalAccountDoc[]>([]);
  const [profileLoading, setProfileLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCounter, setRetryCounter] = useState(0);

  const [appConfig, setAppConfig] = useState<AppConfigDoc>(DEFAULT_APP_CONFIG);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodDoc[]>([]);
  const [gamesConfig, setGamesConfig] = useState<Record<string, Record<string, unknown>>>({});
  const [promotions, setPromotions] = useState<PromotionItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationDoc[]>([]);
  const [isAdminDocConfirmed, setIsAdminDocConfirmed] = useState(false);
  const [winningFeedItems, setWinningFeedItems] = useState<WinningFeedDoc[]>([]);
  const [leaderboardItems, setLeaderboardItems] = useState<LeaderboardDoc[]>([]);

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [wingoInterval, setWingoInterval] = useState<WingoInterval>('30s');
  const [walletMode, setWalletMode] = useState<'overview' | 'deposit' | 'withdraw' | 'ledger'>('overview');
  const [rewardsPanel, setRewardsPanel] = useState<'daily' | 'vault' | 'gift'>('daily');
  const [activitySubTab, setActivitySubTab] = useState<'game' | 'bets' | 'ledger' | 'stats'>('game');
  const [accountView, setAccountView] = useState<'overview' | 'support'>('overview');
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [ownerMode, setOwnerMode] = useState(false);

  const [language, setLanguage] = useState<LanguageCode>('EN');

  const initialRefCode = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('ref') || '').trim().toUpperCase();
  }, []);

  useEffect(() => {
    const syncRoute = () => setIsSignalRoute(detectSignalRoute());
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      if (u && isExplicitSignOutMarked()) {
        // Explicit sign-out is active: never auto-sign back into a cached Firebase session
        setFirebaseUser(null);
        setRawProfile(null);
        setWalletDoc(null);
        setWithdrawalAccounts([]);
        setNotifications([]);
        setIsAdminDocConfirmed(false);
        setProfileLoading(false);
        setLoadError(null);
        setOwnerMode(false);
        setAuthReady(true);
        void signOut(auth).catch(() => {});
        return;
      }

      if (u) {
        const expectedEmail = getPendingExpectedEmail();
        const actualEmail = normalizeEmail(u.email);
        if (expectedEmail && actualEmail !== expectedEmail) {
          const msg = `Gmail mismatch: signed in as ${actualEmail || 'unknown'}, expected ${expectedEmail}. Signed out for safety.`;
          markExplicitSignOut();
          clearPendingExpectedEmail();
          setPendingAuthError(msg);
          setFirebaseUser(null);
          setRawProfile(null);
          setWalletDoc(null);
          setWithdrawalAccounts([]);
          setNotifications([]);
          setIsAdminDocConfirmed(false);
          setProfileLoading(false);
          setLoadError(null);
          setOwnerMode(false);
          setAuthReady(true);
          void signOut(auth).catch(() => {});
          return;
        }
      }

      setFirebaseUser(u);
      setAuthReady(true);
      if (!u) {
        setRawProfile(null);
        setWalletDoc(null);
        setWithdrawalAccounts([]);
        setNotifications([]);
        setIsAdminDocConfirmed(false);
        setProfileLoading(false);
        setLoadError(null);
        setOwnerMode(false);
      } else {
        setLoadError(null);
        setProfileLoading(true);
      }
    });
    return () => unsub();
  }, []);

  // Core parallel listeners (`users/{uid}`, `wallets/{uid}`, `settings/app_config`, `games`, `users/{uid}/withdrawalAccounts`, `adminUsers/{uid}`)
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    if (!auth.currentUser || auth.currentUser.uid !== firebaseUser.uid) return;

    const uid = firebaseUser.uid;
    const email = normalizeEmail(firebaseUser.email);
    let active = true;
    let userLoaded = false;
    let walletLoaded = false;

    const maybeFinishLoading = () => {
      if (!active) return;
      if (userLoaded && walletLoaded) {
        window.clearTimeout(loadTimeoutTimer);
        setProfileLoading(false);
      }
    };

    const loadTimeoutTimer = window.setTimeout(() => {
      if (!active || auth.currentUser?.uid !== uid) return;
      if (!userLoaded || !walletLoaded) {
        setLoadError('Taking too long to load your profile or wallet. Please retry or log out.');
        setProfileLoading(false);
      }
    }, 8000);

    const unsubUser = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        if (snap.exists()) {
          const normalized = normalizeUserProfile(uid, snap.data() as Record<string, unknown>, email);
          setRawProfile(normalized);
          if (normalized.language) {
            setLanguage(normalized.language);
          }
          setLoadError(null);
          userLoaded = true;
          maybeFinishLoading();
        } else {
          if (isExplicitSignOutMarked()) return;
          const numericUid = generateNumericUid();
          const ownCode = generateUserInviteCode();
          const rawName = (email.split('@')[0] || 'Player').replace(/[^a-zA-Z0-9_ ]/g, '').slice(0, 20);
          const safeDisplayName = rawName.length >= 2 ? rawName : `RWIN${numericUid.slice(-4)}`;
          void Promise.all([
            setDoc(doc(db, 'users', uid), {
              userId: uid,
              rwinId: numericUid,
              displayName: safeDisplayName,
              email,
              photoUrl: AVATAR_PRESETS[0].url,
              vipLevel: 0,
              referralCode: ownCode,
              status: 'ACTIVE',
              language: 'EN',
              country: 'BD',
              checkInStreak: 0,
              profileCompleted: false,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
            setDoc(doc(db, 'referralCodes', ownCode), {
              code: ownCode,
              ownerUid: uid,
              createdAt: serverTimestamp(),
            }),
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
            }),
          ])
            .then(() => {
              if (!active || auth.currentUser?.uid !== uid) return;
              userLoaded = true;
              walletLoaded = true;
              setLoadError(null);
              maybeFinishLoading();
            })
            .catch((err) => {
              if (!active || auth.currentUser?.uid !== uid) return;
              window.clearTimeout(loadTimeoutTimer);
              const msg = err instanceof Error ? err.message : 'Unable to initialize profile.';
              setLoadError(`[profile] ${msg}`);
              setProfileLoading(false);
            });
        }
      },
      (err) => {
        if (!active || !auth.currentUser || auth.currentUser.uid !== uid) return;
        window.clearTimeout(loadTimeoutTimer);
        const msg = err instanceof Error ? err.message : 'Unable to load user profile.';
        setLoadError(`[profile] ${msg}`);
        setProfileLoading(false);
      }
    );

    const unsubWallet = onSnapshot(
      doc(db, 'wallets', uid),
      (snap) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        if (snap.exists()) {
          setWalletDoc(normalizeWalletDoc(uid, snap.data() as Record<string, unknown>));
        } else {
          setWalletDoc(null);
        }
        walletLoaded = true;
        maybeFinishLoading();
      },
      (err) => {
        if (!active || !auth.currentUser || auth.currentUser.uid !== uid) return;
        window.clearTimeout(loadTimeoutTimer);
        const msg = err instanceof Error ? err.message : 'Unable to load wallet.';
        setLoadError(`[wallet] ${msg}`);
        setProfileLoading(false);
      }
    );

    const unsubWithdrawalAccounts = onSnapshot(
      collection(db, 'users', uid, 'withdrawalAccounts'),
      (snap) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        setWithdrawalAccounts(
          snap.docs
            .map((d) => normalizeWithdrawalAccount(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        );
      },
      (err) => {
        if (!active || !auth.currentUser || auth.currentUser.uid !== uid) return;
        console.warn('withdrawalAccounts snapshot warning:', err);
      }
    );

    const unsubAppConfig = onSnapshot(
      doc(db, 'settings', 'app_config'),
      (snap) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        if (snap.exists()) {
          setAppConfig(normalizeAppConfig(snap.data() as Record<string, unknown>));
        }
      },
      (err) => {
        if (!active || !auth.currentUser || auth.currentUser.uid !== uid) return;
        console.warn('settings/app_config snapshot warning:', err);
      }
    );

    const unsubGames = onSnapshot(
      collection(db, 'games'),
      (snap) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        const map: Record<string, Record<string, unknown>> = {};
        snap.docs.forEach((d) => {
          map[d.id] = d.data() as Record<string, unknown>;
        });
        setGamesConfig(map);
      },
      (err) => {
        if (!active || !auth.currentUser || auth.currentUser.uid !== uid) return;
        console.warn('games snapshot warning:', err);
      }
    );

    const unsubAdminUser = onSnapshot(
      doc(db, 'adminUsers', uid),
      (snap) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        if (snap.exists()) {
          setIsAdminDocConfirmed(true);
        } else {
          setIsAdminDocConfirmed(false);
          if (isOwnerAdminEmail(email)) {
            void setDoc(doc(db, 'adminUsers', uid), {
              uid,
              email,
              role: 'SUPER_ADMIN',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }).catch((err) => console.warn('adminUsers ensure skipped:', err));
          }
        }
      },
      (err) => {
        if (!active || !auth.currentUser || auth.currentUser.uid !== uid) return;
        setIsAdminDocConfirmed(false);
        console.warn('adminUsers snapshot warning:', err);
      }
    );

    return () => {
      active = false;
      window.clearTimeout(loadTimeoutTimer);
      unsubUser();
      unsubWallet();
      unsubWithdrawalAccounts();
      unsubAppConfig();
      unsubGames();
      unsubAdminUser();
    };
  }, [authReady, firebaseUser, retryCounter]);

  // Deferred background listeners for secondary feeds & payment channels (non-blocking)
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    if (!auth.currentUser || auth.currentUser.uid !== firebaseUser.uid) return;

    const uid = firebaseUser.uid;
    let cancelled = false;
    let unsubs: (() => void)[] = [];

    const timer = window.setTimeout(() => {
      if (cancelled || !auth.currentUser || auth.currentUser.uid !== uid) return;
      const unsubPaymentMethods = onSnapshot(
        collection(db, 'paymentMethods'),
        (snap) => {
          if (cancelled || auth.currentUser?.uid !== uid) return;
          setPaymentMethods(
            snap.docs.map((d) => normalizePaymentMethod(d.id, d.data() as Record<string, unknown>))
          );
        },
        (err) => {
          if (cancelled || !auth.currentUser || auth.currentUser.uid !== uid) return;
          console.warn('paymentMethods snapshot warning:', err);
        }
      );

      const unsubPromos = onSnapshot(
        collection(db, 'promotions'),
        (snap) => {
          if (cancelled || auth.currentUser?.uid !== uid) return;
          const list = snap.docs
            .map((d) => normalizePromotion(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          setPromotions(list);
        },
        (err) => {
          if (cancelled || !auth.currentUser || auth.currentUser.uid !== uid) return;
          console.warn('promotions snapshot warning:', err);
        }
      );

      const unsubNotifications = onSnapshot(
        query(collection(db, 'notifications'), where('userId', '==', uid)),
        (snap) => {
          if (cancelled || auth.currentUser?.uid !== uid) return;
          setNotifications(
            snap.docs
              .map((d) => {
                const r = d.data() as Record<string, unknown>;
                return {
                  id: d.id,
                  userId: String(r.userId || uid),
                  title: String(r.title || 'Notification'),
                  message: String(r.message || ''),
                  type: String(r.type || 'INFO'),
                  read: r.read === true,
                  createdAt: safeToDate(r.createdAt).toISOString(),
                };
              })
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          );
        },
        (err) => {
          if (cancelled || !auth.currentUser || auth.currentUser.uid !== uid) return;
          console.warn('notifications snapshot warning:', err);
        }
      );

      const unsubWinningFeed = onSnapshot(
        collection(db, 'winningFeed'),
        (snap) => {
          if (cancelled || auth.currentUser?.uid !== uid) return;
          setWinningFeedItems(
            snap.docs
              .map((d) => normalizeWinningFeedItem(d.id, d.data() as Record<string, unknown>))
              .sort((a, b) => a.sortOrder - b.sortOrder || b.updatedAt.localeCompare(a.updatedAt))
          );
        },
        (err) => {
          if (cancelled || !auth.currentUser || auth.currentUser.uid !== uid) return;
          console.warn('winningFeed snapshot warning:', err);
        }
      );

      const unsubLeaderboard = onSnapshot(
        collection(db, 'leaderboard'),
        (snap) => {
          if (cancelled || auth.currentUser?.uid !== uid) return;
          setLeaderboardItems(
            snap.docs
              .map((d) => normalizeLeaderboardEntry(d.id, d.data() as Record<string, unknown>))
              .sort((a, b) => b.todayTradeVolume - a.todayTradeVolume || b.fullBalance - a.fullBalance)
          );
        },
        (err) => {
          if (cancelled || !auth.currentUser || auth.currentUser.uid !== uid) return;
          console.warn('leaderboard snapshot warning:', err);
        }
      );

      unsubs = [unsubPaymentMethods, unsubPromos, unsubNotifications, unsubWinningFeed, unsubLeaderboard];
    }, 50);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, firebaseUser, retryCounter]);

  const userProfile = useMemo(() => {
    if (!rawProfile) return null;
    return mergeUserWithWallet(rawProfile, walletDoc);
  }, [rawProfile, walletDoc]);

  const { bdConfig, inConfig } = useMemo(
    () => buildCountryConfigsFromAndroid(appConfig, paymentMethods),
    [appConfig, paymentMethods]
  );

  const globalConfig: PlatformGlobalConfig = useMemo(
    () => ({
      ...DEFAULT_GLOBAL_CONFIG,
      announcement: appConfig.announcement || DEFAULT_GLOBAL_CONFIG.announcement,
      updatedAt: appConfig.updatedAt || DEFAULT_GLOBAL_CONFIG.updatedAt,
    }),
    [appConfig]
  );

  const handleChangeLanguage = async (nextLang: LanguageCode) => {
    setLanguage(nextLang);
    if (userProfile) {
      try {
        await updateUserDocWithRepair(
          userProfile.uid,
          { language: nextLang },
          userProfile.email
        );
      } catch (err) {
        console.warn('Language sync skipped:', err);
      }
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F6F7FB] flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-2 border-[#EAB308] border-t-transparent animate-spin" />
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <>
        <AuthScreen initialRefCode={initialRefCode} onAuthComplete={() => setProfileLoading(true)} />
        {isSignalRoute && (
          <SignalOverlayPanel
            activeInterval={wingoInterval}
            onChangeInterval={setWingoInterval}
            authUid={null}
          />
        )}
      </>
    );
  }

  if (profileLoading) {
    return (
      <div className="min-h-screen bg-[#F6F7FB] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border border-slate-200 px-6 py-4 flex items-center gap-3 text-sm font-semibold text-slate-700 shadow-xs">
          <div className="w-4 h-4 rounded-full border-2 border-[#EAB308] border-t-transparent animate-spin" />
          <span>Loading RWIN workspace...</span>
        </div>
      </div>
    );
  }

  if (loadError || !userProfile) {
    return (
      <div className="min-h-screen bg-[#F6F7FB] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-extrabold text-slate-900">Unable to Load Account Data</h2>
            <p className="text-xs text-slate-500 font-mono break-all">
              Gmail: {firebaseUser.email || 'Unknown'} · Auth UID: {firebaseUser.uid}
            </p>
          </div>
          <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-medium text-red-700 break-words">
            {loadError || 'Profile or wallet data could not be loaded.'}
          </div>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => {
                setLoadError(null);
                setProfileLoading(true);
                setRetryCounter((c) => c + 1);
              }}
              className="flex-1 h-11 rounded-xl font-bold text-xs text-slate-950"
              style={{ background: 'linear-gradient(135deg, #FACC15 0%, #D99B00 100%)' }}
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => {
                void performExplicitSignOut();
              }}
              className="flex-1 h-11 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-[#DC2626] text-xs font-bold"
            >
              Log out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isOwner =
    isOwnerAdminEmail(userProfile.email) ||
    isOwnerAdminEmail(firebaseUser.email) ||
    userProfile.role === 'SUPER_ADMIN' ||
    isAdminDocConfirmed;

  if (ownerMode && isOwner) {
    return (
      <OwnerConsole
        adminUser={userProfile}
        appConfig={appConfig}
        paymentMethods={paymentMethods}
        gamesConfig={gamesConfig}
        globalConfig={globalConfig}
        bdConfig={bdConfig}
        inConfig={inConfig}
        promotions={promotions}
        winningFeedItems={winningFeedItems}
        leaderboardItems={leaderboardItems}
        onExit={() => setOwnerMode(false)}
      />
    );
  }

  const activeCountryConfig = userProfile.country === 'BD' ? bdConfig : inConfig;
  const secondaryLang = getSecondaryLanguageForCountry(userProfile.country);
  const effectiveLang: LanguageCode = language === 'EN' ? 'EN' : secondaryLang.code;
  const t = getTranslations(effectiveLang);

  const sym = userProfile.country === 'IN' ? '₹' : '৳';
  const desktopNavItems: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'home', label: t.home, icon: Home },
    { id: 'activity', label: 'Activity', icon: Activity },
    { id: 'wingo', label: t.wingo, icon: TrendingUp },
    { id: 'wallet', label: t.wallet, icon: Wallet },
    { id: 'rewards', label: `Get ${sym}1,000`, icon: Award },
    { id: 'promo', label: 'Promotion', icon: Users },
    { id: 'account', label: t.account, icon: User },
  ];

  const announcementText =
    effectiveLang === 'BN'
      ? globalConfig.announcementBn || globalConfig.announcement
      : effectiveLang === 'HI'
        ? globalConfig.announcementHi || globalConfig.announcement
        : globalConfig.announcement;

  return (
    <div className="min-h-screen bg-[#F4F5F7] pb-24 lg:pb-10">
      {/* Desktop Top Bar (Mobile uses exact Android-native per-screen headers) */}
      <header className="hidden lg:block sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-5xl mx-auto px-6 h-14 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="flex items-center gap-2.5 shrink-0"
          >
            <img
              src={BRAND_LOGO_URL}
              alt="RWIN"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full object-cover border border-[#FACC15]"
            />
            <span className="text-lg font-black font-display tracking-tight text-slate-900 whitespace-nowrap">
              {appConfig.platformName || 'RWIN'}
            </span>
          </button>

          {/* Desktop Navigation */}
          <nav className="flex items-center gap-5 text-sm font-semibold text-slate-600">
            {desktopNavItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'wallet') setWalletMode('overview');
                  if (item.id === 'account') setAccountView('overview');
                  setActiveTab(item.id);
                }}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === item.id
                    ? 'text-slate-950 font-bold border-b-2 border-[#F59E0B]'
                    : 'hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Right Action Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-xs font-mono font-bold text-slate-900">
              <span>{formatCurrency(userProfile.balance, userProfile.country)}</span>
            </div>

            <button
              type="button"
              onClick={() => setNotificationsOpen(true)}
              className="relative w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              <span className="absolute top-1.5 right-2 w-1.5 h-1.5 rounded-full bg-[#EF4444]" />
            </button>

            <div className="flex items-center bg-slate-100 rounded-lg p-0.5 text-xs font-bold">
              <Globe className="w-3.5 h-3.5 text-slate-500 mx-1.5" />
              <button
                type="button"
                onClick={() => handleChangeLanguage('EN')}
                className={`px-2 py-1 rounded-md transition-colors whitespace-nowrap ${
                  effectiveLang === 'EN' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => handleChangeLanguage(secondaryLang.code)}
                className={`px-2 py-1 rounded-md transition-colors whitespace-nowrap ${
                  effectiveLang === secondaryLang.code ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {secondaryLang.label}
              </button>
            </div>

            {isOwner && (
              <button
                type="button"
                onClick={() => setOwnerMode(true)}
                className="px-3 py-1.5 rounded-xl font-bold text-xs text-slate-950 flex items-center gap-1 whitespace-nowrap shrink-0"
                style={{ background: 'linear-gradient(135deg, #FACC15 0%, #D99B00 100%)' }}
              >
                <Shield className="w-3.5 h-3.5" />
                <span>{t.ownerPanel}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-5xl mx-auto px-3 sm:px-6 pt-2 lg:pt-5">
        {activeTab === 'home' && (
          <HomeDashboard
            user={userProfile}
            globalConfig={globalConfig}
            language={effectiveLang}
            winningFeedItems={winningFeedItems}
            leaderboardItems={leaderboardItems}
            onNavigateTab={(tab) => {
              if (tab === 'wallet') setWalletMode('overview');
              if (tab === 'account') setAccountView('overview');
              setActiveTab(tab);
            }}
            onOpenWingoMarket={(interval) => {
              setWingoInterval(interval);
              setActiveTab('wingo');
            }}
            onOpenWalletMode={(mode) => {
              setWalletMode(mode);
              setActiveTab('wallet');
            }}
            onOpenRewardsPanel={(panel) => {
              setRewardsPanel(panel);
              setActiveTab('rewards');
            }}
            onOpenActivitySubTab={(sub) => {
              setActivitySubTab(sub);
              setActiveTab('activity');
            }}
            onOpenNotifications={() => setNotificationsOpen(true)}
            onOpenOwnerConsole={() => setOwnerMode(true)}
            onOpenSupport={() => {
              setAccountView('support');
              setActiveTab('account');
            }}
          />
        )}

        {activeTab === 'activity' && (
          <ActivityAnalytics
            user={userProfile}
            language={effectiveLang}
            initialSubTab={activitySubTab}
            onBack={() => setActiveTab('home')}
          />
        )}

        {activeTab === 'wingo' && (
          <WingoArena
            user={userProfile}
            globalConfig={globalConfig}
            gamesConfig={gamesConfig}
            language={effectiveLang}
            activeInterval={wingoInterval}
            onChangeInterval={setWingoInterval}
            onBack={() => setActiveTab('home')}
            onOpenWalletMode={(mode) => {
              setWalletMode(mode);
              setActiveTab('wallet');
            }}
          />
        )}

        {activeTab === 'wallet' && (
          <WalletCenter
            user={userProfile}
            countryConfig={activeCountryConfig}
            appConfig={appConfig}
            withdrawalAccounts={withdrawalAccounts}
            language={effectiveLang}
            initialMode={walletMode}
            onBack={() => setActiveTab('home')}
            onOpenVault={() => {
              setRewardsPanel('vault');
              setActiveTab('rewards');
            }}
          />
        )}

        {activeTab === 'rewards' && (
          <RewardsAndVip
            user={userProfile}
            countryConfig={activeCountryConfig}
            language={effectiveLang}
            focusPanel={rewardsPanel}
            onBack={() => setActiveTab('home')}
          />
        )}

        {activeTab === 'promo' && (
          <PromotionScreen
            user={userProfile}
            language={effectiveLang}
            promotions={promotions}
            onBack={() => setActiveTab('home')}
          />
        )}

        {activeTab === 'account' && (
          <AccountAndSettings
            user={userProfile}
            language={effectiveLang}
            announcementText={announcementText}
            onChangeLanguage={handleChangeLanguage}
            onOpenOwnerConsole={() => setOwnerMode(true)}
            onOpenWalletMode={(mode) => {
              setWalletMode(mode);
              setActiveTab('wallet');
            }}
            onOpenRewardsPanel={(panel) => {
              setRewardsPanel(panel);
              setActiveTab('rewards');
            }}
            onOpenActivitySubTab={(sub) => {
              setActivitySubTab(sub);
              setActiveTab('activity');
            }}
            onOpenNotifications={() => setNotificationsOpen(true)}
            initialView={accountView}
          />
        )}
      </main>

      {/* Mobile 5-Tab Bottom Navigation with Center Raised Gold Coin CTA */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-[0_-4px_20px_rgba(15,23,42,0.06)]">
        <div className="grid grid-cols-5 h-15 items-center px-1">
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className={`flex flex-col items-center justify-center gap-0.5 h-full transition-colors ${
              activeTab === 'home' ? 'text-[#F59E0B] font-extrabold' : 'text-slate-500 font-semibold'
            }`}
          >
            <Home className="w-5 h-5" />
            <span className="text-[10px] leading-none">{t.home}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActivitySubTab('game');
              setActiveTab('activity');
            }}
            className={`flex flex-col items-center justify-center gap-0.5 h-full transition-colors ${
              activeTab === 'activity' ? 'text-[#F59E0B] font-extrabold' : 'text-slate-500 font-semibold'
            }`}
          >
            <Activity className="w-5 h-5" />
            <span className="text-[10px] leading-none">Activity</span>
          </button>

          {/* Center Raised Gold Coin CTA */}
          <button
            type="button"
            onClick={() => setActiveTab('rewards')}
            className="flex flex-col items-center justify-end pb-1.5 h-full relative"
          >
            <span
              className={`-mt-6 w-12 h-12 rounded-full flex items-center justify-center border-4 border-white shadow-md transition-transform active:scale-95 ${
                activeTab === 'rewards' ? 'ring-2 ring-[#F59E0B]' : ''
              }`}
              style={{ background: 'linear-gradient(135deg, #FDE047 0%, #F59E0B 100%)' }}
            >
              <Gift className="w-5 h-5 text-slate-950" />
            </span>
            <span
              className={`text-[10px] font-extrabold leading-none mt-1 whitespace-nowrap ${
                activeTab === 'rewards' ? 'text-[#D97706]' : 'text-slate-700'
              }`}
            >
              Get {sym}1,000
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('promo')}
            className={`flex flex-col items-center justify-center gap-0.5 h-full transition-colors ${
              activeTab === 'promo' ? 'text-[#F59E0B] font-extrabold' : 'text-slate-500 font-semibold'
            }`}
          >
            <Users className="w-5 h-5" />
            <span className="text-[10px] leading-none">Promotion</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAccountView('overview');
              setActiveTab('account');
            }}
            className={`flex flex-col items-center justify-center gap-0.5 h-full transition-colors ${
              activeTab === 'account' ? 'text-[#F59E0B] font-extrabold' : 'text-slate-500 font-semibold'
            }`}
          >
            <User className="w-5 h-5" />
            <span className="text-[10px] leading-none">{t.account}</span>
          </button>
        </div>
      </nav>

      {/* Notifications Drawer / Modal */}
      {notificationsOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-5 shadow-xl space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-amber-100 text-[#D97706] flex items-center justify-center">
                  <Bell className="w-4 h-4" />
                </span>
                <h3 className="text-base font-extrabold text-slate-900">Notifications</h3>
              </div>
              <button
                type="button"
                onClick={() => setNotificationsOpen(false)}
                className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 overflow-y-auto flex-1 pr-0.5">
              <div className="rounded-2xl bg-[#FFFBEB] border border-amber-200 p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
                  <Megaphone className="w-3.5 h-3.5 text-[#D97706]" />
                  <span>Latest Platform Notice</span>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">{announcementText}</p>
              </div>
              <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3.5 text-xs text-slate-600">
                <div className="font-bold text-slate-800">
                  Account Status: {userProfile.status === 'suspended' ? 'Suspended' : 'Active'}
                </div>
                <div className="mt-0.5">
                  UID {userProfile.numericUid} · VIP {userProfile.vipLevel} · Safe Vault{' '}
                  {formatCurrency(userProfile.vaultBalance || 0, userProfile.country)}
                </div>
              </div>

              {notifications.length > 0 && (
                <div className="space-y-2 pt-1">
                  <div className="text-[11px] font-extrabold text-slate-500 uppercase px-1">
                    Account Activity Alerts
                  </div>
                  {notifications.slice(0, 15).map((n) => (
                    <div
                      key={n.id}
                      className="rounded-2xl bg-white border border-slate-200/80 p-3 space-y-1 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-slate-900">{n.title}</span>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">
                          {formatLocalTime(n.createdAt, userProfile.country)}
                        </span>
                      </div>
                      <p className="text-slate-600 leading-relaxed">{n.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setNotificationsOpen(false)}
              className="w-full h-10 rounded-full bg-[#FACC15] text-slate-950 text-xs font-extrabold shrink-0"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {isSignalRoute && (
        <SignalOverlayPanel
          activeInterval={wingoInterval}
          onChangeInterval={setWingoInterval}
          authUid={firebaseUser.uid}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <RwinWorkspace />
    </ErrorBoundary>
  );
}
