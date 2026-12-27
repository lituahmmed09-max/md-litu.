import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Check,
  Copy,
  FileText,
  History,
  Info,
  Landmark,
  Lock,
  Plus,
  Smartphone,
  Upload,
  Wallet,
  X,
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
  compressImageToDataUrl,
  generateOrderNumber,
  isPermissionDeniedError,
  normalizeAndroidMethod,
  normalizeDeposit,
  normalizeTransaction,
  normalizeWalletDoc,
  normalizeWithdrawal,
  normalizeWithdrawalAccount,
  sanitizeTxId,
  updateUserDocWithRepair,
} from '../lib/androidSync';
import { getTranslations } from '../lib/i18n';
import type {
  AppConfigDoc,
  DepositOrder,
  LanguageCode,
  PaymentMethod,
  PlatformCountryConfig,
  UserProfile,
  WalletTransaction,
  WithdrawalAccountDoc,
  WithdrawalOrder,
} from '../types/rwin';

interface WalletCenterProps {
  user: UserProfile;
  countryConfig: PlatformCountryConfig;
  appConfig: AppConfigDoc;
  withdrawalAccounts?: WithdrawalAccountDoc[];
  language: LanguageCode;
  initialMode?: 'overview' | 'deposit' | 'withdraw' | 'ledger';
  onBack?: () => void;
  onOpenVault?: () => void;
}

function isWithdrawMethodAllowed(method: PaymentMethod, cfg: AppConfigDoc): boolean {
  if (method === 'bkash') return cfg.walletAllowBkash;
  if (method === 'nagad') return cfg.walletAllowNagad;
  if (method === 'upi') return cfg.walletAllowUpi;
  if (method === 'bank') return cfg.walletAllowBank;
  return cfg.walletAllowUsdt;
}

function getWithdrawTabCopy(method: PaymentMethod, cfg: AppConfigDoc): { title: string; subtitle: string } {
  if (method === 'nagad') return { title: 'Nagad', subtitle: 'BDT Mobile' };
  if (method === 'bkash') return { title: 'bKash', subtitle: 'BDT Mobile' };
  if (method === 'upi') return { title: 'UPI', subtitle: 'INR UPI' };
  if (method === 'bank') return { title: 'Bank', subtitle: 'IMPS / NEFT' };
  return { title: 'USDT', subtitle: cfg.usdtWalletSubtitle || 'USDT (TRC-20)' };
}

function CircularRing({ pct, color, label, sub }: { pct: number; color: string; label: string; sub: string }) {
  const safePct = Math.max(0, Math.min(100, pct));
  const r = 34;
  const circ = 2 * Math.PI * r;
  const dash = (safePct / 100) * circ;

  return (
    <div className="flex flex-col items-center text-center">
      <div className="relative w-22 h-22 flex items-center justify-center">
        <svg className="w-22 h-22 -rotate-90" viewBox="0 0 80 80">
          <circle cx="40" cy="40" r={r} fill="none" stroke="#E2E8F0" strokeWidth="7" />
          <circle
            cx="40"
            cy="40"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={`${dash} ${circ}`}
          />
        </svg>
        <span className="absolute text-xs font-black font-mono text-slate-900">
          {safePct.toFixed(1)}%
        </span>
      </div>
      <div className="mt-1.5 text-xs font-extrabold font-mono text-slate-900">{label}</div>
      <div className="text-[11px] text-slate-500">{sub}</div>
    </div>
  );
}

export const WalletCenter: React.FC<WalletCenterProps> = ({
  user,
  countryConfig,
  appConfig,
  withdrawalAccounts: withdrawalAccountsProp,
  language,
  initialMode = 'overview',
  onBack,
  onOpenVault,
}) => {
  const t = getTranslations(language);
  const [tab, setTab] = useState<'overview' | 'deposit' | 'withdraw'>(
    initialMode === 'ledger' ? 'overview' : initialMode
  );
  const [overviewListTab, setOverviewListTab] = useState<'ledger' | 'deposits' | 'withdrawals'>('ledger');
  const [depHistoryMethod, setDepHistoryMethod] = useState<'ALL' | string>('ALL');
  const [wdHistoryMethod, setWdHistoryMethod] = useState<'ALL' | 'EWALLET' | 'USDT'>('ALL');
  const [addAccountOpen, setAddAccountOpen] = useState(false);

  const historySectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setTab(initialMode === 'ledger' ? 'overview' : initialMode);
  }, [initialMode]);

  const usdtDepRate = user.country === 'BD' ? appConfig.usdtDepositRate : appConfig.usdtInrDepositRate;
  const usdtWdRate = user.country === 'BD' ? appConfig.usdtWithdrawRate : appConfig.usdtInrWithdrawRate;

  const enabledDepositChannels = useMemo(
    () => countryConfig.channels.filter((c) => c.enabled),
    [countryConfig.channels]
  );

  const enabledWithdrawChannels = useMemo(
    () => countryConfig.channels.filter((c) => isWithdrawMethodAllowed(c.method, appConfig)),
    [appConfig, countryConfig.channels]
  );

  const [selectedDepositMethod, setSelectedDepositMethod] = useState<PaymentMethod>(
    () => enabledDepositChannels[0]?.method || (user.country === 'BD' ? 'bkash' : 'upi')
  );
  const [selectedWithdrawMethod, setSelectedWithdrawMethod] = useState<PaymentMethod>(
    () => enabledWithdrawChannels[0]?.method || (user.country === 'BD' ? 'bkash' : 'upi')
  );

  useEffect(() => {
    if (enabledDepositChannels.length > 0 && !enabledDepositChannels.some((c) => c.method === selectedDepositMethod)) {
      setSelectedDepositMethod(enabledDepositChannels[0].method);
    }
  }, [enabledDepositChannels, selectedDepositMethod]);

  useEffect(() => {
    if (enabledWithdrawChannels.length > 0 && !enabledWithdrawChannels.some((c) => c.method === selectedWithdrawMethod)) {
      setSelectedWithdrawMethod(enabledWithdrawChannels[0].method);
    }
  }, [enabledWithdrawChannels, selectedWithdrawMethod]);

  const activeDepositChannel = useMemo(
    () => enabledDepositChannels.find((c) => c.method === selectedDepositMethod) || enabledDepositChannels[0],
    [enabledDepositChannels, selectedDepositMethod]
  );
  const activeWithdrawChannel = useMemo(
    () => enabledWithdrawChannels.find((c) => c.method === selectedWithdrawMethod) || enabledWithdrawChannels[0],
    [enabledWithdrawChannels, selectedWithdrawMethod]
  );

  const isDepositUsdt = activeDepositChannel?.method === 'usdt';
  const isWithdrawUsdt = activeWithdrawChannel?.method === 'usdt';

  // Deposit form state
  const [depositAmount, setDepositAmount] = useState('');
  const [depositTxId, setDepositTxId] = useState('');
  const [depositNote, setDepositNote] = useState('');
  const [senderUsdtAddress, setSenderUsdtAddress] = useState('');
  const [receiptDataUrl, setReceiptDataUrl] = useState('');
  const [depositBusy, setDepositBusy] = useState(false);
  const [depositMsg, setDepositMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Withdraw form & Add Account modal state
  const lockedFullName = (user.lockedWalletFullName || '').trim();
  const nameChangeAllowed = user.walletNameChangeAllowed === true;
  const canEditHolderName = !lockedFullName || nameChangeAllowed;

  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [holderNameInput, setHolderNameInput] = useState(lockedFullName);
  const [newAccNumber, setNewAccNumber] = useState('');
  const [modalError, setModalError] = useState('');
  const [addingAccount, setAddingAccount] = useState(false);
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [withdrawMsg, setWithdrawMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setDepositMsg(null);
    setWithdrawMsg(null);
    setModalError('');
  }, [tab, selectedDepositMethod, selectedWithdrawMethod]);

  // Records state
  const [deposits, setDeposits] = useState<DepositOrder[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalOrder[]>([]);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [localWithdrawalAccounts, setLocalWithdrawalAccounts] = useState<WithdrawalAccountDoc[]>([]);

  const allWithdrawalAccounts = withdrawalAccountsProp ?? localWithdrawalAccounts;

  useEffect(() => {
    const uid = user?.uid;
    if (!uid || auth.currentUser?.uid !== uid) return;
    let active = true;

    const unsubDep = onSnapshot(
      query(collection(db, 'deposits'), where('userId', '==', uid)),
      (snap) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        setDeposits(
          snap.docs
            .map((d) => normalizeDeposit(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        );
      },
      (err) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        console.warn('deposits listener warning:', err);
      }
    );

    const unsubWd = onSnapshot(
      query(collection(db, 'withdrawals'), where('userId', '==', uid)),
      (snap) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        setWithdrawals(
          snap.docs
            .map((d) => normalizeWithdrawal(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        );
      },
      (err) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        console.warn('withdrawals listener warning:', err);
      }
    );

    const unsubTx = onSnapshot(
      query(collection(db, 'transactions'), where('userId', '==', uid)),
      (snap) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        setTransactions(
          snap.docs
            .map((d) => normalizeTransaction(d.id, d.data() as Record<string, unknown>, user.country))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        );
      },
      (err) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        console.warn('transactions listener warning:', err);
      }
    );

    let unsubAcc: (() => void) | undefined;
    if (withdrawalAccountsProp === undefined) {
      unsubAcc = onSnapshot(
        collection(db, 'users', uid, 'withdrawalAccounts'),
        (snap) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          setLocalWithdrawalAccounts(
            snap.docs
              .map((d) => normalizeWithdrawalAccount(d.id, d.data() as Record<string, unknown>))
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          );
        },
        (err) => {
          if (!active || auth.currentUser?.uid !== uid) return;
          console.warn('withdrawalAccounts listener warning:', err);
        }
      );
    }

    return () => {
      active = false;
      unsubDep();
      unsubWd();
      unsubTx();
      unsubAcc?.();
    };
  }, [user.country, user?.uid, withdrawalAccountsProp]);

  const savedAccountsForMethod = useMemo(() => {
    const targetAndroidMethod = normalizeAndroidMethod(selectedWithdrawMethod);
    return allWithdrawalAccounts.filter((a) => a.method === targetAndroidMethod);
  }, [allWithdrawalAccounts, selectedWithdrawMethod]);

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
    if (!activeDepositChannel) return [100, 300, 700, 1500, 3000, 10000];
    const min = activeDepositChannel.minDeposit;
    const max = activeDepositChannel.maxDeposit;
    const presets =
      activeDepositChannel.method === 'usdt'
        ? [3, 5, 15, 25, 50, 100, 200, 300, 500]
        : [100, 300, 700, 1500, 3000, 10000, 20000, 30000, 50000];
    const filtered = presets.filter((v) => v >= min && v <= max);
    if (filtered.length >= 3) return filtered;
    return Array.from(
      new Set([min, Math.round(min * 2), Math.round(min * 5), Math.round(min * 10), max])
    )
      .filter((v) => v >= min && v <= max)
      .slice(0, 6);
  }, [activeDepositChannel]);

  const dynamicWithdrawChips = useMemo(() => {
    if (!activeWithdrawChannel) return [100, 700, 10000, 25000];
    const min = activeWithdrawChannel.minWithdraw;
    const max = activeWithdrawChannel.maxWithdraw;
    const presets =
      activeWithdrawChannel.method === 'usdt'
        ? [10, 25, 50, 100, 250, 500]
        : [100, 500, 700, 3000, 10000, 25000];
    const filtered = presets.filter((v) => v >= min && v <= max);
    return filtered.length > 0 ? filtered.slice(0, 4) : [min, Math.min(max, min * 5)];
  }, [activeWithdrawChannel]);

  const todayLocalDate = getLocalDateString(user.country);
  const withdrawalsUsedToday = useMemo(
    () =>
      withdrawals.filter(
        (w) =>
          w.status !== 'REJECTED' &&
          getLocalDateString(user.country, new Date(w.createdAt)) === todayLocalDate
      ).length,
    [todayLocalDate, user.country, withdrawals]
  );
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
    setDepositMsg(null);
    try {
      const compressed = await compressImageToDataUrl(file, 320000);
      setReceiptDataUrl(compressed);
    } catch (err) {
      setDepositMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not process image.',
      });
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

    const cleanSenderUsdt = senderUsdtAddress.trim();
    if (isDepositUsdt) {
      if (cleanSenderUsdt.length < 6) {
        setDepositMsg({
          type: 'err',
          text: 'Please enter your Sender USDT (TRC-20) wallet address (minimum 6 characters).',
        });
        return;
      }
      if (!receiptDataUrl) {
        setDepositMsg({ type: 'err', text: 'Please upload your USDT payment screenshot.' });
        return;
      }
    } else if (depositTxId.trim().length < 3) {
      setDepositMsg({ type: 'err', text: 'Please enter a valid TransactionID / TxHash.' });
      return;
    }

    if (receiptDataUrl && receiptDataUrl.length > 320000) {
      setDepositMsg({ type: 'err', text: 'Screenshot is too large. Please select a smaller image.' });
      return;
    }

    const localAmount = isDepositUsdt ? round2(inputNum * usdtDepRate) : inputNum;
    const usdAmount = isDepositUsdt ? inputNum : round2(inputNum / (usdtDepRate || 1));

    setDepositBusy(true);
    try {
      const orderNumber = generateOrderNumber('RC');
      const method = activeDepositChannel.androidMethod;
      const externalTxId = isDepositUsdt ? orderNumber : depositTxId.trim();
      const sanitizedTx = sanitizeTxId(externalTxId);
      if (!sanitizedTx) {
        throw new Error('Transaction ID contains invalid characters.');
      }

      const receiptSummary = isDepositUsdt
        ? `Sender USDT: ${cleanSenderUsdt} • $${usdAmount} @ ${usdtDepRate} • Screenshot attached`
        : `TxID: ${externalTxId}${depositNote.trim() ? ` • ${depositNote.trim().slice(0, 120)}` : ''}${receiptDataUrl ? ' • Screenshot attached' : ''}`;

      await runTransaction(db, async (tx) => {
        const indexRef = doc(db, 'depositTxIndex', `${method}_${sanitizedTx}`);
        const indexSnap = await tx.get(indexRef);
        if (indexSnap.exists()) {
          throw new Error('This Transaction ID has already been submitted.');
        }

        const depRef = doc(collection(db, 'deposits'));
        tx.set(indexRef, {
          userId: user.uid,
          depositId: depRef.id,
          externalTxId,
          createdAt: serverTimestamp(),
        });

        tx.set(depRef, {
          userId: user.uid,
          userDisplayName: user.nickname,
          country: user.country,
          method,
          orderNumber,
          externalTxId,
          amount: localAmount,
          ...(isDepositUsdt ? { usdAmount, exchangeRate: usdtDepRate } : {}),
          receiptSummary,
          ...(receiptDataUrl ? { receiptImageBase64: receiptDataUrl } : {}),
          status: 'PENDING',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });

      setDepositAmount('');
      setDepositTxId('');
      setDepositNote('');
      setSenderUsdtAddress('');
      setReceiptDataUrl('');
      setDepositMsg({
        type: 'ok',
        text: isDepositUsdt
          ? `Deposit ${orderNumber} (${formatUsd(usdAmount)} ≈ ${formatCurrency(localAmount, user.country)}) submitted.`
          : `Deposit order ${orderNumber} submitted for verification.`,
      });
    } catch (err) {
      setDepositMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to submit deposit.' });
    } finally {
      setDepositBusy(false);
    }
  };

  const openAddAccountModal = () => {
    setHolderNameInput(lockedFullName);
    setNewAccNumber('');
    setModalError('');
    setAddAccountOpen(true);
  };

  const handleSavePayoutAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');

    if (!isWithdrawMethodAllowed(selectedWithdrawMethod, appConfig)) {
      setModalError(`${getWithdrawTabCopy(selectedWithdrawMethod, appConfig).title} wallets are currently disabled.`);
      return;
    }

    const finalName = (canEditHolderName ? holderNameInput : lockedFullName).trim();
    if (finalName.length < 2) {
      setModalError('Enter your Account Holder Full Name (minimum 2 characters).');
      return;
    }

    const cleanNumber = newAccNumber.trim();
    if (cleanNumber.length < 4) {
      setModalError('Enter a valid account number or wallet address.');
      return;
    }

    const androidMethod = normalizeAndroidMethod(selectedWithdrawMethod);
    const isUsdt = androidMethod === 'USDT';
    const isIndiaMethod = androidMethod === 'UPI' || androidMethod === 'BANK';

    const maxAllowed = isUsdt
      ? appConfig.maxUsdtWalletsPerUser
      : isIndiaMethod
        ? appConfig.maxIndiaWalletsPerUser
        : appConfig.maxMobileWalletsPerUser;

    const currentGroupCount = isUsdt
      ? allWithdrawalAccounts.filter((a) => a.method === 'USDT').length
      : isIndiaMethod
        ? allWithdrawalAccounts.filter((a) => a.method === 'UPI' || a.method === 'BANK').length
        : allWithdrawalAccounts.filter((a) => a.method === 'BKASH' || a.method === 'NAGAD').length;

    if (currentGroupCount >= maxAllowed) {
      const msg =
        maxAllowed <= 0
          ? 'Adding this wallet type is currently disabled by administrator.'
          : `Maximum ${maxAllowed} saved ${
              isUsdt ? 'USDT' : isIndiaMethod ? 'India' : 'mobile'
            } wallet(s) allowed.`;
      setModalError(msg);
      return;
    }

    if (
      savedAccountsForMethod.some(
        (a) => a.accountNumber.trim().toLowerCase() === cleanNumber.toLowerCase()
      )
    ) {
      setModalError('This account is already saved.');
      return;
    }

    setAddingAccount(true);
    setWithdrawMsg(null);
    const runAccountBatch = async () => {
      const batch = writeBatch(db);
      const newAccRef = doc(collection(db, 'users', user.uid, 'withdrawalAccounts'));
      batch.set(newAccRef, {
        method: androidMethod,
        accountNumber: cleanNumber,
        accountLabel: finalName,
        createdAt: serverTimestamp(),
      });

      if (!lockedFullName || nameChangeAllowed) {
        batch.update(doc(db, 'users', user.uid), {
          lockedWalletFullName: finalName,
          walletNameChangeAllowed: false,
          updatedAt: serverTimestamp(),
        });
      }

      if (nameChangeAllowed && allWithdrawalAccounts.length > 0) {
        for (const existingAcc of allWithdrawalAccounts) {
          batch.update(doc(db, 'users', user.uid, 'withdrawalAccounts', existingAcc.id), {
            accountLabel: finalName,
          });
        }
      }

      await batch.commit();
      return newAccRef.id;
    };

    try {
      let createdAccId = '';
      try {
        createdAccId = await runAccountBatch();
      } catch (err) {
        if (!isPermissionDeniedError(err)) throw err;
        await updateUserDocWithRepair(user.uid, {}, user.email);
        createdAccId = await runAccountBatch();
      }
      setSelectedAccountId(createdAccId);
      setNewAccNumber('');
      setModalError('');
      setAddAccountOpen(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to save payout account.';
      setModalError(message);
    } finally {
      setAddingAccount(false);
    }
  };

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setWithdrawMsg(null);

    if (!auth.currentUser || auth.currentUser.uid !== user.uid) {
      setWithdrawMsg({ type: 'err', text: 'Session expired. Please sign in again.' });
      return;
    }
    if (!activeWithdrawChannel) {
      setWithdrawMsg({ type: 'err', text: 'Withdrawal channel unavailable.' });
      return;
    }
    if (user.status === 'suspended') {
      setWithdrawMsg({ type: 'err', text: 'Account is suspended.' });
      return;
    }
    if ((user.turnoverRequired || 0) > 0.01) {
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
      const orderNumber = generateOrderNumber('WD');

      await runTransaction(db, async (tx) => {
        const userRef = doc(db, 'users', user.uid);
        const walletRef = doc(db, 'wallets', user.uid);
        const [uSnap, wSnap] = await Promise.all([tx.get(userRef), tx.get(walletRef)]);
        if (!uSnap.exists()) throw new Error('User not found.');
        const uData = normalizeUserProfile(user.uid, uSnap.data() as Record<string, unknown>, user.email);
        const wData = normalizeWalletDoc(user.uid, wSnap.exists() ? (wSnap.data() as Record<string, unknown>) : {});

        if (uData.status === 'suspended') {
          throw new Error('Account is suspended.');
        }

        const availBefore = wSnap.exists() ? wData.availableBalance : uData.balance;
        if (availBefore < localAmount) {
          throw new Error('Insufficient wallet balance.');
        }
        if (wData.withdrawTurnoverRequired > 0.01) {
          throw new Error(`Remaining turnover requirement: ${formatCurrency(wData.withdrawTurnoverRequired, user.country)}`);
        }

        const availAfter = round2(availBefore - localAmount);
        const lockedAfter = round2(wData.lockedBalance + localAmount);
        const totalBefore = wSnap.exists() ? wData.totalBalance : availBefore;
        const totalAfter = round2(availAfter + lockedAfter + wData.vaultBalance);

        if (wSnap.exists()) {
          tx.update(walletRef, {
            availableBalance: availAfter,
            lockedBalance: lockedAfter,
            totalBalance: totalAfter,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(walletRef, {
            userId: user.uid,
            availableBalance: availAfter,
            lockedBalance: lockedAfter,
            vaultBalance: 0,
            totalBalance: totalAfter,
            totalDeposit: 0,
            totalWithdrawal: 0,
            totalProfit: 0,
            totalLoss: 0,
            totalBetVolume: 0,
            withdrawTurnoverRequired: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const safeAccountLabel = (
          chosenAcc.accountLabel ||
          uData.lockedWalletFullName ||
          uData.nickname ||
          'Payout Account'
        ).trim();

        const wdRef = doc(collection(db, 'withdrawals'));
        tx.set(wdRef, {
          userId: user.uid,
          userDisplayName: uData.nickname,
          country: uData.country,
          method: activeWithdrawChannel.androidMethod,
          accountNumber: chosenAcc.accountNumber.trim(),
          accountLabel: safeAccountLabel,
          orderNumber,
          amount: localAmount,
          ...(isWithdrawUsdt ? { usdAmount, exchangeRate: usdtWdRate } : {}),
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
          referenceId: wdRef.id,
          note: `Withdrawal ${orderNumber} (${activeWithdrawChannel.label})`,
          createdAt: serverTimestamp(),
        });
      });

      setWithdrawAmount('');
      setWithdrawMsg({ type: 'ok', text: `Withdrawal order ${orderNumber} submitted.` });
    } catch (err) {
      setWithdrawMsg({ type: 'err', text: err instanceof Error ? err.message : 'Withdrawal failed.' });
    } finally {
      setWithdrawBusy(false);
    }
  };

  const totalFunds = Math.max(0.01, (user.balance || 0) + (user.vaultBalance || 0));
  const mainPct = (user.balance / totalFunds) * 100;
  const vaultPct = ((user.vaultBalance || 0) / totalFunds) * 100;

  const filteredDeposits = useMemo(() => {
    if (depHistoryMethod === 'ALL') return deposits;
    return deposits.filter((d) => d.method.toLowerCase() === depHistoryMethod.toLowerCase());
  }, [depHistoryMethod, deposits]);

  const filteredWithdrawals = useMemo(() => {
    if (wdHistoryMethod === 'ALL') return withdrawals;
    if (wdHistoryMethod === 'USDT') return withdrawals.filter((w) => w.method.toLowerCase() === 'usdt');
    return withdrawals.filter((w) => w.method.toLowerCase() !== 'usdt');
  }, [wdHistoryMethod, withdrawals]);

  const channelIcon = (method: PaymentMethod) => {
    if (method === 'usdt') return <span className="text-sm font-black">₮</span>;
    if (method === 'bank') return <Landmark className="w-4 h-4" />;
    return <Smartphone className="w-4 h-4" />;
  };

  return (
    <div className="space-y-4">
      {/* ================= OVERVIEW: MAIN WALLET (00:13) ================= */}
      {tab === 'overview' && (
        <div className="space-y-4">
          <div
            className="-mx-3 sm:mx-0 sm:rounded-3xl px-4 pt-3.5 pb-12 text-slate-950 shadow-sm"
            style={{ background: 'linear-gradient(180deg, #FACC15 0%, #F59E0B 100%)' }}
          >
            <div className="flex items-center justify-between">
              {onBack ? (
                <button
                  type="button"
                  onClick={onBack}
                  className="w-8 h-8 rounded-full bg-white/30 hover:bg-white/50 flex items-center justify-center"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              ) : (
                <div className="w-8" />
              )}
              <h1 className="text-base font-extrabold font-display">Main Wallet</h1>
              <div className="w-8" />
            </div>

            <div className="mt-4 flex flex-col items-center text-center">
              <div className="w-10 h-10 rounded-xl bg-white/90 text-[#D97706] flex items-center justify-center shadow-2xs">
                <Wallet className="w-5 h-5" />
              </div>
              <div className="mt-2 text-3xl font-black font-mono tabular-nums text-white drop-shadow-2xs">
                {formatCurrency(user.balance, user.country)}
              </div>
              <div className="text-xs font-semibold text-white/90">Total balance</div>
            </div>

            <div className="mt-4 grid grid-cols-2 text-center text-white">
              <div>
                <div className="text-sm font-black font-mono tabular-nums">
                  {formatCurrency(user.totalWithdraw || 0, user.country)}
                </div>
                <div className="text-[11px] text-white/85">Total Withdrawal amount</div>
              </div>
              <div>
                <div className="text-sm font-black font-mono tabular-nums">
                  {formatCurrency(user.totalDeposit || 0, user.country)}
                </div>
                <div className="text-[11px] text-white/85">Total deposit amount</div>
              </div>
            </div>
          </div>

          {/* White Rings + Actions Card */}
          <div className="-mt-9 bg-white rounded-3xl border border-slate-200/80 p-5 shadow-sm space-y-5">
            <div className="grid grid-cols-2 gap-4">
              <CircularRing
                pct={mainPct}
                color="#F59E0B"
                label={formatCurrency(user.balance, user.country)}
                sub="Main wallet"
              />
              <CircularRing
                pct={vaultPct}
                color="#10B981"
                label={formatCurrency(user.vaultBalance || 0, user.country)}
                sub="Safe vault"
              />
            </div>

            <button
              type="button"
              onClick={() => onOpenVault?.()}
              className="w-full h-11 rounded-full font-extrabold text-sm text-slate-950 shadow-xs hover:brightness-95 transition-all"
              style={{ background: 'linear-gradient(135deg, #FDE047 0%, #FACC15 100%)' }}
            >
              Safe Vault &amp; Rewards
            </button>

            <div className="grid grid-cols-4 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setTab('deposit')}
                className="flex flex-col items-center gap-1.5 text-center group"
              >
                <span className="w-11 h-11 rounded-2xl bg-amber-50 text-[#D97706] flex items-center justify-center group-hover:scale-105 transition-transform">
                  <ArrowDownLeft className="w-5 h-5" />
                </span>
                <span className="text-[11px] font-bold text-slate-700 leading-tight">{t.deposit}</span>
              </button>

              <button
                type="button"
                onClick={() => setTab('withdraw')}
                className="flex flex-col items-center gap-1.5 text-center group"
              >
                <span className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <ArrowUpRight className="w-5 h-5" />
                </span>
                <span className="text-[11px] font-bold text-slate-700 leading-tight">{t.withdraw}</span>
              </button>

              <button
                type="button"
                onClick={() => setOverviewListTab('deposits')}
                className="flex flex-col items-center gap-1.5 text-center group"
              >
                <span className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <FileText className="w-5 h-5" />
                </span>
                <span className="text-[11px] font-bold text-slate-700 leading-tight">Deposit history</span>
              </button>

              <button
                type="button"
                onClick={() => setOverviewListTab('withdrawals')}
                className="flex flex-col items-center gap-1.5 text-center group"
              >
                <span className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <History className="w-5 h-5" />
                </span>
                <span className="text-[11px] font-bold text-slate-700 leading-tight">
                  Withdrawal history
                </span>
              </button>
            </div>
          </div>

          {/* Total Profit / Trade Target 2 Cards */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-[#FFFBEB] border border-amber-200/80 p-3.5">
              <div className="text-[11px] font-bold text-amber-800">Main Wallet</div>
              <div className="text-base font-black font-mono text-slate-900 mt-0.5">
                {formatCurrency(user.balance, user.country)}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                Profit {formatCurrency(user.totalProfit || 0, user.country)}
              </div>
            </div>
            <div className="rounded-2xl bg-[#FFFBEB] border border-amber-200/80 p-3.5">
              <div className="text-[11px] font-bold text-amber-800">Trade Target</div>
              <div className="text-base font-black font-mono text-slate-900 mt-0.5">
                {formatCurrency(user.turnoverRequired || 0, user.country)}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                Volume {formatCurrency(user.totalBet || 0, user.country)}
              </div>
            </div>
          </div>

          {/* 3 Filter Pills (Ledger | Deposit History | Withdrawal History) */}
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'ledger', label: 'Ledger' },
                { id: 'deposits', label: 'Deposit History' },
                { id: 'withdrawals', label: 'Withdrawal Histo...' },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setOverviewListTab(pill.id)}
                className={`py-2 px-2 rounded-full text-xs font-extrabold transition-all truncate ${
                  overviewListTab === pill.id
                    ? 'bg-[#FACC15] text-slate-950 shadow-2xs'
                    : 'bg-white border border-slate-200 text-slate-600'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          {/* Records List */}
          <div className="space-y-2.5">
            {overviewListTab === 'ledger' &&
              (transactions.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200/70 p-8 text-center text-xs text-slate-400">
                  No ledger entries yet.
                </div>
              ) : (
                transactions.slice(0, 25).map((tx) => {
                  const isPos = tx.amount >= 0;
                  return (
                    <div
                      key={tx.id}
                      className="rounded-2xl overflow-hidden bg-white border border-slate-200/80 shadow-2xs"
                    >
                      <div
                        className={`px-3.5 py-2 flex items-center justify-between text-white text-xs font-extrabold ${
                          isPos ? 'bg-[#10B981]' : 'bg-[#F97316]'
                        }`}
                      >
                        <span className="truncate">{tx.type.replace(/_/g, ' ')}</span>
                        <span className="font-mono">
                          {isPos
                            ? `+${formatCurrency(tx.amount, tx.country)}`
                            : formatCurrency(tx.amount, tx.country)}
                        </span>
                      </div>
                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-600 truncate">{tx.title}</span>
                        <span className="text-[11px] font-mono text-slate-400 shrink-0">
                          {formatLocalTime(tx.createdAt, user.country)}
                        </span>
                      </div>
                    </div>
                  );
                })
              ))}

            {overviewListTab === 'deposits' &&
              (deposits.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200/70 p-8 text-center text-xs text-slate-400">
                  No deposit orders found.
                </div>
              ) : (
                deposits.map((dep) => (
                  <div
                    key={dep.id}
                    className="bg-white rounded-2xl border border-slate-200/80 p-3.5 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-xs font-mono font-bold text-slate-900">{dep.orderNo}</div>
                      <div className="text-[11px] text-slate-500">
                        {dep.method.toUpperCase()} · {dep.txId}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {formatLocalTime(dep.createdAt, user.country)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-black font-mono text-slate-900">
                        {formatCurrency(dep.creditedAmount ?? dep.amount, dep.country)}
                      </div>
                      <span
                        className={`text-[11px] font-extrabold ${
                          dep.status === 'APPROVED'
                            ? 'text-[#16A34A]'
                            : dep.status === 'REJECTED'
                              ? 'text-[#DC2626]'
                              : 'text-amber-600'
                        }`}
                      >
                        {dep.status}
                      </span>
                    </div>
                  </div>
                ))
              ))}

            {overviewListTab === 'withdrawals' &&
              (withdrawals.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200/70 p-8 text-center text-xs text-slate-400">
                  No withdrawal orders found.
                </div>
              ) : (
                withdrawals.map((wd) => (
                  <div
                    key={wd.id}
                    className="bg-white rounded-2xl border border-slate-200/80 p-3.5 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-xs font-mono font-bold text-slate-900">{wd.orderNo}</div>
                      <div className="text-[11px] text-slate-500">
                        {wd.method.toUpperCase()} · {wd.accountNumber}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {formatLocalTime(wd.createdAt, user.country)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-black font-mono text-slate-900">
                        {formatCurrency(wd.amount, wd.country)}
                      </div>
                      <span
                        className={`text-[11px] font-extrabold ${
                          wd.status === 'PAID'
                            ? 'text-[#16A34A]'
                            : wd.status === 'REJECTED'
                              ? 'text-[#DC2626]'
                              : 'text-amber-600'
                        }`}
                      >
                        {wd.status === 'PAID' ? 'Completed' : wd.status}
                      </span>
                    </div>
                  </div>
                ))
              ))}
          </div>
        </div>
      )}

      {/* ================= DEPOSIT SCREEN (00:14-00:16) ================= */}
      {tab === 'deposit' && (
        <div className="space-y-4">
          {/* Top Bar */}
          <div className="flex items-center justify-between bg-white -mx-3 sm:mx-0 sm:rounded-2xl px-4 py-3 border-b sm:border border-slate-200/80">
            <button
              type="button"
              onClick={() => setTab('overview')}
              className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-800"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <h1 className="text-base font-extrabold text-slate-900">{t.deposit}</h1>
            <button
              type="button"
              onClick={() => historySectionRef.current?.scrollIntoView({ behavior: 'smooth' })}
              className="text-xs font-bold text-slate-600 hover:text-slate-950"
            >
              Deposit History
            </button>
          </div>

          {/* Golden Balance Banner */}
          <div
            className="rounded-2xl p-4 text-white shadow-sm"
            style={{ background: 'linear-gradient(135deg, #FBBF24 0%, #F59E0B 100%)' }}
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold text-white/90">
              <Wallet className="w-4 h-4" />
              <span>Balance</span>
            </div>
            <div className="mt-1 text-2xl sm:text-3xl font-black font-mono tabular-nums">
              {formatCurrency(user.balance, user.country)}
            </div>
          </div>

          {/* Channel Cards */}
          <div className="grid grid-cols-3 gap-2.5">
            {enabledDepositChannels.map((ch) => {
              const active = activeDepositChannel?.method === ch.method;
              const tabCopy = getWithdrawTabCopy(ch.method, appConfig);
              return (
                <button
                  key={ch.method}
                  type="button"
                  onClick={() => {
                    setSelectedDepositMethod(ch.method);
                    setDepositAmount('');
                  }}
                  className={`rounded-2xl p-3 flex flex-col items-center justify-center gap-1.5 border transition-all ${
                    active
                      ? 'bg-[#FFF3D6] border-[#F59E0B] text-slate-950 shadow-xs'
                      : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  <span
                    className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                      active ? 'bg-[#F59E0B] text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {channelIcon(ch.method)}
                  </span>
                  <span className="text-xs font-extrabold leading-tight text-center">{tabCopy.title}</span>
                  <span className="text-[10px] font-bold text-slate-500">{tabCopy.subtitle}</span>
                </button>
              );
            })}
          </div>

          <form
            onSubmit={handleDepositSubmit}
            className="bg-white rounded-3xl border border-slate-200/80 p-4 sm:p-5 space-y-4 shadow-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-extrabold text-slate-900">
                {activeDepositChannel?.label} ({activeDepositChannel?.channel})
              </div>
              <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-[11px] font-mono font-bold">
                1 USDT = {formatCurrency(usdtDepRate, user.country)}
              </span>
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

            {/* Send Money To Box */}
            {activeDepositChannel && (
              <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold text-slate-500 uppercase">
                    Send Money To ({activeDepositChannel.androidMethod})
                  </div>
                  <div className="text-sm font-mono font-extrabold text-slate-900 mt-0.5 break-all">
                    {activeDepositChannel.accountNumber}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Range:{' '}
                    {isDepositUsdt
                      ? `${formatUsd(activeDepositChannel.minDeposit)} – ${formatUsd(activeDepositChannel.maxDeposit)}`
                      : `${formatCurrency(activeDepositChannel.minDeposit, user.country)} – ${formatCurrency(activeDepositChannel.maxDeposit, user.country)}`}
                    {activeDepositChannel.extraInfo ? ` · ${activeDepositChannel.extraInfo}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(activeDepositChannel.accountNumber, 'dep_acc')}
                  className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 flex items-center gap-1 shrink-0 hover:bg-slate-50"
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

            {/* Quick Amount Chip Grid */}
            <div className="space-y-2.5">
              <div className="text-xs font-extrabold text-slate-800">
                {isDepositUsdt ? 'Deposit amount (USD)' : `Deposit amount (${user.currency})`}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {dynamicDepositChips.map((chip) => {
                  const active = Number(depositAmount) === chip;
                  return (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setDepositAmount(String(chip))}
                      className={`h-10 rounded-xl border text-xs font-mono font-extrabold transition-all ${
                        active
                          ? 'bg-[#FFF3D6] border-[#F59E0B] text-amber-800'
                          : 'bg-slate-50 border-slate-200/80 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {isDepositUsdt ? formatUsd(chip) : formatCurrency(chip, user.country)}
                    </button>
                  );
                })}
              </div>

              <div className="relative">
                <input
                  type="number"
                  required
                  step="any"
                  min={activeDepositChannel?.minDeposit || 1}
                  max={activeDepositChannel?.maxDeposit || 9999999}
                  value={depositAmount}
                  onChange={(e) => setDepositAmount(e.target.value)}
                  placeholder={isDepositUsdt ? 'Amount ($3 - $500)' : 'Enter amount'}
                  className="w-full h-11 px-4 pr-10 rounded-xl border border-slate-200 bg-slate-50/50 text-sm font-mono font-bold text-slate-900 focus:border-[#F59E0B] focus:bg-white focus:outline-none"
                />
                {depositAmount && (
                  <button
                    type="button"
                    onClick={() => setDepositAmount('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {Number(depositAmount) > 0 && (
                <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold">
                  <span className="text-slate-600">
                    {isDepositUsdt ? `Rate: 1 USDT = ${formatCurrency(usdtDepRate, user.country)}` : 'Approx USD'}
                  </span>
                  <span className="font-mono text-[#16A34A]">
                    {isDepositUsdt
                      ? `${user.currency} Credit Value: ${formatCurrency(Number(depositAmount) * usdtDepRate, user.country)}`
                      : `≈ ${formatUsd(Number(depositAmount) / (usdtDepRate || 1))}`}
                  </span>
                </div>
              )}
            </div>

            {isDepositUsdt ? (
              <>
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700">
                    Your Sender USDT (TRC-20) Wallet Address <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    minLength={6}
                    value={senderUsdtAddress}
                    onChange={(e) => setSenderUsdtAddress(e.target.value)}
                    placeholder="T... (TRC-20 address used to send USDT)"
                    className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-mono text-slate-900 focus:border-[#F59E0B] focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700">
                    Upload Payment Screenshot <span className="text-[#DC2626]">* (Required)</span>
                  </label>
                  <label
                    className={`flex items-center justify-center gap-2 h-11 px-4 rounded-xl border border-dashed cursor-pointer text-xs font-bold transition-colors ${
                      receiptDataUrl
                        ? 'border-emerald-400 bg-emerald-50 text-emerald-700'
                        : 'border-[#F59E0B] bg-[#FFFBEB] hover:bg-amber-50 text-[#D97706]'
                    }`}
                  >
                    {receiptDataUrl ? <Check className="w-4 h-4" /> : <Upload className="w-4 h-4" />}
                    <span>
                      {receiptDataUrl
                        ? 'USDT Screenshot Attached (Click to replace)'
                        : 'Upload Payment Screenshot *'}
                    </span>
                    <input type="file" accept="image/*" onChange={handleReceiptUpload} className="hidden" />
                  </label>
                </div>
              </>
            ) : (
              <>
                <div>
                  <input
                    type="text"
                    required
                    value={depositTxId}
                    onChange={(e) => setDepositTxId(e.target.value)}
                    placeholder="TransactionID / TxHash"
                    className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-mono text-slate-900 focus:border-[#F59E0B] focus:outline-none"
                  />
                </div>

                <div>
                  <input
                    type="text"
                    value={depositNote}
                    onChange={(e) => setDepositNote(e.target.value)}
                    placeholder="Sender Account / Proof Note (Optional)"
                    className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-[#F59E0B] focus:outline-none"
                  />
                </div>

                <label className="flex items-center justify-center gap-2 h-11 px-4 rounded-xl border border-dashed border-[#F59E0B] bg-[#FFFBEB] hover:bg-amber-50 cursor-pointer text-xs font-bold text-[#D97706]">
                  <Upload className="w-4 h-4" />
                  <span>{receiptDataUrl ? 'Payment Proof Attached (Click to replace)' : 'Attach Payment Proof Screenshot'}</span>
                  <input type="file" accept="image/*" onChange={handleReceiptUpload} className="hidden" />
                </label>
              </>
            )}

            <button
              type="submit"
              disabled={depositBusy}
              className="w-full h-12 rounded-full font-extrabold text-sm text-slate-950 shadow-xs hover:brightness-95 disabled:opacity-50"
              style={{ background: 'linear-gradient(135deg, #FACC15 0%, #F59E0B 100%)' }}
            >
              {depositBusy ? 'Submitting...' : t.deposit}
            </button>
          </form>

          {/* Recharge Instructions */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-1.5 text-[11px] text-slate-600">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 mb-1">
              <Info className="w-3.5 h-3.5 text-[#F59E0B]" />
              <span>Recharge instructions</span>
            </div>
            <p>• Copy the official payment account or USDT TRC-20 address shown above before transferring.</p>
            <p>• USDT deposits can attach your sender wallet &amp; screenshot for rapid confirmation.</p>
            <p>• For mobile channels, enter your exact TxID so the Owner can approve immediately.</p>
          </div>

          {/* Deposit History */}
          <div ref={historySectionRef} className="bg-white rounded-3xl border border-slate-200/80 p-4 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900">Deposit History</h3>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {['ALL', ...enabledDepositChannels.map((c) => c.androidMethod)].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setDepHistoryMethod(m)}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold whitespace-nowrap ${
                    depHistoryMethod === m
                      ? 'bg-[#FACC15] text-slate-950'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {m === 'ALL' ? 'All' : m}
                </button>
              ))}
            </div>
            <div className="divide-y divide-slate-100">
              {filteredDeposits.length === 0 ? (
                <div className="py-8 text-center">
                  <div className="text-xs font-bold text-slate-700">No Deposit Orders</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">No records found yet</div>
                </div>
              ) : (
                filteredDeposits.map((dep) => (
                  <div key={dep.id} className="py-3 flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono font-bold text-slate-900">{dep.orderNo}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {dep.method.toUpperCase()} · TxID: {dep.txId}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                        {formatLocalTime(dep.createdAt, user.country)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-extrabold font-mono text-slate-900">
                        {formatCurrency(dep.creditedAmount ?? dep.amount, dep.country)}
                      </div>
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

      {/* ================= WITHDRAW SCREEN (00:17-00:20) ================= */}
      {tab === 'withdraw' && (
        <div className="space-y-4">
          {/* Top Bar */}
          <div className="flex items-center justify-between bg-white -mx-3 sm:mx-0 sm:rounded-2xl px-4 py-3 border-b sm:border border-slate-200/80">
            <button
              type="button"
              onClick={() => setTab('overview')}
              className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-800"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <h1 className="text-base font-extrabold text-slate-900">{t.withdraw}</h1>
            <button
              type="button"
              onClick={() => historySectionRef.current?.scrollIntoView({ behavior: 'smooth' })}
              className="text-xs font-bold text-slate-600 hover:text-slate-950"
            >
              Withdrawal History
            </button>
          </div>

          {/* Method Cards */}
          <div className="grid grid-cols-3 gap-2.5">
            {enabledWithdrawChannels.map((ch) => {
              const active = activeWithdrawChannel?.method === ch.method;
              const tabCopy = getWithdrawTabCopy(ch.method, appConfig);
              return (
                <button
                  key={ch.method}
                  type="button"
                  onClick={() => {
                    setSelectedWithdrawMethod(ch.method);
                    setWithdrawAmount('');
                  }}
                  className={`rounded-2xl p-3 flex flex-col items-center justify-center gap-1 border transition-all ${
                    active
                      ? 'bg-[#FACC15] border-[#EAB308] text-slate-950 shadow-xs'
                      : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  <span
                    className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                      active ? 'bg-white/40 text-slate-950' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {channelIcon(ch.method)}
                  </span>
                  <span className="text-xs font-extrabold">{tabCopy.title}</span>
                  <span className="text-[10px] font-semibold opacity-75">{tabCopy.subtitle}</span>
                </button>
              );
            })}
          </div>

          {/* Quota & Holder Notice */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-600">Daily Withdraw Quota (12AM-12AM)</span>
              <span className="font-mono font-black text-slate-900">
                {withdrawalsUsedToday}/{maxDailyWithdrawals}
              </span>
            </div>
            <div className="rounded-xl bg-[#FFFBEB] border border-amber-200/70 px-3 py-2 flex items-start gap-2 text-[11px] text-amber-900">
              <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#D97706]" />
              <div>
                <div className="font-bold">
                  Wallet Holder: {lockedFullName || 'Not locked yet (set on first account)'}
                </div>
                <div className="text-amber-800/80">
                  Saved payout wallets sync directly with your RWIN Android &amp; Web account.
                </div>
              </div>
            </div>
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

          {/* Saved Wallets + Add Account */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold text-slate-900">
                Saved {getWithdrawTabCopy(selectedWithdrawMethod, appConfig).title} Wallets
              </h3>
              <button
                type="button"
                onClick={openAddAccountModal}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-800 inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Account</span>
              </button>
            </div>

            {savedAccountsForMethod.length === 0 ? (
              <button
                type="button"
                onClick={openAddAccountModal}
                className="w-full py-5 rounded-xl border border-dashed border-slate-300 text-xs font-semibold text-slate-500 hover:bg-slate-50"
              >
                No saved {getWithdrawTabCopy(selectedWithdrawMethod, appConfig).title} account yet. Tap + Add Account.
              </button>
            ) : (
              <div className="space-y-2">
                {savedAccountsForMethod.map((acc) => (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => setSelectedAccountId(acc.id)}
                    className={`w-full p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition-all ${
                      selectedAccountId === acc.id
                        ? 'border-[#F59E0B] bg-[#FFFBEB]'
                        : 'border-slate-200 bg-slate-50/50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-slate-500 uppercase">
                        {acc.method} · {acc.accountLabel}
                      </div>
                      <div className="text-xs font-mono font-extrabold text-slate-900 break-all mt-0.5">
                        {acc.accountNumber}
                      </div>
                    </div>
                    {selectedAccountId === acc.id && (
                      <span className="w-5 h-5 rounded-full bg-[#16A34A] text-white flex items-center justify-center shrink-0">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Amount Input & Chips + Withdraw Button */}
          <form
            onSubmit={handleWithdrawSubmit}
            className="bg-white rounded-3xl border border-slate-200/80 p-4 space-y-3 shadow-xs"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-600">
                Withdrawable{' '}
                <strong className="font-mono text-slate-900">
                  {formatCurrency(user.balance, user.country)}
                </strong>
              </span>
              <span className="font-mono font-bold text-amber-700">
                Target: {formatCurrency(user.turnoverRequired || 0, user.country)}
              </span>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {dynamicWithdrawChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setWithdrawAmount(String(chip))}
                  className={`h-9 rounded-xl border text-xs font-mono font-bold transition-all ${
                    Number(withdrawAmount) === chip
                      ? 'bg-[#FFF3D6] border-[#F59E0B] text-amber-900'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  {isWithdrawUsdt ? formatUsd(chip) : formatCurrency(chip, user.country)}
                </button>
              ))}
            </div>

            <div className="text-[11px] text-slate-500">
              Please enter the amount (
              {activeWithdrawChannel
                ? isWithdrawUsdt
                  ? `Min ${formatUsd(activeWithdrawChannel.minWithdraw)} - Max ${formatUsd(activeWithdrawChannel.maxWithdraw)}`
                  : `Min ${formatCurrency(activeWithdrawChannel.minWithdraw, user.country)} - Max ${formatCurrency(activeWithdrawChannel.maxWithdraw, user.country)}`
                : ''}
              )
            </div>

            <input
              type="number"
              required
              step="any"
              min={activeWithdrawChannel?.minWithdraw || 1}
              max={activeWithdrawChannel?.maxWithdraw || 9999999}
              value={withdrawAmount}
              onChange={(e) => setWithdrawAmount(e.target.value)}
              placeholder={isWithdrawUsdt ? 'Enter USD amount' : 'Enter withdrawal amount'}
              className="w-full h-11 px-4 rounded-xl border border-slate-200 bg-slate-50/50 text-sm font-mono font-bold text-slate-900 focus:border-[#F59E0B] focus:bg-white focus:outline-none"
            />

            <button
              type="submit"
              disabled={withdrawBusy}
              className="w-full h-11 rounded-full font-extrabold text-sm text-slate-950 shadow-xs hover:brightness-95 disabled:opacity-50"
              style={{ background: 'linear-gradient(135deg, #FACC15 0%, #F59E0B 100%)' }}
            >
              {withdrawBusy ? 'Submitting...' : t.withdraw}
            </button>
          </form>

          {/* Withdrawal History */}
          <div ref={historySectionRef} className="bg-white rounded-3xl border border-slate-200/80 p-4 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900">Withdrawal History</h3>
            <div className="flex items-center gap-2">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'EWALLET', label: 'E-Wallet' },
                  { id: 'USDT', label: 'USDT' },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setWdHistoryMethod(chip.id)}
                  className={`px-3.5 py-1 rounded-full text-xs font-bold ${
                    wdHistoryMethod === chip.id
                      ? 'bg-[#FACC15] text-slate-950'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <div className="space-y-3">
              {filteredWithdrawals.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">No withdrawal records found.</p>
              ) : (
                filteredWithdrawals.map((wd) => (
                  <div
                    key={wd.id}
                    className="rounded-2xl border border-slate-200/80 p-3.5 space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                      <span className="px-2.5 py-0.5 rounded-md bg-[#EF4444] text-white font-bold text-[11px]">
                        Withdraw
                      </span>
                      <span
                        className={`font-extrabold ${
                          wd.status === 'PAID'
                            ? 'text-[#16A34A]'
                            : wd.status === 'REJECTED'
                              ? 'text-[#DC2626]'
                              : 'text-[#F59E0B]'
                        }`}
                      >
                        {wd.status === 'PAID' ? 'Completed' : wd.status === 'REJECTED' ? 'Rejected' : 'Pending'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Balance</span>
                      <span className="font-mono font-extrabold text-[#F59E0B]">
                        {formatCurrency(wd.amount, wd.country)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Type</span>
                      <span className="font-semibold text-slate-800">{wd.method.toUpperCase()}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Account</span>
                      <span className="font-mono text-slate-800">{wd.accountNumber}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Time</span>
                      <span className="font-mono text-slate-600">
                        {formatLocalTime(wd.createdAt, user.country)}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Order number</span>
                      <button
                        type="button"
                        onClick={() => copyText(wd.orderNo, wd.id)}
                        className="font-mono font-bold text-slate-800 inline-flex items-center gap-1"
                      >
                        <span>{wd.orderNo}</span>
                        {copiedKey === wd.id ? (
                          <Check className="w-3 h-3 text-[#16A34A]" />
                        ) : (
                          <Copy className="w-3 h-3 text-slate-400" />
                        )}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= ADD WITHDRAWAL ACCOUNT MODAL (1:1 Android) ================= */}
      {addAccountOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePayoutAccount}
            className="w-full max-w-md bg-white rounded-3xl border border-slate-200 p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">Add Withdrawal Account</h3>
              <button
                type="button"
                onClick={() => setAddAccountOpen(false)}
                className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl">
              {enabledWithdrawChannels.map((ch) => {
                const tabCopy = getWithdrawTabCopy(ch.method, appConfig);
                return (
                  <button
                    key={ch.method}
                    type="button"
                    onClick={() => {
                      setSelectedWithdrawMethod(ch.method);
                      setModalError('');
                    }}
                    className={`py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      selectedWithdrawMethod === ch.method
                        ? 'bg-white text-slate-950 shadow-2xs'
                        : 'text-slate-500'
                    }`}
                  >
                    {tabCopy.title}
                  </button>
                );
              })}
            </div>

            {modalError && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs font-semibold text-red-700">
                {modalError}
              </div>
            )}

            {/* Account Holder Full Name (editable on first wallet or when walletNameChangeAllowed === true; locked thereafter) */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                Account Holder Full Name
              </label>
              {canEditHolderName ? (
                <>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={holderNameInput}
                    onChange={(e) => setHolderNameInput(e.target.value)}
                    placeholder="Enter your real full name"
                    className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-semibold text-slate-900 focus:border-[#F59E0B] focus:outline-none"
                  />
                  <p className="text-[11px] text-slate-500">
                    {nameChangeAllowed
                      ? 'Name update unlocked by Admin. Saving will update your holder name across wallets.'
                      : 'Your full name locks after adding your first withdrawal wallet.'}
                  </p>
                </>
              ) : (
                <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5 flex items-center gap-2 text-xs text-slate-600">
                  <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                  <div className="font-bold text-slate-900">{lockedFullName}</div>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                {selectedWithdrawMethod === 'usdt'
                  ? 'USDT (TRC-20) Wallet Address'
                  : selectedWithdrawMethod === 'bank'
                    ? 'Bank Account Number'
                    : selectedWithdrawMethod === 'upi'
                      ? 'UPI ID'
                      : `${getWithdrawTabCopy(selectedWithdrawMethod, appConfig).title} Number`}
              </label>
              <input
                type="text"
                required
                minLength={4}
                maxLength={120}
                value={newAccNumber}
                onChange={(e) => setNewAccNumber(e.target.value)}
                placeholder={
                  selectedWithdrawMethod === 'usdt'
                    ? 'Enter TRC-20 address (starts with T)'
                    : selectedWithdrawMethod === 'bank'
                      ? 'Bank Account Number'
                      : selectedWithdrawMethod === 'upi'
                        ? 'UPI ID (e.g. name@upi)'
                        : `Enter ${getWithdrawTabCopy(selectedWithdrawMethod, appConfig).title} number`
                }
                className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-mono text-slate-900 focus:border-[#F59E0B] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setAddAccountOpen(false)}
                className="h-11 rounded-full border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={addingAccount}
                className="h-11 rounded-full bg-[#FACC15] hover:brightness-95 text-slate-950 text-xs font-extrabold disabled:opacity-50"
              >
                {addingAccount ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
