import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Award,
  Globe,
  Home,
  Shield,
  TrendingUp,
  User,
  Users,
  Wallet,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from './lib/firebase';
import {
  AVATAR_PRESETS,
  BRAND_LOGO_URL,
  DEFAULT_BD_CONFIG,
  DEFAULT_GLOBAL_CONFIG,
  DEFAULT_IN_CONFIG,
  DEFAULT_SHOWCASE_ITEMS,
  formatCurrency,
  generateNumericUid,
  generateUserInviteCode,
  normalizeUserProfile,
  OWNER_EMAIL,
} from './lib/constants';
import { getSecondaryLanguageForCountry, getTranslations } from './lib/i18n';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthScreen } from './components/AuthScreen';
import { HomeDashboard } from './components/HomeDashboard';
import { WingoArena } from './components/WingoArena';
import { WalletCenter } from './components/WalletCenter';
import { RewardsAndVip } from './components/RewardsAndVip';
import { PromotionScreen } from './components/PromotionScreen';
import { AccountAndSettings } from './components/AccountAndSettings';
import { OwnerConsole } from './components/owner/OwnerConsole';
import type {
  LanguageCode,
  PlatformCountryConfig,
  PlatformGlobalConfig,
  PromotionItem,
  UserProfile,
  WingoInterval,
  WinningShowcaseItem,
} from './types/rwin';

type AppTab = 'home' | 'wingo' | 'wallet' | 'rewards' | 'promo' | 'account';

function RwinWorkspace() {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);

  const [globalConfig, setGlobalConfig] = useState<PlatformGlobalConfig>(DEFAULT_GLOBAL_CONFIG);
  const [bdConfig, setBdConfig] = useState<PlatformCountryConfig>(DEFAULT_BD_CONFIG);
  const [inConfig, setInConfig] = useState<PlatformCountryConfig>(DEFAULT_IN_CONFIG);
  const [promotions, setPromotions] = useState<PromotionItem[]>([]);
  const [showcaseItems, setShowcaseItems] = useState<WinningShowcaseItem[]>(DEFAULT_SHOWCASE_ITEMS);

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [wingoInterval, setWingoInterval] = useState<WingoInterval>('30s');
  const [walletMode, setWalletMode] = useState<'deposit' | 'withdraw' | 'ledger'>('deposit');
  const [rewardsPanel, setRewardsPanel] = useState<'daily' | 'vault' | 'gift'>('daily');
  const [accountView, setAccountView] = useState<'overview' | 'support'>('overview');
  const [ownerMode, setOwnerMode] = useState(false);

  const [language, setLanguage] = useState<LanguageCode>('EN');

  const initialRefCode = React.useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('ref') || '').trim().toUpperCase();
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
      setAuthReady(true);
      if (!u) {
        setUserProfile(null);
        setProfileLoading(false);
        setOwnerMode(false);
      } else {
        setProfileLoading(true);
      }
    });
    return () => unsub();
  }, []);

  // Subscribe to signed-in user's profile & platform configs
  useEffect(() => {
    if (!authReady || !firebaseUser) return;

    const userRef = doc(db, 'users', firebaseUser.uid);
    const unsubUser = onSnapshot(
      userRef,
      async (snap) => {
        if (snap.exists()) {
          const normalized = normalizeUserProfile(
            firebaseUser.uid,
            snap.data() as Record<string, unknown>,
            firebaseUser.email || ''
          );
          setUserProfile(normalized);
          if (normalized.language) {
            setLanguage(normalized.language);
          }
          setProfileLoading(false);
        } else {
          // Ensure profile exists if Firebase Auth user signed in before doc creation
          try {
            const email = (firebaseUser.email || '').toLowerCase();
            const isOwner = email === OWNER_EMAIL.toLowerCase();
            const now = new Date().toISOString();
            const numericUid = generateNumericUid();
            const ownCode = generateUserInviteCode();
            const created: UserProfile = {
              uid: firebaseUser.uid,
              numericUid,
              email,
              nickname: email.split('@')[0].slice(0, 20) || 'Player',
              avatarUrl: AVATAR_PRESETS[0].url,
              country: 'BD',
              currency: 'BDT',
              language: 'EN',
              role: isOwner ? 'SUPER_ADMIN' : 'user',
              status: 'active',
              inviteCode: ownCode,
              referralChain: [],
              balance: 0,
              vaultBalance: 0,
              turnoverRequired: 0,
              totalDeposit: 0,
              totalWithdraw: 0,
              totalBet: 0,
              vipLevel: 0,
              dailyCheckInStreak: 0,
              todayWithdrawCount: 0,
              savedAccounts: [],
              createdAt: now,
              updatedAt: now,
            };
            await setDoc(userRef, created);
            await setDoc(doc(db, 'inviteCodes', ownCode), {
              code: ownCode,
              ownerUid: firebaseUser.uid,
              ownerNumericUid: numericUid,
              referralChain: [],
              active: true,
              createdAt: now,
            });
          } catch (err) {
            console.warn('Profile bootstrap deferred:', err);
          }
          setProfileLoading(false);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${firebaseUser.uid}`)
    );

    const unsubGlobal = onSnapshot(
      doc(db, 'platformConfig', 'global'),
      (snap) => {
        if (snap.exists()) setGlobalConfig({ ...DEFAULT_GLOBAL_CONFIG, ...(snap.data() as PlatformGlobalConfig) });
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'platformConfig/global')
    );

    const unsubBd = onSnapshot(
      doc(db, 'platformConfig', 'BD'),
      (snap) => {
        if (snap.exists()) setBdConfig({ ...DEFAULT_BD_CONFIG, ...(snap.data() as PlatformCountryConfig) });
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'platformConfig/BD')
    );

    const unsubIn = onSnapshot(
      doc(db, 'platformConfig', 'IN'),
      (snap) => {
        if (snap.exists()) setInConfig({ ...DEFAULT_IN_CONFIG, ...(snap.data() as PlatformCountryConfig) });
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'platformConfig/IN')
    );

    const unsubPromos = onSnapshot(
      query(collection(db, 'promotions'), orderBy('createdAt', 'desc')),
      (snap) => setPromotions(snap.docs.map((d) => d.data() as PromotionItem)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'promotions')
    );

    const unsubShowcase = onSnapshot(
      query(collection(db, 'winningShowcase'), orderBy('rank', 'asc')),
      (snap) => {
        if (!snap.empty) {
          setShowcaseItems(snap.docs.map((d) => d.data() as WinningShowcaseItem));
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'winningShowcase')
    );

    return () => {
      unsubUser();
      unsubGlobal();
      unsubBd();
      unsubIn();
      unsubPromos();
      unsubShowcase();
    };
  }, [authReady, firebaseUser]);

  // Seed default Firestore config documents when Owner signs in for the first time
  useEffect(() => {
    if (!userProfile) return;
    const isOwner =
      userProfile.email.toLowerCase() === OWNER_EMAIL.toLowerCase() ||
      userProfile.role === 'SUPER_ADMIN';
    if (!isOwner) return;

    void (async () => {
      try {
        const [gSnap, bdSnap, inSnap] = await Promise.all([
          getDoc(doc(db, 'platformConfig', 'global')),
          getDoc(doc(db, 'platformConfig', 'BD')),
          getDoc(doc(db, 'platformConfig', 'IN')),
        ]);
        if (!gSnap.exists()) await setDoc(doc(db, 'platformConfig', 'global'), DEFAULT_GLOBAL_CONFIG);
        if (!bdSnap.exists()) await setDoc(doc(db, 'platformConfig', 'BD'), DEFAULT_BD_CONFIG);
        if (!inSnap.exists()) await setDoc(doc(db, 'platformConfig', 'IN'), DEFAULT_IN_CONFIG);

        const firstWinSnap = await getDoc(doc(db, 'winningShowcase', DEFAULT_SHOWCASE_ITEMS[0].id));
        if (!firstWinSnap.exists()) {
          await Promise.all(
            DEFAULT_SHOWCASE_ITEMS.map((item) => setDoc(doc(db, 'winningShowcase', item.id), item))
          );
        }
      } catch {
        // ignore if already initialized
      }
    })();
  }, [userProfile]);

  const handleChangeLanguage = async (nextLang: LanguageCode) => {
    setLanguage(nextLang);
    if (userProfile) {
      try {
        await updateDoc(doc(db, 'users', userProfile.uid), {
          language: nextLang,
          updatedAt: new Date().toISOString(),
        });
      } catch {
        // ignore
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
    return <AuthScreen initialRefCode={initialRefCode} onAuthComplete={() => setProfileLoading(true)} />;
  }

  if (profileLoading || !userProfile) {
    return (
      <div className="min-h-screen bg-[#F6F7FB] flex items-center justify-center">
        <div className="bg-white rounded-2xl border border-slate-200 px-6 py-4 text-sm font-semibold text-slate-700">
          Loading RWIN workspace...
        </div>
      </div>
    );
  }

  const isOwner =
    userProfile.email.toLowerCase() === OWNER_EMAIL.toLowerCase() ||
    userProfile.role === 'SUPER_ADMIN';

  if (ownerMode && isOwner) {
    return (
      <OwnerConsole
        adminUser={userProfile}
        globalConfig={globalConfig}
        bdConfig={bdConfig}
        inConfig={inConfig}
        promotions={promotions}
        showcaseItems={showcaseItems}
        onExit={() => setOwnerMode(false)}
      />
    );
  }

  const activeCountryConfig = userProfile.country === 'BD' ? bdConfig : inConfig;
  const secondaryLang = getSecondaryLanguageForCountry(userProfile.country);
  const effectiveLang: LanguageCode =
    language === 'EN' ? 'EN' : secondaryLang.code;
  const t = getTranslations(effectiveLang);

  const navItems: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'home', label: t.home, icon: Home },
    { id: 'wingo', label: t.wingo, icon: TrendingUp },
    { id: 'wallet', label: t.wallet, icon: Wallet },
    { id: 'rewards', label: 'VIP', icon: Award },
    { id: 'promo', label: t.promo, icon: Users },
    { id: 'account', label: t.account, icon: User },
  ];

  return (
    <div className="min-h-screen bg-[#F6F7FB] pb-20 lg:pb-10">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="flex items-center gap-2.5 shrink-0"
          >
            <img
              src={BRAND_LOGO_URL}
              alt="RWIN"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover border border-slate-200"
            />
            <span className="text-lg font-extrabold font-display tracking-tight text-slate-900 whitespace-nowrap">
              RWIN
            </span>
          </button>

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-6 text-sm font-semibold text-slate-600">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === item.id
                    ? 'text-slate-950 font-bold border-b-2 border-[#EAB308]'
                    : 'hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Right Action Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-xs font-mono font-bold text-slate-900">
              <span>{formatCurrency(userProfile.balance, userProfile.country)}</span>
            </div>

            <div className="flex items-center bg-slate-100 rounded-lg p-0.5 text-xs font-bold">
              <Globe className="w-3.5 h-3.5 text-slate-500 mx-1.5 hidden sm:block" />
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
                <span className="hidden sm:inline">{t.ownerPanel}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5">
        {activeTab === 'home' && (
          <HomeDashboard
            user={userProfile}
            globalConfig={globalConfig}
            language={effectiveLang}
            showcaseItems={showcaseItems}
            onNavigateTab={(tab) => setActiveTab(tab)}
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
            onOpenSupport={() => {
              setAccountView('support');
              setActiveTab('account');
            }}
          />
        )}

        {activeTab === 'wingo' && (
          <WingoArena
            user={userProfile}
            globalConfig={globalConfig}
            language={effectiveLang}
            activeInterval={wingoInterval}
            onChangeInterval={setWingoInterval}
          />
        )}

        {activeTab === 'wallet' && (
          <WalletCenter
            user={userProfile}
            countryConfig={activeCountryConfig}
            language={effectiveLang}
            initialMode={walletMode}
          />
        )}

        {activeTab === 'rewards' && (
          <RewardsAndVip
            user={userProfile}
            countryConfig={activeCountryConfig}
            language={effectiveLang}
            focusPanel={rewardsPanel}
          />
        )}

        {activeTab === 'promo' && (
          <PromotionScreen user={userProfile} language={effectiveLang} promotions={promotions} />
        )}

        {activeTab === 'account' && (
          <AccountAndSettings
            user={userProfile}
            language={effectiveLang}
            onChangeLanguage={handleChangeLanguage}
            onOpenOwnerConsole={() => setOwnerMode(true)}
            initialView={accountView}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200">
        <div className="grid grid-cols-6 h-14 items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'account') setAccountView('overview');
                  setActiveTab(item.id);
                }}
                className={`flex flex-col items-center justify-center gap-0.5 h-full transition-colors ${
                  active ? 'text-[#CA8A04] font-bold' : 'text-slate-500'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="text-[10px] leading-none truncate max-w-[54px]">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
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
