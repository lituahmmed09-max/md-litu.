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
import { Check, Copy, Search, Share2, Users, X } from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { formatCurrency, formatLocalTime, round2 } from '../lib/constants';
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
}

export const PromotionScreen: React.FC<PromotionScreenProps> = ({ user, language, promotions }) => {
  const t = getTranslations(language);
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [commissions, setCommissions] = useState<CommissionRecord[]>([]);
  const [directModalOpen, setDirectModalOpen] = useState(false);
  const [uidSearch, setUidSearch] = useState('');
  const [selectedRefUser, setSelectedRefUser] = useState<ReferralRecord | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const claimingRef = useRef<Set<string>>(new Set());

  const inviteUrl = `${window.location.origin}${window.location.pathname}?ref=${user.inviteCode}`;

  useEffect(() => {
    const uid = user?.uid || auth.currentUser?.uid;
    if (!auth.currentUser || !uid) return;
    const unsubRef = onSnapshot(
      query(collection(db, 'referrals'), where('referrerUid', '==', uid)),
      (snap) => {
        setReferrals(
          snap.docs
            .map((d) => d.data() as ReferralRecord)
            .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        );
      },
      (err) => console.warn('referrals listener warning:', err)
    );

    const unsubComm = onSnapshot(
      query(collection(db, 'commissions'), where('referrerUid', '==', uid)),
      (snap) => {
        setCommissions(
          snap.docs
            .map((d) => d.data() as CommissionRecord)
            .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        );
      },
      (err) => console.warn('commissions listener warning:', err)
    );

    return () => {
      unsubRef();
      unsubComm();
    };
  }, [user?.uid]);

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

  const totalCommission = useMemo(
    () => commissions.reduce((sum, c) => sum + (Number(c.amount) || 0), 0),
    [commissions]
  );

  const filteredReferrals = useMemo(() => {
    const q = uidSearch.trim().toLowerCase();
    if (!q) return referrals;
    return referrals.filter(
      (r) =>
        String(r.referredNumericUid || '').includes(q) ||
        String(r.referredNickname || '').toLowerCase().includes(q)
    );
  }, [referrals, uidSearch]);

  const activePromotions = useMemo(
    () => promotions.filter((p) => p.active && (p.country === 'ALL' || p.country === user.country)),
    [promotions, user.country]
  );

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
    <div className="space-y-5">
      {/* Agency Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div
          className="lg:col-span-7 rounded-3xl p-6 text-slate-950 border border-amber-300/60"
          style={{ background: 'linear-gradient(135deg, #FEF08A 0%, #FACC15 55%, #EAB308 100%)' }}
        >
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-bold text-slate-900/75">Agency & Partner Program</div>
              <h2 className="text-xl font-extrabold font-display mt-0.5">Invite & Earn Multi-Tier Rebates</h2>
            </div>
            <Share2 className="w-6 h-6 text-slate-900/70" />
          </div>

          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-white/90 rounded-2xl p-3.5 flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold text-slate-500">My Invite Code</div>
                <div className="text-base font-mono font-extrabold text-slate-900">{user.inviteCode}</div>
              </div>
              <button
                type="button"
                onClick={() => copyText(user.inviteCode, 'code')}
                className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1"
              >
                {copiedKey === 'code' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'code' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="bg-white/90 rounded-2xl p-3.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-slate-500">Invite Link</div>
                <div className="text-xs font-mono font-semibold text-slate-800 truncate">{inviteUrl}</div>
              </div>
              <button
                type="button"
                onClick={() => copyText(inviteUrl, 'link')}
                className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1 shrink-0"
              >
                {copiedKey === 'link' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'link' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Clickable Direct Refer + Commission KPIs */}
        <div className="lg:col-span-5 grid grid-cols-2 gap-3.5">
          <button
            type="button"
            onClick={() => setDirectModalOpen(true)}
            className="bg-white rounded-3xl border border-slate-200/80 p-5 text-left hover:border-[#EAB308] transition-all flex flex-col justify-between"
          >
            <div className="w-10 h-10 rounded-2xl bg-amber-50 text-[#CA8A04] flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
            <div className="mt-4">
              <div className="text-xs font-semibold text-slate-500">{t.directRefer}</div>
              <div className="text-2xl font-extrabold font-mono text-slate-900 mt-0.5">
                {referrals.length}
              </div>
              <div className="text-[11px] font-semibold text-[#CA8A04] mt-1">Tap to search by UID</div>
            </div>
          </button>

          <div className="bg-white rounded-3xl border border-slate-200/80 p-5 flex flex-col justify-between">
            <div>
              <div className="text-xs font-semibold text-slate-500">{t.totalCommission}</div>
              <div className="text-2xl font-extrabold font-mono text-[#16A34A] mt-1">
                {formatCurrency(totalCommission, user.country)}
              </div>
            </div>
            <div className="text-xs text-slate-500 pt-3 border-t border-slate-100">
              {t.teamSize}: <strong className="font-mono text-slate-900">{referrals.length}</strong>
            </div>
          </div>
        </div>
      </div>

      {/* Active Promotions */}
      {activePromotions.length > 0 && (
        <div className="bg-white rounded-3xl border border-slate-200/80 p-5">
          <h3 className="text-base font-extrabold text-slate-900 mb-3">Active Promotions</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {activePromotions.map((p) => (
              <div key={p.id} className="rounded-2xl bg-slate-50 border border-slate-100 p-4">
                <div className="text-sm font-bold text-slate-900">{p.title}</div>
                <p className="text-xs text-slate-600 mt-1">{p.subtitle}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Commission History */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-5">
        <h3 className="text-base font-extrabold text-slate-900 mb-4">{t.commissionHistory}</h3>
        <div className="divide-y divide-slate-100">
          {commissions.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">No referral commissions recorded yet.</p>
          ) : (
            commissions.map((c) => (
              <div key={c.id} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-slate-900">
                    Tier {c.tier} Rebate · UID {c.referredNumericUid}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                    {formatLocalTime(c.createdAt, user.country)} · Trade {formatCurrency(c.betAmount, c.country)}
                  </div>
                </div>
                <div className="text-sm font-extrabold font-mono text-[#16A34A]">
                  +{formatCurrency(c.amount, c.country)}
                </div>
              </div>
            ))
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
                className="w-full h-11 pl-10 pr-4 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-[#EAB308] focus:outline-none"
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
    </div>
  );
};
