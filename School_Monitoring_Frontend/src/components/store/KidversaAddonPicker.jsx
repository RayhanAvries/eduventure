import React, { useEffect, useState } from 'react';
import api from '../../api/client.js';
import { ProductImage } from './StoreCatalog.jsx';
import { rupiah } from './storeShared.js';

const CONTEXT_TEXT = {
  wisata: 'kunjungan wisata',
  school_visit: 'School Visit',
};

/**
 * KidversaAddonPicker - produk resmi Kidversa yang bisa ditambahkan saat
 * memesan kunjungan. Dibayar terpisah ke rekening Kidversa dan diserahkan
 * langsung saat kunjungan (tanpa ongkir).
 *
 * value: { [itemId]: qty }
 */
/** Berapa hari lagi sampai tanggal kunjungan (zona Jakarta). */
function daysUntil(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return null;
  const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
}

export default function KidversaAddonPicker({ context, value, onChange, suggestedQty = 1, onLoaded, title = 'Add-ons (opsional)', note, visitDate = '' }) {
  const [items, setItems] = useState(null);

  useEffect(() => {
    const ctrl = new AbortController();
    api.storeAddons(context, ctrl.signal)
      .then((d) => { setItems(d.items || []); if (onLoaded) onLoaded(d); })
      .catch(() => { setItems([]); if (onLoaded) onLoaded({ items: [], bankAccounts: [] }); });
    return () => ctrl.abort();
  }, [context]);

  const left = daysUntil(visitDate);
  const closed = (item) => left !== null && left < (Number(item.preorderDays) || 0);
  // Barang pre-order yang lewat batas H-n dikeluarkan otomatis dari pilihan.
  useEffect(() => {
    if (!items || left === null) return;
    const drop = items.filter((i) => closed(i) && Number(value[i.id]) > 0);
    if (!drop.length) return;
    const next = { ...value };
    drop.forEach((i) => { delete next[i.id]; });
    onChange(next);
  }, [items, left]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!items || items.length === 0) return null;

  const total = items.reduce((s, i) => s + (Number(value[i.id]) || 0) * (i.discountPct ? i.memberPrice : i.price), 0);

  function setQty(item, qty) {
    const next = { ...value };
    const q = Math.max(0, Math.min(item.stock, Number(qty) || 0));
    if (q === 0) delete next[item.id];
    else next[item.id] = q;
    onChange(next);
  }

  return (
    <section className="kv-addon">
      <div className="kv-addon-head">
        <div>
          <h3>{title}</h3>
          <p>{note || `Diserahkan saat ${CONTEXT_TEXT[context]}, tanpa ongkir. Dibayar terpisah ke Kidversa.`}</p>
          <p className="kv-addon-po">Semua add-on adalah pre-order, jadi ada batas hari pemesanan sebelum kunjungan.</p>
        </div>
      </div>
      <div className="kv-addon-list">
        {items.map((item) => {
          const qty = Number(value[item.id]) || 0;
          const isClosed = closed(item);
          return (
            <div key={item.id} className={`kv-addon-item ${qty ? 'is-active' : ''} ${isClosed ? 'is-closed' : ''}`}>
              <ProductImage item={item} />
              <div className="kv-addon-text">
                <strong>{item.name}</strong>
                <span>{rupiah(item.discountPct ? item.memberPrice : item.price)} / item{item.addonNote ? ` · ${item.addonNote}` : ''}</span>
                <span className="kv-addon-lead">
                  {isClosed
                    ? `Pre-order H-${item.preorderDays}: sudah lewat batas untuk tanggal ini`
                    : `Pre-order, pesan paling lambat H-${Number(item.preorderDays) || 0}`}
                </span>
              </div>
              <div className="kv-addon-ctrl">
                {isClosed ? null : qty ? (
                  <>
                    <div className="qty-stepper">
                      <button type="button" aria-label={`Kurangi ${item.name}`} onClick={() => setQty(item, qty - 1)}>-</button>
                      <input type="number" min="0" max={item.stock} value={qty} aria-label={`Jumlah ${item.name}`} onChange={(e) => setQty(item, e.target.value)} />
                      <button type="button" aria-label={`Tambah ${item.name}`} disabled={qty >= item.stock} onClick={() => setQty(item, qty + 1)}>+</button>
                    </div>
                    <button type="button" className="link-btn" onClick={() => setQty(item, 0)}>Hapus</button>
                  </>
                ) : (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setQty(item, Math.min(item.stock, Math.max(1, suggestedQty)))}>
                    Tambahkan{suggestedQty > 1 ? ` (${Math.min(item.stock, suggestedQty)})` : ''}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {total > 0 ? (
        <div className="kv-addon-foot">
          <span>Add-ons dipilih</span>
          <strong>{rupiah(total)}</strong>
        </div>
      ) : null}
    </section>
  );
}

/**
 * Buat pesanan toko untuk produk add-on setelah kunjungan berhasil dipesan.
 * Mengembalikan pesanan, atau null bila tidak ada produk yang dipilih.
 */
export async function placeKidversaAddonOrder({ context, selection, label, ref, date, recipientName, recipientPhone }) {
  const lines = Object.entries(selection || {}).filter(([, q]) => Number(q) > 0);
  if (!lines.length) return null;
  const data = await api.storeAddons(context);
  const bank = (data.bankAccounts || [])[0];
  if (!bank) throw new Error('Rekening Kidversa belum aktif, produk add-on tidak bisa dipesan sekarang.');
  const res = await api.storeCreateOrder({
    items: lines.map(([itemId, qty]) => ({ itemId: Number(itemId), qty: Number(qty) })),
    payment_method: bank.code,
    recipient_name: recipientName,
    recipient_phone: recipientPhone,
    fulfillment: 'pickup_visit',
    context: { type: context, label, ref, date },
    buyer_role: 'umum',
  });
  return res.order;
}
