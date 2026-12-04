import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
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
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatCurrency, formatLocalTime, getLocalDateString, normalizeUserProfile } from '../lib/constants';
import { getTranslations } from '../lib/i18n';
import type {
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
  language,
  initialMode = 'deposit',
}) => {
  const t = getTranslations(language);
  const [tab, setTab] = useState<'deposit' | 'withdraw' | 'ledger'>(initialMode);

  useEffect(() => {
    setTab(initialMode);
  }, [initialMode]);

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
      query(collection(db, 'deposits'), where('uid', '==', uid), orderBy('createdAt', 'desc'), limit(40)),
      (snap) => setDeposits(snap.docs.map((d) => d.data() as DepositOrder)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'deposits')
    );
    const unsubWd = onSnapshot(
      query(collection(db, 'withdrawals'), where('uid', '==', uid), orderBy('createdAt', 'desc'), limit(40)),
      (snap) => setWithdrawals(snap.docs.map((d) => d.data() as WithdrawalOrder)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'withdrawals')
    );
    const unsubTx = onSnapshot(
      query(collection(db, 'transactions'), where('uid', '==', uid), orderBy('createdAt', 'desc'), limit(80)),
      (snap) => setTransactions(snap.docs.map((d) => d.data() as WalletTransaction)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'transactions')
    );
    return () => {
      unsubDep();
      unsubWd();
      unsubTx();
    };
  }, [user?.uid]);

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
    const candidates = [
      min,
      Math.round(min * 2.5),
      Math.round(min * 5),
      Math.round(min * 10),
      Math.round(min * 25),
      max,
    ];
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

    const amt = Number(depositAmount);
    if (!amt || amt < activeDepositChannel.minDeposit || amt > activeDepositChannel.maxDeposit) {
      setDepositMsg({
        type: 'err',
        text: `Amount must be between ${formatCurrency(activeDepositChannel.minDeposit, user.country)} and ${formatCurrency(activeDepositChannel.maxDeposit, user.country)}.`,
      });
      return;
    }
    if (depositTxId.trim().length < 3) {
      setDepositMsg({ type: 'err', text: 'Please enter a valid External TxID / Reference.' });
      return;
    }

    setDepositBusy(true);
    try {
      const now = new Date().toISOString();
      const depId = `dep_${user.uid.slice(0, 6)}_${Date.now()}`;
      const orderNo = `RC${Date.now().toString().slice(-8)}${Math.floor(10 + Math.random() * 89)}`;
      const usdAmount = Number((amt / (countryConfig.usdtDepositRate || 1)).toFixed(2));

      const order: DepositOrder = {
        id: depId,
        orderNo,
        uid: user.uid,
        numericUid: user.numericUid,
        nickname: user.nickname,
        country: user.country,
        currency: user.currency,
        method: activeDepositChannel.method,
        amount: amt,
        usdAmount,
        txId: depositTxId.trim(),
        ...(receiptDataUrl ? { receiptDataUrl } : {}),
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      };

      await runTransaction(db, async (tx) => {
        tx.set(doc(db, 'deposits', depId), order);
      });

      setDepositAmount('');
      setDepositTxId('');
      setReceiptDataUrl('');
      setDepositMsg({ type: 'ok', text: `Deposit order ${orderNo} submitted for verification.` });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'deposits');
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
      const updatedList = [...(user.savedAccounts || []), nextAcc].slice(-10);
      await updateDoc(doc(db, 'users', user.uid), {
        savedAccounts: updatedList,
        updatedAt: new Date().toISOString(),
      });
      setSelectedAccountId(nextAcc.id);
      setNewAccNumber('');
      setNewAccMeta('');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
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

    const amt = Number(withdrawAmount);
    if (!amt || amt < activeWithdrawChannel.minWithdraw || amt > activeWithdrawChannel.maxWithdraw) {
      setWithdrawMsg({
        type: 'err',
        text: `Amount must be between ${formatCurrency(activeWithdrawChannel.minWithdraw, user.country)} and ${formatCurrency(activeWithdrawChannel.maxWithdraw, user.country)}.`,
      });
      return;
    }
    if (amt > user.balance) {
      setWithdrawMsg({ type: 'err', text: 'Insufficient wallet balance.' });
      return;
    }

    setWithdrawBusy(true);
    try {
      const now = new Date().toISOString();
      const wdId = `wd_${user.uid.slice(0, 6)}_${Date.now()}`;
      const orderNo = `WD${Date.now().toString().slice(-8)}${Math.floor(10 + Math.random() * 89)}`;
      const usdAmount = Number((amt / (countryConfig.usdtWithdrawRate || 1)).toFixed(2));

      await runTransaction(db, async (tx) => {
        const userRef = doc(db, 'users', user.uid);
        const uSnap = await tx.get(userRef);
        if (!uSnap.exists()) throw new Error('User not found.');
        const uData = normalizeUserProfile(user.uid, uSnap.data() as Record<string, unknown>, user.email);

        const usedToday = uData.todayWithdrawDate === todayLocalDate ? uData.todayWithdrawCount || 0 : 0;
        if (usedToday >= maxDailyWithdrawals) {
          throw new Error('Daily withdrawal count limit reached.');
        }
        if (uData.balance < amt) {
          throw new Error('Insufficient wallet balance.');
        }

        const nextBal = Number((uData.balance - amt).toFixed(2));
        tx.update(userRef, {
          balance: nextBal,
          todayWithdrawDate: todayLocalDate,
          todayWithdrawCount: usedToday + 1,
          updatedAt: now,
        });

        const wdOrder: WithdrawalOrder = {
          id: wdId,
          orderNo,
          uid: uData.uid,
          numericUid: uData.numericUid,
          nickname: uData.nickname,
          country: uData.country,
          currency: uData.currency,
          method: activeWithdrawChannel.method,
          amount: amt,
          usdAmount,
          accountNumber: chosenAcc.accountNumber,
          ...(chosenAcc.accountMeta ? { accountMeta: chosenAcc.accountMeta } : {}),
          status: 'pending',
          createdAt: now,
          updatedAt: now,
        };
        tx.set(doc(db, 'withdrawals', wdId), wdOrder);

        const txId = `tx_${wdId}`;
        tx.set(doc(db, 'transactions', txId), {
          id: txId,
          uid: uData.uid,
          numericUid: uData.numericUid,
          country: uData.country,
          currency: uData.currency,
          type: 'withdraw',
          amount: -amt,
          balanceAfter: nextBal,
          title: `Withdrawal ${orderNo} (${activeWithdrawChannel.label})`,
          refId: wdId,
          createdAt: now,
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
    return transactions.filter((tx) => tx.type === ledgerFilter);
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
                USDT Rate: 1 USDT = {formatCurrency(countryConfig.usdtDepositRate, user.country)}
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
                    onClick={() => setSelectedDepositMethod(ch.method)}
                    className={`p-3 rounded-2xl border text-left transition-all ${
                      activeDepositChannel?.method === ch.method
                        ? 'border-[#D99B00] bg-amber-50/70 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <div className="text-xs font-extrabold">{ch.label}</div>
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                      {formatCurrency(ch.minDeposit, user.country)}–{formatCurrency(ch.maxDeposit, user.country)}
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
                    {activeDepositChannel.accountName} · {activeDepositChannel.extraInfo}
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
                  Deposit Amount ({user.currency})
                </label>
                {Number(depositAmount) > 0 && (
                  <span className="text-xs font-mono text-slate-500">
                    ≈ {(Number(depositAmount) / (countryConfig.usdtDepositRate || 1)).toFixed(2)} USDT
                  </span>
                )}
              </div>
              <input
                type="number"
                required
                min={activeDepositChannel?.minDeposit || 1}
                max={activeDepositChannel?.maxDeposit || 9999999}
                value={depositAmount}
                onChange={(e) => setDepositAmount(e.target.value)}
                placeholder="Enter amount"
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
                    {formatCurrency(chip, user.country)}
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
                      <div
                        className={`text-xs font-bold mt-0.5 ${
                          dep.status === 'approved'
                            ? 'text-[#16A34A]'
                            : dep.status === 'rejected'
                              ? 'text-[#DC2626]'
                              : 'text-amber-600'
                        }`}
                      >
                        {dep.status === 'approved' ? 'Approved' : dep.status === 'rejected' ? 'Rejected' : 'Pending'}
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
                  USDT Rate: 1 USDT = {formatCurrency(countryConfig.usdtWithdrawRate, user.country)} · Remaining
                  today: {Math.max(0, maxDailyWithdrawals - withdrawalsUsedToday)}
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
                  onClick={() => setSelectedWithdrawMethod(ch.method)}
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
                    {formatCurrency(ch.minWithdraw, user.country)}–{formatCurrency(ch.maxWithdraw, user.country)}
                  </div>
                </button>
              ))}
            </div>

            {/* Saved Payout Accounts (no user-side delete button, no clutter helper lines) */}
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
                    Withdraw Amount ({user.currency})
                  </label>
                  {Number(withdrawAmount) > 0 && (
                    <span className="text-xs font-mono text-slate-500">
                      ≈ {(Number(withdrawAmount) / (countryConfig.usdtWithdrawRate || 1)).toFixed(2)} USDT
                    </span>
                  )}
                </div>
                <input
                  type="number"
                  required
                  min={activeWithdrawChannel?.minWithdraw || 1}
                  max={activeWithdrawChannel?.maxWithdraw || 9999999}
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  placeholder="Enter withdrawal amount"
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
                      <div
                        className={`text-xs font-bold mt-0.5 ${
                          wd.status === 'paid'
                            ? 'text-[#16A34A]'
                            : wd.status === 'rejected'
                              ? 'text-[#DC2626]'
                              : 'text-amber-600'
                        }`}
                      >
                        {wd.status === 'paid' ? 'Paid' : wd.status === 'rejected' ? 'Rejected' : 'Pending'}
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
