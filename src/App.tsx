import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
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
import { auth, db } from './lib/firebase';
import {
  AVATAR_PRESETS,
  BRAND_LOGO_URL,
  DEFAULT_GLOBAL_CONFIG,
  DEFAULT_SHOWCASE_ITEMS,
  formatCurrency,
  generateNumericUid,
  generateUserInviteCode,
  normalizeUserProfile,
  OWNER_EMAIL,
} from './lib/constants';
import {
  buildCountryConfigsFromAndroid,
  DEFAULT_APP_CONFIG,
  mergeUserWithWallet,
  normalizeAppConfig,
  normalizePaymentMethod,
  normalizeShowcaseEntry,
  normalizeWalletDoc,
} from './lib/androidSync';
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
  AppConfigDoc,
  LanguageCode,
  PaymentMethodDoc,
  PlatformGlobalConfig,
  PromotionItem,
  UserProfile,
  WalletDoc,
  WingoInterval,
  WinningShowcaseItem,
} from './types/rwin';

type AppTab = 'home' | 'wingo' | 'wallet' | 'rewards' | 'promo' | 'account';

function RwinWorkspace() {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [rawProfile, setRawProfile] = useState<UserProfile | null>(null);
  const [walletDoc, setWalletDoc] = useState<WalletDoc | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);

  const [appConfig, setAppConfig] = useState<AppConfigDoc>(DEFAULT_APP_CONFIG);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodDoc[]>([]);
  const [gamesConfig, setGamesConfig] = useState<Record<string, Record<string, unknown>>>({});
  const [promotions, setPromotions] = useState<PromotionItem[]>([]);
  const [winningFeedItems, setWinningFeedItems] = useState<WinningShowcaseItem[]>([]);
  const [leaderboardItems, setLeaderboardItems] = useState<WinningShowcaseItem[]>([]);

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [wingoInterval, setWingoInterval] = useState<WingoInterval>('30s');
  const [walletMode, setWalletMode] = useState<'deposit' | 'withdraw' | 'ledger'>('deposit');
  const [rewardsPanel, setRewardsPanel] = useState<'daily' | 'vault' | 'gift'>('daily');
  const [accountView, setAccountView] = useState<'overview' | 'support'>('overview');
  const [ownerMode, setOwnerMode] = useState(false);

  const [language, setLanguage] = useState<LanguageCode>('EN');

  const initialRefCode = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('ref') || '').trim().toUpperCase();
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
      setAuthReady(true);
      if (!u) {
        setRawProfile(null);
        setWalletDoc(null);
        setProfileLoading(false);
        setOwnerMode(false);
      } else {
        setProfileLoading(true);
      }
    });
    return () => unsub();
  }, []);

  // Real-time listeners aligned 1:1 with Android Firestore collections
  useEffect(() => {
    if (!authReady || !firebaseUser) return;

    const uid = firebaseUser.uid;
    const email = (firebaseUser.email || '').toLowerCase();

    const unsubUser = onSnapshot(
      doc(db, 'users', uid),
      async (snap) => {
        if (snap.exists()) {
          const normalized = normalizeUserProfile(uid, snap.data() as Record<string, unknown>, email);
          setRawProfile(normalized);
          if (normalized.language) {
            setLanguage(normalized.language);
          }
          setProfileLoading(false);
        } else {
          try {
            const isOwner = email === OWNER_EMAIL.toLowerCase();
            const numericUid = generateNumericUid();
            const ownCode = generateUserInviteCode();
            const nickname = email.split('@')[0].slice(0, 20) || 'Player';
            await setDoc(doc(db, 'users', uid), {
              userId: uid,
              uid,
              rwinId: numericUid,
              numericUid,
              email,
              nickname,
              avatarUrl: AVATAR_PRESETS[0].url,
              country: 'BD',
              currency: 'BDT',
              language: 'EN',
              role: isOwner ? 'SUPER_ADMIN' : 'user',
              status: 'active',
              referralCode: ownCode,
              inviteCode: ownCode,
              vipLevel: 0,
              checkInStreak: 0,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            await setDoc(doc(db, 'wallets', uid), {
              userId: uid,
              availableBalance: 0,
              lockedBalance: 0,
              vaultBalance: 0,
              totalBalance: 0,
              totalDeposit: 0,
              totalWithdrawal: 0,
              totalProfit: 0,
              withdrawTurnoverRequired: 0,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            console.warn('Profile/wallet bootstrap skipped:', err);
            setRawProfile(
              normalizeUserProfile(uid, { email, country: 'BD' }, email)
            );
          }
          setProfileLoading(false);
        }
      },
      (err) => {
        console.warn('users snapshot warning:', err);
        setProfileLoading(false);
      }
    );

    const unsubWallet = onSnapshot(
      doc(db, 'wallets', uid),
      (snap) => {
        if (snap.exists()) {
          setWalletDoc(normalizeWalletDoc(uid, snap.data() as Record<string, unknown>));
        } else {
          setWalletDoc(null);
        }
      },
      (err) => console.warn('wallets snapshot warning:', err)
    );

    const unsubAppConfig = onSnapshot(
      doc(db, 'settings', 'app_config'),
      (snap) => {
        if (snap.exists()) {
          setAppConfig(normalizeAppConfig(snap.data() as Record<string, unknown>));
        }
      },
      (err) => console.warn('settings/app_config snapshot warning:', err)
    );

    const unsubPaymentMethods = onSnapshot(
      collection(db, 'paymentMethods'),
      (snap) => {
        setPaymentMethods(
          snap.docs.map((d) => normalizePaymentMethod(d.id, d.data() as Record<string, unknown>))
        );
      },
      (err) => console.warn('paymentMethods snapshot warning:', err)
    );

    const unsubGames = onSnapshot(
      collection(db, 'games'),
      (snap) => {
        const map: Record<string, Record<string, unknown>> = {};
        snap.docs.forEach((d) => {
          map[d.id] = d.data() as Record<string, unknown>;
        });
        setGamesConfig(map);
      },
      (err) => console.warn('games snapshot warning:', err)
    );

    const unsubPromos = onSnapshot(
      collection(db, 'promotions'),
      (snap) => {
        const list = snap.docs
          .map((d) => {
            const r = d.data() as Record<string, unknown>;
            return {
              id: String(r.id || d.id),
              title: String(r.title || 'Promotion'),
              subtitle: String(r.subtitle || r.description || ''),
              country: (r.country === 'BD' || r.country === 'IN' ? r.country : 'ALL') as PromotionItem['country'],
              active: r.active !== false && r.enabled !== false,
              createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString(),
            };
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setPromotions(list);
      },
      (err) => console.warn('promotions snapshot warning:', err)
    );

    const unsubWinningFeed = onSnapshot(
      collection(db, 'winningFeed'),
      (snap) => {
        setWinningFeedItems(
          snap.docs
            .map((d) => normalizeShowcaseEntry(d.id, d.data() as Record<string, unknown>, 'winning_info'))
            .sort((a, b) => a.rank - b.rank)
        );
      },
      (err) => console.warn('winningFeed snapshot warning:', err)
    );

    const unsubLeaderboard = onSnapshot(
      collection(db, 'leaderboard'),
      (snap) => {
        setLeaderboardItems(
          snap.docs
            .map((d) => normalizeShowcaseEntry(d.id, d.data() as Record<string, unknown>, 'earnings_rank'))
            .sort((a, b) => a.rank - b.rank)
        );
      },
      (err) => console.warn('leaderboard snapshot warning:', err)
    );

    return () => {
      unsubUser();
      unsubWallet();
      unsubAppConfig();
      unsubPaymentMethods();
      unsubGames();
      unsubPromos();
      unsubWinningFeed();
      unsubLeaderboard();
    };
  }, [authReady, firebaseUser]);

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

  const showcaseItems: WinningShowcaseItem[] = useMemo(() => {
    const merged = [...winningFeedItems, ...leaderboardItems];
    return merged.length > 0 ? merged : DEFAULT_SHOWCASE_ITEMS;
  }, [leaderboardItems, winningFeedItems]);

  const handleChangeLanguage = async (nextLang: LanguageCode) => {
    setLanguage(nextLang);
    if (userProfile) {
      try {
        await updateDoc(doc(db, 'users', userProfile.uid), {
          language: nextLang,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // ignore if rules restrict optional field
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
              {appConfig.platformName || 'RWIN'}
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
            appConfig={appConfig}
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
