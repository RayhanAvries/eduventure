import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/client.js';
import BankAccountsManager from './BankAccountsManager.jsx';
import { formatDateOnlyId, formatDateTimeId, moneyIdr, readProofImage } from '../../utils/proof.js';

/**
 * TeacherMemberAdminPanel - Panel Admin untuk mengelola:
 *   1. Paket Member Eksklusif Guru (Silver, Gold, Platinum) & pengaturan promo
 *   2. E-Book Gratis via Google Books
 *   3. Katalog Merchandise (CRUD + stok + harga)
 *   4. Verifikasi Pembayaran Member Guru & Pesanan Merchandise
 */

const EBOOK_EMPTY = {
  id: null,
  title: '',
  author: 'Tim Edukasi Kidversa',
  description: '',
  googleBooksUrl: '',
  minTier: 'silver',
  orderNum: 1,
  active: true,
};

const WEBINAR_EMPTY = {
  id: null,
  title: '',
  speaker: 'Tim Edukasi Kidversa',
  scheduleAt: '',
  platform: 'Zoom Meeting',
  meetingUrl: '',
  description: '',
  minTier: 'silver',
  orderNum: 1,
  active: true,
};

const MERCH_EMPTY = {
  id: null,
  code: '',
  sku: '',
  name: '',
  category: 'Atribut Mengajar',
  description: '',
  price: 100000,
  stock: 25,
  minStock: 5,
  costMaterial: 45000,
  costPackaging: 5000,
  costOperational: 5000,
  badge: '',
  imageUrl: '',
  imageData: '',
  clearImage: false,
  orderNum: 1,
  active: true,
  addonContexts: [],
  addonNote: '',
  preorderDays: 3,
};

const STORE_STOCK_LABEL = {
  ok: { label: 'Stok Aman', tone: 'chip-ok' },
  low: { label: 'Stok Menipis', tone: 'chip-warn' },
  out: { label: 'Stok Habis', tone: 'chip-danger' },
};

// Semua produk otomatis jadi add-on di semua wisata; School Visit dipilih per produk.
const ADDON_CONTEXT_OPTIONS = [
  { value: 'wisata', label: 'Add-on semua wisata', hint: 'Otomatis aktif.', fixed: true },
  { value: 'school_visit', label: 'Add-on School Visit', hint: 'Muncul saat sekolah mengajukan School Visit.' },
];

const STATUS_LABEL = {
  pending: 'Menunggu Pembayaran',
  waiting_verification: 'Menunggu Verifikasi',
  paid: 'Lunas',
  shipped: 'Dikirim',
  completed: 'Selesai',
  rejected: 'Ditolak',
  cancelled: 'Dibatalkan',
  expired: 'Kedaluwarsa',
};

function statusTone(status) {
  if (['paid', 'shipped', 'completed'].includes(status)) return 'chip-ok';
  if (status === 'waiting_verification') return 'chip-warn';
  if (['rejected', 'cancelled', 'expired'].includes(status)) return 'chip-danger';
  return 'chip-muted';
}

export default function TeacherMemberAdminPanel({ adminKey, storeOnly = false }) {
  const [subTab, setSubTab] = useState(storeOnly ? 'merch' : 'plans');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  const [cfgForm, setCfgForm] = useState(null);
  const [editingPlan, setEditingPlan] = useState(null);
  const [ebookForm, setEbookForm] = useState(null);
  const [webinarForm, setWebinarForm] = useState(null);
  const [merchForm, setMerchForm] = useState(null);
  const [merchSearch, setMerchSearch] = useState('');
  const [merchStockFilter, setMerchStockFilter] = useState('all');
  const [trackingDraft, setTrackingDraft] = useState({});
  const [grantForm, setGrantForm] = useState({ teacherId: '', tierCode: 'silver', months: 3 });
  const [txFilter, setTxFilter] = useState('all');
  const [previewProof, setPreviewProof] = useState(null);

  const notify = useCallback((message) => {
    setNotice(message);
    window.setTimeout(() => setNotice(null), 4500);
  }, []);

  const load = useCallback(async () => {
    if (!adminKey) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.adminTeacherMemberOverview(adminKey);
      setData(res);
      setCfgForm(res.config || null);
      if (res.teachers && res.teachers.length > 0) {
        setGrantForm((prev) => (prev.teacherId ? prev : { ...prev, teacherId: String(res.teachers[0].id) }));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [adminKey]);

  useEffect(() => {
    load();
  }, [load]);

  const plans = data?.plans || [];
  const ebooks = data?.ebooks || [];
  const webinars = data?.webinars || [];
  const merchandise = data?.merchandise || [];
  const transactions = data?.transactions || [];
  const orders = data?.orders || [];
  const teachers = data?.teachers || [];

  async function saveConfig(event) {
    event.preventDefault();
    if (!cfgForm) return;
    setBusy('cfg');
    setError(null);
    try {
      const res = await api.adminTeacherMemberUpdateConfig(adminKey, {
        trainingBaseFee: Number(cfgForm.trainingBaseFee) || 0,
        exclusiveNote: cfgForm.exclusiveNote,
      });
      notify(res.message);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function savePlan(event) {
    event.preventDefault();
    if (!editingPlan) return;
    setBusy('plan');
    setError(null);
    try {
      const res = await api.adminTeacherMemberUpdatePlan(adminKey, editingPlan.id, {
        name: editingPlan.name,
        tagline: editingPlan.tagline,
        price: Number(editingPlan.price) || 100000,
        durationMonths: Number(editingPlan.durationMonths) || 3,
        trainingDiscountPct: Number(editingPlan.trainingDiscountPct) || 0,
        merchandiseDiscountPct: Number(editingPlan.merchandiseDiscountPct) || 0,
        referralDiscountAmount: Number(editingPlan.referralDiscountAmount) || 0,
        referralBonusDays: Number(editingPlan.referralBonusDays) || 0,
        badge: editingPlan.badge,
        recommended: Boolean(editingPlan.recommended),
        perks: editingPlan.perksText,
        active: Boolean(editingPlan.active),
      });
      notify(res.message);
      setEditingPlan(null);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function saveEbook(event) {
    event.preventDefault();
    if (!ebookForm) return;
    setBusy('ebook');
    setError(null);
    try {
      const payload = {
        title: ebookForm.title,
        author: ebookForm.author,
        description: ebookForm.description,
        googleBooksUrl: ebookForm.googleBooksUrl,
        minTier: ebookForm.minTier,
        orderNum: Number(ebookForm.orderNum) || 1,
        active: Boolean(ebookForm.active),
      };
      const res = ebookForm.id
        ? await api.adminTeacherMemberUpdateEbook(adminKey, ebookForm.id, payload)
        : await api.adminTeacherMemberCreateEbook(adminKey, payload);
      notify(res.message);
      setEbookForm(null);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function deleteEbook(eb) {
    if (!window.confirm(`Hapus E-Book "${eb.title}"?`)) return;
    setBusy(`eb-${eb.id}`);
    setError(null);
    try {
      const res = await api.adminTeacherMemberDeleteEbook(adminKey, eb.id);
      notify(res.message);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function saveWebinar(event) {
    event.preventDefault();
    if (!webinarForm) return;
    setBusy('webinar');
    setError(null);
    try {
      const payload = {
        title: webinarForm.title,
        speaker: webinarForm.speaker,
        scheduleAt: webinarForm.scheduleAt,
        platform: webinarForm.platform,
        meetingUrl: webinarForm.meetingUrl,
        description: webinarForm.description,
        minTier: webinarForm.minTier,
        orderNum: Number(webinarForm.orderNum) || 1,
        active: Boolean(webinarForm.active),
      };
      const res = webinarForm.id
        ? await api.adminTeacherMemberUpdateWebinar(adminKey, webinarForm.id, payload)
        : await api.adminTeacherMemberCreateWebinar(adminKey, payload);
      notify(res.message);
      setWebinarForm(null);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function deleteWebinar(wb) {
    if (!window.confirm(`Hapus webinar "${wb.title}"?`)) return;
    setBusy(`wb-${wb.id}`);
    setError(null);
    try {
      const res = await api.adminTeacherMemberDeleteWebinar(adminKey, wb.id);
      notify(res.message);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function saveMerch(event) {
    event.preventDefault();
    if (!merchForm) return;
    setBusy('merch');
    setError(null);
    try {
      const payload = {
        code: merchForm.code,
        sku: merchForm.sku,
        name: merchForm.name,
        category: merchForm.category,
        description: merchForm.description,
        price: Number(merchForm.price) || 0,
        stock: Number(merchForm.stock) || 0,
        minStock: Number(merchForm.minStock) || 0,
        costMaterial: Number(merchForm.costMaterial) || 0,
        costPackaging: Number(merchForm.costPackaging) || 0,
        costOperational: Number(merchForm.costOperational) || 0,
        badge: merchForm.badge,
        imageData: merchForm.imageData || undefined,
        clearImage: Boolean(merchForm.clearImage),
        orderNum: Number(merchForm.orderNum) || 1,
        active: Boolean(merchForm.active),
        addonContexts: merchForm.addonContexts || [],
        addonNote: merchForm.addonNote || '',
        preorderDays: Math.max(0, Number(merchForm.preorderDays) || 0),
      };
      const res = merchForm.id
        ? await api.adminTeacherMemberUpdateMerchandise(adminKey, merchForm.id, payload)
        : await api.adminTeacherMemberCreateMerchandise(adminKey, payload);
      notify(res.message);
      setMerchForm(null);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function adjustMerchStock(item, delta) {
    setBusy(`stk-${item.id}`);
    setError(null);
    try {
      await api.adminTeacherMemberUpdateMerchandise(adminKey, item.id, { stockDelta: delta });
      notify(`Stok "${item.name}" ${delta > 0 ? `+${delta}` : delta} diperbarui.`);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function deleteMerch(item) {
    if (!window.confirm(`Hapus merchandise "${item.name}"?`)) return;
    setBusy(`mrc-${item.id}`);
    setError(null);
    try {
      const res = await api.adminTeacherMemberDeleteMerchandise(adminKey, item.id);
      notify(res.message);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function verifyMemberTx(tx) {
    setBusy(`tx-${tx.id}`);
    setError(null);
    try {
      const res = await api.adminTeacherMemberVerifyTx(adminKey, tx.id);
      notify(res.message);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function rejectMemberTx(tx) {
    const reason = window.prompt(`Alasan penolakan tagihan ${tx.invoiceNumber}:`, 'Bukti transfer belum terbaca atau nominal belum sesuai.');
    if (reason === null) return;
    setBusy(`tx-${tx.id}`);
    setError(null);
    try {
      const res = await api.adminTeacherMemberRejectTx(adminKey, tx.id, { reason });
      notify(res.message);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function updateOrderStatus(order, status) {
    setBusy(`ord-${order.id}`);
    setError(null);
    try {
      const res = await api.adminTeacherMemberVerifyOrder(adminKey, order.id, {
        status,
        tracking_number: trackingDraft[order.id] || order.trackingNumber || '',
      });
      notify(res.message);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function rejectOrder(order) {
    const reason = window.prompt(`Alasan penolakan pesanan ${order.orderNumber}:`, 'Bukti transfer belum sesuai.');
    if (reason === null) return;
    setBusy(`ord-${order.id}`);
    setError(null);
    try {
      const res = await api.adminTeacherMemberRejectOrder(adminKey, order.id, { reason });
      notify(res.message);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function grantTeacherTier(event) {
    event.preventDefault();
    if (!grantForm.teacherId) return;
    setBusy('grant');
    setError(null);
    try {
      const res = await api.adminTeacherMemberGrantTier(adminKey, grantForm.teacherId, {
        tier_code: grantForm.tierCode,
        months: Number(grantForm.months) || 3,
      });
      notify(res.message);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  if (loading && !data) {
    return <section className="card"><div className="empty">Memuat pengelolaan Member Guru &amp; Promo...</div></section>;
  }

  const waitingMemberCount = transactions.filter((t) => t.status === 'waiting_verification').length;
  const pendingMemberCount = transactions.filter((t) => ['pending', 'waiting_verification'].includes(t.status)).length;
  const pendingOrderCount = orders.filter((o) => ['pending', 'waiting_verification'].includes(o.status)).length;

  const sortedTransactions = [...transactions].sort((a, b) => {
    const rank = (s) => (s === 'waiting_verification' ? 0 : s === 'pending' ? 1 : s === 'rejected' ? 2 : 3);
    const diff = rank(a.status) - rank(b.status);
    if (diff !== 0) return diff;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
  const filteredTransactions = sortedTransactions.filter((t) => {
    if (txFilter === 'waiting') return t.status === 'waiting_verification';
    if (txFilter === 'pending') return t.status === 'pending';
    if (txFilter === 'paid') return t.status === 'paid';
    if (txFilter === 'rejected') return ['rejected', 'cancelled', 'expired'].includes(t.status);
    return true;
  });

  return (
    <div className="vm-stack">
      {error ? <div className="alert alert-error">{error}</div> : null}
      {notice ? <div className="alert alert-ok">{notice}</div> : null}

      {!storeOnly && waitingMemberCount > 0 && subTab !== 'memberTx' ? (
        <div
          className="alert alert-warn"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}
        >
          <span>
            <strong>{waitingMemberCount} Pembayaran Member</strong> sudah mengunggah bukti transfer &amp; menunggu ACC Admin.
          </span>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => { setSubTab('memberTx'); setTxFilter('waiting'); }}
          >
            Lihat Bukti &amp; ACC ({waitingMemberCount})
          </button>
        </div>
      ) : null}

      <section className="card card-compact">
        <div className="card-head">
          <div>
            <h2 className="card-title">{storeOnly ? 'Toko Resmi Admin Kidversa (Penjual)' : 'Member Eksklusif Guru'}</h2>
            <p className="card-desc">
              {storeOnly
                ? 'Kelola katalog barang jualan Admin Kidversa & verifikasi pesanan masuk dari semua role (Guru, Kepala Sekolah, Pengelola Wisata, Orang Tua, & Umum).'
                : 'Kelola tier membership guru (bukan kepala sekolah), tautan E-Book Google Books, biaya Pelatihan Guru Pemandu, dan katalog merchandise.'}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {!storeOnly ? (
              <>
                <button type="button" className={`btn btn-sm ${subTab === 'plans' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setSubTab('plans')}>
                  Tier &amp; Pelatihan
                </button>
                <button type="button" className={`btn btn-sm ${subTab === 'banks' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setSubTab('banks')}>
                  Rekening Bank ({(data?.bankAccounts || []).length})
                </button>
                <button type="button" className={`btn btn-sm ${subTab === 'ebooks' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setSubTab('ebooks')}>
                  E-Book Google Books ({ebooks.length})
                </button>
                <button type="button" className={`btn btn-sm ${subTab === 'webinars' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setSubTab('webinars')}>
                  Webinar Gratis ({webinars.length})
                </button>
                <button type="button" className={`btn btn-sm ${subTab === 'merch' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setSubTab('merch')}>
                  Produk Toko ({merchandise.length})
                </button>
                <button type="button" className={`btn btn-sm ${subTab === 'memberTx' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setSubTab('memberTx')}>
                  ACC Pembayaran Member ({waitingMemberCount > 0 ? `${waitingMemberCount} tunggu ACC` : pendingMemberCount})
                </button>
                <button type="button" className={`btn btn-sm ${subTab === 'merchOrders' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setSubTab('merchOrders')}>
                  Pesanan Toko ({pendingOrderCount})
                </button>
              </>
            ) : (
              <>
                <button type="button" className={`btn btn-sm ${subTab === 'merch' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setSubTab('merch')}>
                  Produk &amp; Stok ({merchandise.length})
                </button>
                <button type="button" className={`btn btn-sm ${subTab === 'hpp' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setSubTab('hpp')}>
                  Tabel HPP &amp; Laba
                </button>
                <button type="button" className={`btn btn-sm ${subTab === 'merchOrders' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setSubTab('merchOrders')}>
                  Pesanan Masuk ({pendingOrderCount})
                </button>
                <button type="button" className={`btn btn-sm ${subTab === 'banks' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setSubTab('banks')}>
                  Rekening Penerima Admin ({(data?.bankAccounts || []).length})
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {subTab === 'banks' ? (
        <BankAccountsManager adminKey={adminKey} onUpdated={() => load()} />
      ) : null}

      {/* ================================================================== */}
      {/* SUBTAB 1: TIER MEMBER & PENGATURAN UMUM                            */}
      {/* ================================================================== */}
      {subTab === 'plans' ? (
        <>
          {cfgForm ? (
            <section className="card">
              <h2 className="card-title">Pengaturan Umum &amp; Biaya Pelatihan Guru Pemandu</h2>
              <form className="vm-form" style={{ marginTop: 10 }} onSubmit={saveConfig}>
                <div className="vm-form-grid">
                  <label className="field">
                    <span className="label">Biaya Normal Pelatihan Guru Pemandu (IDR)</span>
                    <input
                      className="input"
                      type="number"
                      min="0"
                      value={cfgForm.trainingBaseFee ?? 0}
                      onChange={(e) => setCfgForm({ ...cfgForm, trainingBaseFee: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span className="label">Catatan Eksklusivitas Guru</span>
                    <input
                      className="input"
                      value={cfgForm.exclusiveNote}
                      onChange={(e) => setCfgForm({ ...cfgForm, exclusiveNote: e.target.value })}
                    />
                  </label>
                </div>
                <div className="vm-form-actions">
                  <button type="submit" className="btn btn-primary" disabled={busy === 'cfg'}>
                    {busy === 'cfg' ? 'Menyimpan...' : 'Simpan Pengaturan'}
                  </button>
                </div>
              </form>
            </section>
          ) : null}

          <section className="card">
            <h2 className="card-title">Tier Member Guru (Silver, Gold, Platinum)</h2>
            {editingPlan ? (
              <form className="vm-form" style={{ marginTop: 12, marginBottom: 16 }} onSubmit={savePlan}>
                <div className="vm-form-grid">
                  <label className="field">
                    <span className="label">Nama Tier</span>
                    <input className="input" required value={editingPlan.name} onChange={(e) => setEditingPlan({ ...editingPlan, name: e.target.value })} />
                  </label>
                  <label className="field">
                    <span className="label">Subjudul / Tagline</span>
                    <input className="input" value={editingPlan.tagline} onChange={(e) => setEditingPlan({ ...editingPlan, tagline: e.target.value })} />
                  </label>
                  <label className="field">
                    <span className="label">Harga (IDR)</span>
                    <input className="input" type="number" min="1000" required value={editingPlan.price} onChange={(e) => setEditingPlan({ ...editingPlan, price: e.target.value })} />
                  </label>
                  <label className="field">
                    <span className="label">Masa Aktif (Bulan)</span>
                    <input className="input" type="number" min="1" max="60" required value={editingPlan.durationMonths} onChange={(e) => setEditingPlan({ ...editingPlan, durationMonths: e.target.value })} />
                  </label>
                  <label className="field">
                    <span className="label">Diskon Pelatihan Guru Pemandu (%)</span>
                    <input className="input" type="number" min="0" max="100" required value={editingPlan.trainingDiscountPct ?? 0} onChange={(e) => setEditingPlan({ ...editingPlan, trainingDiscountPct: e.target.value })} />
                  </label>
                  <label className="field">
                    <span className="label">Diskon Semua Merchandise (%)</span>
                    <input className="input" type="number" min="0" max="100" required value={editingPlan.merchandiseDiscountPct} onChange={(e) => setEditingPlan({ ...editingPlan, merchandiseDiscountPct: e.target.value })} />
                  </label>
                  <label className="field">
                    <span className="label">Potongan Referral Pembeli (IDR)</span>
                    <input className="input" type="number" min="0" value={editingPlan.referralDiscountAmount} onChange={(e) => setEditingPlan({ ...editingPlan, referralDiscountAmount: e.target.value })} />
                  </label>
                  <label className="field">
                    <span className="label">Bonus Hari untuk Pengajak</span>
                    <input className="input" type="number" min="0" value={editingPlan.referralBonusDays} onChange={(e) => setEditingPlan({ ...editingPlan, referralBonusDays: e.target.value })} />
                  </label>
                </div>
                <label className="field">
                  <span className="label">Daftar Benefit (1 baris per poin)</span>
                  <textarea className="textarea" rows={4} value={editingPlan.perksText} onChange={(e) => setEditingPlan({ ...editingPlan, perksText: e.target.value })} />
                </label>
                <div className="vm-form-actions">
                  <button type="button" className="btn btn-ghost" onClick={() => setEditingPlan(null)}>Batal</button>
                  <button type="submit" className="btn btn-primary" disabled={busy === 'plan'}>Simpan Tier</button>
                </div>
              </form>
            ) : null}

            <div className="plan-grid" style={{ marginTop: 12 }}>
              {plans.map((p) => (
                <article key={p.id} className="plan-card" style={{ cursor: 'default' }}>
                  <div className="plan-card-head">
                    <strong>{p.name}</strong>
                    <span className="chip chip-ok">{p.durationMonths} bln</span>
                  </div>
                  <div className="plan-price"><strong>{moneyIdr(p.price)}</strong></div>
                  <div className="member-rate-chips">
                    <span className="chip chip-muted">Pelatihan -{p.trainingDiscountPct}%</span>
                    <span className="chip chip-muted">Merch -{p.merchandiseDiscountPct}%</span>
                  </div>
                  <p className="plan-desc">
                    Referral: pembeli hemat {moneyIdr(p.referralDiscountAmount)}, pengajak +{p.referralBonusDays} hari.
                  </p>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setEditingPlan({ ...p, perksText: (p.perks || []).join('\n') })}
                  >
                    Ubah Tier
                  </button>
                </article>
              ))}
            </div>
          </section>
        </>
      ) : null}

      {/* ================================================================== */}
      {/* SUBTAB 2: E-BOOK GOOGLE BOOKS (DIKELOLA ADMIN)                     */}
      {/* ================================================================== */}
      {subTab === 'ebooks' ? (
        <section className="card">
          <div className="card-head">
            <div>
              <h2 className="card-title">Kelola E-Book Google Books</h2>
              <p className="card-desc">
                Tempel tautan Google Books. Gratis untuk member.
              </p>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setEbookForm({ ...EBOOK_EMPTY })}>
              Tambah E-Book
            </button>
          </div>

          {ebookForm ? (
            <form className="vm-form" style={{ marginTop: 12, marginBottom: 16 }} onSubmit={saveEbook}>
              <div className="vm-form-grid">
                <label className="field">
                  <span className="label">Judul E-Book</span>
                  <input className="input" required value={ebookForm.title} onChange={(e) => setEbookForm({ ...ebookForm, title: e.target.value })} />
                </label>
                <label className="field">
                  <span className="label">Penulis / Penerbit</span>
                  <input className="input" value={ebookForm.author} onChange={(e) => setEbookForm({ ...ebookForm, author: e.target.value })} />
                </label>
                <label className="field">
                  <span className="label">URL Google Books</span>
                  <input
                    className="input"
                    type="url"
                    required
                    placeholder="https://books.google.co.id/books?id=..."
                    value={ebookForm.googleBooksUrl}
                    onChange={(e) => setEbookForm({ ...ebookForm, googleBooksUrl: e.target.value })}
                  />
                </label>
                <label className="field">
                  <span className="label">Minimal Tier Member</span>
                  <select className="select" value={ebookForm.minTier} onChange={(e) => setEbookForm({ ...ebookForm, minTier: e.target.value })}>
                    <option value="silver">Silver (semua member)</option>
                    <option value="gold">Gold ke atas</option>
                    <option value="platinum">Khusus Platinum</option>
                  </select>
                </label>
              </div>
              <label className="field">
                <span className="label">Deskripsi Singkat</span>
                <textarea className="textarea" rows={2} value={ebookForm.description} onChange={(e) => setEbookForm({ ...ebookForm, description: e.target.value })} />
              </label>
              <label className="field" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input type="checkbox" checked={Boolean(ebookForm.active)} onChange={(e) => setEbookForm({ ...ebookForm, active: e.target.checked })} />
                <span>Aktif ditampilkan ke Guru Member</span>
              </label>
              <div className="vm-form-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setEbookForm(null)}>Batal</button>
                <button type="submit" className="btn btn-primary" disabled={busy === 'ebook'}>Simpan E-Book</button>
              </div>
            </form>
          ) : null}

          <div className="vm-stack" style={{ marginTop: 12 }}>
            {ebooks.map((eb) => (
              <article key={eb.id} className="admin-module">
                <div>
                  <span className="vm-code">{eb.code}</span>
                  <strong>{eb.title}</strong>
                  <div className="vm-muted" style={{ fontSize: 12 }}>
                    Min Tier: {String(eb.minTier).toUpperCase()} • {eb.active ? 'Aktif' : 'Nonaktif'} •{' '}
                    <a href={eb.googleBooksUrl} target="_blank" rel="noopener noreferrer">{eb.googleBooksUrl}</a>
                  </div>
                </div>
                <div className="actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEbookForm({ ...eb })}>Ubah</button>
                  <button type="button" className="btn btn-danger btn-sm" disabled={busy === `eb-${eb.id}`} onClick={() => deleteEbook(eb)}>Hapus</button>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {/* ================================================================== */}
      {/* SUBTAB 2B: WEBINAR GRATIS EKSKLUSIF GURU                           */}
      {/* ================================================================== */}
      {subTab === 'webinars' ? (
        <section className="card">
          <div className="card-head">
            <div>
              <h2 className="card-title">Kelola Webinar Gratis Member Guru</h2>
              <p className="card-desc">
                Hanya untuk member aktif.           </p>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setWebinarForm({ ...WEBINAR_EMPTY })}>
              Tambah Webinar
            </button>
          </div>

          {webinarForm ? (
            <form className="vm-form" style={{ marginTop: 12, marginBottom: 16 }} onSubmit={saveWebinar}>
              <div className="vm-form-grid">
                <label className="field">
                  <span className="label">Judul Webinar</span>
                  <input className="input" required value={webinarForm.title} onChange={(e) => setWebinarForm({ ...webinarForm, title: e.target.value })} />
                </label>
                <label className="field">
                  <span className="label">Narasumber</span>
                  <input className="input" value={webinarForm.speaker} onChange={(e) => setWebinarForm({ ...webinarForm, speaker: e.target.value })} />
                </label>
                <label className="field">
                  <span className="label">Jadwal</span>
                  <input className="input" placeholder="Mis. Sabtu, 12 Des 2026 • 09.00 WIB" value={webinarForm.scheduleAt} onChange={(e) => setWebinarForm({ ...webinarForm, scheduleAt: e.target.value })} />
                </label>
                <label className="field">
                  <span className="label">Platform</span>
                  <input className="input" placeholder="Zoom Meeting / Google Meet" value={webinarForm.platform} onChange={(e) => setWebinarForm({ ...webinarForm, platform: e.target.value })} />
                </label>
                <label className="field">
                  <span className="label">Link Webinar (Zoom / Meet)</span>
                  <input
                    className="input"
                    type="url"
                    required
                    placeholder="https://zoom.us/j/..."
                    value={webinarForm.meetingUrl}
                    onChange={(e) => setWebinarForm({ ...webinarForm, meetingUrl: e.target.value })}
                  />
                </label>
                <label className="field">
                  <span className="label">Minimal Tier Member</span>
                  <select className="select" value={webinarForm.minTier} onChange={(e) => setWebinarForm({ ...webinarForm, minTier: e.target.value })}>
                    <option value="silver">Silver (semua member)</option>
                    <option value="gold">Gold ke atas</option>
                    <option value="platinum">Khusus Platinum</option>
                  </select>
                </label>
              </div>
              <label className="field">
                <span className="label">Deskripsi Singkat</span>
                <textarea className="textarea" rows={2} value={webinarForm.description} onChange={(e) => setWebinarForm({ ...webinarForm, description: e.target.value })} />
              </label>
              <label className="field" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input type="checkbox" checked={Boolean(webinarForm.active)} onChange={(e) => setWebinarForm({ ...webinarForm, active: e.target.checked })} />
                <span>Aktif ditampilkan ke Guru Member</span>
              </label>
              <div className="vm-form-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setWebinarForm(null)}>Batal</button>
                <button type="submit" className="btn btn-primary" disabled={busy === 'webinar'}>Simpan Webinar</button>
              </div>
            </form>
          ) : null}

          <div className="vm-stack" style={{ marginTop: 12 }}>
            {webinars.map((wb) => (
              <article key={wb.id} className="admin-module">
                <div>
                  <span className="vm-code">{wb.code}</span>
                  <strong>{wb.title}</strong>
                  <div className="vm-muted" style={{ fontSize: 12 }}>
                    {wb.scheduleAt || 'Jadwal fleksibel'} • {wb.platform} • Min Tier: {String(wb.minTier).toUpperCase()} • {wb.active ? 'Aktif' : 'Nonaktif'} •{' '}
                    <a href={wb.meetingUrl} target="_blank" rel="noopener noreferrer">{wb.meetingUrl}</a>
                  </div>
                </div>
                <div className="actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setWebinarForm({ ...wb })}>Ubah</button>
                  <button type="button" className="btn btn-danger btn-sm" disabled={busy === `wb-${wb.id}`} onClick={() => deleteWebinar(wb)}>Hapus</button>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {/* ================================================================== */}
      {/* SUBTAB 3: KATALOG & STOK PRODUK TOKO (FILE UPLOAD + HPP PREVIEW)   */}
      {/* ================================================================== */}
      {subTab === 'merch' ? (() => {
        const activeCount = merchandise.filter((m) => m.active).length;
        const totalUnits = merchandise.reduce((s, m) => s + (m.stock || 0), 0);
        const lowCount = merchandise.filter((m) => m.stockStatus === 'low' || m.stockStatus === 'out').length;
        const totalInventoryHpp = merchandise.reduce((s, m) => s + (m.inventoryValue || 0), 0);
        const totalProfitPotential = merchandise.reduce((s, m) => s + (m.profitPotential || 0), 0);
        const filteredMerch = merchandise.filter((m) => {
          if (merchStockFilter === 'active' && !m.active) return false;
          if (merchStockFilter === 'inactive' && m.active) return false;
          if (merchStockFilter === 'low' && m.stockStatus !== 'low') return false;
          if (merchStockFilter === 'out' && m.stockStatus !== 'out') return false;
          const q = merchSearch.trim().toLowerCase();
          if (q) {
            const hay = `${m.code} ${m.sku || ''} ${m.name} ${m.category}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });
        const formHpp = merchForm
          ? (Number(merchForm.costMaterial) || 0) + (Number(merchForm.costPackaging) || 0) + (Number(merchForm.costOperational) || 0)
          : 0;
        const formMargin = merchForm ? (Number(merchForm.price) || 0) - formHpp : 0;
        const formMarginPct = merchForm && Number(merchForm.price) > 0
          ? Math.round((formMargin / Number(merchForm.price)) * 1000) / 10
          : 0;
        return (
          <div className="vm-stack">
            <div className="vm-stats">
              <article className="vm-stat">
                <span className="vm-stat-label">Produk Aktif</span>
                <strong>{activeCount} / {merchandise.length}</strong>
                <small>katalog Toko Kidversa</small>
              </article>
              <article className="vm-stat">
                <span className="vm-stat-label">Total Stok Fisik</span>
                <strong>{totalUnits.toLocaleString('id-ID')} pcs</strong>
                <small>{lowCount ? `${lowCount} produk menipis / habis` : 'semua stok aman'}</small>
              </article>
              <article className="vm-stat">
                <span className="vm-stat-label">Nilai Modal Stok (HPP)</span>
                <strong>{moneyIdr(totalInventoryHpp)}</strong>
                <small>modal tertanam di gudang</small>
              </article>
              <article className="vm-stat">
                <span className="vm-stat-label">Potensi Laba Kotor</span>
                <strong style={{ color: 'var(--mint)' }}>{moneyIdr(totalProfitPotential)}</strong>
                <small>estimasi margin dari stok tersedia</small>
              </article>
            </div>

            <section className="card">
              <div className="card-head">
                <div>
                  <h2 className="card-title">Kelola Produk, File Foto &amp; Stok Toko Kidversa</h2>
                  <p className="card-desc">
                    Atur foto, stok, dan modal produk.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSubTab('hpp')}>
                    Buka Tabel HPP
                  </button>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setMerchForm({ ...MERCH_EMPTY })}>
                    + Tambah Produk Baru
                  </button>
                </div>
              </div>

              {merchForm ? (
                <form className="vm-form" style={{ marginTop: 14, marginBottom: 18, padding: 16, borderRadius: 14, border: '1px solid var(--line)', background: '#faf8fd' }} onSubmit={saveMerch}>
                  <h3 style={{ marginTop: 0, marginBottom: 10 }}>
                    {merchForm.id ? `Ubah Produk: ${merchForm.name}` : 'Tambah Produk Baru'}
                  </h3>

                  <div className="vm-form-grid">
                    <label className="field">
                      <span className="label">Kode / SKU Produk</span>
                      <input className="input" placeholder="Otomatis jika kosong" value={merchForm.sku || merchForm.code || ''} onChange={(e) => setMerchForm({ ...merchForm, sku: e.target.value, code: merchForm.id ? merchForm.code : e.target.value })} />
                    </label>
                    <label className="field">
                      <span className="label">Nama Produk *</span>
                      <input className="input" required value={merchForm.name} onChange={(e) => setMerchForm({ ...merchForm, name: e.target.value })} />
                    </label>
                    <label className="field">
                      <span className="label">Kategori</span>
                      <input className="input" value={merchForm.category} onChange={(e) => setMerchForm({ ...merchForm, category: e.target.value })} />
                    </label>
                    <label className="field">
                      <span className="label">Badge Promo (Opsional)</span>
                      <input className="input" placeholder="Mis. Terlaris / Baru" value={merchForm.badge} onChange={(e) => setMerchForm({ ...merchForm, badge: e.target.value })} />
                    </label>
                  </div>

                  <div className="field" style={{ marginTop: 10 }}>
                    <span className="label">File Gambar Produk (Upload dari Perangkat, Bukan Link)</span>
                    <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', padding: 12, borderRadius: 12, border: '1px dashed #cbd5e1', background: '#fff' }}>
                      {(merchForm.imageData || merchForm.imageUrl) && !merchForm.clearImage ? (
                        <img
                          src={merchForm.imageData || merchForm.imageUrl}
                          alt="Pratinjau produk"
                          style={{ width: 88, height: 88, objectFit: 'cover', borderRadius: 10, border: '1px solid var(--line)' }}
                        />
                      ) : (
                        <div style={{ width: 88, height: 88, borderRadius: 10, background: '#f1f5f9', display: 'grid', placeItems: 'center', fontSize: 12, color: '#64748b', textAlign: 'center', padding: 6 }}>
                          Belum ada foto
                        </div>
                      )}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          <label className="btn btn-primary btn-sm" style={{ cursor: 'pointer' }}>
                            {(merchForm.imageData || merchForm.imageUrl) && !merchForm.clearImage ? 'Ganti File Gambar' : 'Pilih File Gambar (PNG / JPG / WEBP)'}
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              style={{ display: 'none' }}
                              onChange={async (e) => {
                                const f = e.target.files?.[0];
                                if (!f) return;
                                try {
                                  const dataUrl = await readProofImage(f);
                                  setMerchForm((prev) => ({ ...prev, imageData: dataUrl, clearImage: false }));
                                } catch (err) {
                                  setError(err.message);
                                }
                              }}
                            />
                          </label>
                          {(merchForm.imageData || merchForm.imageUrl) && !merchForm.clearImage ? (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setMerchForm((prev) => ({ ...prev, imageData: '', imageUrl: '', clearImage: true }))}
                            >
                              Hapus Gambar
                            </button>
                          ) : null}
                        </div>
                        <small className="hint" style={{ margin: 0 }}>
                          Otomatis tampil di Toko.
                        </small>
                      </div>
                    </div>
                  </div>

                  <div className="vm-form-grid" style={{ marginTop: 10 }}>
                    <label className="field">
                      <span className="label">Harga Jual (Rp) *</span>
                      <input className="input" type="number" min="0" required value={merchForm.price} onChange={(e) => setMerchForm({ ...merchForm, price: e.target.value })} />
                    </label>
                    <label className="field">
                      <span className="label">Stok Tersedia (pcs) *</span>
                      <input className="input" type="number" min="0" required value={merchForm.stock} onChange={(e) => setMerchForm({ ...merchForm, stock: e.target.value })} />
                    </label>
                    <label className="field">
                      <span className="label">Batas Peringatan Stok Menipis</span>
                      <input className="input" type="number" min="0" value={merchForm.minStock ?? 5} onChange={(e) => setMerchForm({ ...merchForm, minStock: e.target.value })} />
                    </label>
                    <label className="field">
                      <span className="label">Urutan Tampil</span>
                      <input className="input" type="number" min="0" value={merchForm.orderNum} onChange={(e) => setMerchForm({ ...merchForm, orderNum: e.target.value })} />
                    </label>
                  </div>

                  <div style={{ marginTop: 10, padding: 12, borderRadius: 12, background: '#fff', border: '1px solid var(--line)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                      <strong>Kalkulator HPP Simpel (Modal per Unit)</strong>
                      <span className={`chip ${formMargin >= 0 ? 'chip-ok' : 'chip-danger'}`}>
                        Total HPP: {moneyIdr(formHpp)} · Laba/unit: {moneyIdr(formMargin)} ({formMarginPct}%)
                      </span>
                    </div>
                    <div className="vm-form-grid">
                      <label className="field">
                        <span className="label">Modal Produk / Bahan (Rp)</span>
                        <input className="input" type="number" min="0" value={merchForm.costMaterial ?? 0} onChange={(e) => setMerchForm({ ...merchForm, costMaterial: e.target.value })} />
                      </label>
                      <label className="field">
                        <span className="label">Biaya Kemasan (Rp)</span>
                        <input className="input" type="number" min="0" value={merchForm.costPackaging ?? 0} onChange={(e) => setMerchForm({ ...merchForm, costPackaging: e.target.value })} />
                      </label>
                      <label className="field">
                        <span className="label">Operasional / Lainnya (Rp)</span>
                        <input className="input" type="number" min="0" value={merchForm.costOperational ?? 0} onChange={(e) => setMerchForm({ ...merchForm, costOperational: e.target.value })} />
                      </label>
                    </div>
                  </div>

                  <label className="field" style={{ marginTop: 10 }}>
                    <span className="label">Deskripsi Produk</span>
                    <textarea className="textarea" rows={2} value={merchForm.description} onChange={(e) => setMerchForm({ ...merchForm, description: e.target.value })} />
                  </label>
                  <label className="field" style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                    <input type="checkbox" checked={Boolean(merchForm.active)} onChange={(e) => setMerchForm({ ...merchForm, active: e.target.checked })} />
                    <span>Aktif dijual untuk semua role di Toko Kidversa (/toko)</span>
                  </label>
                  <div className="field addon-admin-box" style={{ marginTop: 8 }}>
                    <span className="label">Add-on kunjungan</span>
                    <div className="choice-grid is-two">
                      {ADDON_CONTEXT_OPTIONS.map((opt) => {
                        const on = opt.fixed || (merchForm.addonContexts || []).includes(opt.value);
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            role="checkbox"
                            aria-checked={on}
                            className={`choice-card ${on ? 'is-active' : ''}`}
                            disabled={opt.fixed}
                            onClick={() => {
                              if (opt.fixed) return;
                              const cur = merchForm.addonContexts || [];
                              setMerchForm({ ...merchForm, addonContexts: on ? cur.filter((v) => v !== opt.value) : [...cur, opt.value] });
                            }}
                          >
                            <strong>{on ? 'Aktif: ' : ''}{opt.label}</strong>
                            <span>{opt.hint}</span>
                          </button>
                        );
                      })}
                    </div>
                    <input className="input" style={{ marginTop: 8 }} placeholder="Catatan add-on, misal: dibagikan di awal kegiatan"
                      value={merchForm.addonNote || ''} onChange={(e) => setMerchForm({ ...merchForm, addonNote: e.target.value })} />
                    <label className="field" style={{ marginTop: 8 }}>
                      <span className="label">Pre-order: paling lambat dipesan H- berapa hari</span>
                      <input className="input" type="number" min="0" max="60" inputMode="numeric"
                        value={merchForm.preorderDays ?? 3} onChange={(e) => setMerchForm({ ...merchForm, preorderDays: e.target.value })} />
                      <small className="hint">Contoh 7: sekolah harus memesan add-on minimal 7 hari sebelum kunjungan.</small>
                    </label>
                  </div>
                  <div className="vm-form-actions" style={{ marginTop: 12 }}>
                    <button type="button" className="btn btn-ghost" onClick={() => setMerchForm(null)}>Batal</button>
                    <button type="submit" className="btn btn-primary" disabled={busy === 'merch'}>Simpan Produk</button>
                  </div>
                </form>
              ) : null}

              <div className="admin-filters" style={{ marginTop: 12 }}>
                <input
                  className="input"
                  placeholder="Cari nama produk, SKU, kode, atau kategori..."
                  value={merchSearch}
                  onChange={(e) => setMerchSearch(e.target.value)}
                />
                <select className="select" value={merchStockFilter} onChange={(e) => setMerchStockFilter(e.target.value)} style={{ maxWidth: 210 }}>
                  <option value="all">Semua Produk ({merchandise.length})</option>
                  <option value="active">Aktif Dijual ({activeCount})</option>
                  <option value="low">Stok Menipis</option>
                  <option value="out">Stok Habis</option>
                  <option value="inactive">Nonaktif</option>
                </select>
              </div>

              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data">
                  <thead>
                    <tr>
                      <th>Produk &amp; Foto</th>
                      <th>Harga Jual</th>
                      <th>HPP &amp; Laba/unit</th>
                      <th>Kontrol Stok</th>
                      <th>Status</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMerch.map((item) => {
                      const st = STORE_STOCK_LABEL[item.stockStatus] || STORE_STOCK_LABEL.ok;
                      return (
                        <tr key={item.id}>
                          <td>
                            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                              {item.imageUrl ? (
                                <img src={item.imageUrl} alt={item.name} style={{ width: 48, height: 48, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--line)', flexShrink: 0 }} />
                              ) : (
                                <div style={{ width: 48, height: 48, borderRadius: 8, background: '#f1f5f9', display: 'grid', placeItems: 'center', fontSize: 11, color: '#64748b', flexShrink: 0 }}>
                                  Foto
                                </div>
                              )}
                              <div>
                                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                                  <span className="vm-code">{item.sku || item.code}</span>
                                  <strong>{item.name}</strong>
                                </div>
                                <small className="vm-muted">{item.category}{item.badge ? ` · ${item.badge}` : ''}</small>
                              </div>
                            </div>
                          </td>
                          <td>
                            <strong>{moneyIdr(item.price)}</strong>
                          </td>
                          <td>
                            <div>HPP: <strong>{moneyIdr(item.hpp)}</strong></div>
                            <small style={{ color: item.unitMargin >= 0 ? 'var(--mint)' : 'var(--red)' }}>
                              Laba {moneyIdr(item.unitMargin)} ({item.marginPct}%)
                            </small>
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <strong style={{ minWidth: 36 }}>{item.stock} pcs</strong>
                              <span className={`chip ${st.tone}`}>{st.label}</span>
                            </div>
                            <div style={{ display: 'flex', gap: 4, marginTop: 6 }}>
                              {[-1, 1, 5, 10].map((d) => (
                                <button
                                  key={d}
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ padding: '2px 7px', fontSize: 11 }}
                                  disabled={busy === `stk-${item.id}` || (d < 0 && item.stock <= 0)}
                                  onClick={() => adjustMerchStock(item, d)}
                                >
                                  {d > 0 ? `+${d}` : d}
                                </button>
                              ))}
                            </div>
                          </td>
                          <td>
                            <span className={`chip ${item.active ? 'chip-ok' : 'chip-muted'}`}>
                              {item.active ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </td>
                          <td className="actions">
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setMerchForm({ ...MERCH_EMPTY, ...item, imageData: '', clearImage: false })}
                            >
                              Ubah
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              disabled={busy === `mrc-${item.id}`}
                              onClick={() => deleteMerch(item)}
                            >
                              Hapus
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {filteredMerch.length === 0 ? <div className="empty" style={{ marginTop: 10 }}>Tidak ada produk sesuai filter.</div> : null}
            </section>
          </div>
        );
      })() : null}

      {/* ================================================================== */}
      {/* SUBTAB HPP: TABEL PERHITUNGAN HPP & PROFITABILITAS PRODUK TOKO     */}
      {/* ================================================================== */}
      {subTab === 'hpp' ? (() => {
        const sumStock = merchandise.reduce((s, m) => s + (m.stock || 0), 0);
        const sumInventory = merchandise.reduce((s, m) => s + (m.inventoryValue || 0), 0);
        const sumRevenue = merchandise.reduce((s, m) => s + (m.revenuePotential || 0), 0);
        const sumProfit = merchandise.reduce((s, m) => s + (m.profitPotential || 0), 0);
        return (
          <section className="card">
            <div className="card-head">
              <div>
                <h2 className="card-title">Tabel Perhitungan HPP &amp; Margin Produk Toko</h2>
                <p className="card-desc">
                  Modal per unit = bahan + kemasan + operasional.
                </p>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSubTab('merch')}>
                Kembali ke Produk &amp; Stok
              </button>
            </div>
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table className="data">
                <thead>
                  <tr>
                    <th>SKU &amp; Produk</th>
                    <th>Stok</th>
                    <th>Modal Bahan</th>
                    <th>Kemasan</th>
                    <th>Operasional</th>
                    <th>Total HPP / unit</th>
                    <th>Harga Jual</th>
                    <th>Laba / unit</th>
                    <th>Margin %</th>
                    <th>Potensi Laba Stok</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {merchandise.map((m) => (
                    <tr key={m.id}>
                      <td><strong>{m.name}</strong><div className="vm-muted">{m.sku || m.code}</div></td>
                      <td>{m.stock} pcs</td>
                      <td>{moneyIdr(m.costMaterial)}</td>
                      <td>{moneyIdr(m.costPackaging)}</td>
                      <td>{moneyIdr(m.costOperational)}</td>
                      <td><strong>{moneyIdr(m.hpp)}</strong></td>
                      <td><strong>{moneyIdr(m.price)}</strong></td>
                      <td style={{ color: m.unitMargin >= 0 ? 'var(--mint)' : 'var(--red)', fontWeight: 700 }}>{moneyIdr(m.unitMargin)}</td>
                      <td><span className={`chip ${m.marginPct >= 20 ? 'chip-ok' : (m.marginPct > 0 ? 'chip-warn' : 'chip-danger')}`}>{m.marginPct}%</span></td>
                      <td><strong>{moneyIdr(m.profitPotential)}</strong></td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            setSubTab('merch');
                            setMerchForm({ ...MERCH_EMPTY, ...m, imageData: '', clearImage: false });
                          }}
                        >
                          Atur HPP
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                {merchandise.length ? (
                  <tfoot>
                    <tr style={{ background: '#f8fafc', fontWeight: 700 }}>
                      <td>TOTAL ({merchandise.length} produk)</td>
                      <td>{sumStock} pcs</td>
                      <td colSpan={4}>Nilai Modal Stok: {moneyIdr(sumInventory)}</td>
                      <td colSpan={3}>Potensi Omzet Stok: {moneyIdr(sumRevenue)}</td>
                      <td colSpan={2} style={{ color: 'var(--mint)' }}>Potensi Laba: {moneyIdr(sumProfit)}</td>
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </div>
          </section>
        );
      })() : null}

      {/* ================================================================== */}
      {/* SUBTAB 4: VERIFIKASI & ACC TRANSAKSI MEMBER + AKTIVASI MANUAL      */}
      {/* ================================================================== */}
      {subTab === 'memberTx' ? (
        <>
          <section className="card">
            <div className="card-head">
              <div>
                <h2 className="card-title">Antrean Verifikasi &amp; ACC Pembayaran Member Guru</h2>
                <p className="card-desc">
                  Klik foto bukti transfer untuk melihat ukuran penuh, lalu klik <strong>ACC &amp; Aktifkan</strong> untuk mengaktifkan atau memperpanjang masa member seketika.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type="button" className={`btn btn-sm ${txFilter === 'all' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTxFilter('all')}>
                  Semua ({transactions.length})
                </button>
                <button type="button" className={`btn btn-sm ${txFilter === 'waiting' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTxFilter('waiting')}>
                  Siap ACC ({waitingMemberCount})
                </button>
                <button type="button" className={`btn btn-sm ${txFilter === 'pending' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTxFilter('pending')}>
                  Belum Upload
                </button>
                <button type="button" className={`btn btn-sm ${txFilter === 'paid' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTxFilter('paid')}>
                  Sudah ACC
                </button>
              </div>
            </div>

            {filteredTransactions.length === 0 ? (
              <div className="empty" style={{ marginTop: 10 }}>Tidak ada transaksi pada filter ini.</div>
            ) : (
              <div className="vm-stack" style={{ marginTop: 12 }}>
                {filteredTransactions.map((tx) => (
                  <article key={tx.id} className="admin-facilitator">
                    <div className="admin-facilitator-main">
                      <div className="admin-facilitator-head">
                        <strong>{tx.invoiceNumber} • {tx.teacherName} ({tx.teacherCode})</strong>
                        <span className={`chip ${statusTone(tx.status)}`}>
                          {tx.status === 'waiting_verification' ? 'Bukti Masuk — Siap ACC' : (STATUS_LABEL[tx.status] || tx.status)}
                        </span>
                      </div>
                      <span>
                        {tx.planName} ({tx.durationMonths} bln) • Total <strong>{moneyIdr(tx.totalAmount)}</strong>
                        {tx.referralCode ? ` • Referral: ${tx.referralCode} (-${moneyIdr(tx.referralDiscountAmount)})` : ''}
                      </span>
                      <span className="vm-muted">
                        Tujuan: <strong>{tx.paymentTarget || tx.paymentChannelLabel}</strong> &bull; Dibuat {formatDateTimeId(tx.createdAt)}
                        {tx.senderBank || tx.senderAccountName ? ` • Pengirim: ${[tx.senderBank, tx.senderAccountName].filter(Boolean).join(' a.n. ')}` : ''}
                        {tx.proofReference ? ` • Ref: ${tx.proofReference}` : ''}
                        {tx.paidAmountReported ? ` • Nominal Lapor: ${moneyIdr(tx.paidAmountReported)}` : ''}
                        {tx.transferDate ? ` • Tgl: ${tx.transferDate}` : ''}
                        {tx.proofHash ? ` • SHA-256: ${tx.proofHash}` : ''}
                        {tx.periodEnd ? ` • Aktif s/d ${formatDateOnlyId(tx.periodEnd)}` : ''}
                      </span>
                      {tx.proofImage ? (
                        <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                          <img
                            src={tx.proofImage}
                            alt={`Bukti ${tx.invoiceNumber}`}
                            onClick={() => setPreviewProof({ title: `${tx.invoiceNumber} • ${tx.teacherName}`, src: tx.proofImage, sub: `${moneyIdr(tx.paidAmountReported || tx.totalAmount)} • Ref: ${tx.proofReference || '-'}` })}
                            style={{ maxHeight: 130, borderRadius: 8, border: '1px solid var(--line)', cursor: 'zoom-in' }}
                          />
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setPreviewProof({ title: `${tx.invoiceNumber} • ${tx.teacherName}`, src: tx.proofImage, sub: `${moneyIdr(tx.paidAmountReported || tx.totalAmount)} • Ref: ${tx.proofReference || '-'}` })}
                          >
                            Lihat Bukti Ukuran Penuh
                          </button>
                        </div>
                      ) : null}
                    </div>
                    <div className="admin-facilitator-actions">
                      {['pending', 'waiting_verification'].includes(tx.status) ? (
                        <>
                          <button type="button" className="btn btn-primary btn-sm" disabled={busy === `tx-${tx.id}`} onClick={() => verifyMemberTx(tx)}>
                            {busy === `tx-${tx.id}` ? 'Memproses...' : 'ACC & Aktifkan Member'}
                          </button>
                          <button type="button" className="btn btn-danger btn-sm" disabled={busy === `tx-${tx.id}`} onClick={() => rejectMemberTx(tx)}>
                            Tolak
                          </button>
                        </>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <h2 className="card-title">Aktivasi Manual Member Guru</h2>
            <p className="card-desc">Aktifkan atau naikkan tier guru.</p>
            <form className="vm-form" style={{ marginTop: 10 }} onSubmit={grantTeacherTier}>
              <div className="vm-form-grid">
                <label className="field">
                  <span className="label">Pilih Guru</span>
                  <select className="select" value={grantForm.teacherId} onChange={(e) => setGrantForm({ ...grantForm, teacherId: e.target.value })}>
                    {teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.teacherCode}) — {t.membership.isMemberActive ? t.membership.tierLabel : 'Belum Member'}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="label">Tier</span>
                  <select className="select" value={grantForm.tierCode} onChange={(e) => setGrantForm({ ...grantForm, tierCode: e.target.value })}>
                    <option value="silver">Silver (Pelatihan 15% / Merch 10%)</option>
                    <option value="gold">Gold (Pelatihan 30% / Merch 20%)</option>
                    <option value="platinum">Platinum (Pelatihan 50% / Merch 30%)</option>
                  </select>
                </label>
                <label className="field">
                  <span className="label">Durasi (Bulan)</span>
                  <input className="input" type="number" min="1" max="36" value={grantForm.months} onChange={(e) => setGrantForm({ ...grantForm, months: e.target.value })} />
                </label>
              </div>
              <div className="vm-form-actions">
                <button type="submit" className="btn btn-primary" disabled={busy === 'grant' || teachers.length === 0}>
                  Aktifkan Member Guru
                </button>
              </div>
            </form>
          </section>
        </>
      ) : null}

      {/* ================================================================== */}
      {/* SUBTAB 5: PESANAN MERCHANDISE GURU                                 */}
      {/* ================================================================== */}
      {subTab === 'merchOrders' ? (
        <section className="card">
          <h2 className="card-title">Pesanan Barang Toko Admin Kidversa (Semua Role)</h2>
          <p className="card-desc">
            Pembelian dari semua pengguna.
          </p>
          {orders.length === 0 ? (
            <div className="empty" style={{ marginTop: 10 }}>Belum ada pesanan barang.</div>
          ) : (
            <div className="vm-stack" style={{ marginTop: 12 }}>
              {orders.map((order) => (
                <article key={order.id} className="admin-facilitator">
                  <div className="admin-facilitator-main">
                    <div className="admin-facilitator-head">
                      <strong>
                        {order.orderNumber} &bull; {order.recipientName}
                        {order.teacherCode ? ` (${order.teacherCode})` : ''}
                      </strong>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <span className="chip chip-muted">{order.buyerRoleLabel || 'Pembeli'}</span>
                        <span className={`chip ${statusTone(order.status)}`}>{STATUS_LABEL[order.status] || order.status}</span>
                      </div>
                    </div>
                    <span>
                      {(order.items || []).map((i) => `${i.name} × ${i.qty}`).join(', ')} • Total <strong>{moneyIdr(order.totalAmount)}</strong>
                      {order.discountPct > 0 ? ` (Diskon Member ${order.discountPct}% / -${moneyIdr(order.discountAmount)})` : ''}
                    </span>
                    <span className="vm-muted">
                      Penjual: <strong>Admin Kidversa</strong> • Kirim ke: {order.recipientName} ({order.recipientPhone || '-'}) — {order.shippingAddress}
                    </span>
                    <span className="vm-muted">
                      Tujuan: {order.paymentTarget || order.paymentChannelLabel}
                      {order.senderBank || order.senderAccountName ? ` • Pengirim: ${[order.senderBank, order.senderAccountName].filter(Boolean).join(' a.n. ')}` : ''}
                      {order.proofReference ? ` • Ref: ${order.proofReference}` : ''}
                      {order.proofHash ? ` • SHA-256: ${order.proofHash}` : ''}
                    </span>
                    {order.proofImage ? (
                      <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <img
                          src={order.proofImage}
                          alt={`Bukti ${order.orderNumber}`}
                          onClick={() => setPreviewProof({ title: `${order.orderNumber} • ${order.recipientName}`, src: order.proofImage, sub: `${moneyIdr(order.paidAmountReported || order.totalAmount)} • ${order.buyerRoleLabel || 'Pembeli'}` })}
                          style={{ maxHeight: 120, borderRadius: 8, border: '1px solid var(--line)', cursor: 'zoom-in' }}
                        />
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setPreviewProof({ title: `${order.orderNumber} • ${order.recipientName}`, src: order.proofImage, sub: `${moneyIdr(order.paidAmountReported || order.totalAmount)} • ${order.buyerRoleLabel || 'Pembeli'}` })}
                        >
                          Lihat Bukti Ukuran Penuh
                        </button>
                      </div>
                    ) : null}
                  </div>
                  <div className="admin-facilitator-actions">
                    {['pending', 'waiting_verification'].includes(order.status) ? (
                      <>
                        <button type="button" className="btn btn-primary btn-sm" disabled={busy === `ord-${order.id}`} onClick={() => updateOrderStatus(order, 'paid')}>
                          ACC &amp; Tandai Lunas
                        </button>
                        <button type="button" className="btn btn-danger btn-sm" disabled={busy === `ord-${order.id}`} onClick={() => rejectOrder(order)}>
                          Tolak
                        </button>
                      </>
                    ) : null}
                    {order.status === 'paid' ? (
                      <>
                        <input
                          className="input"
                          placeholder="No. Resi pengiriman"
                          value={trackingDraft[order.id] ?? order.trackingNumber ?? ''}
                          onChange={(e) => setTrackingDraft({ ...trackingDraft, [order.id]: e.target.value })}
                        />
                        <button type="button" className="btn btn-primary btn-sm" disabled={busy === `ord-${order.id}`} onClick={() => updateOrderStatus(order, 'shipped')}>
                          Tandai Dikirim
                        </button>
                      </>
                    ) : null}
                    {order.status === 'shipped' ? (
                      <button type="button" className="btn btn-primary btn-sm" disabled={busy === `ord-${order.id}`} onClick={() => updateOrderStatus(order, 'completed')}>
                        Tandai Selesai
                      </button>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {previewProof ? (
        <div className="modal-backdrop" onClick={() => setPreviewProof(null)}>
          <div className="modal" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <h2 style={{ margin: 0 }}>{previewProof.title}</h2>
                {previewProof.sub ? <div className="vm-muted" style={{ fontSize: 13 }}>{previewProof.sub}</div> : null}
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPreviewProof(null)}>
                Tutup
              </button>
            </div>
            <div style={{ marginTop: 12, textAlign: 'center' }}>
              <img
                src={previewProof.src}
                alt={previewProof.title}
                style={{ maxWidth: '100%', maxHeight: '72vh', borderRadius: 10, border: '1px solid var(--line)' }}
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
