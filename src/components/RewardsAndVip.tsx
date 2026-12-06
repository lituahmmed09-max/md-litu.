import React, { useEffect, useState } from 'react';
import { collection, doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import {
  ArrowLeft,
  Award,
  Check,
  Crown,
  Gift,
  Percent,
  ShieldCheck,
  Sparkles,
  Ticket,
  TrendingUp,
  Vault,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { formatCurrency, getLocalDateString, round2, VIP_THRESHOLDS, VIP_TIERS } from '../lib/constants';
import {
  isPermissionDeniedError,
  normalizeAppConfig,
  normalizeWalletDoc,
  updateUserDocWithRepair,
} from '../lib/androidSync';
import { getTranslations } from '../lib/i18n';
import type { LanguageCode, PlatformCountryConfig, UserProfile } from '../types/rwin';

interface RewardsAndVipProps {
  user: UserProfile;
  countryConfig: PlatformCountryConfig;
  language: LanguageCode;
  focusPanel?: 'daily' | 'vault' | 'gift';
  onBack?: () => void;
}

export const RewardsAndVip: React.FC<RewardsAndVipProps> = ({
  user,
  countryConfig,
  language,
  focusPanel,
  onBack,
}) => {
  const t = getTranslations(language);
  const [giftCodeInput, setGiftCodeInput] = useState('');
  const [vaultAmount, setVaultAmount] = useState('');

  const [dailyBusy, setDailyBusy] = useState(false);
  const [giftBusy, setGiftBusy] = useState(false);
  const [vaultBusy, setVaultBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setFeedback(null);
  }, [focusPanel]);

  const todayStr = getLocalDateString(user.country);
  const alreadyClaimedToday = user.dailyCheckInLastDate === todayStr;

  const currentStreak = Math.max(0, Math.trunc(Number(user.dailyCheckInStreak || 0)));
  const nextStreakPreview = (currentStreak % 7) + 1;
  const completedCount = alreadyClaimedToday
    ? currentStreak === 0
      ? 1
      : ((currentStreak - 1) % 7) + 1
    : currentStreak % 7;

  const baseReward = Math.max(10, countryConfig.dailyRewardBase || 10);
  const streakInc = Math.max(0, countryConfig.dailyRewardStreakIncrement || 0);
  const todayRewardAmount = baseReward + (nextStreakPreview - 1) * streakInc;

  const currentTier = VIP_TIERS[user.vipLevel] || VIP_TIERS[0];
  const nextTier = VIP_TIERS[Math.min(10, user.vipLevel + 1)];
  const targetExp = nextTier ? nextTier.requiredTurnover : VIP_THRESHOLDS[VIP_THRESHOLDS.length - 1];
  const userExp = Math.round(user.totalBet || 0);
  const expPct = targetExp > 0 ? Math.min(100, Math.round((userExp / targetExp) * 100)) : 100;

  const sym = user.country === 'IN' ? '₹' : '৳';

  const handleClaimDaily = async () => {
    if (alreadyClaimedToday) return;
    setDailyBusy(true);
    setFeedback(null);

    const runDailyTx = async () => {
      let credited = 0;
      let claimedDay = 1;
      await runTransaction(db, async (tx) => {
        const userRef = doc(db, 'users', user.uid);
        const walletRef = doc(db, 'wallets', user.uid);
        const configRef = doc(db, 'settings', 'app_config');

        const [uSnap, wSnap, cSnap] = await Promise.all([
          tx.get(userRef),
          tx.get(walletRef),
          tx.get(configRef),
        ]);

        if (!uSnap.exists()) throw new Error('User profile not found.');
        const rawUser = uSnap.data() as Record<string, unknown>;
        const userCountry = rawUser.country === 'IN' ? 'IN' : 'BD';
        const today = getLocalDateString(userCountry);
        const lastDate = String(rawUser.lastCheckInDate || rawUser.dailyCheckInLastDate || '');
        if (lastDate === today) {
          throw new Error('Already claimed today');
        }

        const appCfg = normalizeAppConfig(cSnap.exists() ? (cSnap.data() as Record<string, unknown>) : {});
        const base = userCountry === 'BD' ? appCfg.dailyRewardBd : appCfg.dailyRewardIn;
        const step = userCountry === 'BD' ? appCfg.dailyRewardStepBd : appCfg.dailyRewardStepIn;

        const prevStreak = Math.trunc(Number(rawUser.checkInStreak ?? rawUser.dailyCheckInStreak ?? 0) || 0);
        const newStreak = (prevStreak % 7) + 1;
        const rewardAmount = Math.max(10, round2(base + step * (newStreak - 1)));
        credited = rewardAmount;
        claimedDay = newStreak;

        const wData = normalizeWalletDoc(user.uid, wSnap.exists() ? (wSnap.data() as Record<string, unknown>) : {});
        const availAfter = round2(wData.availableBalance + rewardAmount);
        const totalBefore = wData.totalBalance;
        const totalAfter = round2(availAfter + wData.lockedBalance + wData.vaultBalance);
        const totalProfitAfter = round2(wData.totalProfit + rewardAmount);

        tx.update(userRef, {
          lastCheckInDate: today,
          checkInStreak: newStreak,
          updatedAt: serverTimestamp(),
        });

        if (wSnap.exists()) {
          tx.update(walletRef, {
            availableBalance: availAfter,
            totalBalance: totalAfter,
            totalProfit: totalProfitAfter,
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
            totalProfit: totalProfitAfter,
            totalLoss: 0,
            totalBetVolume: 0,
            withdrawTurnoverRequired: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const txRef = doc(collection(db, 'transactions'));
        tx.set(txRef, {
          userId: user.uid,
          type: 'DAILY_CHECKIN',
          direction: 'CREDIT',
          amount: rewardAmount,
          balanceBefore: totalBefore,
          balanceAfter: totalAfter,
          referenceId: today,
          note: `Daily check-in Day ${newStreak}`,
          createdAt: serverTimestamp(),
        });
      });
      return { credited, claimedDay };
    };

    try {
      let res: { credited: number; claimedDay: number };
      try {
        res = await runDailyTx();
      } catch (err) {
        if (!isPermissionDeniedError(err)) throw err;
        await updateUserDocWithRepair(user.uid, {}, user.email);
        res = await runDailyTx();
      }

      setFeedback({
        type: 'ok',
        text: `Day ${res.claimedDay} check-in claimed! +${formatCurrency(res.credited, user.country)} credited.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Claim failed.' });
    } finally {
      setDailyBusy(false);
    }
  };

  const handleRedeemGift = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = giftCodeInput.trim().toUpperCase();
    if (!code) return;
    if (!/^[A-Z0-9_-]{3,30}$/.test(code)) {
      setFeedback({ type: 'err', text: 'Enter a valid gift code (3-30 characters).' });
      return;
    }

    setGiftBusy(true);
    setFeedback(null);
    try {
      let amountAwarded = 0;
      await runTransaction(db, async (tx) => {
        const giftCodeRef = doc(db, 'giftCodes', code);
        const claimId = `${user.uid}_${code}`;
        const claimRef = doc(db, 'giftClaims', claimId);
        const walletRef = doc(db, 'wallets', user.uid);

        const [codeSnap, claimSnap, wSnap] = await Promise.all([
          tx.get(giftCodeRef),
          tx.get(claimRef),
          tx.get(walletRef),
        ]);

        if (!codeSnap.exists()) throw new Error('Gift code not found.');
        const codeData = codeSnap.data() as Record<string, unknown>;
        if (codeData.active !== true) throw new Error('Gift code is inactive.');

        const usedCount = Math.max(0, Math.trunc(Number(codeData.usedCount ?? 0)));
        const maxUses = Math.max(1, Math.trunc(Number(codeData.maxUses ?? 1)));
        if (usedCount >= maxUses) throw new Error('Gift code redemption limit reached.');
        if (claimSnap.exists()) throw new Error('You have already redeemed this gift code.');

        const reward = round2(Number(codeData.rewardAmount ?? codeData.amount ?? codeData.amountBD ?? 0));
        if (!Number.isFinite(reward) || reward <= 0) {
          throw new Error('Invalid gift code reward amount.');
        }
        amountAwarded = reward;

        const wData = normalizeWalletDoc(user.uid, wSnap.exists() ? (wSnap.data() as Record<string, unknown>) : {});
        const availAfter = round2(wData.availableBalance + reward);
        const totalBefore = wData.totalBalance;
        const totalAfter = round2(availAfter + wData.lockedBalance + wData.vaultBalance);
        const totalProfitAfter = round2(wData.totalProfit + reward);

        tx.update(giftCodeRef, {
          usedCount: usedCount + 1,
          updatedAt: serverTimestamp(),
        });

        tx.set(claimRef, {
          userId: user.uid,
          code,
          rewardAmount: reward,
          createdAt: serverTimestamp(),
        });

        if (wSnap.exists()) {
          tx.update(walletRef, {
            availableBalance: availAfter,
            totalBalance: totalAfter,
            totalProfit: totalProfitAfter,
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
            totalProfit: totalProfitAfter,
            totalLoss: 0,
            totalBetVolume: 0,
            withdrawTurnoverRequired: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const txRef = doc(collection(db, 'transactions'));
        tx.set(txRef, {
          userId: user.uid,
          type: 'GIFT_CLAIM',
          direction: 'CREDIT',
          amount: reward,
          balanceBefore: totalBefore,
          balanceAfter: totalAfter,
          referenceId: code,
          note: `Gift code ${code} redeemed`,
          createdAt: serverTimestamp(),
        });
      });

      setGiftCodeInput('');
      setFeedback({
        type: 'ok',
        text: `Gift code redeemed! +${formatCurrency(amountAwarded, user.country)} added.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Redemption failed.' });
    } finally {
      setGiftBusy(false);
    }
  };

  const handleVaultTransfer = async (dir: 'in' | 'out') => {
    const amt = round2(Number(vaultAmount));
    if (!amt || amt <= 0) {
      setFeedback({ type: 'err', text: 'Enter a valid transfer amount.' });
      return;
    }

    setVaultBusy(true);
    setFeedback(null);
    try {
      await runTransaction(db, async (tx) => {
        const walletRef = doc(db, 'wallets', user.uid);
        const wSnap = await tx.get(walletRef);
        const wData = normalizeWalletDoc(user.uid, wSnap.exists() ? (wSnap.data() as Record<string, unknown>) : {});

        let nextAvail = wData.availableBalance;
        let nextVault = wData.vaultBalance;

        if (dir === 'in') {
          if (wData.availableBalance < amt) throw new Error('Insufficient main wallet balance.');
          nextAvail = round2(wData.availableBalance - amt);
          nextVault = round2(wData.vaultBalance + amt);
        } else {
          if (wData.vaultBalance < amt) throw new Error('Insufficient Safe Vault balance.');
          nextVault = round2(wData.vaultBalance - amt);
          nextAvail = round2(wData.availableBalance + amt);
        }

        const totalBefore = wData.totalBalance;
        const totalAfter = round2(nextAvail + wData.lockedBalance + nextVault);

        if (wSnap.exists()) {
          tx.update(walletRef, {
            availableBalance: nextAvail,
            vaultBalance: nextVault,
            totalBalance: totalAfter,
            updatedAt: serverTimestamp(),
          });
        } else {
          throw new Error('Wallet account not initialized.');
        }

        const txRef = doc(collection(db, 'transactions'));
        tx.set(txRef, {
          userId: user.uid,
          type: dir === 'in' ? 'VAULT_IN' : 'VAULT_OUT',
          direction: 'INFO',
          amount: amt,
          balanceBefore: totalBefore,
          balanceAfter: totalAfter,
          referenceId: user.uid,
          note: dir === 'in' ? 'Transfer to Safe Vault' : 'Withdraw from Safe Vault',
          createdAt: serverTimestamp(),
        });
      });

      setVaultAmount('');
      setFeedback({
        type: 'ok',
        text:
          dir === 'in'
            ? `Moved ${formatCurrency(amt, user.country)} to Safe Vault.`
            : `Transferred ${formatCurrency(amt, user.country)} to Main Wallet.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Vault transfer failed.' });
    } finally {
      setVaultBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Golden Header (Get ৳1,000) */}
      <div
        className="-mx-3 sm:mx-0 sm:rounded-3xl px-4 py-3.5 text-slate-950 shadow-xs flex items-center justify-between"
        style={{ background: 'linear-gradient(135deg, #FACC15 0%, #F59E0B 100%)' }}
      >
        <div className="flex items-center gap-2.5">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="w-8 h-8 rounded-full bg-white/30 hover:bg-white/50 flex items-center justify-center"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="w-7 h-7 rounded-full bg-white/35 flex items-center justify-center">
            <Gift className="w-4 h-4 text-slate-950" />
          </div>
          <h1 className="text-lg font-extrabold font-display">Get {sym}1,000</h1>
        </div>

        <span className="px-3 py-1 rounded-full bg-white text-slate-900 text-xs font-extrabold shadow-2xs">
          VIP {user.vipLevel}
        </span>
      </div>

      {feedback && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-semibold border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Dark VIP Progress Card */}
      <div
        className="rounded-3xl p-5 text-white shadow-md"
        style={{ background: 'linear-gradient(135deg, #1E2430 0%, #2D3342 100%)' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xl font-black font-display tracking-tight">
                VIP{user.vipLevel}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/40 text-[#FACC15] text-[11px] font-bold">
                Achieved
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-2">
              Bet {sym}1 = 1 EXP · Unlock VIP{nextTier.level} at {targetExp} trade volume
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#FDE047] to-[#F59E0B] text-slate-950 flex items-center justify-center shrink-0 shadow-sm">
            <Award className="w-6 h-6" />
          </div>
        </div>

        <div className="mt-4 space-y-1.5">
          <div className="w-full h-2.5 rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${expPct}%`,
                background: 'linear-gradient(90deg, #FDE047 0%, #F59E0B 100%)',
              }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-300">
            <span>
              {userExp} / {targetExp} EXP
            </span>
            <span className="font-bold text-[#FACC15]">{expPct}% Completed</span>
          </div>
        </div>
      </div>

      {/* VIP Benefits Level Card */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-4 sm:p-5 space-y-3 shadow-xs">
        <div className="flex items-center gap-2">
          <Crown className="w-4 h-4 text-[#F59E0B]" />
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
            VIP{user.vipLevel} Benefits level
          </h3>
        </div>

        <div className="divide-y divide-slate-100">
          <div className="py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-amber-50 text-[#D97706] flex items-center justify-center">
                <Award className="w-4 h-4" />
              </span>
              <div>
                <div className="text-xs font-bold text-slate-900">Level up rewards</div>
                <div className="text-[11px] text-slate-500">Each account can only receive 1 time</div>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-[#FFFBEB] text-[#D97706] text-xs font-mono font-extrabold">
              {formatCurrency(currentTier.levelUpBonus, user.country)}
            </span>
          </div>

          <div className="py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-amber-50 text-[#D97706] flex items-center justify-center">
                <Sparkles className="w-4 h-4" />
              </span>
              <div>
                <div className="text-xs font-bold text-slate-900">Monthly reward</div>
                <div className="text-[11px] text-slate-500">Each account can receive 1 time per month</div>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-[#FFFBEB] text-[#D97706] text-xs font-mono font-extrabold">
              {formatCurrency(Math.round(currentTier.levelUpBonus * 0.5), user.country)}
            </span>
          </div>

          <div className="py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-amber-50 text-[#D97706] flex items-center justify-center">
                <ShieldCheck className="w-4 h-4" />
              </span>
              <div>
                <div className="text-xs font-bold text-slate-900">Safe</div>
                <div className="text-[11px] text-slate-500">Increase extra income of the safe</div>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-[#FFFBEB] text-[#D97706] text-xs font-mono font-extrabold">
              {(0.1 + user.vipLevel * 0.1).toFixed(1)}%
            </span>
          </div>

          <div className="py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-amber-50 text-[#D97706] flex items-center justify-center">
                <Percent className="w-4 h-4" />
              </span>
              <div>
                <div className="text-xs font-bold text-slate-900">Rebate rate</div>
                <div className="text-[11px] text-slate-500">Increase income of rebate</div>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-[#FFFBEB] text-[#D97706] text-xs font-mono font-extrabold">
              {currentTier.rebateRate}%
            </span>
          </div>
        </div>
      </div>

      {/* Daily Reward Card */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-4 sm:p-5 space-y-4 shadow-xs">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900">{t.dailyReward}</h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Current streak: {currentStreak}/7 days
            </p>
            <p className="text-[11px] text-slate-400">
              Resets after 12:00 AM · {user.country === 'BD' ? 'BDT (Bangladesh)' : 'IST (India)'}
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-[#FFF3D6] border border-amber-300/70 text-[#D97706] text-xs font-mono font-extrabold shrink-0">
            +{formatCurrency(todayRewardAmount, user.country)}
          </span>
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: 7 }, (_, i) => {
            const completed = i < completedCount;
            const isTodayTarget = !alreadyClaimedToday && i === nextStreakPreview - 1;
            const dayNum = String(i + 1).padStart(2, '0');
            return (
              <div
                key={i}
                className={`rounded-xl py-2.5 px-1 flex flex-col items-center justify-center gap-1 border ${
                  completed
                    ? 'bg-[#10B981] border-[#059669] text-white'
                    : isTodayTarget
                      ? 'bg-[#FFFBEB] border-[#F59E0B] text-slate-900'
                      : 'bg-slate-50 border-slate-200/70 text-slate-500'
                }`}
              >
                <span className="text-[10px] font-bold">{dayNum}</span>
                {completed ? (
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                ) : (
                  <Gift className="w-3.5 h-3.5 opacity-60" />
                )}
              </div>
            );
          })}
        </div>

        <button
          type="button"
          disabled={alreadyClaimedToday || dailyBusy}
          onClick={handleClaimDaily}
          className={`w-full h-11 rounded-full font-extrabold text-xs transition-all ${
            alreadyClaimedToday
              ? 'bg-slate-100 text-slate-500 cursor-not-allowed'
              : 'text-slate-950 shadow-xs hover:brightness-95'
          }`}
          style={
            alreadyClaimedToday
              ? undefined
              : { background: 'linear-gradient(135deg, #FACC15 0%, #F59E0B 100%)' }
          }
        >
          {alreadyClaimedToday
            ? 'Checked In Today'
            : dailyBusy
              ? 'Claiming...'
              : `Check In & Claim ${formatCurrency(todayRewardAmount, user.country)}`}
        </button>
      </div>

      {/* Redeem Gift Code */}
      <form
        onSubmit={handleRedeemGift}
        className="bg-white rounded-3xl border border-slate-200/80 p-4 sm:p-5 space-y-3 shadow-xs"
      >
        <div className="flex items-center gap-2">
          <Ticket className="w-4 h-4 text-[#D97706]" />
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900">Redeem Gift Code</h3>
        </div>
        <input
          type="text"
          required
          value={giftCodeInput}
          onChange={(e) => setGiftCodeInput(e.target.value.toUpperCase())}
          placeholder="Enter Gift Code"
          className="w-full h-11 px-4 rounded-xl border border-slate-200 bg-slate-50/50 text-sm font-mono uppercase text-slate-900 focus:border-[#F59E0B] focus:bg-white focus:outline-none"
        />
        <button
          type="submit"
          disabled={giftBusy}
          className="w-full h-11 rounded-full bg-slate-200 hover:bg-[#FACC15] text-slate-800 hover:text-slate-950 text-xs font-extrabold transition-colors disabled:opacity-50"
        >
          {giftBusy ? 'Receiving...' : 'Receive'}
        </button>

        <div className="rounded-2xl bg-[#FFFBEB] border border-amber-200/80 p-3.5 space-y-1 text-[11px] text-amber-950">
          <div className="font-extrabold">Redemption Notes</div>
          <p>• One gift code claims one bonus directly to your Main Wallet balance.</p>
          <p>• Administrator-issued codes may have limited claims or expiration dates.</p>
        </div>
      </form>

      {/* Safe / Bonus Vault */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-4 sm:p-5 space-y-3.5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-100 text-[#D97706] flex items-center justify-center shrink-0">
            <Vault className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900">Safe / Bonus Vault</h3>
            <p className="text-[11px] font-mono text-slate-500">
              Vault Balance: {formatCurrency(user.vaultBalance || 0, user.country)} · Available:{' '}
              {formatCurrency(user.balance, user.country)}
            </p>
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Transfer Amount</label>
          <input
            type="number"
            min="1"
            step="any"
            value={vaultAmount}
            onChange={(e) => setVaultAmount(e.target.value)}
            placeholder="100"
            className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-mono font-bold text-slate-900 focus:border-[#F59E0B] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={vaultBusy}
            onClick={() => handleVaultTransfer('in')}
            className="h-11 rounded-full bg-[#10B981] hover:bg-[#059669] text-white text-xs font-extrabold shadow-xs disabled:opacity-50"
          >
            Store in Vault
          </button>
          <button
            type="button"
            disabled={vaultBusy}
            onClick={() => handleVaultTransfer('out')}
            className="h-11 rounded-full bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-extrabold disabled:opacity-50"
          >
            Move to Wallet
          </button>
        </div>
      </div>

      {/* Eligible Bonus Programs */}
      <div className="space-y-2.5">
        <h3 className="text-sm font-extrabold text-slate-900">Eligible Bonus Programs</h3>
        {[
          {
            tag: 'ATTENDANCE',
            title: 'Attendance Bonus',
            desc: 'Active 7-day member reward',
            amount: 200,
          },
          {
            tag: 'CHECKIN',
            title: 'Daily Check-In Streak',
            desc: 'Claim progressive rewards every day',
            amount: 50,
          },
          {
            tag: 'INVITE',
            title: 'Invite Friends Agency',
            desc: 'Share your code for referral rewards',
            amount: 100,
          },
          {
            tag: 'JACKPOT',
            title: 'Super Jackpot Challenge',
            desc: 'Hit consecutive number predictions',
            amount: 500,
          },
          {
            tag: 'REBATE',
            title: 'Wingo Betting Rebate',
            desc: '0.5% rebate on trading volume',
            amount: 50,
          },
        ].map((prog) => (
          <div
            key={prog.tag}
            className="bg-white rounded-2xl border border-slate-200/80 p-3.5 flex items-center justify-between gap-2 shadow-2xs"
          >
            <div className="min-w-0">
              <span className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-extrabold tracking-wider">
                {prog.tag}
              </span>
              <div className="text-xs sm:text-sm font-extrabold text-slate-900 mt-1">{prog.title}</div>
              <div className="text-[11px] text-slate-500">{prog.desc}</div>
            </div>
            <span className="text-xs font-mono font-extrabold text-[#16A34A] shrink-0">
              +{formatCurrency(prog.amount, user.country)}
            </span>
          </div>
        ))}
      </div>

      {/* VIP 0 - VIP 10 Horizontal Tiers */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-4 sm:p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#D97706]" />
            <h3 className="text-sm font-extrabold text-slate-900">{t.vipPrivileges}</h3>
          </div>
          <span className="text-xs font-mono font-bold text-slate-600">VIP {user.vipLevel}</span>
        </div>

        <div className="flex gap-3 overflow-x-auto pb-1 snap-x">
          {VIP_TIERS.map((tier) => {
            const isCurrent = user.vipLevel === tier.level;
            const unlocked = user.vipLevel >= tier.level;
            return (
              <div
                key={tier.level}
                className={`min-w-[195px] snap-start rounded-2xl p-3.5 border shrink-0 ${
                  isCurrent
                    ? 'border-[#F59E0B] bg-[#FFFBEB]'
                    : unlocked
                      ? 'border-emerald-200 bg-emerald-50/30'
                      : 'border-slate-200 bg-slate-50/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-900">{tier.name}</span>
                  <span className="text-[10px] font-bold text-slate-500">
                    {isCurrent ? 'Active' : unlocked ? 'Unlocked' : 'Locked'}
                  </span>
                </div>
                <div className="mt-2.5 space-y-1 text-[11px] text-slate-600">
                  <div className="flex justify-between">
                    <span>Turnover</span>
                    <span className="font-mono font-bold text-slate-900">
                      {formatCurrency(tier.requiredTurnover, user.country)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Rebate</span>
                    <span className="font-mono font-bold text-slate-900">{tier.rebateRate}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Level Bonus</span>
                    <span className="font-mono font-bold text-[#16A34A]">
                      {formatCurrency(tier.levelUpBonus, user.country)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
