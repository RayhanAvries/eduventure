import React, { useCallback, useEffect, useState } from 'react';
import api from '../api/client.js';
import AppShell from '../components/layout/AppShell.jsx';
import SchoolVisitAdminPanel from '../components/admin/SchoolVisitAdminPanel.jsx';
import TeacherMemberAdminPanel from '../components/admin/TeacherMemberAdminPanel.jsx';
import FacilitatorPlotAdmin from '../components/admin/FacilitatorPlotAdmin.jsx';
import FacilitatorHonorAdmin from '../components/admin/FacilitatorHonorAdmin.jsx';
import FacilitatorLimitsAdmin from '../components/admin/FacilitatorLimitsAdmin.jsx';
import VenueTrainingHub from '../components/admin/VenueTrainingHub.jsx';
import TicketPaymentsAdminCard from '../components/admin/TicketPaymentsAdminCard.jsx';
import SchoolVisitInvoiceSignatureAdmin from '../components/admin/SchoolVisitInvoiceSignatureAdmin.jsx';
import TransactionDetailModal from '../components/billing/TransactionDetailModal.jsx';
import SipCardDesignAdmin from '../components/admin/SipCardDesignAdmin.jsx';
import BankAccountsManager from '../components/admin/BankAccountsManager.jsx';
import AdminVenueWorkspace, { VENUE_SECTIONS } from '../components/admin/AdminVenueWorkspace.jsx';

/**
 * AdminPage - SUPERADMIN KIDVERSA (/admin).
 *
 * Area manajemen:
 *   1. Sekolah & lisensi
 *   2. Transaksi pembayaran sekolah
 *   3. Semua akun, Pelatihan & Penempatan Guru, dan School Visit
 *
 * Dilindungi kunci admin; kunci disimpan di sessionStorage peramban.
 */
const STORAGE_KEY = 'nn.admin.key';
const SV_SECTIONS = { schoolVisits: 'requests', svSchedule: 'schedule', svTopics: 'topics', svSettings: 'settings' };

const TABS = [
  { key: 'transactions', label: 'Verifikasi Pembayaran', icon: 'money', group: 'Pembayaran', bottom: true, short: 'Bayar' },
  { key: 'bankAccounts', label: 'Rekening Bank', icon: 'bank', group: 'Pembayaran' },
  { key: 'schools', label: 'Sekolah & Lisensi', icon: 'school', group: 'Sekolah' },
  { key: 'accounts', label: 'Semua Akun', icon: 'users', group: 'Sekolah' },
  { key: 'schoolVisits', label: 'Permintaan', icon: 'letter', group: 'School Visit', bottom: true, short: 'Visit' },
  { key: 'svSchedule', label: 'Jadwal Layanan', icon: 'calendar', group: 'School Visit' },
  { key: 'svTopics', label: 'Topik & Misi', icon: 'flag', group: 'School Visit' },
  { key: 'svSettings', label: 'Pengaturan', icon: 'settings', group: 'School Visit' },
  { key: 'venueList', label: 'Daftar Wisata', icon: 'map', group: 'Wisata', bottom: true, short: 'Wisata' },
  { key: 'venueSessions', label: 'Jadwal', icon: 'calendar', group: 'Wisata' },
  { key: 'venuePackages', label: 'Program', icon: 'package', group: 'Wisata' },
  { key: 'venueIndicators', label: 'Wahana & Misi', icon: 'flag', group: 'Wisata' },
  { key: 'venueTicketTypes', label: 'Jenis Tiket', icon: 'ticket', group: 'Wisata' },
  { key: 'venueMap', label: 'Peta', icon: 'pin', group: 'Wisata' },
  { key: 'venueStaff', label: 'Petugas Scan', icon: 'scan', group: 'Wisata' },
  { key: 'tickets', label: 'Pembayaran Tiket', icon: 'money', group: 'Wisata' },
  { key: 'venueReports', label: 'Laporan Kunjungan', icon: 'report', group: 'Wisata' },
  { key: 'venuePayouts', label: 'Setoran ke Wisata', icon: 'bank', group: 'Wisata' },
  { key: 'sipCards', label: 'Desain Kartu SIP', icon: 'card', group: 'Wisata' },
  { key: 'facilitatorList', label: 'Daftar Fasilitator', icon: 'users', group: 'Fasilitator' },
  { key: 'facilitatorPlot', label: 'Jadwal & Plotting', icon: 'route', group: 'Fasilitator' },
  { key: 'facilitatorHonor', label: 'Honor (BAP)', icon: 'money', group: 'Fasilitator' },
  { key: 'venueTraining', label: 'Pelatihan per Wisata', icon: 'badge', group: 'Fasilitator', bottom: true, short: 'Pelatihan' },
  { key: 'facilitatorLimits', label: 'Batas Fasilitator', icon: 'gauge', group: 'Fasilitator' },
  { key: 'teacherMembers', label: 'Member & Promo', icon: 'medal', group: 'Produk' },
  { key: 'store', label: 'Toko Admin', icon: 'store', group: 'Produk' },
];

/** Judul halaman di sidebar admin; sub menunya selalu tampil di bawah judul. */
const TAB_GROUPS = [
  { label: 'Pembayaran', icon: 'money' },
  { label: 'Sekolah', icon: 'school' },
  { label: 'School Visit', icon: 'bus' },
  { label: 'Wisata', icon: 'map' },
  { label: 'Fasilitator', icon: 'team' },
  { label: 'Produk', icon: 'package' },
];

const TX_STATUS_LABEL = {
  pending: 'Menunggu Pembayaran',
  unpaid: 'Menunggu Pembayaran',
  waiting_verification: 'Menunggu Verifikasi',
  dp_paid: 'DP 50% Lunas (Menunggu Pelunasan)',
  paid: 'Lunas',
  waived: 'Dibebaskan',
  rejected: 'Ditolak',
  cancelled: 'Dibatalkan',
  expired: 'Kedaluwarsa',
};

function txStatusChip(status) {
  if (status === 'paid' || status === 'waived') return 'chip-ok';
  if (status === 'waiting_verification') return 'chip-warn';
  if (status === 'dp_paid') return 'chip-info';
  if (status === 'rejected' || status === 'cancelled' || status === 'expired') return 'chip-danger';
  return 'chip-muted';
}

function moneyIdr(value) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number(value) || 0);
}

function statusChip(status) {
  if (status === 'active') return 'chip-ok';
  if (status === 'ready') return 'chip-warn';
  if (status === 'rejected' || status === 'inactive' || status === 'suspended' || status === 'expired') return 'chip-danger';
  return 'chip-muted';
}

export default function AdminPage({ brand }) {
  const [key, setKey] = useState(() => {
    try { return sessionStorage.getItem(STORAGE_KEY) || ''; } catch (err) { return ''; }
  });
  const [keyInput, setKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState(null);
  const [rotatedKey, setRotatedKey] = useState('');
  const [tab, setTab] = useState('schools');
  const [schools, setSchools] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [allTransactions, setAllTransactions] = useState([]);
  const [txStats, setTxStats] = useState({});
  const [unifiedStats, setUnifiedStats] = useState({});
  const [txFilter, setTxFilter] = useState('');
  const [txCategoryFilter, setTxCategoryFilter] = useState('');
  const [txSearch, setTxSearch] = useState('');
  const [selectedTx, setSelectedTx] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [summary, setSummary] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState('');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');

  const notify = useCallback((message) => {
    setNotice(message);
    window.setTimeout(() => setNotice(null), 4500);
  }, []);

  const load = useCallback(async (adminKey) => {
    if (!adminKey) return;
    setLoading(true);
    setError(null);
    try {
      const [schoolData, txData, accountData] = await Promise.all([
        api.adminSchools(adminKey),
        api.adminTransactions(adminKey),
        api.adminAccounts(adminKey),
      ]);
      setSchools(schoolData.schools || []);
      setTransactions(txData.transactions || []);
      setAllTransactions(txData.allTransactions || []);
      setTxStats(txData.stats || {});
      setUnifiedStats(txData.unifiedStats || {});
      setAccounts(accountData.accounts || []);
      setSummary(accountData.summary || {});
    } catch (err) {
      if (err && err.status === 401) {
        try { sessionStorage.removeItem(STORAGE_KEY); } catch (e) { /* abaikan */ }
        setKey('');
        setAuthError('Sesi atau kode akses admin tidak berlaku. Masukkan kode akses terbaru.');
        return;
      }
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(key); }, [key, load]);

  async function saveKey(event) {
    event.preventDefault();
    const value = keyInput.trim();
    if (!value) {
      setAuthError('Masukkan kode akses admin terlebih dahulu.');
      return;
    }
    setAuthBusy(true);
    setAuthError(null);
    try {
      await api.adminVerifyKey(value);
      try { sessionStorage.setItem(STORAGE_KEY, value); } catch (err) { /* abaikan */ }
      setKey(value);
      setKeyInput('');
    } catch (err) {
      setAuthError(err.message || 'Kode akses admin tidak valid.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function rotateKey() {
    if (!window.confirm('Buat kode akses admin acak yang baru? Kode lama langsung tidak berlaku untuk login berikutnya.')) return;
    setBusy('rotate');
    setError(null);
    try {
      const res = await api.adminRotateKey(key);
      const next = res.adminKey;
      try { sessionStorage.setItem(STORAGE_KEY, next); } catch (err) { /* abaikan */ }
      setKey(next);
      setRotatedKey(next);
      notify(res.message || 'Kode akses admin baru aktif.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  function logout() {
    try { sessionStorage.removeItem(STORAGE_KEY); } catch (err) { /* abaikan */ }
    setKey('');
    setRotatedKey('');
    setAuthError(null);
    setError(null);
  }

  async function setLicense(school, status) {
    setBusy(`school-${school.id}`);
    setError(null);
    try {
      const data = await api.adminSetLicense(key, school.id, { status, months: 12 });
      notify(data.message);
      await load(key);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function verifyTx(tx) {
    if (!window.confirm(`Verifikasi lunas transaksi ${tx.invoiceNumber} untuk ${tx.schoolName}?`)) {
      return;
    }
    setBusy(`tx-${tx.id}`);
    setError(null);
    try {
      const data = await api.adminVerifyTransaction(key, tx.id, {});
      notify(data.message);
      await load(key);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function rejectTx(tx) {
    const reason = window.prompt('Alasan penolakan pembayaran:', 'Bukti transfer tidak terbaca / nominal tidak sesuai.');
    if (reason === null) return;
    setBusy(`tx-${tx.id}`);
    setError(null);
    try {
      const data = await api.adminRejectTransaction(key, tx.id, { reason });
      notify(data.message);
      await load(key);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  const filteredAccounts = accounts.filter((item) => {
    if (typeFilter && item.type !== typeFilter) return false;
    const text = `${item.name} ${item.email} ${item.role} ${item.detail}`.toLowerCase();
    return !search || text.includes(search.toLowerCase());
  });
  const accountTypes = [...new Set(accounts.map((item) => item.type))];

  const adminView = (
    <>
      {VENUE_SECTIONS[tab] || SV_SECTIONS[tab] ? null : (
      <header className="app-header">
        <div className="app-header-inner">
          <div className="app-header-row">
            <div>
              <div className="kicker">{brand ? brand.productName : 'School Monitoring'} • Superadmin</div>
              <h1 className="app-title">Panel Kidversa</h1>
              <p className="app-sub">Sekolah, akun, pembayaran, dan program dalam satu tempat.</p>
            </div>
            <div className="header-actions" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy === 'rotate'} onClick={rotateKey}>
                {busy === 'rotate' ? 'Membuat...' : 'Putar Kode Baru'}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => load(key)}>Muat ulang</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={logout}>Keluar</button>
            </div>
          </div>
        </div>
      </header>
      )}

      <main className="page admin-page page-workspace">
        {rotatedKey ? (
          <div className="alert alert-ok" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <strong>Kode Akses Admin Baru Aktif (Simpan di Tempat Aman):</strong>{' '}
              <code style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 15, fontWeight: 800, letterSpacing: '0.06em' }}>{rotatedKey}</code>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => { navigator.clipboard?.writeText(rotatedKey); notify('Kode admin disalin.'); }}
              >
                Salin Kode
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRotatedKey('')}>Tutup</button>
            </div>
          </div>
        ) : null}
        {key ? (
          <>
            {error ? <div className="alert alert-error">{error}</div> : null}
            {notice ? <div className="alert alert-ok">{notice}</div> : null}


            {loading ? <div className="skeleton" /> : null}

            {tab === 'schools' ? (
              <section className="card">
                <div className="card-head">
                  <div>
                    <h2 className="card-title">Sekolah Terdaftar</h2>
                    <p className="card-desc">{schools.length} sekolah</p>
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => load(key)}>Muat Ulang</button>
                </div>
                {schools.length === 0 ? (
                  <div className="empty">Belum ada sekolah terdaftar.</div>
                ) : (
                  <div className="table-wrap" style={{ marginTop: 12 }}>
                    <table className="data">
                      <thead>
                        <tr><th>Sekolah</th><th>Kode</th><th>Guru</th><th>Status</th><th>Aksi</th></tr>
                      </thead>
                      <tbody>
                        {schools.map((school) => (
                          <tr key={school.id}>
                            <td><strong>{school.name}</strong><div className="vm-muted">{school.city || '-'} • {school.educationLevel}</div></td>
                            <td>{school.accessCode}</td>
                            <td>{school.teacherCount}</td>
                            <td><span className={`chip ${statusChip(school.licenseStatus)}`}>{school.licenseStatus}</span></td>
                            <td className="actions">
                              {school.licenseStatus === 'suspended' ? (
                                <button type="button" className="btn btn-primary btn-sm" disabled={busy === `school-${school.id}`} onClick={() => setLicense(school, 'active')}>Aktifkan</button>
                              ) : (
                                <button type="button" className="btn btn-danger btn-sm" disabled={busy === `school-${school.id}`} onClick={() => setLicense(school, 'suspended')}>Tangguhkan</button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            ) : null}

            {tab === 'transactions' ? (() => {
              const filteredLedger = allTransactions.filter((tx) => {
                if (txCategoryFilter && tx.category !== txCategoryFilter) return false;
                if (txFilter && tx.status !== txFilter) return false;
                if (txSearch.trim()) {
                  const q = txSearch.trim().toLowerCase();
                  const hay = [
                    tx.invoiceNumber,
                    tx.referenceCode,
                    tx.title,
                    tx.schoolName,
                    tx.schoolCity,
                    tx.payerName,
                    tx.proofReference,
                    tx.proofHash,
                  ].filter(Boolean).join(' ').toLowerCase();
                  if (!hay.includes(q)) return false;
                }
                return true;
              });
              return (
                <section className="card">
                  <div className="card-head">
                    <div>
                      <h2 className="card-title">Buku Besar Semua Transaksi Sekolah</h2>
                      <p className="card-desc">
                        Semua transaksi.
                      </p>
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => api.adminDownloadTransactionsCsv(key, {
                          category: txCategoryFilter,
                          status: txFilter,
                          search: txSearch,
                        })}
                      >
                        Unduh Rekap CSV
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => load(key)}>Muat Ulang</button>
                    </div>
                  </div>

                  <div className="vm-stats" style={{ marginTop: 12 }}>
                    <article className="vm-stat">
                      <span className="vm-stat-label">Total Nilai Tagihan</span>
                      <strong>{moneyIdr(unifiedStats.totalBilled || 0)}</strong>
                      <small>{unifiedStats.totalTransactions || 0} invoice ({unifiedStats.subscriptionCount || 0} Pro, {unifiedStats.schoolVisitCount || 0} Visit)</small>
                    </article>
                    <article className="vm-stat">
                      <span className="vm-stat-label">Dana Masuk Terverifikasi</span>
                      <strong style={{ color: 'var(--mint)' }}>{moneyIdr(unifiedStats.totalPaidReceived || 0)}</strong>
                      <small>Pro {moneyIdr(unifiedStats.subscriptionRevenue || 0)} • Visit {moneyIdr(unifiedStats.schoolVisitRevenue || 0)}</small>
                    </article>
                    <article className="vm-stat">
                      <span className="vm-stat-label">Sisa Piutang / Belum Lunas</span>
                      <strong style={{ color: 'var(--purple)' }}>{moneyIdr(unifiedStats.totalOutstanding || 0)}</strong>
                      <small>{unifiedStats.pending || 0} belum bayar • {unifiedStats.dpPaid || 0} tahap DP</small>
                    </article>
                    <article className="vm-stat">
                      <span className="vm-stat-label">Perlu Verifikasi Admin</span>
                      <strong style={{ color: 'var(--red)' }}>{unifiedStats.waitingVerification || 0}</strong>
                      <small>{unifiedStats.paid || 0} transaksi lunas penuh</small>
                    </article>
                  </div>

                  <div className="admin-filters" style={{ marginTop: 12, flexWrap: 'wrap' }}>
                    <input
                      className="input"
                      placeholder="Cari no. invoice, nama sekolah, pembayar, referensi, atau hash SHA-256"
                      value={txSearch}
                      onChange={(e) => setTxSearch(e.target.value)}
                      style={{ flex: '1 1 260px' }}
                    />
                    <select className="select" value={txCategoryFilter} onChange={(e) => setTxCategoryFilter(e.target.value)} style={{ maxWidth: 210 }}>
                      <option value="">Semua Kategori ({allTransactions.length})</option>
                      <option value="subscription">Langganan Paket Pro</option>
                      <option value="school_visit">Kidversa School Visit</option>
                    </select>
                    <select className="select" value={txFilter} onChange={(e) => setTxFilter(e.target.value)} style={{ maxWidth: 210 }}>
                      <option value="">Semua Status</option>
                      <option value="waiting_verification">Menunggu Verifikasi</option>
                      <option value="pending">Menunggu Pembayaran</option>
                      <option value="dp_paid">DP 50% Lunas</option>
                      <option value="paid">Lunas</option>
                      <option value="rejected">Ditolak</option>
                      <option value="cancelled">Dibatalkan</option>
                    </select>
                  </div>

                  {filteredLedger.length === 0 ? (
                    <div className="empty" style={{ marginTop: 14 }}>Belum ada transaksi yang sesuai filter pencarian ini.</div>
                  ) : (
                    <div className="vm-stack" style={{ marginTop: 14 }}>
                      {filteredLedger.map((tx) => {
                        const isPro = tx.category === 'subscription';
                        const isVenueService = tx.category === 'venue_management';
                        const pct = tx.totalAmount > 0 ? Math.min(100, Math.round(((tx.paidAmount || 0) / tx.totalAmount) * 100)) : 0;
                        return (
                          <article className="admin-tx-card" key={tx.uid}>
                            <div className="admin-tx-head">
                              <div>
                                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 4 }}>
                                  <span className="vm-code">{tx.categoryLabel}</span>
                                  <strong>{tx.invoiceNumber}</strong>
                                  <span>• {tx.schoolName} ({tx.schoolCity})</span>
                                </div>
                                <div className="vm-muted">
                                  <strong>{tx.title}</strong> • {tx.subtitle} • {tx.paymentChannelLabel} ({tx.paymentTarget})
                                </div>
                              </div>
                              <div style={{ textAlign: 'right' }}>
                                <div className="admin-tx-amount">{moneyIdr(tx.totalAmount)}</div>
                                <span className={`chip ${txStatusChip(tx.status)}`}>{TX_STATUS_LABEL[tx.status] || tx.status}</span>
                              </div>
                            </div>

                            <div className="tx-breakdown-pills">
                              <span>Dasar: <strong>{moneyIdr(tx.baseAmount)}</strong></span>
                              {tx.discountAmount > 0 ? <span>Diskon: <strong style={{ color: 'var(--mint)' }}>-{moneyIdr(tx.discountAmount)}</strong></span> : null}
                              <span>Admin: <strong>{moneyIdr(tx.adminFee)}</strong></span>
                              <span>Terbayar ({pct}%): <strong style={{ color: 'var(--mint)' }}>{moneyIdr(tx.paidAmount)}</strong></span>
                              <span>Sisa: <strong style={{ color: tx.remainingAmount > 0 ? 'var(--red)' : 'var(--ink)' }}>{moneyIdr(tx.remainingAmount)}</strong></span>
                            </div>

                            <div className="admin-tx-meta">
                              <span>Penanggung jawab: {tx.payerName} ({tx.payerPhone})</span>
                              <span>Ref transfer: <strong>{tx.proofReference || '-'}</strong></span>
                              {tx.proofHash ? <span>SHA-256: <code>{tx.proofHash}</code></span> : null}
                              {tx.proofNote ? <span>Catatan: {tx.proofNote}</span> : null}
                              {tx.rejectionReason ? <span style={{ color: 'var(--red)' }}>Alasan tolak: {tx.rejectionReason}</span> : null}
                            </div>

                            {tx.proofImage ? (
                              <div className="admin-tx-proof">
                                <img src={tx.proofImage} alt={`Bukti ${tx.invoiceNumber}`} />
                              </div>
                            ) : ['paid', 'dp_paid'].includes(tx.status) && tx.proofClearedAt ? (
                              <div className="vm-muted" style={{ fontSize: '0.8rem' }}>
                                Foto bukti sudah dihapus otomatis.
                              </div>
                            ) : null}

                            <div className="admin-tx-actions">
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => setSelectedTx(tx)}
                              >
                                Detail &amp; Timeline
                              </button>
                              {!isPro && tx.detailMeta?.requestCode ? (
                                <a
                                  className="btn btn-ghost btn-sm"
                                  href={api.schoolVisitInvoicePdfUrl(tx.detailMeta.requestCode, tx.detailMeta.invoiceToken)}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  Unduh PDF Invoice
                                </a>
                              ) : null}
                              {!isPro ? (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => setTab('schoolVisits')}
                                >
                                  Kelola di Tab School Visit
                                </button>
                              ) : null}
                              {isPro && ['pending', 'waiting_verification', 'rejected'].includes(tx.status) ? (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  disabled={busy === `tx-${tx.sourceId}`}
                                  onClick={() => verifyTx(tx.rawTransaction || { ...tx, id: tx.sourceId })}
                                >
                                  Verifikasi Lunas &amp; Aktifkan Pro
                                </button>
                              ) : null}
                              {isPro && ['pending', 'waiting_verification'].includes(tx.status) ? (
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  disabled={busy === `tx-${tx.sourceId}`}
                                  onClick={() => rejectTx(tx.rawTransaction || { ...tx, id: tx.sourceId })}
                                >
                                  Tolak Pembayaran
                                </button>
                              ) : null}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })() : null}

            {tab === 'accounts' ? (
              <section className="card">
                <div className="card-head">
                  <div>
                    <h2 className="card-title">Semua Akun</h2>
                    <p className="card-desc">Admin, guru, pengelola wisata, sekolah, dan akun anak.</p>
                  </div>
                  <span className="chip">{summary.total || accounts.length} akun</span>
                </div>

                <div className="vm-stats" style={{ marginTop: 12 }}>
                  <article className="vm-stat"><span className="vm-stat-label">Guru</span><strong>{summary.teachers || 0}</strong><small>akun guru</small></article>
                  <article className="vm-stat"><span className="vm-stat-label">Pemilik Wisata</span><strong>{summary.venueManagers || 0}</strong><small>akun pemilik</small></article>
                  <article className="vm-stat"><span className="vm-stat-label">Sekolah</span><strong>{summary.schools || 0}</strong><small>kepala sekolah</small></article>
                  <article className="vm-stat"><span className="vm-stat-label">Anak</span><strong>{summary.children || 0}</strong><small>kode orang tua</small></article>
                </div>

                <div className="admin-filters">
                  <input className="input" placeholder="Cari nama, email, atau sekolah" value={search} onChange={(event) => setSearch(event.target.value)} />
                  <select className="select" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
                    <option value="">Semua tipe</option>
                    {accountTypes.map((type) => <option key={type} value={type}>{type}</option>)}
                  </select>
                </div>

                <div className="table-wrap">
                  <table className="data">
                    <thead><tr><th>Nama</th><th>Tipe</th><th>Email</th><th>Status</th><th>Keterangan</th></tr></thead>
                    <tbody>
                      {filteredAccounts.map((item) => (
                        <tr key={item.id}>
                          <td><strong>{item.name}</strong><div className="vm-muted">{item.role}</div></td>
                          <td>{item.type}</td>
                          <td>{item.email}</td>
                          <td><span className={`chip ${statusChip(item.status)}`}>{item.status}</span></td>
                          <td>{item.detail}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {filteredAccounts.length === 0 ? <div className="empty">Tidak ada akun pada filter ini.</div> : null}
              </section>
            ) : null}

            {tab === 'bankAccounts' ? <BankAccountsManager adminKey={key} onUpdated={() => load(key)} /> : null}


            {tab === 'teacherMembers' ? <TeacherMemberAdminPanel adminKey={key} /> : null}

            {tab === 'store' ? <TeacherMemberAdminPanel adminKey={key} storeOnly /> : null}

            {tab === 'facilitatorList' ? <FacilitatorHonorAdmin adminKey={key} mode="directory" /> : null}
            {tab === 'facilitatorPlot' ? <FacilitatorPlotAdmin adminKey={key} /> : null}
            {tab === 'facilitatorHonor' ? <FacilitatorHonorAdmin adminKey={key} mode="honor" /> : null}
            {tab === 'facilitatorLimits' ? <FacilitatorLimitsAdmin adminKey={key} /> : null}

            {tab === 'venueTraining' ? <VenueTrainingHub adminKey={key} /> : null}



            {SV_SECTIONS[tab] ? <SchoolVisitAdminPanel key={tab} adminKey={key} section={SV_SECTIONS[tab]} /> : null}

            {tab === 'tickets' ? <TicketPaymentsAdminCard adminKey={key} /> : null}
            {tab === 'tickets' ? <SchoolVisitInvoiceSignatureAdmin adminKey={key} kind="letter" /> : null}

            {tab === 'sipCards' ? <SipCardDesignAdmin adminKey={key} /> : null}

            {VENUE_SECTIONS[tab] ? <AdminVenueWorkspace adminKey={key} section={tab} onSection={setTab} /> : null}

          </>
        ) : null}
      </main>
      <TransactionDetailModal
        transaction={selectedTx}
        onClose={() => setSelectedTx(null)}
        busyKey={busy}
        onVerifyPro={async (rawTx) => {
          await verifyTx(rawTx);
          setSelectedTx(null);
        }}
        onRejectPro={async (rawTx) => {
          await rejectTx(rawTx);
          setSelectedTx(null);
        }}
      />
    </>
  );

  // Belum masuk: halaman login khusus /admin dengan kode acak anti-ambigu.
  if (!key) {
    return (
      <div className="kl-page">
        <span className="kl-blob kl-blob-a" aria-hidden="true" />
        <span className="kl-blob kl-blob-b" aria-hidden="true" />
        <span className="kl-blob kl-blob-c" aria-hidden="true" />
        <main className="kl-card">
          <a href="/" className="kl-back">&larr; Beranda</a>
          <img className="kl-logo" src="/ninonina-192.png" alt="" width="96" height="96" />
          <h1 className="kl-title">Halo, Admin!</h1>
          <p className="kl-lead">Masukkan kode akses untuk membuka panel {brand && brand.name ? brand.name : 'Kidversa'}.</p>

          {authError ? <div className="kl-error" role="alert">{authError}</div> : null}

          <form onSubmit={saveKey} className="kl-form">
            <label className="kl-label" htmlFor="admin-access-code">Kode akses</label>
            <div className="kl-input-wrap">
              <input
                id="admin-access-code"
                type={showKey ? 'text' : 'password'}
                className="kl-input"
                value={keyInput}
                onChange={(event) => setKeyInput(event.target.value)}
                placeholder="KV-XXXX-XXXX-XXXX-XXXX"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                autoFocus
              />
              <button type="button" className="kl-eye" onClick={() => setShowKey((v) => !v)} aria-pressed={showKey}>
                {showKey ? 'Tutup' : 'Lihat'}
              </button>
            </div>
            <button type="submit" className="kl-submit" disabled={authBusy || !keyInput.trim()}>
              {authBusy ? 'Memeriksa kode...' : 'Masuk'}
            </button>
          </form>

          <ul className="kl-tips">
            <li><b>1</b><span>Kode tertulis di layar server saat sistem menyala.</span></li>
            <li><b>2</b><span>Ketik persis seperti tertulis, termasuk tanda strip (-). Tekan Lihat untuk memeriksa.</span></li>
            <li><b>3</b><span>Setelah masuk, kode bisa diganti kapan saja dari panel.</span></li>
          </ul>
        </main>
      </div>
    );
  }

  const pendingTxCount = Number(unifiedStats?.waitingVerification || 0);
  const shellGroups = [{
    label: '',
    items: TAB_GROUPS.map((g) => {
      const tabs = TABS.filter((t) => t.group === g.label);
      return {
        key: tabs[0].key,
        label: g.label,
        icon: g.icon,
        badge: g.label === 'Pembayaran' && pendingTxCount ? pendingTxCount : null,
        children: tabs.map((t) => ({
          key: t.key,
          label: t.label,
          icon: t.icon,
          bottom: Boolean(t.bottom),
          short: t.short,
          active: t.key === tab,
          badge: t.key === 'transactions' && pendingTxCount ? pendingTxCount : null,
        })),
      };
    }),
  }];

  return (
    <AppShell
      brand={brand}
      roleLabel="Admin Kidversa"
      user={{ name: 'Superadmin Kidversa', subtitle: 'Panel pengelolaan' }}
      groups={shellGroups}
      activeKey={tab}
      onSelect={(k) => setTab(k)}
      onLogout={logout}
    >
      {adminView}
    </AppShell>
  );
}
