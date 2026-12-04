import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Bell,
  Check,
  Clock,
  Copy,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { formatCurrency, formatLocalTime, getLocalDateString, normalizeUserProfile } from '../../lib/constants';
import { OwnerSubPanels } from './OwnerSubPanels';
import type {
  AuditLog,
  BetOrder,
  CountryCode,
  DepositOrder,
  PlatformCountryConfig,
  PlatformGlobalConfig,
  PromoCode,
  PromotionItem,
  SupportRequest,
  UserProfile,
  WingoRound,
  WinningShowcaseItem,
  WithdrawalOrder,
} from '../../types/rwin';

interface OwnerConsoleProps {
  adminUser: UserProfile;
  globalConfig: PlatformGlobalConfig;
  bdConfig: PlatformCountryConfig;
  inConfig: PlatformCountryConfig;
  promotions: PromotionItem[];
  showcaseItems: WinningShowcaseItem[];
  onExit: () => void;
}

type OwnerTab =
  | 'dashboard'
  | 'users'
  | 'deposits'
  | 'withdrawals'
  | 'trades'
  | 'games'
  | 'winning'
  | 'promos'
  | 'support'
  | 'settings';

export const OwnerConsole: React.FC<OwnerConsoleProps> = ({
  adminUser,
  globalConfig,
  bdConfig,
  inConfig,
  promotions,
  showcaseItems,
  onExit,
}) => {
  const [activeTab, setActiveTab] = useState<OwnerTab>('dashboard');
  const [countryFilter, setCountryFilter] = useState<'ALL' | CountryCode>('ALL');
  const [clockTick, setClockTick] = useState(() => new Date());

  // Live collections
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [deposits, setDeposits] = useState<DepositOrder[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalOrder[]>([]);
  const [bets, setBets] = useState<BetOrder[]>([]);
  const [rounds, setRounds] = useState<WingoRound[]>([]);
  const [promoCodes, setPromoCodes] = useState<PromoCode[]>([]);
  const [supportRequests, setSupportRequests] = useState<SupportRequest[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  // Users state
  const [userSearch, setUserSearch] = useState('');
  const [adjustUser, setAdjustUser] = useState<UserProfile | null>(null);
  const [adjustDelta, setAdjustDelta] = useState('0');
  const [adjustTurnover, setAdjustTurnover] = useState('0');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Deposits / Withdrawals state
  const [creditInputMap, setCreditInputMap] = useState<Record<string, string>>({});
  const [selectedDepIds, setSelectedDepIds] = useState<string[]>([]);
  const [selectedWdIds, setSelectedWdIds] = useState<string[]>([]);
  const [channelEditorCountry, setChannelEditorCountry] = useState<CountryCode>('BD');
  const [bdChannelsDraft, setBdChannelsDraft] = useState(bdConfig.channels);
  const [inChannelsDraft, setInChannelsDraft] = useState(inConfig.channels);
  const [bdMaxDailyWd, setBdMaxDailyWd] = useState(String(bdConfig.maxDailyWithdrawals));
  const [inMaxDailyWd, setInMaxDailyWd] = useState(String(inConfig.maxDailyWithdrawals));

  useEffect(() => {
    setBdChannelsDraft(bdConfig.channels);
    setBdMaxDailyWd(String(bdConfig.maxDailyWithdrawals));
  }, [bdConfig]);

  useEffect(() => {
    setInChannelsDraft(inConfig.channels);
    setInMaxDailyWd(String(inConfig.maxDailyWithdrawals));
  }, [inConfig]);

  useEffect(() => {
    const id = window.setInterval(() => setClockTick(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!auth.currentUser) return;
    const unsubs = [
      onSnapshot(
        query(collection(db, 'users'), limit(250)),
        (snap) => {
          const list = snap.docs
            .map((d) => normalizeUserProfile(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          setUsers(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'users')
      ),
      onSnapshot(
        query(collection(db, 'deposits'), orderBy('createdAt', 'desc'), limit(150)),
        (snap) => setDeposits(snap.docs.map((d) => d.data() as DepositOrder)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'deposits')
      ),
      onSnapshot(
        query(collection(db, 'withdrawals'), orderBy('createdAt', 'desc'), limit(150)),
        (snap) => setWithdrawals(snap.docs.map((d) => d.data() as WithdrawalOrder)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'withdrawals')
      ),
      onSnapshot(
        query(collection(db, 'bets'), orderBy('createdAt', 'desc'), limit(200)),
        (snap) => setBets(snap.docs.map((d) => d.data() as BetOrder)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'bets')
      ),
      onSnapshot(
        query(collection(db, 'wingoRounds'), orderBy('periodId', 'desc'), limit(60)),
        (snap) => setRounds(snap.docs.map((d) => d.data() as WingoRound)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'wingoRounds')
      ),
      onSnapshot(
        query(collection(db, 'promoCodes'), orderBy('createdAt', 'desc'), limit(100)),
        (snap) => setPromoCodes(snap.docs.map((d) => d.data() as PromoCode)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'promoCodes')
      ),
      onSnapshot(
        query(collection(db, 'supportRequests'), orderBy('createdAt', 'desc'), limit(100)),
        (snap) => setSupportRequests(snap.docs.map((d) => d.data() as SupportRequest)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'supportRequests')
      ),
      onSnapshot(
        query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(100)),
        (snap) => setAuditLogs(snap.docs.map((d) => d.data() as AuditLog)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'auditLogs')
      ),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const logAdminAction = async (
    action: string,
    targetId: string,
    country: 'ALL' | CountryCode,
    details: string
  ) => {
    const id = `log_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    try {
      await setDoc(doc(db, 'auditLogs', id), {
        id,
        adminUid: adminUser.uid,
        adminEmail: adminUser.email,
        action,
        targetId,
        country,
        details,
        createdAt: new Date().toISOString(),
      });
    } catch {
      // non-fatal
    }
  };

  const bdtClock = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(clockTick);

  const istClock = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(clockTick);

  const pendingDepCount = deposits.filter((d) => d.status === 'pending').length;
  const pendingWdCount = withdrawals.filter((w) => w.status === 'pending').length;
  const pendingSupCount = supportRequests.filter((s) => s.status === 'pending').length;
  const totalPendingAlerts = pendingDepCount + pendingWdCount + pendingSupCount;

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (countryFilter !== 'ALL' && u.country !== countryFilter) return false;
      if (!q) return true;
      return (
        (u.nickname || '').toLowerCase().includes(q) ||
        (u.numericUid || '').includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.inviteCode || '').toLowerCase().includes(q)
      );
    });
  }, [countryFilter, userSearch, users]);

  const filteredDeposits = useMemo(
    () => deposits.filter((d) => countryFilter === 'ALL' || d.country === countryFilter),
    [countryFilter, deposits]
  );

  const filteredWithdrawals = useMemo(
    () => withdrawals.filter((w) => countryFilter === 'ALL' || w.country === countryFilter),
    [countryFilter, withdrawals]
  );

  const copyText = async (val: string, key: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // ignore
    }
  };

  // --- User Actions ---
  const handleSaveUserAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustUser) return;
    const delta = Number(adjustDelta) || 0;
    const turnoverVal = Math.max(0, Number(adjustTurnover) || 0);
    try {
      await runTransaction(db, async (tx) => {
        const uRef = doc(db, 'users', adjustUser.uid);
        const uSnap = await tx.get(uRef);
        if (!uSnap.exists()) return;
        const uData = normalizeUserProfile(adjustUser.uid, uSnap.data() as Record<string, unknown>, adjustUser.email);
        const nextBal = Math.max(0, Number((uData.balance + delta).toFixed(2)));
        const now = new Date().toISOString();

        tx.update(uRef, {
          balance: nextBal,
          turnoverRequired: turnoverVal,
          updatedAt: now,
        });

        if (delta !== 0) {
          const txId = `tx_adj_${Date.now()}_${uData.uid.slice(0, 6)}`;
          tx.set(doc(db, 'transactions', txId), {
            id: txId,
            uid: uData.uid,
            numericUid: uData.numericUid,
            country: uData.country,
            currency: uData.currency,
            type: 'admin_adjust',
            amount: delta,
            balanceAfter: nextBal,
            title: `Admin Balance Adjustment`,
            createdAt: now,
          });
        }
      });
      await logAdminAction(
        'ADJUST_USER_WALLET',
        adjustUser.uid,
        adjustUser.country,
        `UID ${adjustUser.numericUid}: delta ${delta}, turnover ${turnoverVal}`
      );
      setAdjustUser(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${adjustUser.uid}`);
    }
  };

  const handleToggleSuspend = async (u: UserProfile) => {
    const nextStatus = u.status === 'active' ? 'suspended' : 'active';
    await updateDoc(doc(db, 'users', u.uid), {
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    });
    await logAdminAction('TOGGLE_USER_STATUS', u.uid, u.country, `UID ${u.numericUid} -> ${nextStatus}`);
  };

  // --- Deposit Actions ---
  const handleApproveDeposit = async (dep: DepositOrder) => {
    const customAmt = Number(creditInputMap[dep.id] ?? dep.amount);
    if (!customAmt || customAmt <= 0) return;
    try {
      await runTransaction(db, async (tx) => {
        const depRef = doc(db, 'deposits', dep.id);
        const uRef = doc(db, 'users', dep.uid);
        const [dSnap, uSnap] = await Promise.all([tx.get(depRef), tx.get(uRef)]);
        if (!dSnap.exists() || !uSnap.exists()) return;
        const dData = dSnap.data() as DepositOrder;
        if (dData.status !== 'pending') return;
        const uData = normalizeUserProfile(dep.uid, uSnap.data() as Record<string, unknown>);

        const now = new Date().toISOString();
        const nextBal = Number((uData.balance + customAmt).toFixed(2));
        const nextTurnover = Number(((uData.turnoverRequired || 0) + customAmt).toFixed(2));

        tx.update(depRef, {
          status: 'approved',
          creditedAmount: customAmt,
          updatedAt: now,
        });
        tx.update(uRef, {
          balance: nextBal,
          turnoverRequired: nextTurnover,
          totalDeposit: Number(((uData.totalDeposit || 0) + customAmt).toFixed(2)),
          updatedAt: now,
        });

        const txId = `tx_dep_${dep.id}`;
        tx.set(doc(db, 'transactions', txId), {
          id: txId,
          uid: uData.uid,
          numericUid: uData.numericUid,
          country: uData.country,
          currency: uData.currency,
          type: 'deposit',
          amount: customAmt,
          balanceAfter: nextBal,
          title: `Deposit Approved ${dep.orderNo}`,
          refId: dep.id,
          createdAt: now,
        });
      });
      await logAdminAction('APPROVE_DEPOSIT', dep.id, dep.country, `${dep.orderNo} credited ${customAmt}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `deposits/${dep.id}`);
    }
  };

  const handleRejectDeposit = async (dep: DepositOrder) => {
    await updateDoc(doc(db, 'deposits', dep.id), {
      status: 'rejected',
      updatedAt: new Date().toISOString(),
    });
    await logAdminAction('REJECT_DEPOSIT', dep.id, dep.country, `${dep.orderNo} rejected`);
  };

  const handleDeleteDeposits = async (ids: string[]) => {
    if (ids.length === 0) return;
    const batch = writeBatch(db);
    ids.forEach((id) => batch.delete(doc(db, 'deposits', id)));
    await batch.commit();
    setSelectedDepIds((prev) => prev.filter((id) => !ids.includes(id)));
    await logAdminAction('DELETE_DEPOSITS', ids.join(','), countryFilter, `Deleted ${ids.length} deposits`);
  };

  // --- Withdrawal Actions ---
  const handleMarkWithdrawPaid = async (wd: WithdrawalOrder) => {
    await runTransaction(db, async (tx) => {
      const wdRef = doc(db, 'withdrawals', wd.id);
      const uRef = doc(db, 'users', wd.uid);
      const [wSnap, uSnap] = await Promise.all([tx.get(wdRef), tx.get(uRef)]);
      if (!wSnap.exists() || !uSnap.exists()) return;
      const wData = wSnap.data() as WithdrawalOrder;
      if (wData.status !== 'pending') return;
      const uData = normalizeUserProfile(wd.uid, uSnap.data() as Record<string, unknown>);

      const now = new Date().toISOString();
      tx.update(wdRef, { status: 'paid', updatedAt: now });
      tx.update(uRef, {
        totalWithdraw: Number(((uData.totalWithdraw || 0) + wData.amount).toFixed(2)),
        updatedAt: now,
      });
    });
    await logAdminAction('APPROVE_WITHDRAWAL', wd.id, wd.country, `${wd.orderNo} marked paid`);
  };

  const handleRejectWithdrawal = async (wd: WithdrawalOrder) => {
    await runTransaction(db, async (tx) => {
      const wdRef = doc(db, 'withdrawals', wd.id);
      const uRef = doc(db, 'users', wd.uid);
      const [wSnap, uSnap] = await Promise.all([tx.get(wdRef), tx.get(uRef)]);
      if (!wSnap.exists() || !uSnap.exists()) return;
      const wData = wSnap.data() as WithdrawalOrder;
      if (wData.status !== 'pending') return;
      const uData = normalizeUserProfile(wd.uid, uSnap.data() as Record<string, unknown>);

      const now = new Date().toISOString();
      const nextBal = Number((uData.balance + wData.amount).toFixed(2));
      const todayLocal = getLocalDateString(uData.country);
      const nextCount =
        uData.todayWithdrawDate === todayLocal ? Math.max(0, (uData.todayWithdrawCount || 1) - 1) : uData.todayWithdrawCount || 0;

      tx.update(wdRef, { status: 'rejected', updatedAt: now });
      tx.update(uRef, {
        balance: nextBal,
        todayWithdrawCount: nextCount,
        updatedAt: now,
      });

      const txId = `tx_wdr_${wd.id}`;
      tx.set(doc(db, 'transactions', txId), {
        id: txId,
        uid: uData.uid,
        numericUid: uData.numericUid,
        country: uData.country,
        currency: uData.currency,
        type: 'withdraw_refund',
        amount: wData.amount,
        balanceAfter: nextBal,
        title: `Withdrawal Refund ${wd.orderNo}`,
        refId: wd.id,
        createdAt: now,
      });
    });
    await logAdminAction('REJECT_WITHDRAWAL', wd.id, wd.country, `${wd.orderNo} rejected & refunded`);
  };

  const handleDeleteWithdrawals = async (ids: string[]) => {
    if (ids.length === 0) return;
    const batch = writeBatch(db);
    ids.forEach((id) => batch.delete(doc(db, 'withdrawals', id)));
    await batch.commit();
    setSelectedWdIds((prev) => prev.filter((id) => !ids.includes(id)));
    await logAdminAction('DELETE_WITHDRAWALS', ids.join(','), countryFilter, `Deleted ${ids.length} withdrawals`);
  };

  const handleSaveChannelConfig = async (target: CountryCode) => {
    const base = target === 'BD' ? bdConfig : inConfig;
    const channels = target === 'BD' ? bdChannelsDraft : inChannelsDraft;
    const maxDaily = Math.max(1, Number(target === 'BD' ? bdMaxDailyWd : inMaxDailyWd) || 3);

    await setDoc(
      doc(db, 'platformConfig', target),
      {
        ...base,
        channels,
        maxDailyWithdrawals: maxDaily,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    await logAdminAction('UPDATE_PAYMENT_CHANNELS', target, target, `Updated channels & max daily WD (${maxDaily})`);
  };

  const tabs: { id: OwnerTab; label: string }[] = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'users', label: 'Users' },
    { id: 'deposits', label: `Deposits (${pendingDepCount})` },
    { id: 'withdrawals', label: `Withdrawals (${pendingWdCount})` },
    { id: 'trades', label: 'Live Trades' },
    { id: 'games', label: 'Round Control' },
    { id: 'winning', label: 'Winning & Rank' },
    { id: 'promos', label: 'Promos & Gifts' },
    { id: 'support', label: `Support (${pendingSupCount})` },
    { id: 'settings', label: 'Settings & Logs' },
  ];

  const kpiDepositTotal = filteredDeposits
    .filter((d) => d.status === 'approved')
    .reduce((s, d) => s + (d.creditedAmount ?? d.amount), 0);
  const kpiWithdrawTotal = filteredWithdrawals
    .filter((w) => w.status === 'paid')
    .reduce((s, w) => s + w.amount, 0);
  const kpiTradeTotal = bets
    .filter((b) => countryFilter === 'ALL' || b.country === countryFilter)
    .reduce((s, b) => s + b.amount, 0);

  return (
    <div className="min-h-screen bg-[#F6F7FB] pb-16">
      {/* Owner Console Top Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onExit}
              className="h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-800 flex items-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>App</span>
            </button>
            <div>
              <h1 className="text-base font-extrabold text-slate-900">RWIN Owner Console</h1>
              <div className="flex items-center gap-3 text-[11px] font-mono text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" /> BDT {bdtClock}
                </span>
                <span>·</span>
                <span>IST {istClock}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* 3-Way Country Filter */}
            <div className="flex bg-slate-100 p-1 rounded-xl text-xs font-bold">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'BD', label: 'Bangladesh (৳)' },
                  { id: 'IN', label: 'India (₹)' },
                ] as const
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCountryFilter(c.id)}
                  className={`px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap ${
                    countryFilter === c.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            {/* Pending Alert Bell */}
            <button
              type="button"
              onClick={() => {
                if (pendingDepCount > 0) setActiveTab('deposits');
                else if (pendingWdCount > 0) setActiveTab('withdrawals');
                else if (pendingSupCount > 0) setActiveTab('support');
              }}
              className="relative h-9 px-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-center gap-1.5 text-xs font-bold"
            >
              <Bell className="w-4 h-4 text-[#CA8A04]" />
              <span className="font-mono">{totalPendingAlerts}</span>
            </button>
          </div>
        </div>

        {/* Navigation Strip */}
        <div className="max-w-7xl mx-auto mt-3 flex gap-1.5 overflow-x-auto pb-1">
          {tabs.map((tb) => (
            <button
              key={tb.id}
              type="button"
              onClick={() => setActiveTab(tb.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
                activeTab === tb.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100/80 text-slate-600 hover:text-slate-900'
              }`}
            >
              {tb.label}
            </button>
          ))}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-5">
        {/* 1. Dashboard */}
        {activeTab === 'dashboard' && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200/80 p-5">
                <div className="text-xs font-semibold text-slate-500">Registered Users</div>
                <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1">
                  {filteredUsers.length}
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200/80 p-5">
                <div className="text-xs font-semibold text-slate-500">Approved Deposits</div>
                <div className="text-2xl font-extrabold font-mono text-[#16A34A] mt-1">
                  {countryFilter === 'ALL'
                    ? kpiDepositTotal.toLocaleString('en-US')
                    : formatCurrency(kpiDepositTotal, countryFilter)}
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200/80 p-5">
                <div className="text-xs font-semibold text-slate-500">Paid Withdrawals</div>
                <div className="text-2xl font-extrabold font-mono text-[#DC2626] mt-1">
                  {countryFilter === 'ALL'
                    ? kpiWithdrawTotal.toLocaleString('en-US')
                    : formatCurrency(kpiWithdrawTotal, countryFilter)}
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200/80 p-5">
                <div className="text-xs font-semibold text-slate-500">Trading Volume</div>
                <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1">
                  {countryFilter === 'ALL'
                    ? kpiTradeTotal.toLocaleString('en-US')
                    : formatCurrency(kpiTradeTotal, countryFilter)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <button
                type="button"
                onClick={() => setActiveTab('deposits')}
                className="bg-white rounded-2xl border border-slate-200/80 p-5 text-left hover:border-[#EAB308]"
              >
                <div className="text-xs text-slate-500">Pending Deposits</div>
                <div className="text-xl font-extrabold font-mono text-amber-600 mt-1">{pendingDepCount}</div>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('withdrawals')}
                className="bg-white rounded-2xl border border-slate-200/80 p-5 text-left hover:border-[#EAB308]"
              >
                <div className="text-xs text-slate-500">Pending Withdrawals</div>
                <div className="text-xl font-extrabold font-mono text-amber-600 mt-1">{pendingWdCount}</div>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('support')}
                className="bg-white rounded-2xl border border-slate-200/80 p-5 text-left hover:border-[#EAB308]"
              >
                <div className="text-xs text-slate-500">Pending Support Tickets</div>
                <div className="text-xl font-extrabold font-mono text-amber-600 mt-1">{pendingSupCount}</div>
              </button>
            </div>
          </div>
        )}

        {/* 2. Registered Users (displays Invite Code with Copy button) */}
        {activeTab === 'users' && (
          <div className="bg-white rounded-3xl border border-slate-200/80 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-slate-700" />
                <h3 className="text-base font-extrabold text-slate-900">
                  Registered Users ({filteredUsers.length})
                </h3>
              </div>
              <div className="relative w-full sm:w-80">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search UID, name, email, or invite code..."
                  className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 text-xs"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-slate-500 font-semibold">
                    <th className="py-2.5 pr-3">User / UID</th>
                    <th className="py-2.5 px-3">Country</th>
                    <th className="py-2.5 px-3">Invite Code</th>
                    <th className="py-2.5 px-3">Balance / Turnover</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 pl-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredUsers.map((u) => (
                    <tr key={u.uid} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-3">
                        <div className="font-bold text-slate-900">{u.nickname}</div>
                        <div className="font-mono text-slate-500">UID {u.numericUid} · {u.email}</div>
                      </td>
                      <td className="py-3 px-3 font-bold">{u.country} ({u.currency})</td>
                      <td className="py-3 px-3">
                        <div className="inline-flex items-center gap-1.5">
                          <span className="font-mono font-bold text-slate-900">{u.inviteCode}</span>
                          <button
                            type="button"
                            onClick={() => copyText(u.inviteCode, `inv_${u.uid}`)}
                            className="p-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
                            title="Copy Invite Code"
                          >
                            {copiedKey === `inv_${u.uid}` ? (
                              <Check className="w-3 h-3 text-[#16A34A]" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono">
                        <div className="font-bold text-slate-900">{formatCurrency(u.balance, u.country)}</div>
                        <div className="text-slate-400">Turn: {formatCurrency(u.turnoverRequired || 0, u.country)}</div>
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`font-bold ${
                            u.status === 'active' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                          }`}
                        >
                          {u.status}
                        </span>
                      </td>
                      <td className="py-3 pl-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setAdjustUser(u);
                            setAdjustDelta('0');
                            setAdjustTurnover(String(u.turnoverRequired || 0));
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white font-bold"
                        >
                          Adjust
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleSuspend(u)}
                          className={`px-2.5 py-1.5 rounded-lg font-bold ${
                            u.status === 'active'
                              ? 'bg-red-50 text-red-700'
                              : 'bg-emerald-50 text-[#16A34A]'
                          }`}
                        >
                          {u.status === 'active' ? 'Suspend' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {adjustUser && (
              <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
                <form
                  onSubmit={handleSaveUserAdjustment}
                  className="max-w-sm w-full bg-white rounded-3xl border border-slate-200 p-6 space-y-4 shadow-xl"
                >
                  <h3 className="text-base font-extrabold text-slate-900">
                    Adjust {adjustUser.nickname} (UID {adjustUser.numericUid})
                  </h3>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Add / Deduct Balance ({adjustUser.currency})
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={adjustDelta}
                      onChange={(e) => setAdjustDelta(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Set Withdraw Turnover ({adjustUser.currency})
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={adjustTurnover}
                      onChange={(e) => setAdjustTurnover(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm font-mono font-bold"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setAdjustUser(null)}
                      className="flex-1 h-10 rounded-xl bg-slate-100 text-xs font-bold"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="flex-1 h-10 rounded-xl bg-slate-900 text-white text-xs font-bold"
                    >
                      Apply
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        )}

        {/* 3. Deposits + Channel Config */}
        {activeTab === 'deposits' && (
          <div className="space-y-5">
            <div className="bg-white rounded-3xl border border-slate-200/80 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-extrabold text-slate-900">Deposit Orders</h3>
                {selectedDepIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleDeleteDeposits(selectedDepIds)}
                    className="px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-bold flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Selected ({selectedDepIds.length})</span>
                  </button>
                )}
              </div>

              <div className="divide-y divide-slate-100">
                {filteredDeposits.length === 0 ? (
                  <p className="text-xs text-slate-400 py-8 text-center">No deposits found.</p>
                ) : (
                  filteredDeposits.map((dep) => {
                    const isFinished = dep.status !== 'pending';
                    return (
                      <div key={dep.id} className="py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="flex items-start gap-3">
                          {isFinished && (
                            <input
                              type="checkbox"
                              checked={selectedDepIds.includes(dep.id)}
                              onChange={(e) => {
                                if (e.target.checked) setSelectedDepIds([...selectedDepIds, dep.id]);
                                else setSelectedDepIds(selectedDepIds.filter((id) => id !== dep.id));
                              }}
                              className="mt-1 w-4 h-4 accent-slate-900"
                            />
                          )}
                          <div>
                            <div className="text-xs font-mono font-bold text-slate-900">
                              {dep.orderNo} · {dep.method.toUpperCase()} · {dep.country}
                            </div>
                            <div className="text-xs text-slate-600 mt-0.5">
                              UID {dep.numericUid} ({dep.nickname}) · TxID: <span className="font-mono">{dep.txId}</span>
                            </div>
                            <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                              {formatLocalTime(dep.createdAt, dep.country)}
                            </div>
                            {dep.receiptDataUrl && (
                              <img
                                src={dep.receiptDataUrl}
                                alt="Receipt"
                                className="mt-2 max-h-28 rounded-xl border border-slate-200"
                              />
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {dep.status === 'pending' ? (
                            <>
                              <input
                                type="number"
                                step="any"
                                value={creditInputMap[dep.id] ?? String(dep.amount)}
                                onChange={(e) =>
                                  setCreditInputMap({ ...creditInputMap, [dep.id]: e.target.value })
                                }
                                className="w-28 h-9 px-2.5 rounded-xl border border-slate-200 text-xs font-mono font-bold"
                              />
                              <button
                                type="button"
                                onClick={() => handleApproveDeposit(dep)}
                                className="px-3.5 h-9 rounded-xl bg-[#16A34A] text-white text-xs font-bold"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRejectDeposit(dep)}
                                className="px-3.5 h-9 rounded-xl bg-red-600 text-white text-xs font-bold"
                              >
                                Reject
                              </button>
                            </>
                          ) : (
                            <>
                              <span
                                className={`text-xs font-extrabold ${
                                  dep.status === 'approved' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                                }`}
                              >
                                {dep.status.toUpperCase()} · {formatCurrency(dep.creditedAmount ?? dep.amount, dep.country)}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleDeleteDeposits([dep.id])}
                                className="p-2 rounded-xl bg-red-50 text-red-700 hover:bg-red-100"
                                title="Delete record"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Payment Channel Editor */}
            <div className="bg-white rounded-3xl border border-slate-200/80 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-slate-900">Configure Deposit Channels</h3>
                <div className="flex bg-slate-100 p-1 rounded-xl text-xs font-bold">
                  {(['BD', 'IN'] as const).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setChannelEditorCountry(c)}
                      className={`px-3 py-1 rounded-lg ${
                        channelEditorCountry === c ? 'bg-slate-900 text-white' : 'text-slate-600'
                      }`}
                    >
                      {c === 'BD' ? 'Bangladesh (৳)' : 'India (₹)'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {(channelEditorCountry === 'BD' ? bdChannelsDraft : inChannelsDraft).map((ch, idx) => (
                  <div key={ch.method} className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-slate-900">{ch.label}</span>
                      <label className="text-[11px] flex items-center gap-1 font-bold">
                        <input
                          type="checkbox"
                          checked={ch.enabled}
                          onChange={(e) => {
                            const next = [...(channelEditorCountry === 'BD' ? bdChannelsDraft : inChannelsDraft)];
                            next[idx] = { ...ch, enabled: e.target.checked };
                            if (channelEditorCountry === 'BD') setBdChannelsDraft(next);
                            else setInChannelsDraft(next);
                          }}
                        />
                        Enabled
                      </label>
                    </div>
                    <input
                      type="text"
                      value={ch.accountNumber}
                      onChange={(e) => {
                        const next = [...(channelEditorCountry === 'BD' ? bdChannelsDraft : inChannelsDraft)];
                        next[idx] = { ...ch, accountNumber: e.target.value };
                        if (channelEditorCountry === 'BD') setBdChannelsDraft(next);
                        else setInChannelsDraft(next);
                      }}
                      placeholder="Account / UPI / Wallet"
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        value={ch.minDeposit}
                        onChange={(e) => {
                          const next = [...(channelEditorCountry === 'BD' ? bdChannelsDraft : inChannelsDraft)];
                          next[idx] = { ...ch, minDeposit: Number(e.target.value) };
                          if (channelEditorCountry === 'BD') setBdChannelsDraft(next);
                          else setInChannelsDraft(next);
                        }}
                        placeholder="Min Dep"
                        className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                      />
                      <input
                        type="number"
                        value={ch.maxDeposit}
                        onChange={(e) => {
                          const next = [...(channelEditorCountry === 'BD' ? bdChannelsDraft : inChannelsDraft)];
                          next[idx] = { ...ch, maxDeposit: Number(e.target.value) };
                          if (channelEditorCountry === 'BD') setBdChannelsDraft(next);
                          else setInChannelsDraft(next);
                        }}
                        placeholder="Max Dep"
                        className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                      />
                    </div>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => handleSaveChannelConfig(channelEditorCountry)}
                className="px-5 h-10 rounded-xl bg-slate-900 text-white text-xs font-bold"
              >
                Save {channelEditorCountry} Deposit Channels
              </button>
            </div>
          </div>
        )}

        {/* 4. Withdrawals + Limits Config (including Daily 12AM–12AM Count Limits) */}
        {activeTab === 'withdrawals' && (
          <div className="space-y-5">
            <div className="bg-white rounded-3xl border border-slate-200/80 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-extrabold text-slate-900">Withdrawal Queue</h3>
                {selectedWdIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleDeleteWithdrawals(selectedWdIds)}
                    className="px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-bold flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Selected ({selectedWdIds.length})</span>
                  </button>
                )}
              </div>

              <div className="divide-y divide-slate-100">
                {filteredWithdrawals.length === 0 ? (
                  <p className="text-xs text-slate-400 py-8 text-center">No withdrawals found.</p>
                ) : (
                  filteredWithdrawals.map((wd) => {
                    const isFinished = wd.status !== 'pending';
                    return (
                      <div key={wd.id} className="py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="flex items-start gap-3">
                          {isFinished && (
                            <input
                              type="checkbox"
                              checked={selectedWdIds.includes(wd.id)}
                              onChange={(e) => {
                                if (e.target.checked) setSelectedWdIds([...selectedWdIds, wd.id]);
                                else setSelectedWdIds(selectedWdIds.filter((id) => id !== wd.id));
                              }}
                              className="mt-1 w-4 h-4 accent-slate-900"
                            />
                          )}
                          <div>
                            <div className="text-xs font-mono font-bold text-slate-900">
                              {wd.orderNo} · {wd.method.toUpperCase()} · {formatCurrency(wd.amount, wd.country)}
                            </div>
                            <div className="text-xs text-slate-600 mt-0.5">
                              UID {wd.numericUid} ({wd.nickname}) · Acc:{' '}
                              <span className="font-mono font-bold">{wd.accountNumber}</span>{' '}
                              {wd.accountMeta ? `(${wd.accountMeta})` : ''}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                              {formatLocalTime(wd.createdAt, wd.country)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {wd.status === 'pending' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleMarkWithdrawPaid(wd)}
                                className="px-3.5 h-9 rounded-xl bg-[#16A34A] text-white text-xs font-bold"
                              >
                                Mark Paid
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRejectWithdrawal(wd)}
                                className="px-3.5 h-9 rounded-xl bg-red-600 text-white text-xs font-bold"
                              >
                                Reject & Refund
                              </button>
                            </>
                          ) : (
                            <>
                              <span
                                className={`text-xs font-extrabold ${
                                  wd.status === 'paid' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                                }`}
                              >
                                {wd.status.toUpperCase()}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleDeleteWithdrawals([wd.id])}
                                className="p-2 rounded-xl bg-red-50 text-red-700 hover:bg-red-100"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Withdraw Limits & Daily 12AM–12AM Count Limits (BD & IN) */}
            <div className="bg-white rounded-3xl border border-slate-200/80 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-slate-900">
                  Withdraw Limits & Daily 12AM–12AM Count Limits
                </h3>
                <div className="flex bg-slate-100 p-1 rounded-xl text-xs font-bold">
                  {(['BD', 'IN'] as const).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setChannelEditorCountry(c)}
                      className={`px-3 py-1 rounded-lg ${
                        channelEditorCountry === c ? 'bg-slate-900 text-white' : 'text-slate-600'
                      }`}
                    >
                      {c === 'BD' ? 'Bangladesh (৳)' : 'India (₹)'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="max-w-xs">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Max Withdrawals / Day ({channelEditorCountry} 12:00 AM–12:00 AM)
                </label>
                <input
                  type="number"
                  min={1}
                  value={channelEditorCountry === 'BD' ? bdMaxDailyWd : inMaxDailyWd}
                  onChange={(e) =>
                    channelEditorCountry === 'BD'
                      ? setBdMaxDailyWd(e.target.value)
                      : setInMaxDailyWd(e.target.value)
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-bold"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {(channelEditorCountry === 'BD' ? bdChannelsDraft : inChannelsDraft).map((ch, idx) => (
                  <div key={ch.method} className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                    <div className="text-xs font-extrabold text-slate-900">{ch.label}</div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-slate-500">Min Withdraw</label>
                        <input
                          type="number"
                          value={ch.minWithdraw}
                          onChange={(e) => {
                            const next = [...(channelEditorCountry === 'BD' ? bdChannelsDraft : inChannelsDraft)];
                            next[idx] = { ...ch, minWithdraw: Number(e.target.value) };
                            if (channelEditorCountry === 'BD') setBdChannelsDraft(next);
                            else setInChannelsDraft(next);
                          }}
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500">Max Withdraw</label>
                        <input
                          type="number"
                          value={ch.maxWithdraw}
                          onChange={(e) => {
                            const next = [...(channelEditorCountry === 'BD' ? bdChannelsDraft : inChannelsDraft)];
                            next[idx] = { ...ch, maxWithdraw: Number(e.target.value) };
                            if (channelEditorCountry === 'BD') setBdChannelsDraft(next);
                            else setInChannelsDraft(next);
                          }}
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => handleSaveChannelConfig(channelEditorCountry)}
                className="px-5 h-10 rounded-xl bg-slate-900 text-white text-xs font-bold"
              >
                Save {channelEditorCountry} Withdraw Limits
              </button>
            </div>
          </div>
        )}

        {/* Tabs 5-10 */}
        {(activeTab === 'trades' ||
          activeTab === 'games' ||
          activeTab === 'winning' ||
          activeTab === 'promos' ||
          activeTab === 'support' ||
          activeTab === 'settings') && (
          <OwnerSubPanels
            activeTab={activeTab}
            countryFilter={countryFilter}
            adminUser={adminUser}
            bets={bets}
            rounds={rounds}
            promoCodes={promoCodes}
            promotions={promotions}
            showcaseItems={showcaseItems}
            supportRequests={supportRequests}
            auditLogs={auditLogs}
            globalConfig={globalConfig}
            bdConfig={bdConfig}
            inConfig={inConfig}
            logAdminAction={logAdminAction}
          />
        )}
      </main>
    </div>
  );
};
