import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../api/client.js';
import MemberIdCard from '../components/member/MemberIdCard.jsx';
import BankPaymentFlowCard from '../components/common/BankPaymentFlowCard.jsx';
import { formatDateOnlyId, formatDateTimeId, moneyIdr } from '../utils/proof.js';
import '../styles/member.css';

/**
 * TeacherMemberPage - Program Member Kidversa untuk user pengikut Kidversa (/member).
 *
 * Semua angka diskon di halaman ini diambil dari data yang sama dengan yang
 * dipakai saat checkout di backend, sehingga yang dijanjikan = yang dibayar:
 *   - Pelatihan Guru Pemandu : plan.trainingDiscountPct x config.trainingBaseFee (/pelatihan)
 *   - Toko & Merchandise     : plan.merchandiseDiscountPct (berlaku juga di /toko)
 *   - Referral               : plan.referralDiscountAmount (teman) & referralBonusDays (Anda)
 *   - E-Book & Webinar       : sesuai minTier masing-masing konten
 *
 * Mode:
 *   memberHub    -> halaman penuh /member
 *   checkoutOnly -> disematkan di Profil, hanya kartu + pembelian
 */

const TIER_RANK = { none: 0, silver: 1, gold: 2, platinum: 3 };

const TABS = [
  { key: 'overview', label: 'Kartu & Ringkasan', path: '/member' },
  { key: 'plans', label: 'Paket & Perbandingan', path: '/member/paket' },
  { key: 'buy', label: 'Beli / Perpanjang', path: '/member/beli/pilih' },
  { key: 'content', label: 'E-Book & Webinar', path: '/member/konten' },
  { key: 'savings', label: 'Diskon & Simulasi', path: '/member/diskon' },
];

function resolveMemberRoute(isCheckoutOnly, initialTab) {
  if (isCheckoutOnly) return { tab: 'buy', buyStep: 'pilih', txId: null };
  const { pathname, search } = window.location;
  const params = new URLSearchParams(search);
  const txRaw = params.get('tx');
  const txId = txRaw ? Number(txRaw) : null;
  if (pathname.startsWith('/member/beli/bayar')) return { tab: 'buy', buyStep: 'bayar', txId };
  if (pathname.startsWith('/member/beli/status')) return { tab: 'buy', buyStep: 'status', txId };
  if (pathname.startsWith('/member/beli')) return { tab: 'buy', buyStep: 'pilih', txId };
  if (pathname.startsWith('/member/paket')) return { tab: 'plans', buyStep: 'pilih', txId: null };
  if (pathname.startsWith('/member/konten')) return { tab: 'content', buyStep: 'pilih', txId: null };
  if (pathname.startsWith('/member/diskon')) return { tab: 'savings', buyStep: 'pilih', txId: null };
  if (params.get('buy') === '1' || params.has('plan') || params.has('ref')) {
    return { tab: 'buy', buyStep: 'pilih', txId: null };
  }
  const req = initialTab || params.get('tab');
  return {
    tab: TABS.some((t) => t.key === req) ? req : 'overview',
    buyStep: 'pilih',
    txId,
  };
}

const ASSIGNMENT_LABEL = {
  none: 'Jalur reguler',
  silver: 'Bisa ditugaskan',
  gold: 'Prioritas verifikasi',
  platinum: 'Prioritas utama',
};

const STATUS_LABEL = {
  pending: 'Menunggu transfer',
  waiting_verification: 'Menunggu verifikasi admin',
  paid: 'Aktif / lunas',
  shipped: 'Dikirim',
  completed: 'Selesai',
  rejected: 'Bukti ditolak',
  cancelled: 'Dibatalkan',
  expired: 'Kedaluwarsa',
};

function statusChip(status) {
  if (['paid', 'shipped', 'completed'].includes(status)) return 'chip-ok';
  if (status === 'waiting_verification') return 'chip-warn';
  if (status === 'pending') return 'chip-info';
  return 'chip-danger';
}

const MEMBER_FLOW = [
  { title: 'Pilih paket', text: 'Silver, Gold, atau Platinum. Masukkan kode referral rekan bila ada untuk potongan harga.' },
  { title: 'Transfer ke rekening admin', text: 'Tagihan dibuat otomatis. Transfer nominal pas ke rekening resmi Admin Kidversa.' },
  { title: 'Unggah bukti', text: 'Foto bukti transfer diunggah di halaman yang sama. Status berubah menjadi menunggu verifikasi.' },
  { title: 'Kartu aktif', text: 'Setelah admin memverifikasi, kartu member menyala dan semua diskon langsung berlaku.' },
];

function daysLeft(expiresAt) {
  if (!expiresAt) return 0;
  const ms = new Date(expiresAt).getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / 86400000));
}

function pctOf(value, pct) {
  return Math.round((Number(value) || 0) * (Number(pct) || 0) / 100);
}

export default function TeacherMemberPage({
  teacher,
  brand,
  onTeacherSync,
  embedded = false,
  initialTab = '',
  mode = 'memberHub',
}) {
  const isCheckoutOnly = mode === 'checkoutOnly';
  const params = useMemo(() => new URLSearchParams(window.location.search), []);

  const [routeState, setRouteState] = useState(() => resolveMemberRoute(isCheckoutOnly, initialTab));
  const tab = routeState.tab;
  const buyStep = routeState.buyStep;
  const activeTxId = routeState.txId;

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [copied, setCopied] = useState('');

  // Checkout
  const [selectedPlan, setSelectedPlan] = useState(() => {
    const p = (params.get('plan') || '').toLowerCase();
    return ['silver', 'gold', 'platinum'].includes(p) ? p : 'gold';
  });
  const [paymentMethod, setPaymentMethod] = useState('');
  const [referralCode, setReferralCode] = useState(() => (params.get('ref') || '').trim().toUpperCase());
  const [creatingTx, setCreatingTx] = useState(false);
  const [confirmingTx, setConfirmingTx] = useState(false);
  const buyRef = useRef(null);

  // Simulasi hemat
  const [simSpend, setSimSpend] = useState(300000);
  const [simFriends, setSimFriends] = useState(1);

  const notify = useCallback((message) => {
    setNotice(message);
    window.setTimeout(() => setNotice(null), 5000);
  }, []);

  // Simpan callback di ref agar pemuat tidak dibuat ulang tiap render induk
  // (mencegah permintaan berulang tanpa henti).
  const syncRef = useRef(onTeacherSync);
  syncRef.current = onTeacherSync;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.teacherMemberOverview();
      setData(res);
      if (res.teacher && syncRef.current) syncRef.current(res.teacher);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (embedded) return undefined;
    const onPop = () => setRouteState(resolveMemberRoute(false, ''));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [embedded]);

  const navigateMember = useCallback((nextTab, nextBuyStep = 'pilih', nextTxId = null) => {
    setError(null);
    if (!embedded) {
      let nextUrl = '/member';
      if (nextTab === 'buy') {
        nextUrl = `/member/beli/${nextBuyStep}${nextTxId ? `?tx=${encodeURIComponent(nextTxId)}` : ''}`;
      } else {
        const t = TABS.find((x) => x.key === nextTab);
        if (t) nextUrl = t.path;
      }
      if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
        window.history.pushState({}, '', nextUrl);
      }
    }
    setRouteState({ tab: nextTab, buyStep: nextBuyStep, txId: nextTxId });
    if (!embedded) window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [embedded]);

  useEffect(() => {
    if (initialTab && TABS.some((t) => t.key === initialTab) && !isCheckoutOnly) {
      navigateMember(initialTab);
    }
  }, [initialTab, isCheckoutOnly, navigateMember]);

  // ---------------------------------------------------------------- data
  const membership = data?.membership || teacher?.membership || {};
  const plans = useMemo(() => (data?.plans || []).filter((p) => p.active !== false), [data]);
  const config = data?.config || {};
  const bankAccounts = data?.bankAccounts || data?.paymentMethods || [];
  const ebooks = data?.ebooks || [];
  const webinars = data?.webinars || [];
  const merchandise = data?.merchandise || [];
  const transactions = data?.transactions || [];
  const orders = data?.orders || [];
  const referralStats = data?.referralStats || { referredCount: 0, bonusDaysEarned: 0 };
  const schoolPlan = data?.schoolPlan || { hasSchool: Boolean(teacher?.hasSchool), isPaid: false, features: {} };

  const isActive = Boolean(membership.isMemberActive);
  const currentTier = isActive ? membership.tier : 'none';
  const currentPlan = plans.find((p) => p.code === currentTier) || null;
  const baseTrainingFee = Number((data?.trainingFee && data.trainingFee.baseFee) || config.trainingBaseFee || 100000);
  const remaining = daysLeft(membership.expiresAt);
  const totalDays = currentPlan ? currentPlan.durationMonths * 30 + (Number(membership.referralBonusDays) || 0) : 0;
  const remainPct = totalDays ? Math.min(100, Math.round((remaining / totalDays) * 100)) : 0;

  useEffect(() => {
    if (plans.length && !plans.some((p) => p.code === selectedPlan)) {
      setSelectedPlan((plans.find((p) => p.recommended) || plans[0]).code);
    }
  }, [plans, selectedPlan]);

  useEffect(() => {
    if (bankAccounts.length && !bankAccounts.some((m) => m.code === paymentMethod)) {
      setPaymentMethod(bankAccounts[0].code);
    }
  }, [bankAccounts, paymentMethod]);

  const openTx = useMemo(
    () => transactions.find((t) => ['pending', 'waiting_verification', 'rejected'].includes(t.status)) || null,
    [transactions]
  );
  const activeTx = useMemo(() => {
    if (activeTxId) return transactions.find((t) => Number(t.id) === Number(activeTxId)) || null;
    if (buyStep === 'bayar' || buyStep === 'status') return openTx || transactions[0] || null;
    return null;
  }, [activeTxId, transactions, openTx, buyStep]);

  const chosenPlan = plans.find((p) => p.code === selectedPlan) || null;
  const chosenBank = bankAccounts.find((m) => m.code === paymentMethod) || null;
  const hasRef = referralCode.trim().length >= 3 && referralCode.trim().toUpperCase() !== String(teacher?.teacherCode || '').toUpperCase();
  const refDiscount = chosenPlan && hasRef ? chosenPlan.referralDiscountAmount || 0 : 0;
  const adminFee = chosenBank ? chosenBank.adminFee || 0 : 0;
  const checkoutTotal = chosenPlan ? Math.max(0, chosenPlan.price - refDiscount + adminFee) : 0;

  const contentCount = useCallback((list, tier) => list.filter(
    (it) => (TIER_RANK[tier] || 0) >= (TIER_RANK[it.minTier || 'silver'] || 1)
  ).length, []);

  // Keuntungan per tier, dihitung dari data paket (sumber yang sama dgn checkout)
  const tierBenefits = useCallback((plan) => {
    const tier = plan ? plan.code : 'none';
    return {
      trainingPct: plan ? plan.trainingDiscountPct : 0,
      trainingFee: baseTrainingFee - pctOf(baseTrainingFee, plan ? plan.trainingDiscountPct : 0),
      merchPct: plan ? plan.merchandiseDiscountPct : 0,
      refFriend: plan ? plan.referralDiscountAmount : 0,
      refDays: plan ? plan.referralBonusDays : 0,
      ebooks: contentCount(ebooks, tier),
      webinars: contentCount(webinars, tier),
      assignment: ASSIGNMENT_LABEL[tier] || ASSIGNMENT_LABEL.none,
      countsForSchool: Boolean(plan),
    };
  }, [baseTrainingFee, contentCount, ebooks, webinars]);

  const myBenefits = tierBenefits(currentPlan);

  // ------------------------------------------------------------ handlers
  async function copyText(key, value) {
    try {
      await navigator.clipboard.writeText(String(value));
      setCopied(key);
      window.setTimeout(() => setCopied(''), 2000);
    } catch (err) { /* abaikan */ }
  }

  function goBuy(planCode) {
    if (planCode) setSelectedPlan(planCode);
    navigateMember('buy', 'pilih', null);
  }

  async function handleCheckout(event) {
    event.preventDefault();
    if (!chosenPlan) return;
    setCreatingTx(true);
    setError(null);
    try {
      const res = await api.teacherMemberCheckout({
        plan_code: chosenPlan.code,
        payment_method: paymentMethod,
        referral_code: hasRef ? referralCode.trim() : '',
        notes: '',
      });
      notify(res.message);
      await load();
      navigateMember('buy', 'bayar', res.transaction.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setCreatingTx(false);
    }
  }

  async function handleConfirm(proof) {
    if (!activeTx) return;
    setConfirmingTx(true);
    setError(null);
    try {
      const res = await api.teacherMemberConfirmTx(activeTx.id, {
        sender_bank: proof.senderBank,
        sender_account_name: proof.senderAccountName,
        proof_reference: proof.proofReference,
        proof_note: proof.proofNote,
        proof_image: proof.proofImage,
        paid_amount_reported: proof.paidAmountReported,
        transfer_date: proof.transferDate,
      });
      notify(res.message);
      await load();
      navigateMember('buy', 'status', activeTx.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setConfirmingTx(false);
    }
  }

  async function handleCancel() {
    if (!activeTx || !window.confirm(`Batalkan tagihan ${activeTx.invoiceNumber}?`)) return;
    setError(null);
    try {
      const res = await api.teacherMemberCancelTx(activeTx.id);
      notify(res.message);
      await load();
      navigateMember('buy', 'pilih', null);
    } catch (err) {
      setError(err.message);
    }
  }

  // ------------------------------------------------------------ simulasi
  const simRows = plans.map((plan) => {
    const b = tierBenefits(plan);
    const merch = pctOf(simSpend * plan.durationMonths, b.merchPct);
    const perDay = plan.price / Math.max(1, plan.durationMonths * 30);
    const refValue = Math.round(simFriends * b.refDays * perDay);
    const total = merch + refValue;
    return { plan, merch, refValue, total, net: total - plan.price };
  });
  const bestSim = simRows.reduce((best, r) => (!best || r.net > best.net ? r : best), null);

  const referralLink = teacher?.teacherCode
    ? `${window.location.origin}/member?ref=${encodeURIComponent(teacher.teacherCode)}`
    : '';

  // ===================================================================
  // RENDER BAGIAN
  // ===================================================================

  const hero = (
    <section className={`mb-hero tier-${currentTier}`}>
      <div className="mb-hero-card">
        <MemberIdCard
          name={teacher?.name}
          teacherCode={teacher?.teacherCode}
          schoolName={teacher?.schoolName || (schoolPlan.schoolName || '')}
          tier={currentTier}
          isActive={isActive}
          expiresAt={membership.expiresAt}
          activatedAt={membership.activatedAt}
          city={teacher?.city || ''}
          specialty={teacher?.specialty || ''}
          brandName={(brand?.name || 'KIDVERSA').toUpperCase()}
          profileUrl={data?.cardToken ? `${window.location.origin}/m/${data.cardToken}` : ''}
        />
      </div>
      <div className="mb-hero-info">
        <span className={`chip ${isActive ? 'chip-ok' : membership.status === 'expired' ? 'chip-danger' : 'chip-info'}`}>
          {isActive ? 'Member aktif' : membership.status === 'expired' ? 'Masa member berakhir' : 'Belum menjadi member'}
        </span>
        <h2 className="mb-hero-title">
          {isActive ? membership.tierLabel : 'Satu kartu, banyak keuntungan'}
        </h2>
        <p className="mb-hero-sub">
          {isActive
            ? `Kartu Anda berlaku sampai ${formatDateOnlyId(membership.expiresAt)}. Diskon di bawah otomatis dipakai.`
            : 'Hemat pelatihan dan belanja di Toko Kidversa, plus e-book dan webinar gratis.'}
        </p>

        {isActive ? (
          <div className="mb-remain">
            <div className="mb-remain-head">
              <span>Sisa masa aktif</span>
              <strong>{remaining} hari</strong>
            </div>
            <div className="mb-bar"><span style={{ width: `${remainPct}%` }} /></div>
          </div>
        ) : null}

        <div className="mb-quick">
          <div><span>Pelatihan</span><strong>{isActive ? `-${myBenefits.trainingPct}%` : '0%'}</strong></div>
          <div><span>Toko</span><strong>{isActive ? `-${myBenefits.merchPct}%` : '0%'}</strong></div>
          <div><span>Rekan diajak</span><strong>{referralStats.referredCount}</strong></div>
          <div><span>Bonus hari</span><strong>+{referralStats.bonusDaysEarned}</strong></div>
        </div>

        <div className="mb-hero-actions">
          {openTx ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => navigateMember('buy', openTx.status === 'waiting_verification' ? 'status' : 'bayar', openTx.id)}
            >
              Lanjutkan tagihan {openTx.invoiceNumber}
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={() => goBuy(isActive ? currentTier : null)}>
              {isActive ? 'Perpanjang member' : 'Jadi member sekarang'}
            </button>
          )}
          {isActive && currentTier !== 'platinum' ? (
            <button type="button" className="btn btn-ghost" onClick={() => goBuy('platinum')}>Naik ke Platinum</button>
          ) : null}
          {!isCheckoutOnly ? (
            <button type="button" className="btn btn-ghost" onClick={() => navigateMember('plans')}>Bandingkan paket</button>
          ) : null}
        </div>
      </div>
    </section>
  );

  const relations = [
    {
      key: 'training',
      title: 'Pelatihan Fasilitator',
      href: '/fasilitator/pelatihan',
      cta: 'Buka pelatihan',
      value: isActive ? `-${myBenefits.trainingPct}%` : 'Normal',
      detail: isActive
        ? `Biaya Anda ${moneyIdr(myBenefits.trainingFee)} dari ${moneyIdr(baseTrainingFee)}. Lulus pelatihan membuka penempatan di wisata dan tugas School Visit berhonor.`
        : `Biaya normal ${moneyIdr(baseTrainingFee)}. Member hemat ${plans.map((p) => `${p.trainingDiscountPct}%`).join(' / ')}.`,
    },
    {
      key: 'store',
      title: 'Toko Kidversa & Merchandise',
      href: '/toko',
      cta: 'Belanja di toko',
      value: isActive ? `-${myBenefits.merchPct}%` : 'Normal',
      detail: `Potongan dipotong otomatis di keranjang Toko Kidversa untuk semua produk. Member hemat ${plans.map((p) => `${p.merchandiseDiscountPct}%`).join(' / ')}.`,
    },
    {
      key: 'ebook',
      title: 'E-Book Kidversa',
      tabKey: 'content',
      cta: 'Buka e-book',
      value: isActive ? `${myBenefits.ebooks} judul` : 'Terkunci',
      detail: 'Bacaan pilihan Google Books tentang pembelajaran bermakna dan kesiapsiagaan anak.',
    },
    {
      key: 'webinar',
      title: 'Webinar Eksklusif',
      tabKey: 'content',
      cta: 'Lihat jadwal',
      value: isActive ? `${myBenefits.webinars} sesi` : 'Terkunci',
      detail: 'Sesi rutin bersama praktisi Kidversa, gratis untuk member.',
    },
    {
      key: 'referral',
      title: 'Ajak Teman',
      tabKey: 'buy',
      cta: 'Salin tautan ajakan',
      onClick: () => referralLink && copyText('ref-link', referralLink),
      value: isActive ? `+${myBenefits.refDays} hari` : 'Untuk member',
      detail: `Rekan hemat ${plans.map((p) => moneyIdr(p.referralDiscountAmount)).join(' / ')} memakai kode Anda, Anda mendapat bonus masa aktif setiap ajakan lunas.`,
    },
    {
      key: 'assign',
      title: 'Penempatan Wisata & School Visit',
      href: '/fasilitator',
      cta: 'Lihat status penempatan',
      value: myBenefits.assignment,
      detail: 'Guru yang lulus pelatihan ditempatkan Admin di wisata edukasi atau memandu School Visit dengan honor. Tier lebih tinggi lebih diprioritaskan.',
    },
  ];

  const overviewTab = (
    <>
      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">Satu kartu, terhubung ke semua layanan</h2>
            <p className="card-desc">Diskon otomatis saat membayar.</p>
          </div>
        </div>
        <div className="mb-rel-grid">
          {relations.map((r) => (
            <article key={r.key} className={`mb-rel rel-${r.key}`}>
              <div className="mb-rel-head">
                <h3>{r.title}</h3>
                <span className="mb-rel-value">{r.value}</span>
              </div>
              <p>{r.detail}</p>
              {r.href ? (
                <a className="mb-rel-link" href={r.href}>{r.cta}</a>
              ) : (
                <button
                  type="button"
                  className="mb-rel-link"
                  onClick={() => (r.onClick ? r.onClick() : navigateMember(r.tabKey))}
                >
                  {r.key === 'referral' && copied === 'ref-link' ? 'Tautan tersalin' : r.cta}
                </button>
              )}
            </article>
          ))}
        </div>
      </section>

      <section className="card">
          <h2 className="card-title">Alur menjadi member</h2>
          <p className="card-desc">Empat langkah, semuanya di halaman ini.</p>
          <ol className="flow-steps">
            {MEMBER_FLOW.map((s, i) => (
              <li key={s.title} className={isActive || (openTx && i < (openTx.status === 'waiting_verification' ? 3 : 2)) ? 'is-done' : ''}>
                <span className="flow-num">{i + 1}</span>
                <div><strong>{s.title}</strong><p>{s.text}</p></div>
              </li>
            ))}
          </ol>
        </section>
    </>
  );

  const compareRows = [
    { label: 'Harga & masa aktif', get: (p) => (p ? `${moneyIdr(p.price)} / ${p.durationMonths} bln` : 'Gratis') },
    { label: 'Kartu member', get: (p) => (p ? `Kartu ${p.name.replace('Member ', '')}` : 'Pratinjau') },
    { label: 'Pelatihan Guru Pemandu', get: (p, b) => (p ? `-${b.trainingPct}% (${moneyIdr(b.trainingFee)})` : moneyIdr(baseTrainingFee)) },
    { label: 'Toko & merchandise', get: (p, b) => (p ? `-${b.merchPct}%` : 'Harga normal') },
    { label: 'E-book gratis', get: (p, b) => (p ? `${b.ebooks} judul` : 'Terkunci') },
    { label: 'Webinar gratis', get: (p, b) => (p ? `${b.webinars} sesi` : 'Terkunci') },
    { label: 'Referral: potongan untuk rekan', get: (p, b) => (p ? moneyIdr(b.refFriend) : '-') },
    { label: 'Referral: bonus untuk Anda', get: (p, b) => (p ? `+${b.refDays} hari` : '-') },
    { label: 'Prioritas penempatan', get: (p, b) => b.assignment },
    { label: 'Dihitung promo paket sekolah', get: (p) => (p ? 'Ya' : 'Tidak') },
  ];

  const plansTab = (
    <>
      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">Pilih paket member</h2>
            <p className="card-desc">Semakin tinggi paket, semakin besar diskon dan semakin panjang masa aktif.</p>
          </div>
        </div>
        <div className="mb-plan-grid">
          {plans.map((plan) => {
            const b = tierBenefits(plan);
            const isMine = isActive && currentTier === plan.code;
            const perMonth = Math.round(plan.price / Math.max(1, plan.durationMonths));
            return (
              <article key={plan.code} className={`mb-plan tier-${plan.code} ${plan.recommended ? 'is-rec' : ''}`}>
                {plan.badge ? <span className="mb-plan-badge">{plan.badge}</span> : null}
                <div className="mb-plan-shine" aria-hidden="true" />
                <h3>{plan.name}</h3>
                <p className="mb-plan-tag">{plan.tagline}</p>
                <div className="mb-plan-price">
                  <strong>{moneyIdr(plan.price)}</strong>
                  <span>{plan.durationMonths} bulan &middot; {moneyIdr(perMonth)}/bln</span>
                </div>
                <div className="table-wrap" style={{ marginBottom: 12 }}>
                  <table className="data">
                    <thead>
                      <tr><th>Benefit</th><th>Rincian</th></tr>
                    </thead>
                    <tbody>
                      <tr><td>Diskon Pelatihan Fasilitator</td><td><strong>-{b.trainingPct}%</strong></td></tr>
                      <tr><td>Diskon Toko &amp; Merchandise</td><td><strong>-{b.merchPct}%</strong></td></tr>
                      <tr><td>Akses E-Book &amp; Webinar</td><td><strong>{b.ebooks}</strong> e-book &middot; <strong>{b.webinars}</strong> webinar gratis</td></tr>
                      <tr><td>Program Referral</td><td>Rekan hemat <strong>{moneyIdr(b.refFriend)}</strong>, Anda <strong>+{b.refDays} hari</strong></td></tr>
                      <tr><td>Prioritas Penugasan</td><td>{b.assignment}</td></tr>
                    </tbody>
                  </table>
                </div>
                <button
                  type="button"
                  className={`btn ${plan.recommended ? 'btn-primary' : 'btn-ghost'} btn-block`}
                  onClick={() => goBuy(plan.code)}
                >
                  {isMine ? 'Perpanjang' : isActive && TIER_RANK[plan.code] > TIER_RANK[currentTier] ? 'Naik ke paket ini' : 'Pilih paket'}
                </button>
              </article>
            );
          })}
        </div>
      </section>

      <section className="card">
        <h2 className="card-title">Perbandingan lengkap</h2>
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="data mb-compare">
            <thead>
              <tr>
                <th>Keuntungan</th>
                <th>Non-Member</th>
                {plans.map((p) => <th key={p.code} className={currentTier === p.code ? 'is-mine' : ''}>{p.name.replace('Member ', '')}</th>)}
              </tr>
            </thead>
            <tbody>
              {compareRows.map((row) => (
                <tr key={row.label}>
                  <td>{row.label}</td>
                  <td>{row.get(null, tierBenefits(null))}</td>
                  {plans.map((p) => (
                    <td key={p.code} className={currentTier === p.code ? 'is-mine' : ''}>{row.get(p, tierBenefits(p))}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2 className="card-title">Hitung penghematan Anda</h2>
        <p className="card-desc">Perkiraan selama satu masa aktif paket. Ubah angka sesuai kebiasaan Anda.</p>
        <div className="mb-sim-controls">
          <label className="field">
            <span className="label">Belanja Toko Kidversa per bulan: <strong>{moneyIdr(simSpend)}</strong></span>
            <input type="range" min="0" max="1500000" step="50000" value={simSpend} onChange={(e) => setSimSpend(Number(e.target.value))} />
          </label>
          <label className="field">
            <span className="label">Teman yang diajak: <strong>{simFriends}</strong></span>
            <input type="range" min="0" max="10" step="1" value={simFriends} onChange={(e) => setSimFriends(Number(e.target.value))} />
          </label>
        </div>
        <div className="mb-sim-grid">
          {simRows.map((r) => (
            <div key={r.plan.code} className={`mb-sim tier-${r.plan.code} ${bestSim && bestSim.plan.code === r.plan.code ? 'is-best' : ''}`}>
              <div className="mb-sim-head">
                <strong>{r.plan.name}</strong>
                {bestSim && bestSim.plan.code === r.plan.code ? <span className="chip chip-ok">Paling untung</span> : null}
              </div>
              <dl>
                <div><dt>Toko ({r.plan.durationMonths} bln)</dt><dd>{moneyIdr(r.merch)}</dd></div>
                <div><dt>Nilai bonus hari</dt><dd>{moneyIdr(r.refValue)}</dd></div>
                <div className="is-total"><dt>Total hemat</dt><dd>{moneyIdr(r.total)}</dd></div>
                <div><dt>Harga paket</dt><dd>{moneyIdr(r.plan.price)}</dd></div>
                <div className={r.net >= 0 ? 'is-pos' : 'is-neg'}><dt>Selisih</dt><dd>{r.net >= 0 ? '+' : ''}{moneyIdr(r.net)}</dd></div>
              </dl>
            </div>
          ))}
        </div>
        <p className="card-desc" style={{ marginTop: 10 }}>
          Belum termasuk e-book, webinar, dan honor.
        </p>
      </section>
    </>
  );

  const buyStepItems = [
    { key: 'pilih', num: 1, label: 'Pilih Paket & Rekening' },
    { key: 'bayar', num: 2, label: 'Transfer & Unggah Bukti' },
    { key: 'status', num: 3, label: 'Verifikasi Admin & Status' },
  ];
  const currentStepIdx = buyStep === 'pilih' ? 0 : buyStep === 'bayar' ? 1 : 2;
  const activeStepCompletedIdx = !activeTx ? 0
    : ['pending', 'rejected'].includes(activeTx.status) ? 1
      : activeTx.status === 'waiting_verification' ? 2
        : 3;

  const buyTab = (
    <div ref={buyRef} className="mb-buy">
      <ol className="mb-stepper" aria-label="Tahap pembelian member">
        {buyStepItems.map((st, i) => {
          const canClick = st.key === 'pilih' || Boolean(activeTx);
          const done = activeStepCompletedIdx > i && i !== currentStepIdx;
          const cur = i === currentStepIdx;
          return (
            <li key={st.key} className={done ? 'is-done' : cur ? 'is-current' : ''}>
              <button
                type="button"
                className="link-btn"
                disabled={!canClick}
                onClick={() => canClick && navigateMember('buy', st.key, activeTx?.id || activeTxId)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'inherit', fontWeight: cur ? 800 : 600 }}
              >
                <span>{st.num}</span>{st.label}
              </button>
            </li>
          );
        })}
      </ol>

      {/* ============================================================ */}
      {/* HALAMAN 1 BELI MEMBER: PILIH PAKET, REKENING & REFERRAL      */}
      {/* ============================================================ */}
      {buyStep === 'pilih' ? (
        <section className="card">
          <h2 className="card-title">{isActive ? 'Langkah 1: Pilih Paket Perpanjangan / Upgrade' : 'Langkah 1: Pilih Paket Member'}</h2>
          <p className="card-desc">
            {isActive
              ? 'Pilih paket, rekening tujuan Admin Kidversa, dan kode referral bila ada. Langkah selanjutnya adalah halaman transfer & bukti bayar.'
              : 'Pilih paket Silver, Gold, atau Platinum lalu buat tagihan untuk lanjut ke halaman transfer.'}
          </p>
          <form onSubmit={handleCheckout} className="mb-checkout">
            <div className="mb-pick-grid" role="radiogroup" aria-label="Paket member">
              {plans.map((plan) => (
                <button
                  type="button"
                  key={plan.code}
                  role="radio"
                  aria-checked={selectedPlan === plan.code}
                  className={`mb-pick tier-${plan.code} ${selectedPlan === plan.code ? 'is-active' : ''}`}
                  onClick={() => setSelectedPlan(plan.code)}
                >
                  <strong>{plan.name}</strong>
                  <span>{moneyIdr(plan.price)} &middot; {plan.durationMonths} bln</span>
                  <small>Pelatihan -{plan.trainingDiscountPct}% &middot; Toko -{plan.merchandiseDiscountPct}%</small>
                </button>
              ))}
            </div>

            <div className="mb-form-grid">
              <label className="field">
                <span className="label">Transfer ke rekening Admin Kidversa</span>
                <select className="input" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                  {bankAccounts.map((m) => (
                    <option key={m.code} value={m.code}>
                      {m.bankName || m.label}{m.accountNumber ? ` - ${m.accountNumber}` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="label">Kode referral rekan (opsional)</span>
                <input
                  className="input"
                  placeholder="GR-XXXXX"
                  value={referralCode}
                  onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                />
              </label>
            </div>

            {chosenPlan ? (
              <div className="mb-summary">
                <div><span>{chosenPlan.name} ({chosenPlan.durationMonths} bulan)</span><strong>{moneyIdr(chosenPlan.price)}</strong></div>
                {refDiscount ? <div className="is-disc"><span>Potongan referral {referralCode}</span><strong>-{moneyIdr(refDiscount)}</strong></div> : null}
                {adminFee ? <div><span>Biaya admin</span><strong>{moneyIdr(adminFee)}</strong></div> : null}
                <div className="is-total"><span>Total tagihan</span><strong>{moneyIdr(checkoutTotal)}</strong></div>
                {referralCode && !hasRef ? <p className="mb-warn">Kode referral tidak dapat memakai kode Anda sendiri.</p> : null}
              </div>
            ) : null}

            <div className="mb-buy-actions">
              <button type="submit" className="btn btn-primary" disabled={creatingTx || !chosenPlan || !paymentMethod}>
                {creatingTx ? 'Membuat tagihan...' : 'Buat tagihan dan bayar'}
              </button>
              {openTx ? (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => navigateMember('buy', openTx.status === 'waiting_verification' ? 'status' : 'bayar', openTx.id)}
                >
                  Lanjutkan tagihan terbuka ({openTx.invoiceNumber})
                </button>
              ) : null}
            </div>
          </form>
        </section>
      ) : null}

      {/* ============================================================ */}
      {/* HALAMAN 2 BELI MEMBER: TRANSFER & UNGGAH BUKTI PEMBAYARAN     */}
      {/* ============================================================ */}
      {buyStep === 'bayar' ? (
        !activeTx ? (
          <section className="card">
            <div className="empty">
              Belum ada tagihan dipilih. Pilih paket terlebih dahulu pada Langkah 1.
              <div style={{ marginTop: 12 }}>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => navigateMember('buy', 'pilih', null)}>
                  Pilih Paket Member
                </button>
              </div>
            </div>
          </section>
        ) : (
          <section className="card">
            <div className="card-head">
              <div>
                <span className={`chip ${statusChip(activeTx.status)}`}>{STATUS_LABEL[activeTx.status] || activeTx.status}</span>
                <h2 className="card-title" style={{ marginTop: 6 }}>Langkah 2: Transfer &amp; Unggah Bukti ({activeTx.invoiceNumber})</h2>
                <p className="card-desc">{activeTx.planName} &middot; Dibuat {formatDateTimeId(activeTx.createdAt)}</p>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigateMember('buy', 'pilih', null)}>
                &larr; Buat Tagihan Baru
              </button>
            </div>

            {['paid', 'shipped', 'completed'].includes(activeTx.status) ? (
              <div className="alert alert-ok">
                Pembayaran sudah lunas.{' '}
                <button type="button" className="link-btn" onClick={() => navigateMember('buy', 'status', activeTx.id)}>
                  Lihat status verifikasi
                </button>
              </div>
            ) : ['cancelled', 'expired'].includes(activeTx.status) ? (
              <div className="alert alert-error">
                Tagihan ini sudah {STATUS_LABEL[activeTx.status].toLowerCase()}.{' '}
                <button type="button" className="link-btn" onClick={() => navigateMember('buy', 'pilih', null)}>
                  Buat tagihan baru
                </button>
              </div>
            ) : (
              <BankPaymentFlowCard
                key={`${activeTx.id}-${activeTx.status}`}
                title={`Transfer untuk ${activeTx.planName}`}
                referenceLabel="Invoice"
                referenceCode={activeTx.invoiceNumber}
                status={activeTx.status}
                totalAmount={activeTx.totalAmount}
                bankAccounts={bankAccounts}
                selectedBankCode={activeTx.paymentMethod}
                paymentTarget={activeTx.paymentTarget}
                paymentChannelLabel={activeTx.paymentChannelLabel}
                bankDetails={activeTx.bankDetails}
                instructions={activeTx.instructions}
                defaultSenderName={teacher?.name || ''}
                initialSenderBank={activeTx.senderBank || ''}
                initialSenderAccountName={activeTx.senderAccountName || teacher?.name || ''}
                initialProofReference={activeTx.proofReference || ''}
                initialTransferDate={activeTx.transferDate || ''}
                initialProofNote={activeTx.proofNote || ''}
                rejectionReason={activeTx.rejectionReason || ''}
                existingProof={activeTx}
                submitting={confirmingTx}
                submitLabel="Kirim bukti transfer"
                onSubmitProof={handleConfirm}
                onCancel={['pending', 'rejected'].includes(activeTx.status) ? handleCancel : null}
              />
            )}
          </section>
        )
      ) : null}

      {/* ============================================================ */}
      {/* HALAMAN 3 BELI MEMBER: STATUS VERIFIKASI ADMIN & RIWAYAT     */}
      {/* ============================================================ */}
      {buyStep === 'status' ? (
        <>
          <section className="card">
            <div className="card-head">
              <div>
                <h2 className="card-title">Langkah 3: Status Verifikasi Pembayaran Admin Kidversa</h2>
                <p className="card-desc">
                  {activeTx ? `${activeTx.planName} · ${activeTx.invoiceNumber} (${moneyIdr(activeTx.totalAmount)})` : 'Riwayat & status transaksi member Anda.'}
                </p>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigateMember('buy', 'pilih', null)}>
                + Beli / Perpanjang Lagi
              </button>
            </div>

            {activeTx ? (
              ['paid', 'shipped', 'completed'].includes(activeTx.status) ? (
                <div className="alert alert-ok" style={{ marginTop: 12 }}>
                  <strong>Member Aktif!</strong> Pembayaran diverifikasi {activeTx.verifiedBy ? `oleh ${activeTx.verifiedBy}` : 'Admin Kidversa'}.
                  {activeTx.periodEnd ? ` Berlaku sampai ${formatDateOnlyId(activeTx.periodEnd)}.` : ''}
                  {!embedded ? (
                    <div style={{ marginTop: 10 }}>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => navigateMember('overview')}>
                        Buka Kartu Member Saya
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : activeTx.status === 'waiting_verification' ? (
                <div className="alert alert-info" style={{ marginTop: 12 }}>
                  <strong>Menunggu Verifikasi Admin Kidversa.</strong> Bukti transfer Anda sedang diperiksa. Kartu Member otomatis aktif setelah di-ACC.
                </div>
              ) : activeTx.status === 'rejected' ? (
                <div className="alert alert-error" style={{ marginTop: 12 }}>
                  Bukti transfer ditolak: {activeTx.rejectionReason || '-'}.{' '}
                  <div style={{ marginTop: 10 }}>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => navigateMember('buy', 'bayar', activeTx.id)}>
                      Unggah Ulang Bukti Transfer
                    </button>
                  </div>
                </div>
              ) : (
                <div className="alert alert-warn" style={{ marginTop: 12 }}>
                  Tagihan belum dibayar ({STATUS_LABEL[activeTx.status] || activeTx.status}).
                  <div style={{ marginTop: 10 }}>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => navigateMember('buy', 'bayar', activeTx.id)}>
                      Lanjut ke halaman transfer
                    </button>
                  </div>
                </div>
              )
            ) : null}
          </section>

          <div className="mb-two">
            <section className="card">
              <h2 className="card-title">Ajak teman</h2>
              <p className="card-desc">
                Ajak rekan, masa aktif Anda bertambah.
              </p>
              <div className="mb-ref">
                <div>
                  <span>Kode Anda</span>
                  <strong>{teacher?.teacherCode || '-'}</strong>
                </div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyText('ref-code', teacher?.teacherCode || '')}>
                  {copied === 'ref-code' ? 'Tersalin' : 'Salin kode'}
                </button>
                <button type="button" className="btn btn-primary btn-sm" disabled={!referralLink} onClick={() => copyText('ref-link', referralLink)}>
                  {copied === 'ref-link' ? 'Tautan tersalin' : 'Salin tautan'}
                </button>
              </div>
              <div className="mb-quick" style={{ marginTop: 12 }}>
                <div><span>Rekan bergabung</span><strong>{referralStats.referredCount}</strong></div>
                <div><span>Bonus didapat</span><strong>+{referralStats.bonusDaysEarned} hari</strong></div>
              </div>
            </section>

            <section className="card">
              <h2 className="card-title">Riwayat tagihan member</h2>
              {transactions.length === 0 ? (
                <div className="empty">Belum ada tagihan.</div>
              ) : (
                <ul className="mb-history">
                  {transactions.slice(0, 8).map((tx) => (
                    <li key={tx.id}>
                      <button
                        type="button"
                        onClick={() => navigateMember('buy', ['pending', 'rejected'].includes(tx.status) ? 'bayar' : 'status', tx.id)}
                      >
                        <div>
                          <strong>{tx.planName}</strong>
                          <span>{tx.invoiceNumber} &middot; {formatDateOnlyId(tx.createdAt)}</span>
                        </div>
                        <div className="mb-history-right">
                          <strong>{moneyIdr(tx.totalAmount)}</strong>
                          <span className={`chip ${statusChip(tx.status)}`}>{STATUS_LABEL[tx.status] || tx.status}</span>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      ) : null}
    </div>
  );

  const lockedNote = !isActive ? (
    <div className="alert alert-info">
      Konten ini terbuka untuk member. <button type="button" className="link-btn" onClick={() => goBuy(null)}>Jadi member sekarang</button>
    </div>
  ) : null;

  const contentTab = (
    <>
      {lockedNote}
      <section className="card">
        <h2 className="card-title">E-Book Kidversa</h2>
        <div className="mb-content-grid">
          {ebooks.length === 0 ? <div className="empty">Belum ada e-book.</div> : ebooks.map((b) => {
            const open = isActive && b.unlocked !== false && TIER_RANK[currentTier] >= (TIER_RANK[b.minTier] || 1);
            return (
              <article key={b.id || b.code} className={`mb-content ${open ? '' : 'is-locked'}`}>
                <div className="mb-book" aria-hidden="true"><span>{(b.title || 'E').slice(0, 1)}</span></div>
                <div>
                  <span className="chip chip-info">Mulai {b.minTier}</span>
                  <h3>{b.title}</h3>
                  <p className="card-desc">{b.author}</p>
                  <p>{b.description}</p>
                  {open && b.googleBooksUrl ? (
                    <a className="btn btn-primary btn-sm" href={b.googleBooksUrl} target="_blank" rel="noreferrer">Baca di Google Books</a>
                  ) : <span className="mb-lock">Terkunci</span>}
                </div>
              </article>
            );
          })}
        </div>
      </section>
      <section className="card">
        <h2 className="card-title">Webinar eksklusif</h2>
        <div className="mb-content-grid">
          {webinars.length === 0 ? <div className="empty">Belum ada webinar.</div> : webinars.map((w) => {
            const open = isActive && w.unlocked !== false && TIER_RANK[currentTier] >= (TIER_RANK[w.minTier] || 1);
            return (
              <article key={w.id || w.code} className={`mb-content ${open ? '' : 'is-locked'}`}>
                <div className="mb-book is-live" aria-hidden="true"><span>W</span></div>
                <div>
                  <span className="chip chip-info">{w.platform}</span>
                  <h3>{w.title}</h3>
                  <p className="card-desc">{w.speaker} &middot; {w.scheduleAt}</p>
                  <p>{w.description}</p>
                  {open && w.meetingUrl ? (
                    <a className="btn btn-primary btn-sm" href={w.meetingUrl} target="_blank" rel="noreferrer">Gabung webinar</a>
                  ) : <span className="mb-lock">Terkunci</span>}
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </>
  );

  const savingsTab = (
    <>
      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">Pelatihan Guru Pemandu</h2>
            <p className="card-desc">Diskon otomatis saat Anda mendaftar pelatihan dari akun ini.</p>
          </div>
          <a className="btn btn-primary btn-sm" href="/fasilitator/pelatihan">Daftar pelatihan</a>
        </div>
        <div className="mb-fee">
          <div><span>Biaya normal</span><strong className={isActive ? 'is-strike' : ''}>{moneyIdr(baseTrainingFee)}</strong></div>
          <div><span>Diskon Anda</span><strong>-{moneyIdr(baseTrainingFee - myBenefits.trainingFee)}</strong></div>
          <div className="is-total"><span>Anda bayar</span><strong>{moneyIdr(myBenefits.trainingFee)}</strong></div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">Harga member di Toko Kidversa</h2>
            <p className="card-desc">
              {isActive ? `Harga sudah dipotong ${myBenefits.merchPct}% untuk Anda. Potongan sama berlaku di keranjang toko.` : 'Harga di bawah adalah harga normal. Member mendapat potongan otomatis.'}
            </p>
          </div>
          <a className="btn btn-primary btn-sm" href="/toko">Buka Toko Kidversa</a>
        </div>
        <div className="mb-merch-grid">
          {merchandise.slice(0, 8).map((item) => (
            <article key={item.id} className="mb-merch">
              <div className="mb-merch-img">
                {item.imageUrl ? <img src={item.imageUrl} alt="" loading="lazy" /> : <span>{item.name.slice(0, 1)}</span>}
                {item.discountPct ? <em>-{item.discountPct}%</em> : null}
              </div>
              <small>{item.category}</small>
              <strong>{item.name}</strong>
              <div className="mb-merch-price">
                {item.discountPct ? <s>{moneyIdr(item.price)}</s> : null}
                <b>{moneyIdr(item.memberPrice ?? item.price)}</b>
              </div>
            </article>
          ))}
        </div>
        {orders.length ? (
          <>
            <h3 className="mb-subtitle">Pesanan terakhir</h3>
            <ul className="mb-history">
              {orders.slice(0, 4).map((o) => (
                <li key={o.id}>
                  <a href="/toko">
                    <div>
                      <strong>{o.orderNumber}</strong>
                      <span>{formatDateOnlyId(o.createdAt)}{o.discountAmount ? ` · hemat ${moneyIdr(o.discountAmount)}` : ''}</span>
                    </div>
                    <div className="mb-history-right">
                      <strong>{moneyIdr(o.totalAmount)}</strong>
                      <span className={`chip ${statusChip(o.status)}`}>{STATUS_LABEL[o.status] || o.status}</span>
                    </div>
                  </a>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>
    </>
  );

  const body = (
    <>
      {error ? <div className="alert alert-error">{error}</div> : null}
      {notice ? <div className="alert alert-ok">{notice}</div> : null}
      {loading && !data ? (
        <div className="skeleton" style={{ height: 320, borderRadius: 18 }} />
      ) : (
        <>
          {isCheckoutOnly || tab !== 'buy' ? hero : null}
          {isCheckoutOnly ? buyTab : (
            <>
              <nav className="tabs mb-tabs" aria-label="Menu program member">
                {TABS.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    className={`tab ${tab === t.key ? 'is-active' : ''}`}
                    onClick={() => navigateMember(t.key, 'pilih', null)}
                  >
                    {t.label}
                  </button>
                ))}
              </nav>
              {tab === 'overview' ? overviewTab : null}
              {tab === 'plans' ? plansTab : null}
              {tab === 'buy' ? buyTab : null}
              {tab === 'content' ? contentTab : null}
              {tab === 'savings' ? savingsTab : null}
            </>
          )}
        </>
      )}
    </>
  );

  if (embedded) return <div className="mb-page is-embedded">{body}</div>;

  return (
    <>
      <header className="app-header">
        <div className="app-header-inner">
          <div className="app-header-row">
            <div>
              <div className="kicker">{brand ? brand.productName : 'School Monitoring'} &middot; Program Member</div>
              <h1 className="app-title">Member Kidversa</h1>
              <p className="app-sub">{teacher?.name} &middot; Kode Guru {teacher?.teacherCode || '-'}</p>
            </div>
            <div className="header-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={load}>Muat ulang</button>
            </div>
          </div>
        </div>
      </header>
      <main className="page mb-page">{body}</main>
    </>
  );
}
