import React, { useState } from 'react';
import { collection, doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { Award, CheckCircle2, Gift, ShieldCheck, Ticket } from 'lucide-react';
import { db } from '../lib/firebase';
import { formatCurrency, getLocalDateString, round2, VIP_TIERS } from '../lib/constants';
import { normalizeAppConfig, normalizeGiftCode, normalizeWalletDoc } from '../lib/androidSync';
import { getTranslations } from '../lib/i18n';
import type { LanguageCode, PlatformCountryConfig, UserProfile } from '../types/rwin';

interface RewardsAndVipProps {
  user: UserProfile;
  countryConfig: PlatformCountryConfig;
  language: LanguageCode;
  focusPanel?: 'daily' | 'vault' | 'gift';
}

export const RewardsAndVip: React.FC<RewardsAndVipProps> = ({
  user,
  countryConfig,
  language,
}) => {
  const t = getTranslations(language);
  const [giftCodeInput, setGiftCodeInput] = useState('');
  const [vaultAmount, setVaultAmount] = useState('');
  const [vaultDirection, setVaultDirection] = useState<'in' | 'out'>('in');

  const [dailyBusy, setDailyBusy] = useState(false);
  const [giftBusy, setGiftBusy] = useState(false);
  const [vaultBusy, setVaultBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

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

  const handleClaimDaily = async () => {
    if (alreadyClaimedToday) return;
    setDailyBusy(true);
    setFeedback(null);
    try {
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

      setFeedback({
        type: 'ok',
        text: `Day ${claimedDay} check-in claimed! +${formatCurrency(credited, user.country)} credited.`,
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
    setGiftBusy(true);
    setFeedback(null);
    try {
      let amountAwarded = 0;
      await runTransaction(db, async (tx) => {
        const giftRef = doc(db, 'giftCodes', code);
        const legacyPromoRef = doc(db, 'promoCodes', code);
        const redemptionId = `${code}_${user.uid}`;
        const redemptionRef = doc(db, 'promoRedemptions', redemptionId);
        const walletRef = doc(db, 'wallets', user.uid);

        const [gSnap, pSnap, rSnap, wSnap] = await Promise.all([
          tx.get(giftRef),
          tx.get(legacyPromoRef),
          tx.get(redemptionRef),
          tx.get(walletRef),
        ]);

        const targetSnap = gSnap.exists() ? gSnap : pSnap.exists() ? pSnap : null;
        if (!targetSnap) throw new Error('Gift code not found.');
        const targetRef = gSnap.exists() ? giftRef : legacyPromoRef;
        const pData = normalizeGiftCode(code, targetSnap.data() as Record<string, unknown>);

        if (!pData.active) throw new Error('Gift code is inactive.');
        if (pData.country !== 'ALL' && pData.country !== user.country) {
          throw new Error('Gift code is not valid for your region.');
        }
        if (pData.usedCount >= pData.maxUses) throw new Error('Gift code redemption limit reached.');
        if (rSnap.exists()) throw new Error('You have already redeemed this gift code.');

        amountAwarded = user.country === 'BD' ? pData.amountBD : pData.amountIN;
        if (amountAwarded <= 0) throw new Error('Invalid reward amount for your currency.');

        const wData = normalizeWalletDoc(user.uid, wSnap.exists() ? (wSnap.data() as Record<string, unknown>) : {});
        const availAfter = round2(wData.availableBalance + amountAwarded);
        const totalBefore = wData.totalBalance;
        const totalAfter = round2(availAfter + wData.lockedBalance + wData.vaultBalance);

        tx.update(targetRef, { usedCount: pData.usedCount + 1, updatedAt: serverTimestamp() });
        tx.set(redemptionRef, {
          id: redemptionId,
          code,
          userId: user.uid,
          uid: user.uid,
          amount: amountAwarded,
          currency: user.currency,
          createdAt: serverTimestamp(),
        });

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

        const txRef = doc(collection(db, 'transactions'));
        tx.set(txRef, {
          userId: user.uid,
          type: 'GIFT_CODE',
          direction: 'CREDIT',
          amount: amountAwarded,
          balanceBefore: totalBefore,
          balanceAfter: totalAfter,
          referenceId: code,
          note: `Gift Code ${code}`,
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

  const handleVaultTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = round2(Number(vaultAmount));
    if (!amt || amt <= 0) return;

    setVaultBusy(true);
    setFeedback(null);
    try {
      await runTransaction(db, async (tx) => {
        const walletRef = doc(db, 'wallets', user.uid);
        const wSnap = await tx.get(walletRef);
        const wData = normalizeWalletDoc(user.uid, wSnap.exists() ? (wSnap.data() as Record<string, unknown>) : {});

        let nextAvail = wData.availableBalance;
        let nextVault = wData.vaultBalance;

        if (vaultDirection === 'in') {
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
          type: vaultDirection === 'in' ? 'VAULT_IN' : 'VAULT_OUT',
          direction: vaultDirection === 'in' ? 'DEBIT' : 'CREDIT',
          amount: amt,
          balanceBefore: totalBefore,
          balanceAfter: totalAfter,
          referenceId: user.uid,
          note: vaultDirection === 'in' ? 'Transfer to Safe Vault' : 'Withdraw from Safe Vault',
          createdAt: serverTimestamp(),
        });
      });

      setVaultAmount('');
      setFeedback({
        type: 'ok',
        text:
          vaultDirection === 'in'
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
    <div className="space-y-5">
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

      {/* Daily Check-In 7-Day Streak */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-100 text-[#CA8A04] flex items-center justify-center">
              <Gift className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">{t.dailyReward}</h3>
              <p className="text-xs text-slate-500">
                Resets daily after 12:00 AM midnight ({user.country === 'BD' ? 'BDT' : 'IST'})
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={alreadyClaimedToday || dailyBusy}
            onClick={handleClaimDaily}
            className="h-11 px-6 rounded-xl font-bold text-xs text-slate-950 shadow-xs hover:brightness-95 disabled:opacity-50"
            style={{ background: 'linear-gradient(135deg, #FACC15 0%, #D99B00 100%)' }}
          >
            {alreadyClaimedToday
              ? 'Claimed Today'
              : dailyBusy
                ? 'Claiming...'
                : `Claim ${formatCurrency(baseReward + (nextStreakPreview - 1) * streakInc, user.country)}`}
          </button>
        </div>

        <div className="mt-5 grid grid-cols-7 gap-2">
          {Array.from({ length: 7 }, (_, i) => {
            const dayAmt = baseReward + i * streakInc;
            const completed = i < completedCount;
            const isTodayTarget = !alreadyClaimedToday && i === nextStreakPreview - 1;
            return (
              <div
                key={i}
                className={`rounded-2xl p-2.5 text-center border ${
                  completed
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : isTodayTarget
                      ? 'bg-amber-50 border-[#EAB308] text-slate-900'
                      : 'bg-slate-50 border-slate-100 text-slate-500'
                }`}
              >
                <div className="text-[11px] font-bold">D{i + 1}</div>
                <div className="my-1.5 flex justify-center">
                  {completed ? (
                    <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                  ) : (
                    <Gift className="w-4 h-4 opacity-70" />
                  )}
                </div>
                <div className="text-[11px] font-mono font-bold">{formatCurrency(dayAmt, user.country)}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Gift Code + Safe Vault */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form
          onSubmit={handleRedeemGift}
          className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-violet-100 text-[#7C3AED] flex items-center justify-center">
              <Ticket className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">{t.giftCode}</h3>
              <p className="text-xs text-slate-500">Redeem gift codes for instant wallet bonus</p>
            </div>
          </div>

          <input
            type="text"
            required
            value={giftCodeInput}
            onChange={(e) => setGiftCodeInput(e.target.value.toUpperCase())}
            placeholder="Enter gift code"
            className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-mono uppercase text-slate-900 focus:border-[#EAB308] focus:outline-none"
          />
          <button
            type="submit"
            disabled={giftBusy}
            className="w-full h-11 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors disabled:opacity-50"
          >
            {giftBusy ? 'Redeeming...' : 'Redeem Code'}
          </button>
        </form>

        <form
          onSubmit={handleVaultTransfer}
          className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-[#16A34A] flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">{t.safeVault}</h3>
                <p className="text-xs text-slate-500 font-mono">
                  Stored: {formatCurrency(user.vaultBalance || 0, user.country)}
                </p>
              </div>
            </div>

            <div className="flex bg-slate-100 p-1 rounded-xl text-xs font-bold">
              <button
                type="button"
                onClick={() => setVaultDirection('in')}
                className={`px-3 py-1.5 rounded-lg ${
                  vaultDirection === 'in' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Deposit
              </button>
              <button
                type="button"
                onClick={() => setVaultDirection('out')}
                className={`px-3 py-1.5 rounded-lg ${
                  vaultDirection === 'out' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Withdraw
              </button>
            </div>
          </div>

          <input
            type="number"
            min="1"
            step="any"
            required
            value={vaultAmount}
            onChange={(e) => setVaultAmount(e.target.value)}
            placeholder={
              vaultDirection === 'in' ? 'Amount from Main Wallet' : 'Amount to Main Wallet'
            }
            className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-mono font-bold text-slate-900 focus:border-[#EAB308] focus:outline-none"
          />
          <button
            type="submit"
            disabled={vaultBusy}
            className="w-full h-11 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold transition-colors disabled:opacity-50"
          >
            {vaultBusy
              ? 'Transferring...'
              : vaultDirection === 'in'
                ? 'Move to Safe Vault'
                : 'Transfer to Main Wallet'}
          </button>
        </form>
      </div>

      {/* VIP 0 - VIP 10 Horizontal Swipeable Tier Cards */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <Award className="w-5 h-5 text-[#CA8A04]" />
            <h3 className="text-base font-extrabold text-slate-900">{t.vipPrivileges}</h3>
          </div>
          <span className="text-xs font-mono font-bold text-slate-700">Current: VIP {user.vipLevel}</span>
        </div>

        <div className="flex gap-3.5 overflow-x-auto pb-2 snap-x">
          {VIP_TIERS.map((tier) => {
            const isCurrent = user.vipLevel === tier.level;
            const unlocked = user.vipLevel >= tier.level;
            return (
              <div
                key={tier.level}
                className={`min-w-[220px] snap-start rounded-2xl p-4 border shrink-0 ${
                  isCurrent
                    ? 'border-[#EAB308] bg-amber-50/60'
                    : unlocked
                      ? 'border-emerald-200 bg-emerald-50/30'
                      : 'border-slate-200 bg-slate-50/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-extrabold text-slate-900">{tier.name}</span>
                  <span className="text-[11px] font-bold text-slate-500">
                    {isCurrent ? 'Active' : unlocked ? 'Unlocked' : 'Locked'}
                  </span>
                </div>
                <div className="mt-3 space-y-1.5 text-xs text-slate-600">
                  <div className="flex justify-between">
                    <span>Turnover</span>
                    <span className="font-mono font-bold text-slate-900">
                      {formatCurrency(tier.requiredTurnover, user.country)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Rebate Rate</span>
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
