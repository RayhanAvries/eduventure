import React, { useEffect, useState } from 'react';
import api from '../../api/client.js';
import AddressFields, { EMPTY_ADDRESS, addressError, formatAddressText } from '../common/AddressFields.jsx';
import { CartSummary } from './StoreCart.jsx';
import { cartLines, rupiah, storeGo, storeLink } from './storeShared.js';

const GUEST_ROLES = [
  { value: 'orang_tua', label: 'Orang tua' },
  { value: 'kepala_sekolah', label: 'Kepala sekolah' },
  { value: 'pengelola_wisata', label: 'Pengelola wisata' },
  { value: 'umum', label: 'Umum / sekolah' },
];

/**
 * StoreCheckout - data penerima, alamat kirim, dan rekening tujuan.
 * Setelah pesanan dibuat, pembeli dipindahkan ke halaman pembayaran pesanan.
 */
export default function StoreCheckout({ items, cart, buyer, bankAccounts, onOrdered }) {
  const lines = cartLines(cart, items);
  const [form, setForm] = useState({ name: buyer.name || '', phone: buyer.phone || '', notes: '', role: 'orang_tua' });
  const [address, setAddress] = useState(() => (buyer.address ? { ...EMPTY_ADDRESS, street: buyer.address } : EMPTY_ADDRESS));
  const [bank, setBank] = useState(bankAccounts[0] ? bankAccounts[0].code : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    setForm((f) => ({ ...f, name: f.name || buyer.name || '', phone: f.phone || buyer.phone || '' }));
  }, [buyer.name, buyer.phone]);
  useEffect(() => {
    if (!bank && bankAccounts[0]) setBank(bankAccounts[0].code);
  }, [bankAccounts, bank]);

  if (lines.length === 0) {
    return (
      <div className="shop-empty is-page">
        <strong>Belum ada barang untuk di-checkout</strong>
        <a className="btn btn-primary" {...storeLink('/toko')}>Pilih produk</a>
      </div>
    );
  }

  const chosen = bankAccounts.find((b) => b.code === bank) || null;
  const adminFee = chosen ? Number(chosen.adminFee) || 0 : 0;

  async function submit(event) {
    event.preventDefault();
    setError(null);
    if (form.name.trim().length < 2) return setError('Isi nama penerima.');
    if (form.phone.replace(/[^0-9]/g, '').length < 8) return setError('Nomor WhatsApp penerima minimal 8 digit.');
    const problem = addressError(address);
    if (problem) return setError(`Alamat pengiriman belum lengkap: ${problem}`);
    if (!bank) return setError('Pilih rekening tujuan pembayaran.');
    setBusy(true);
    try {
      const payload = {
        items: lines.map((l) => ({ itemId: l.item.id, qty: l.qty })),
        payment_method: bank,
        recipient_name: form.name.trim(),
        recipient_phone: form.phone.trim(),
        shipping_address: formatAddressText(address),
        notes: form.notes.trim(),
      };
      if (!buyer.isAuthenticated) payload.buyer_role = form.role;
      const res = await api.storeCreateOrder(payload);
      onOrdered(res);
      storeGo(`/toko/pesanan/${encodeURIComponent(res.order.orderNumber)}`);
    } catch (err) {
      setError(err.message);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="shop-stack" onSubmit={submit}>
      <div className="shop-page-head">
        <h1>Checkout</h1>
        <a className="shop-back" {...storeLink('/toko/keranjang')}>Kembali ke keranjang</a>
      </div>
      {error ? <div className="alert alert-error" role="alert">{error}</div> : null}

      <div className="shop-columns">
        <div className="shop-stack">
          <section className="shop-panel">
            <div className="shop-panel-head">
              <span className="shop-step">1</span>
              <div>
                <h2>Penerima</h2>
                <p>Kami hubungi nomor ini bila ada kendala pengiriman.</p>
              </div>
            </div>
            <div className="form-grid-2">
              <label className="field">
                <span className="label">Nama penerima</span>
                <input className="input" autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>
              <label className="field">
                <span className="label">Nomor WhatsApp</span>
                <input className="input" inputMode="tel" autoComplete="tel" placeholder="08xxxxxxxxxx" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </label>
            </div>
            {!buyer.isAuthenticated ? (
              <label className="field">
                <span className="label">Saya membeli sebagai</span>
                <select className="select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                  {GUEST_ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
                <span className="hint">Guru yang ingin diskon member: masuk dulu ke akun guru.</span>
              </label>
            ) : null}
          </section>

          <section className="shop-panel">
            <div className="shop-panel-head">
              <span className="shop-step">2</span>
              <div>
                <h2>Alamat pengiriman</h2>
                <p>Pilih wilayah bertahap, kode pos terisi otomatis.</p>
              </div>
            </div>
            <AddressFields value={address} onChange={setAddress} required idPrefix="shop-addr" />
            <label className="field">
              <span className="label">Catatan untuk penjual (opsional)</span>
              <input className="input" placeholder="Misal: warna biru, kirim jam kerja" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </label>
          </section>

          <section className="shop-panel">
            <div className="shop-panel-head">
              <span className="shop-step">3</span>
              <div>
                <h2>Rekening tujuan</h2>
                <p>Transfer ke rekening resmi Kidversa. Bukti dikirim di halaman berikutnya.</p>
              </div>
            </div>
            {bankAccounts.length === 0 ? (
              <div className="alert alert-warn">Admin belum mengaktifkan rekening pembayaran. Coba lagi nanti.</div>
            ) : (
              <div className="bank-choice">
                {bankAccounts.map((b) => (
                  <label key={b.code} className={`bank-option ${bank === b.code ? 'is-active' : ''}`}>
                    <input type="radio" name="bank" value={b.code} checked={bank === b.code} onChange={() => setBank(b.code)} />
                    <span className="bank-text">
                      <strong>{b.bankName || b.label}</strong>
                      <span>{b.accountNumber} a.n. {b.accountHolder}</span>
                    </span>
                    <span className="bank-fee">{Number(b.adminFee) ? `Admin ${rupiah(b.adminFee)}` : 'Tanpa biaya admin'}</span>
                  </label>
                ))}
              </div>
            )}
          </section>
        </div>

        <CartSummary lines={lines} discountPct={buyer.discountPct || 0} adminFee={adminFee} title="Pesanan Anda">
          <ul className="shop-mini-list">
            {lines.map((l) => (
              <li key={l.item.id}><span>{l.item.name} x{l.qty}</span><span>{rupiah(l.item.price * l.qty)}</span></li>
            ))}
          </ul>
          <button type="submit" className="btn btn-primary btn-block shop-cta" disabled={busy || bankAccounts.length === 0}>
            {busy ? 'Membuat pesanan...' : 'Buat pesanan'}
          </button>
          <p className="hint">Stok disisihkan untuk Anda setelah pesanan dibuat.</p>
        </CartSummary>
      </div>
    </form>
  );
}
