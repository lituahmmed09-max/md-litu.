import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Copy,
  FileText,
  Lock,
  Plus,
  Upload,
} from 'lucide-react';
import { auth, db } from '../lib/firebase';
import {
  formatCurrency,
  formatLocalTime,
  formatUsd,
  getLocalDateString,
  normalizeUserProfile,
  round2,
} from '../lib/constants';
import {
  normalizeDeposit,
  normalizeTransaction,
  normalizeWalletDoc,
  normalizeWithdrawal,
} from '../lib/androidSync';
import { getTranslations } from '../lib/i18n';
import type {
  AppConfigDoc,
  DepositOrder,
  LanguageCode,
  PaymentMethod,
  PlatformCountryConfig,
  SavedPayoutAccount,
  UserProfile,
  WalletTransaction,
  WithdrawalOrder,
} from '../types/rwin';

interface WalletCenterProps {
  user: UserProfile;
  countryConfig: PlatformCountryConfig;
  appConfig: AppConfigDoc;
  language: LanguageCode;
  initialMode?: 'deposit' | 'withdraw' | 'ledger';
}

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxDim = 900;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.65));
      };
      img.onerror = () => reject(new Error('Invalid image file'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export const WalletCenter: React.FC<WalletCenterProps> = ({
  user,
  countryConfig,
  appConfig,
  language,
  initialMode = 'deposit',
}) => {
  const t = getTranslations(language);
  const [tab, setTab] = useState<'deposit' | 'withdraw' | 'ledger'>(initialMode);

  useEffect(() => {
    setTab(initialMode);
  }, [initialMode]);

  const usdtDepRate = user.country === 'BD' ? appConfig.usdtDepositRate : appConfig.usdtInrDepositRate;
  const usdtWdRate = user.country === 'BD' ? appConfig.usdtWithdrawRate : appConfig.usdtInrWithdrawRate;

  const enabledChannels = useMemo(
    () => countryConfig.channels.filter((c) => c.enabled),
    [countryConfig.channels]
  );

  const [selectedDepositMethod, setSelectedDepositMethod] = useState<PaymentMethod>(
    () => enabledChannels[0]?.method || (user.country === 'BD' ? 'bkash' : 'upi')
  );
  const [selectedWithdrawMethod, setSelectedWithdrawMethod] = useState<PaymentMethod>(
    () => enabledChannels[0]?.method || (user.country === 'BD' ? 'bkash' : 'upi')
  );

  useEffect(() => {
    if (enabledChannels.length > 0) {
      if (!enabledChannels.some((c) => c.method === selectedDepositMethod)) {
        setSelectedDepositMethod(enabledChannels[0].method);
      }
      if (!enabledChannels.some((c) => c.method === selectedWithdrawMethod)) {
        setSelectedWithdrawMethod(enabledChannels[0].method);
      }
    }
  }, [enabledChannels, selectedDepositMethod, selectedWithdrawMethod]);

  const activeDepositChannel = useMemo(
    () => enabledChannels.find((c) => c.method === selectedDepositMethod) || enabledChannels[0],
    [enabledChannels, selectedDepositMethod]
  );
  const activeWithdrawChannel = useMemo(
    () => enabledChannels.find((c) => c.method === selectedWithdrawMethod) || enabledChannels[0],
    [enabledChannels, selectedWithdrawMethod]
  );

  const isDepositUsdt = activeDepositChannel?.method === 'usdt';
  const isWithdrawUsdt = activeWithdrawChannel?.method === 'usdt';

  // Deposit form state
  const [depositAmount, setDepositAmount] = useState('');
  const [depositTxId, setDepositTxId] = useState('');
  const [receiptDataUrl, setReceiptDataUrl] = useState('');
  const [depositBusy, setDepositBusy] = useState(false);
  const [depositMsg, setDepositMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Withdraw form state
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [newAccNumber, setNewAccNumber] = useState('');
  const [newAccMeta, setNewAccMeta] = useState('');
  const [addingAccount, setAddingAccount] = useState(false);
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [withdrawMsg, setWithdrawMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Records state
  const [deposits, setDeposits] = useState<DepositOrder[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalOrder[]>([]);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [ledgerFilter, setLedgerFilter] = useState<string>('all');

  useEffect(() => {
    const uid = user?.uid || auth.currentUser?.uid;
    if (!auth.currentUser || !uid) return;

    const unsubDep = onSnapshot(
      query(collection(db, 'deposits'), where('userId', '==', uid)),
      (snap) => {
        setDeposits(
          snap.docs
            .map((d) => normalizeDeposit(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        );
      },
      (err) => console.warn('deposits listener warning:', err)
    );

    const unsubWd = onSnapshot(
      query(collection(db, 'withdrawals'), where('userId', '==', uid)),
      (snap) => {
        setWithdrawals(
          snap.docs
            .map((d) => normalizeWithdrawal(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        );
      },
      (err) => console.warn('withdrawals listener warning:', err)
    );

    const unsubTx = onSnapshot(
      query(collection(db, 'transactions'), where('userId', '==', uid)),
      (snap) => {
        setTransactions(
          snap.docs
            .map((d) => normalizeTransaction(d.id, d.data() as Record<string, unknown>, user.country))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        );
      },
      (err) => console.warn('transactions listener warning:', err)
    );

    return () => {
      unsubDep();
      unsubWd();
      unsubTx();
    };
  }, [user.country, user?.uid]);

  const savedAccountsForMethod = useMemo(() => {
    return (user.savedAccounts || []).filter((a) => a.method === selectedWithdrawMethod);
  }, [selectedWithdrawMethod, user.savedAccounts]);

  useEffect(() => {
    if (savedAccountsForMethod.length > 0) {
      if (!savedAccountsForMethod.some((a) => a.id === selectedAccountId)) {
        setSelectedAccountId(savedAccountsForMethod[0].id);
      }
    } else {
      setSelectedAccountId('');
    }
  }, [savedAccountsForMethod, selectedAccountId]);

  const dynamicDepositChips = useMemo(() => {
    if (!activeDepositChannel) return [500, 1000, 2000, 5000];
    const min = activeDepositChannel.minDeposit;
    const max = activeDepositChannel.maxDeposit;
    const candidates =
      activeDepositChannel.method === 'usdt'
        ? [min, 20, 50, 100, 500, max]
        : [min, Math.round(min * 2.5), Math.round(min * 5), Math.round(min * 10), Math.round(min * 25), max];
    const unique = Array.from(new Set(candidates.filter((v) => v >= min && v <= max)));
    return unique.slice(0, 5);
  }, [activeDepositChannel]);

  const todayLocalDate = getLocalDateString(user.country);
  const withdrawalsUsedToday = user.todayWithdrawDate === todayLocalDate ? user.todayWithdrawCount || 0 : 0;
  const maxDailyWithdrawals = countryConfig.maxDailyWithdrawals || 3;

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // ignore clipboard denial
    }
  };

  const handleReceiptUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file);
      setReceiptDataUrl(compressed);
    } catch {
      setDepositMsg({ type: 'err', text: 'Could not process image.' });
    }
  };

  const handleDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDepositMsg(null);
    if (!activeDepositChannel) {
      setDepositMsg({ type: 'err', text: 'No payment channel enabled.' });
      return;
    }

    const inputNum = round2(Number(depositAmount));
    if (!inputNum || inputNum < activeDepositChannel.minDeposit || inputNum > activeDepositChannel.maxDeposit) {
      const rangeText = isDepositUsdt
        ? `${formatUsd(activeDepositChannel.minDeposit)} and ${formatUsd(activeDepositChannel.maxDeposit)}`
        : `${formatCurrency(activeDepositChannel.minDeposit, user.country)} and ${formatCurrency(activeDepositChannel.maxDeposit, user.country)}`;
      setDepositMsg({ type: 'err', text: `Amount must be between ${rangeText}.` });
      return;
    }
    if (depositTxId.trim().length < 3) {
      setDepositMsg({ type: 'err', text: 'Please enter a valid External TxID / Reference.' });
      return;
    }

    const localAmount = isDepositUsdt ? round2(inputNum * usdtDepRate) : inputNum;
    const usdAmount = isDepositUsdt ? inputNum : round2(inputNum / (usdtDepRate || 1));

    setDepositBusy(true);
    try {
      const depId = `dep_${user.uid.slice(0, 6)}_${Date.now()}`;
      const orderNo = `RC${Date.now().toString().slice(-8)}${Math.floor(10 + Math.random() * 89)}`;

      await setDoc(doc(db, 'deposits', depId), {
        id: depId,
        orderNo,
        userId: user.uid,
        numericUid: user.numericUid,
        nickname: user.nickname,
        country: user.country,
        currency: user.currency,
        method: activeDepositChannel.androidMethod,
        channel: activeDepositChannel.channel,
        amount: localAmount,
        usdAmount,
        trxId: depositTxId.trim(),
        txId: depositTxId.trim(),
        ...(receiptDataUrl ? { receiptDataUrl } : {}),
        status: 'PENDING',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setDepositAmount('');
      setDepositTxId('');
      setReceiptDataUrl('');
      setDepositMsg({
        type: 'ok',
        text: isDepositUsdt
          ? `Deposit ${orderNo} (${formatUsd(usdAmount)} ≈ ${formatCurrency(localAmount, user.country)}) submitted.`
          : `Deposit order ${orderNo} submitted for verification.`,
      });
    } catch (err) {
      setDepositMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to submit deposit.' });
    } finally {
      setDepositBusy(false);
    }
  };

  const handleSavePayoutAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAccNumber.trim() || newAccNumber.trim().length < 4) {
      setWithdrawMsg({ type: 'err', text: 'Enter a valid account or wallet address.' });
      return;
    }

    const maxAllowed =
      selectedWithdrawMethod === 'usdt'
        ? appConfig.maxUsdtWalletsPerUser
        : user.country === 'IN'
          ? appConfig.maxIndiaWalletsPerUser
          : appConfig.maxMobileWalletsPerUser;
    if (maxAllowed > 0 && savedAccountsForMethod.length >= maxAllowed) {
      setWithdrawMsg({
        type: 'err',
        text: `Maximum ${maxAllowed} saved ${selectedWithdrawMethod.toUpperCase()} payout account(s) allowed.`,
      });
      return;
    }

    setAddingAccount(true);
    setWithdrawMsg(null);
    try {
      const nextAcc: SavedPayoutAccount = {
        id: `acc_${Date.now()}`,
        method: selectedWithdrawMethod,
        accountNumber: newAccNumber.trim(),
        ...(newAccMeta.trim() ? { accountMeta: newAccMeta.trim() } : {}),
        createdAt: new Date().toISOString(),
      };
      const updatedList = [...(user.savedAccounts || []), nextAcc].slice(-15);
      await updateDoc(doc(db, 'users', user.uid), {
        savedAccounts: updatedList,
        updatedAt: serverTimestamp(),
      });
      setSelectedAccountId(nextAcc.id);
      setNewAccNumber('');
      setNewAccMeta('');
    } catch (err) {
      setWithdrawMsg({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save payout account.' });
    } finally {
      setAddingAccount(false);
    }
  };

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setWithdrawMsg(null);

    if (!activeWithdrawChannel) {
      setWithdrawMsg({ type: 'err', text: 'Withdrawal channel unavailable.' });
      return;
    }
    if (user.status === 'suspended') {
      setWithdrawMsg({ type: 'err', text: 'Account is suspended.' });
      return;
    }
    if ((user.turnoverRequired || 0) > 0) {
      setWithdrawMsg({
        type: 'err',
        text: `Remaining turnover requirement: ${formatCurrency(user.turnoverRequired, user.country)}`,
      });
      return;
    }
    if (withdrawalsUsedToday >= maxDailyWithdrawals) {
      setWithdrawMsg({
        type: 'err',
        text: `Daily withdrawal limit (${maxDailyWithdrawals}/day) reached. Resets at 12:00 AM midnight.`,
      });
      return;
    }

    const chosenAcc = savedAccountsForMethod.find((a) => a.id === selectedAccountId);
    if (!chosenAcc) {
      setWithdrawMsg({ type: 'err', text: 'Please save and select a payout account.' });
      return;
    }

    const inputNum = round2(Number(withdrawAmount));
    if (!inputNum || inputNum < activeWithdrawChannel.minWithdraw || inputNum > activeWithdrawChannel.maxWithdraw) {
      const rangeText = isWithdrawUsdt
        ? `${formatUsd(activeWithdrawChannel.minWithdraw)} and ${formatUsd(activeWithdrawChannel.maxWithdraw)}`
        : `${formatCurrency(activeWithdrawChannel.minWithdraw, user.country)} and ${formatCurrency(activeWithdrawChannel.maxWithdraw, user.country)}`;
      setWithdrawMsg({ type: 'err', text: `Amount must be between ${rangeText}.` });
      return;
    }

    const localAmount = isWithdrawUsdt ? round2(inputNum * usdtWdRate) : inputNum;
    const usdAmount = isWithdrawUsdt ? inputNum : round2(inputNum / (usdtWdRate || 1));

    if (localAmount > user.balance) {
      setWithdrawMsg({ type: 'err', text: 'Insufficient wallet balance.' });
      return;
    }

    setWithdrawBusy(true);
    try {
      const wdId = `wd_${user.uid.slice(0, 6)}_${Date.now()}`;
      const orderNo = `WD${Date.now().toString().slice(-8)}${Math.floor(10 + Math.random() * 89)}`;

      await runTransaction(db, async (tx) => {
        const userRef = doc(db, 'users', user.uid);
        const walletRef = doc(db, 'wallets', user.uid);
        const [uSnap, wSnap] = await Promise.all([tx.get(userRef), tx.get(walletRef)]);
        if (!uSnap.exists()) throw new Error('User not found.');
        const uData = normalizeUserProfile(user.uid, uSnap.data() as Record<string, unknown>, user.email);
        const wData = normalizeWalletDoc(user.uid, wSnap.exists() ? (wSnap.data() as Record<string, unknown>) : {});

        const usedToday = uData.todayWithdrawDate === todayLocalDate ? uData.todayWithdrawCount || 0 : 0;
        if (usedToday >= maxDailyWithdrawals) {
          throw new Error('Daily withdrawal count limit reached.');
        }

        const availBefore = wSnap.exists() ? wData.availableBalance : uData.balance;
        if (availBefore < localAmount) {
          throw new Error('Insufficient wallet balance.');
        }
        if (wData.withdrawTurnoverRequired > 0) {
          throw new Error(`Remaining turnover requirement: ${formatCurrency(wData.withdrawTurnoverRequired, user.country)}`);
        }

        const availAfter = round2(availBefore - localAmount);
        const totalBefore = wSnap.exists() ? wData.totalBalance : availBefore;
        const totalAfter = round2(availAfter + wData.lockedBalance + wData.vaultBalance);

        if (wSnap.exists()) {
          tx.update(walletRef, {
            availableBalance: availAfter,
            totalBalance: totalAfter,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(walletRef, {
            userId: user.uid,
            availableBalance: availAfter,
            lockedBalance: 0,
            vaultBalance: 0,
            totalBalance: totalAfter,
            totalDeposit: 0,
            totalWithdrawal: 0,
            totalProfit: 0,
            withdrawTurnoverRequired: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        tx.update(userRef, {
          todayWithdrawDate: todayLocalDate,
          todayWithdrawCount: usedToday + 1,
          updatedAt: serverTimestamp(),
        });

        tx.set(doc(db, 'withdrawals', wdId), {
          id: wdId,
          orderNo,
          userId: user.uid,
          numericUid: uData.numericUid,
          nickname: uData.nickname,
          country: uData.country,
          currency: uData.currency,
          method: activeWithdrawChannel.androidMethod,
          amount: localAmount,
          usdAmount,
          accountNumber: chosenAcc.accountNumber,
          ...(chosenAcc.accountMeta ? { accountMeta: chosenAcc.accountMeta } : {}),
          status: 'PENDING',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        tx.set(doc(collection(db, 'transactions')), {
          userId: user.uid,
          type: 'WITHDRAWAL',
          direction: 'DEBIT',
          amount: localAmount,
          balanceBefore: totalBefore,
          balanceAfter: totalAfter,
          referenceId: wdId,
          note: `Withdrawal ${orderNo} (${activeWithdrawChannel.label})`,
          createdAt: serverTimestamp(),
        });
      });

      setWithdrawAmount('');
      setWithdrawMsg({ type: 'ok', text: `Withdrawal order ${orderNo} submitted.` });
    } catch (err) {
      setWithdrawMsg({ type: 'err', text: err instanceof Error ? err.message : 'Withdrawal failed.' });
    } finally {
      setWithdrawBusy(false);
    }
  };

  const filteredLedger = useMemo(() => {
    if (ledgerFilter === 'all') return transactions;
    return transactions.filter((tx) => {
      const tUpper = tx.type.toUpperCase();
      if (ledgerFilter === 'deposit') return tUpper.includes('DEPOSIT') || tUpper === 'ADMIN_CREDIT';
      if (ledgerFilter === 'withdraw') return tUpper.includes('WITHDRAW') || tUpper === 'ADMIN_DEBIT';
      if (ledgerFilter === 'bet') return tUpper.includes('BET_STAKE') || tUpper === 'BET';
      if (ledgerFilter === 'win') return tUpper.includes('BET_WIN') || tUpper === 'WIN';
      if (ledgerFilter === 'daily_reward') return tUpper.includes('DAILY') || tUpper.includes('GIFT');
      if (ledgerFilter === 'commission') return tUpper.includes('COMMISSION');
      return true;
    });
  }, [ledgerFilter, transactions]);

  return (
    <div className="space-y-5">
      {/* Balance Header */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-semibold text-slate-500">{t.totalBalance}</div>
          <div className="text-3xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
            {formatCurrency(user.balance, user.country)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 flex flex-wrap items-center gap-3">
            <span>
              Vault:{' '}
              <strong className="font-mono text-slate-800">
                {formatCurrency(user.vaultBalance || 0, user.country)}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Turnover Lock:{' '}
              <strong className="font-mono text-slate-800">
                {formatCurrency(user.turnoverRequired || 0, user.country)}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Daily Withdrawals:{' '}
              <strong className="font-mono text-slate-800">
                {withdrawalsUsedToday}/{maxDailyWithdrawals}
              </strong>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 bg-slate-100 p-1.5 rounded-2xl shrink-0">
          <button
            type="button"
            onClick={() => setTab('deposit')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
              tab === 'deposit' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <ArrowDownLeft className="w-3.5 h-3.5" />
            <span>{t.deposit}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('withdraw')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
              tab === 'withdraw' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>{t.withdraw}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('ledger')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
              tab === 'ledger' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Ledger</span>
          </button>
        </div>
      </div>

      {/* Deposit Tab */}
      {tab === 'deposit' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleDepositSubmit}
            className="lg:col-span-7 bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 space-y-5"
          >
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                {t.deposit} · {user.country === 'BD' ? 'Bangladesh (৳ BDT)' : 'India (₹ INR)'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                USDT Rate: 1 USDT = {formatCurrency(usdtDepRate, user.country)}
              </p>
            </div>

            {depositMsg && (
              <div
                className={`rounded-2xl px-4 py-3 text-xs font-semibold border ${
                  depositMsg.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {depositMsg.text}
              </div>
            )}

            {/* Channel Selector */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">Payment Channel</label>
              <div className="grid grid-cols-3 gap-2.5">
                {enabledChannels.map((ch) => (
                  <button
                    key={ch.method}
                    type="button"
                    onClick={() => {
                      setSelectedDepositMethod(ch.method);
                      setDepositAmount('');
                    }}
                    className={`p-3 rounded-2xl border text-left transition-all ${
                      activeDepositChannel?.method === ch.method
                        ? 'border-[#D99B00] bg-amber-50/70 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <div className="text-xs font-extrabold">{ch.label}</div>
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                      {ch.method === 'usdt'
                        ? `${formatUsd(ch.minDeposit)}–${formatUsd(ch.maxDeposit)}`
                        : `${formatCurrency(ch.minDeposit, user.country)}–${formatCurrency(ch.maxDeposit, user.country)}`}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Owner Deposit Account Box */}
            {activeDepositChannel && (
              <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs text-slate-500">
                    {activeDepositChannel.channel}
                    {activeDepositChannel.extraInfo ? ` · ${activeDepositChannel.extraInfo}` : ''}
                  </div>
                  <div className="text-sm font-mono font-bold text-slate-900 mt-1 break-all">
                    {activeDepositChannel.accountNumber}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(activeDepositChannel.accountNumber, 'dep_acc')}
                  className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 flex items-center gap-1.5 shrink-0 hover:bg-slate-50"
                >
                  {copiedKey === 'dep_acc' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            )}

            {/* Amount Input & Dynamic Quick Chips */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-700">
                  {isDepositUsdt ? 'Deposit Amount (USD $)' : `Deposit Amount (${user.currency})`}
                </label>
                {Number(depositAmount) > 0 && (
                  <span className="text-xs font-mono font-bold text-emerald-700">
                    {isDepositUsdt
                      ? `Credits: ${formatCurrency(Number(depositAmount) * usdtDepRate, user.country)}`
                      : `≈ ${formatUsd(Number(depositAmount) / (usdtDepRate || 1))}`}
                  </span>
                )}
              </div>
              <input
                type="number"
                required
                step="any"
                min={activeDepositChannel?.minDeposit || 1}
                max={activeDepositChannel?.maxDeposit || 9999999}
                value={depositAmount}
                onChange={(e) => setDepositAmount(e.target.value)}
                placeholder={isDepositUsdt ? 'Enter USD amount (e.g. 10)' : 'Enter amount'}
                className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-mono font-bold text-slate-900 focus:border-[#EAB308] focus:outline-none"
              />
              <div className="mt-2.5 flex flex-wrap gap-2">
                {dynamicDepositChips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setDepositAmount(String(chip))}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-colors ${
                      Number(depositAmount) === chip
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {isDepositUsdt ? formatUsd(chip) : formatCurrency(chip, user.country)}
                  </button>
                ))}
              </div>
            </div>

            {/* External TxID */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                External Transaction ID (TxID / UTR)
              </label>
              <input
                type="text"
                required
                value={depositTxId}
                onChange={(e) => setDepositTxId(e.target.value)}
                placeholder="Enter payment reference / TxID"
                className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-mono text-slate-900 focus:border-[#EAB308] focus:outline-none"
              />
            </div>

            {/* Optional Receipt Upload */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Payment Receipt Screenshot (Optional)
              </label>
              <label className="flex items-center justify-center gap-2 h-11 px-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 hover:bg-slate-100 cursor-pointer text-xs font-semibold text-slate-700">
                <Upload className="w-4 h-4" />
                <span>{receiptDataUrl ? 'Receipt attached (Click to replace)' : 'Upload payment screenshot'}</span>
                <input type="file" accept="image/*" onChange={handleReceiptUpload} className="hidden" />
              </label>
            </div>

            <button
              type="submit"
              disabled={depositBusy}
              className="w-full h-12 rounded-xl font-bold text-sm text-slate-950 shadow-xs hover:brightness-95 disabled:opacity-50"
              style={{ background: 'linear-gradient(135deg, #FACC15 0%, #D99B00 100%)' }}
            >
              {depositBusy ? 'Submitting...' : 'Submit Deposit Request'}
            </button>
          </form>

          {/* Deposit History */}
          <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200/80 p-5">
            <h3 className="text-base font-extrabold text-slate-900 mb-4">Deposit History</h3>
            <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
              {deposits.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">No deposit records found.</p>
              ) : (
                deposits.map((dep) => (
                  <div key={dep.id} className="py-3 flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono font-bold text-slate-900">{dep.orderNo}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {dep.method.toUpperCase()} · TxID: {dep.txId}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                        {formatLocalTime(dep.createdAt, user.country)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-extrabold font-mono text-slate-900">
                        {formatCurrency(dep.creditedAmount ?? dep.amount, dep.country)}
                      </div>
                      {dep.method === 'usdt' && dep.usdAmount ? (
                        <div className="text-[11px] font-mono text-slate-500">{formatUsd(dep.usdAmount)}</div>
                      ) : null}
                      <div
                        className={`text-xs font-bold mt-0.5 ${
                          dep.status === 'APPROVED'
                            ? 'text-[#16A34A]'
                            : dep.status === 'REJECTED'
                              ? 'text-[#DC2626]'
                              : 'text-amber-600'
                        }`}
                      >
                        {dep.status}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Withdraw Tab */}
      {tab === 'withdraw' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">{t.withdraw}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  USDT Rate: 1 USDT = {formatCurrency(usdtWdRate, user.country)} · Remaining today:{' '}
                  {Math.max(0, maxDailyWithdrawals - withdrawalsUsedToday)}
                </p>
              </div>
              {(user.turnoverRequired || 0) > 0 && (
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Turnover {formatCurrency(user.turnoverRequired, user.country)}</span>
                </div>
              )}
            </div>

            {withdrawMsg && (
              <div
                className={`rounded-2xl px-4 py-3 text-xs font-semibold border ${
                  withdrawMsg.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {withdrawMsg.text}
              </div>
            )}

            {/* Method Selector */}
            <div className="grid grid-cols-3 gap-2.5">
              {enabledChannels.map((ch) => (
                <button
                  key={ch.method}
                  type="button"
                  onClick={() => {
                    setSelectedWithdrawMethod(ch.method);
                    setWithdrawAmount('');
                  }}
                  className={`p-3 rounded-2xl border text-left transition-all ${
                    activeWithdrawChannel?.method === ch.method
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                  }`}
                >
                  <div className="text-xs font-extrabold">{ch.label}</div>
                  <div
                    className={`text-[11px] font-mono mt-0.5 ${
                      activeWithdrawChannel?.method === ch.method ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {ch.method === 'usdt'
                      ? `${formatUsd(ch.minWithdraw)}–${formatUsd(ch.maxWithdraw)}`
                      : `${formatCurrency(ch.minWithdraw, user.country)}–${formatCurrency(ch.maxWithdraw, user.country)}`}
                  </div>
                </button>
              ))}
            </div>

            {/* Saved Payout Accounts */}
            <div className="space-y-2.5">
              <label className="block text-xs font-semibold text-slate-700">Payout Account</label>
              {savedAccountsForMethod.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {savedAccountsForMethod.map((acc) => (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => setSelectedAccountId(acc.id)}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        selectedAccountId === acc.id
                          ? 'border-[#D99B00] bg-amber-50/70'
                          : 'border-slate-200 bg-slate-50/50 hover:border-slate-300'
                      }`}
                    >
                      <div className="text-xs font-mono font-bold text-slate-900 break-all">
                        {acc.accountNumber}
                      </div>
                      {acc.accountMeta && (
                        <div className="text-[11px] text-slate-500 mt-0.5">{acc.accountMeta}</div>
                      )}
                    </button>
                  ))}
                </div>
              )}

              <form onSubmit={handleSavePayoutAccount} className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1">
                <input
                  type="text"
                  value={newAccNumber}
                  onChange={(e) => setNewAccNumber(e.target.value)}
                  placeholder={
                    selectedWithdrawMethod === 'bank'
                      ? 'Bank Account Number'
                      : selectedWithdrawMethod === 'upi'
                        ? 'UPI ID (e.g. name@upi)'
                        : selectedWithdrawMethod === 'usdt'
                          ? 'USDT TRC-20 Address'
                          : `${selectedWithdrawMethod.toUpperCase()} Number`
                  }
                  className="sm:col-span-5 h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono text-slate-900 focus:border-[#EAB308] focus:outline-none"
                />
                <input
                  type="text"
                  value={newAccMeta}
                  onChange={(e) => setNewAccMeta(e.target.value)}
                  placeholder={selectedWithdrawMethod === 'bank' ? 'IFSC & Bank Name' : 'Note (Optional)'}
                  className="sm:col-span-4 h-10 px-3 rounded-xl border border-slate-200 text-xs text-slate-900 focus:border-[#EAB308] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={addingAccount}
                  className="sm:col-span-3 h-10 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-bold flex items-center justify-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Save</span>
                </button>
              </form>
            </div>

            <form onSubmit={handleWithdrawSubmit} className="space-y-4 pt-2 border-t border-slate-100">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-700">
                    {isWithdrawUsdt ? 'Withdraw Amount (USD $)' : `Withdraw Amount (${user.currency})`}
                  </label>
                  {Number(withdrawAmount) > 0 && (
                    <span className="text-xs font-mono font-bold text-slate-600">
                      {isWithdrawUsdt
                        ? `Debits: ${formatCurrency(Number(withdrawAmount) * usdtWdRate, user.country)}`
                        : `≈ ${formatUsd(Number(withdrawAmount) / (usdtWdRate || 1))}`}
                    </span>
                  )}
                </div>
                <input
                  type="number"
                  required
                  step="any"
                  min={activeWithdrawChannel?.minWithdraw || 1}
                  max={activeWithdrawChannel?.maxWithdraw || 9999999}
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  placeholder={isWithdrawUsdt ? 'Enter USD amount (e.g. 10)' : 'Enter withdrawal amount'}
                  className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-mono font-bold text-slate-900 focus:border-[#EAB308] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={withdrawBusy}
                className="w-full h-12 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm transition-colors disabled:opacity-50"
              >
                {withdrawBusy ? 'Submitting...' : 'Submit Withdrawal Request'}
              </button>
            </form>
          </div>

          {/* Withdrawal History */}
          <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200/80 p-5">
            <h3 className="text-base font-extrabold text-slate-900 mb-4">Withdrawal History</h3>
            <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
              {withdrawals.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">No withdrawal records found.</p>
              ) : (
                withdrawals.map((wd) => (
                  <div key={wd.id} className="py-3 flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono font-bold text-slate-900">{wd.orderNo}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {wd.method.toUpperCase()} · {wd.accountNumber}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                        {formatLocalTime(wd.createdAt, user.country)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-extrabold font-mono text-slate-900">
                        {formatCurrency(wd.amount, wd.country)}
                      </div>
                      {wd.method === 'usdt' && wd.usdAmount ? (
                        <div className="text-[11px] font-mono text-slate-500">{formatUsd(wd.usdAmount)}</div>
                      ) : null}
                      <div
                        className={`text-xs font-bold mt-0.5 ${
                          wd.status === 'PAID'
                            ? 'text-[#16A34A]'
                            : wd.status === 'REJECTED'
                              ? 'text-[#DC2626]'
                              : 'text-amber-600'
                        }`}
                      >
                        {wd.status}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Full Ledger Tab */}
      {tab === 'ledger' && (
        <div className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <h3 className="text-base font-extrabold text-slate-900">Transactions Ledger</h3>
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'all', label: 'All' },
                { id: 'deposit', label: 'Deposits' },
                { id: 'withdraw', label: 'Withdrawals' },
                { id: 'bet', label: 'Trades' },
                { id: 'win', label: 'Wins' },
                { id: 'daily_reward', label: 'Rewards' },
                { id: 'commission', label: 'Commissions' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLedgerFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    ledgerFilter === f.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {filteredLedger.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">No ledger entries yet.</p>
            ) : (
              filteredLedger.map((tx) => (
                <div key={tx.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900">{tx.title}</div>
                    <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                      {formatLocalTime(tx.createdAt, user.country)}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`text-sm font-extrabold font-mono tabular-nums ${
                        tx.amount >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                      }`}
                    >
                      {tx.amount >= 0 ? `+${formatCurrency(tx.amount, tx.country)}` : formatCurrency(tx.amount, tx.country)}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400">
                      Bal {formatCurrency(tx.balanceAfter, tx.country)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
