import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/client.js';
import { formatDateLong } from '../../utils/format.js';

const money = (v) => `Rp ${Number(v || 0).toLocaleString('id-ID')}`;

function tone(status) {
  if (status === 'paid' || status === 'completed') return 'chip-ok';
  if (status === 'waiting_verification') return 'chip-warn';
  if (status === 'rejected' || status === 'cancelled') return 'chip-danger';
  return 'chip-muted';
}

/**
 * ParentPaymentsAdminCard - verifikasi iuran School Visit yang dibayar orang tua.
 * Saat semua anak satu School Visit lunas, tagihan sekolah otomatis lunas.
 */
export default function ParentPaymentsAdminCard({ adminKey, onChanged }) {
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState('waiting_verification');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.adminParentPayments(adminKey);
      setItems(data.payments || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [adminKey]);

  useEffect(() => { load(); }, [load]);

  async function act(item, action, extra = {}) {
    setBusy(item.id);
    setError(null);
    try {
      const data = await api.adminParentPaymentAction(adminKey, item.id, { action, ...extra });
      setNotice(data.message);
      setRejecting(null);
      setReason('');
      await load();
      if (onChanged) onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  }

  const waiting = items.filter((i) => i.status === 'waiting_verification').length;
  const shown = filter === 'all' ? items : items.filter((i) => i.status === filter);

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">Iuran Orang Tua (School Visit)</h2>
          <p className="card-desc">
            Cocokkan transfer, lalu konfirmasi.
          </p>
        </div>
        <div className="tabs">
          <button type="button" className={`tab ${filter === 'waiting_verification' ? 'is-active' : ''}`} onClick={() => setFilter('waiting_verification')}>
            Perlu verifikasi <span className="tab-count">{waiting}</span>
          </button>
          <button type="button" className={`tab ${filter === 'all' ? 'is-active' : ''}`} onClick={() => setFilter('all')}>
            Semua <span className="tab-count">{items.length}</span>
          </button>
        </div>
      </div>
      {error ? <div className="alert alert-error">{error}</div> : null}
      {notice ? <div className="alert alert-ok">{notice}</div> : null}
      {loading ? (
        <div className="vm-empty">Memuat iuran...</div>
      ) : shown.length === 0 ? (
        <div className="vm-empty">{filter === 'all' ? 'Belum ada iuran dari orang tua.' : 'Tidak ada iuran yang menunggu verifikasi.'}</div>
      ) : (
        <div className="order-list">
          {shown.map((item) => (
            <article className="order-card" key={item.id}>
              <div className="order-card-head">
                <div>
                  <span className="order-code">{item.orderCode} · {item.requestCode}</span>
                  <h3>{item.childName}{item.childClass ? ` (${item.childClass})` : ''} · {item.schoolName}</h3>
                  <p className="order-meta">{item.title}{item.visitDate ? ` · ${formatDateLong(item.visitDate)}` : ''}</p>
                </div>
                <span className={`chip ${tone(item.status)}`}>{item.statusLabel}</span>
              </div>
              <div className="order-grid">
                <div><span className="order-label">Orang tua</span><strong>{item.parentName}</strong><span>{item.parentPhone}</span></div>
                <div><span className="order-label">Nominal</span><strong>{money(item.total)}</strong></div>
                <div>
                  <span className="order-label">Bukti transfer</span>
                  {item.proofImage ? (
                    <a href={item.proofImage} target="_blank" rel="noreferrer" title="Buka foto bukti transfer">
                      <img src={item.proofImage} alt="Bukti transfer" style={{ maxHeight: 96, borderRadius: 8, border: '1px solid var(--line)', display: 'block', marginTop: 4 }} />
                    </a>
                  ) : <strong>{item.proofReference || '-'}</strong>}
                  <span>{item.status === 'pending_payment' ? 'Belum dikirim' : item.senderName ? `dari ${item.senderName}` : ''}{item.transferDate ? ` · ${item.transferDate}` : ''}</span>
                </div>
              </div>
              {rejecting === item.id ? (
                <div className="order-reject">
                  <input className="input" autoFocus placeholder="Alasan penolakan" value={reason} onChange={(e) => setReason(e.target.value)} />
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRejecting(null)}>Batal</button>
                  <button type="button" className="btn btn-danger btn-sm" disabled={busy === item.id} onClick={() => act(item, 'reject', { reason })}>Kirim penolakan</button>
                </div>
              ) : item.status === 'waiting_verification' ? (
                <div className="order-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setRejecting(item.id); setReason(''); }}>Tolak</button>
                  <button type="button" className="btn btn-primary btn-sm" disabled={busy === item.id} onClick={() => act(item, 'verify')}>Konfirmasi lunas</button>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
