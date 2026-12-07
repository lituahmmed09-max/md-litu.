import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { ArrowLeft, Check, ChevronRight, Copy, Gift, Link2, Search, Sparkles, Users, X } from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { formatCurrency, formatLocalTime, round2, safeToDate } from '../lib/constants';
import { normalizeWalletDoc } from '../lib/androidSync';
import { getTranslations } from '../lib/i18n';
import type {
  CommissionRecord,
  LanguageCode,
  PromotionItem,
  ReferralRecord,
  UserProfile,
} from '../types/rwin';

interface PromotionScreenProps {
  user: UserProfile;
  language: LanguageCode;
  promotions: PromotionItem[];
  onBack?: () => void;
}

export const PromotionScreen: React.FC<PromotionScreenProps> = ({
  user,
  language,
  promotions,
  onBack,
}) => {
  const t = getTranslations(language);
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [commissions, setCommissions] = useState<CommissionRecord[]>([]);
  const [directModalOpen, setDirectModalOpen] = useState(false);
  const [uidSearch, setUidSearch] = useState('');
  const [selectedRefUser, setSelectedRefUser] = useState<ReferralRecord | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [promoDetail, setPromoDetail] = useState<PromotionItem | null>(null);

  const claimingRef = useRef<Set<string>>(new Set());

  const inviteUrl = `${window.location.origin}${window.location.pathname}?ref=${user.inviteCode}`;

  useEffect(() => {
    const uid = user?.uid;
    if (!uid || auth.currentUser?.uid !== uid) return;
    let active = true;

    const unsubRef = onSnapshot(
      query(collection(db, 'referrals'), where('referrerId', '==', uid)),
      (snap) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        setReferrals(
          snap.docs
            .map((d) => {
              const r = d.data() as Record<string, unknown>;
              const referredUid = String(r.referredUserId || r.referredUid || '');
              const referrerUid = String(r.referrerId || r.referrerUid || uid);
              return {
                id: d.id,
                referrerId: referrerUid,
                referrerUid,
                referredUserId: referredUid,
                referredUid,
                referredNumericUid: String(r.referredNumericUid || '-'),
                referredDisplayName: String(r.referredDisplayName || r.referredNickname || 'Player'),
                referredNickname: String(r.referredDisplayName || r.referredNickname || 'Player'),
                country: (r.country === 'IN' ? 'IN' : user.country) as ReferralRecord['country'],
                vipLevel: Math.max(0, Math.trunc(Number(r.vipLevel ?? 0))),
                tier: Math.max(1, Math.trunc(Number(r.tier ?? 1))),
                totalCommission: round2(Number(r.totalCommission ?? 0) || 0),
                createdAt: safeToDate(r.createdAt).toISOString(),
              };
            })
            .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        );
      },
      (err) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        console.warn('referrals listener warning:', err);
      }
    );

    const unsubComm = onSnapshot(
      query(collection(db, 'commissions'), where('referrerUid', '==', uid)),
      (snap) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        setCommissions(
          snap.docs
            .map((d) => d.data() as CommissionRecord)
            .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        );
      },
      (err) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        console.warn('commissions listener warning:', err);
      }
    );

    return () => {
      active = false;
      unsubRef();
      unsubComm();
    };
  }, [user.country, user?.uid]);

  // Auto-claim pending referral commissions safely into the user's own wallet
  useEffect(() => {
    const pending = commissions.filter((c) => c.status === 'pending' && !claimingRef.current.has(c.id));
    if (pending.length === 0) return;

    for (const c of pending) {
      claimingRef.current.add(c.id);
      void (async () => {
        try {
          await runTransaction(db, async (tx) => {
            const cRef = doc(db, 'commissions', c.id);
            const wRef = doc(db, 'wallets', user.uid);
            const [cSnap, wSnap] = await Promise.all([tx.get(cRef), tx.get(wRef)]);
            if (!cSnap.exists()) return;
            const cData = cSnap.data() as CommissionRecord;
            if (cData.status !== 'pending') return;

            const wData = normalizeWalletDoc(user.uid, wSnap.exists() ? (wSnap.data() as Record<string, unknown>) : {});
            const availAfter = round2(wData.availableBalance + cData.amount);
            const totalBefore = wData.totalBalance;
            const totalAfter = round2(availAfter + wData.lockedBalance + wData.vaultBalance);

            tx.update(cRef, { status: 'claimed', claimedAt: new Date().toISOString() });
            if (wSnap.exists()) {
              tx.update(wRef, {
                availableBalance: availAfter,
                totalBalance: totalAfter,
                updatedAt: serverTimestamp(),
              });
            }

            tx.set(doc(collection(db, 'transactions')), {
              userId: user.uid,
              type: 'COMMISSION',
              direction: 'CREDIT',
              amount: cData.amount,
              balanceBefore: totalBefore,
              balanceAfter: totalAfter,
              referenceId: cData.id,
              note: `Tier ${cData.tier} Commission (UID ${cData.referredNumericUid})`,
              createdAt: serverTimestamp(),
            });
          });
        } catch (err) {
          console.warn('Commission auto-claim retry:', err);
          claimingRef.current.delete(c.id);
        }
      })();
    }
  }, [commissions, user.uid]);

  const totalCommission = useMemo(() => {
    const fromComm = commissions.reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
    const fromRefs = referrals.reduce((sum, r) => sum + (Number(r.totalCommission) || 0), 0);
    return round2(Math.max(fromComm, fromRefs));
  }, [commissions, referrals]);

  const filteredReferrals = useMemo(() => {
    const q = uidSearch.trim().toLowerCase();
    if (!q) return referrals;
    return referrals.filter(
      (r) =>
        String(r.referredNumericUid || '').includes(q) ||
        String(r.referredNickname || '').toLowerCase().includes(q)
    );
  }, [referrals, uidSearch]);

  const activePromotions = useMemo(() => {
    const fromDb = promotions.filter(
      (p) => p.active && (p.country === 'ALL' || p.country === user.country)
    );
    if (fromDb.length > 0) return fromDb;
    return [
      {
        id: 'default_att',
        title: 'Attendance Bonus',
        subtitle: 'Active 7-day member reward',
        country: 'ALL' as const,
        active: true,
        createdAt: '',
      },
      {
        id: 'default_checkin',
        title: 'Daily Check-In Streak',
        subtitle: 'Claim progressive rewards every day',
        country: 'ALL' as const,
        active: true,
        createdAt: '',
      },
      {
        id: 'default_invite',
        title: 'Invite Friends Agency',
        subtitle: 'Share your code for multi-tier referral commissions',
        country: 'ALL' as const,
        active: true,
        createdAt: '',
      },
      {
        id: 'default_jackpot',
        title: 'Super Jackpot Challenge',
        subtitle: 'Hit consecutive number predictions',
        country: 'ALL' as const,
        active: true,
        createdAt: '',
      },
      {
        id: 'default_rebate',
        title: 'Wingo Betting Rebate',
        subtitle: '0.5% rebate on trading volume',
        country: 'ALL' as const,
        active: true,
        createdAt: '',
      },
    ];
  }, [promotions, user.country]);

  const copyText = async (val: string, key: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-4">
      {/* Golden Header Bar */}
      <div
        className="-mx-3 sm:mx-0 sm:rounded-3xl px-4 py-3.5 text-slate-950 shadow-xs flex items-center gap-3"
        style={{ background: 'linear-gradient(135deg, #FACC15 0%, #F59E0B 100%)' }}
      >
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="w-8 h-8 rounded-full bg-white/30 hover:bg-white/50 flex items-center justify-center"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
        )}
        <h1 className="text-lg font-extrabold font-display">Promotion &amp; Agency</h1>
      </div>

      {/* Hero Invite Friends Card */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-4 sm:p-5 space-y-4 shadow-xs">
        {/* Stylized Gift Banner */}
        <div
          className="h-32 rounded-2xl flex items-center justify-center relative overflow-hidden"
          style={{
            background: 'linear-gradient(135deg, #ECFDF5 0%, #FFFBEB 50%, #EFF6FF 100%)',
          }}
        >
          <div className="w-18 h-18 rounded-3xl bg-gradient-to-br from-[#FACC15] to-[#F59E0B] text-white flex items-center justify-center shadow-md">
            <Gift className="w-9 h-9" />
          </div>
          <Sparkles className="w-5 h-5 text-[#10B981] absolute top-4 left-8" />
          <Sparkles className="w-4 h-4 text-[#F59E0B] absolute bottom-5 right-10" />
        </div>

        <div>
          <h2 className="text-base font-extrabold text-slate-900">Invite Friends</h2>
          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
            Share your unique RWIN code. All referral commissions are computed securely from verified
            member activity.
          </p>
        </div>

        {/* Referral Code + Copy + Link */}
        <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] font-semibold text-slate-500">Your Referral Code</div>
            <div className="text-base font-mono font-black text-slate-900 tracking-wide">
              {user.inviteCode}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => copyText(user.inviteCode, 'code')}
              className="px-3 py-1.5 rounded-full border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-800 inline-flex items-center gap-1"
            >
              {copiedKey === 'code' ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedKey === 'code' ? 'Copied' : 'Copy'}</span>
            </button>
            <button
              type="button"
              onClick={() => copyText(inviteUrl, 'link')}
              className="px-3 py-1.5 rounded-full bg-[#FACC15] hover:brightness-95 text-xs font-extrabold text-slate-950 inline-flex items-center gap-1"
            >
              {copiedKey === 'link' ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
              <span>{copiedKey === 'link' ? 'Copied' : 'Link'}</span>
            </button>
          </div>
        </div>

        {/* 3 KPI Stat Cards */}
        <div className="grid grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => setDirectModalOpen(true)}
            className="rounded-2xl bg-slate-50 border border-slate-200/70 p-3 text-center hover:border-amber-300 transition-colors"
          >
            <div className="text-lg font-black font-mono text-[#D97706]">{referrals.length}</div>
            <div className="text-[11px] font-semibold text-slate-500 mt-0.5 leading-tight">
              Direct Referrals
            </div>
          </button>

          <button
            type="button"
            onClick={() => setDirectModalOpen(true)}
            className="rounded-2xl bg-slate-50 border border-slate-200/70 p-3 text-center hover:border-amber-300 transition-colors"
          >
            <div className="text-lg font-black font-mono text-slate-900">{referrals.length}</div>
            <div className="text-[11px] font-semibold text-slate-500 mt-0.5 leading-tight">
              Team Size
            </div>
          </button>

          <div className="rounded-2xl bg-slate-50 border border-slate-200/70 p-3 text-center">
            <div className="text-base font-black font-mono text-[#16A34A] truncate">
              {formatCurrency(totalCommission, user.country)}
            </div>
            <div className="text-[11px] font-semibold text-slate-500 mt-0.5 leading-tight">
              Commissions
            </div>
          </div>
        </div>
      </div>

      {/* Invitation Binding Status */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-4 space-y-2.5 shadow-xs">
        <div className="text-xs font-extrabold text-slate-900">Have an Invitation Code?</div>
        {user.referredByCode ? (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 flex items-center justify-between">
            <span>Bound to Sponsor Code</span>
            <span className="font-mono font-extrabold">{user.referredByCode}</span>
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            Invitation codes are bound during registration. Share your own code{' '}
            <strong className="font-mono text-slate-800">{user.inviteCode}</strong> above to build
            your team.
          </p>
        )}
      </div>

      {/* Active Promotions */}
      <div className="space-y-2">
        <h3 className="text-sm font-extrabold text-slate-900">Active Promotions</h3>
        <div className="bg-white rounded-3xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden shadow-xs">
          {activePromotions.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPromoDetail(p)}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 transition-colors"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs sm:text-sm font-extrabold text-slate-900">{p.title}</span>
                  {p.category && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-extrabold uppercase">
                      {p.category}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 truncate">{p.subtitle}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {p.rewardAmount !== undefined && p.rewardAmount > 0 && (
                  <span className="text-xs font-mono font-extrabold text-[#16A34A]">
                    +{formatCurrency(p.rewardAmount, user.country)}
                  </span>
                )}
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Commission History */}
      <div className="space-y-2">
        <h3 className="text-sm font-extrabold text-slate-900">{t.commissionHistory}</h3>
        <div className="bg-white rounded-3xl border border-slate-200/80 p-4 shadow-xs">
          {commissions.length === 0 ? (
            <div className="py-8 text-center space-y-1.5">
              <div className="w-10 h-10 mx-auto rounded-2xl bg-amber-50 text-[#D97706] flex items-center justify-center">
                <Users className="w-5 h-5" />
              </div>
              <div className="text-xs font-extrabold text-slate-800">No Commissions Yet</div>
              <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                Verified referral rewards and agency commissions will appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {commissions.map((c) => (
                <div key={c.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      Tier {c.tier} Rebate · UID {c.referredNumericUid}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                      {formatLocalTime(c.createdAt, user.country)} · Trade{' '}
                      {formatCurrency(c.betAmount, c.country)}
                    </div>
                  </div>
                  <div className="text-sm font-extrabold font-mono text-[#16A34A]">
                    +{formatCurrency(c.amount, c.country)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Direct Referrals Searchable Modal */}
      {directModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 p-6 shadow-xl max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">{t.directRefer}</h3>
                <p className="text-xs text-slate-500">{referrals.length} referred users</p>
              </div>
              <button
                type="button"
                onClick={() => setDirectModalOpen(false)}
                className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative my-4">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={uidSearch}
                onChange={(e) => setUidSearch(e.target.value)}
                placeholder="Search by numeric UID or name..."
                className="w-full h-11 pl-10 pr-4 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-[#F59E0B] focus:outline-none"
              />
            </div>

            {selectedRefUser && (
              <div className="mb-3 rounded-2xl bg-amber-50 border border-amber-200 p-3.5 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold text-slate-900">{selectedRefUser.referredNickname}</div>
                  <div className="font-mono text-slate-600 mt-0.5">
                    UID {selectedRefUser.referredNumericUid} · VIP {selectedRefUser.vipLevel} ·{' '}
                    {selectedRefUser.country}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedRefUser(null)}
                  className="text-slate-500 hover:text-slate-900 font-bold"
                >
                  Close
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {filteredReferrals.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">No matching referrals found.</p>
              ) : (
                filteredReferrals.map((ref) => (
                  <button
                    key={ref.id}
                    type="button"
                    onClick={() => setSelectedRefUser(ref)}
                    className="w-full py-3 px-2 flex items-center justify-between text-left hover:bg-slate-50 rounded-xl transition-colors"
                  >
                    <div>
                      <div className="text-sm font-bold text-slate-900">{ref.referredNickname}</div>
                      <div className="text-xs font-mono text-slate-500">UID {ref.referredNumericUid}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs font-bold text-slate-700">VIP {ref.vipLevel}</div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {formatLocalTime(ref.createdAt, user.country)}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Promotion Detail Modal */}
      {promoDetail && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-sm w-full bg-white rounded-3xl border border-slate-200 p-5 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <div className="min-w-0 pr-2">
                {promoDetail.category && (
                  <span className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-extrabold uppercase mb-1">
                    {promoDetail.category}
                  </span>
                )}
                <h3 className="text-base font-extrabold text-slate-900">{promoDetail.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setPromoDetail(null)}
                className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-700 font-semibold leading-relaxed">{promoDetail.subtitle}</p>
            {(promoDetail.rewardAmount !== undefined || promoDetail.minBetRequired !== undefined) && (
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 flex items-center justify-between text-xs">
                {promoDetail.rewardAmount !== undefined && promoDetail.rewardAmount > 0 && (
                  <div>
                    <div className="text-[10px] text-amber-800 font-bold">Reward</div>
                    <div className="font-mono font-extrabold text-[#16A34A]">
                      +{formatCurrency(promoDetail.rewardAmount, user.country)}
                    </div>
                  </div>
                )}
                {promoDetail.minBetRequired !== undefined && promoDetail.minBetRequired > 0 && (
                  <div className="text-right">
                    <div className="text-[10px] text-amber-800 font-bold">Min Bet</div>
                    <div className="font-mono font-extrabold text-slate-900">
                      {formatCurrency(promoDetail.minBetRequired, user.country)}
                    </div>
                  </div>
                )}
              </div>
            )}
            {promoDetail.details && (
              <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                {promoDetail.details}
              </p>
            )}
            <button
              type="button"
              onClick={() => setPromoDetail(null)}
              className="w-full h-10 rounded-full bg-[#FACC15] text-slate-950 text-xs font-extrabold"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
