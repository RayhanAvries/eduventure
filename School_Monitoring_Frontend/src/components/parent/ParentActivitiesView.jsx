import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/client.js';
import { formatDateLong } from '../../utils/format.js';
import AddonPicker, { addonLines, addonPayload } from '../common/AddonPicker.jsx';
import { formatRupiah } from '../common/AudienceChoice.jsx';
import { PaymentMethodChoice, orderTone } from './ParentPayment.jsx';
import KidversaAddonPicker, { placeKidversaAddonOrder } from '../store/KidversaAddonPicker.jsx';

/**
 * ParentActivitiesView - kegiatan sekolah yang mengikutsertakan anak:
 *   - kunjungan wisata rombongan: orang tua dapat membeli add-on untuk anaknya;
 *   - School Visit: bayar iuran per anak bila sekolah memilih "dibayar orang tua".
 */
export default function ParentActivitiesView({ auth, profile, onOrdered }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [openTrip, setOpenTrip] = useState(null);
  const [addonSel, setAddonSel] = useState({});
  const [kvSel, setKvSel] = useState({});
  const [method, setMethod] = useState('transfer');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api.parentShopActivities(auth));
    } catch (err) {
      setError(err.message);
    }
  }, [auth]);

  useEffect(() => { load(); }, [load]);

  function startTrip(trip) {
    setOpenTrip(trip.bookingId);
    setAddonSel({});
    setKvSel({});
    setMethod(trip.payment.transfer.available ? 'transfer' : 'onsite');
    setError(null);
  }

  async function buyAddon(trip) {
    setBusy(true);
    setError(null);
    try {
      let res = { message: 'Pesanan tercatat.' };
      if (addonLines(trip.addons, addonSel, 1).length) {
        res = await api.parentShopCreateOrder(auth, {
          kind: 'trip_addon',
          bookingId: trip.bookingId,
          addons: addonPayload(trip.addons, addonSel),
          paymentMethod: method,
          parentName: profile?.parentName,
          parentPhone: profile?.parentPhone,
        });
      }
      let storeOrder = null;
      let storeError = null;
      if (Object.keys(kvSel).length) {
        try {
          storeOrder = await placeKidversaAddonOrder({
            context: 'wisata',
            selection: kvSel,
            label: `${trip.title} - ${trip.venueName}`,
            ref: trip.bookingCode || String(trip.bookingId),
            date: trip.visitDate,
            recipientName: profile?.parentName,
            recipientPhone: profile?.parentPhone,
          });
        } catch (e) {
          storeError = e.message;
        }
      }
      setOpenTrip(null);
      onOrdered({ ...res, storeOrder, storeError });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function payVisit(visit) {
    setBusy(true);
    setError(null);
    try {
      const res = await api.parentShopCreateOrder(auth, {
        kind: 'school_visit',
        schoolVisitId: visit.schoolVisitId,
        parentName: profile?.parentName,
        parentPhone: profile?.parentPhone,
      });
      onOrdered(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const firstName = profile?.childName ? profile.childName.split(' ')[0] : 'anak';
  const trips = (data && data.trips) || [];
  const visits = (data && data.visits) || [];

  return (
    <main className="page parent-page">
      <section className="parent-hero is-slim">
        <div className="parent-hero-text">
          <h1>Kegiatan {firstName}</h1>
        </div>
      </section>

      {error ? <div className="alert alert-error">{error}</div> : null}
      {!profile || !profile.parentPhone ? (
        <div className="alert alert-info">Isi nomor WhatsApp di menu Akun.</div>
      ) : null}

      {data === null ? (
        <section className="card"><div className="empty">Memuat...</div></section>
      ) : trips.length === 0 && visits.length === 0 ? (
        <section className="card">
          <div className="empty">
            Belum ada kegiatan.
          </div>
        </section>
      ) : null}

      {trips.length ? (
        <section className="card">
          <h2 className="card-title">Kunjungan wisata sekolah</h2>
          <div className="activity-list">
            {trips.map((trip) => (
              <article className="activity-card" key={trip.bookingId}>
                <div className="activity-head">
                  <div>
                    <span className="order-code">{trip.venueName}</span>
                    <h3>{trip.title}</h3>
                    <p className="order-meta">
                      {trip.visitDate ? formatDateLong(trip.visitDate) : '-'}{trip.startTime ? ` · ${trip.startTime}-${trip.endTime}` : ''}
                    </p>
                  </div>
                  <span className={`chip ${trip.status === 'APPROVED' ? 'chip-ok' : 'chip-warn'}`}>{trip.statusLabel}</span>
                </div>

                {trip.schoolAddons && trip.schoolAddons.length ? (
                  <p className="order-meta">Dari sekolah: {trip.schoolAddons.map((a) => a.name).join(', ')}</p>
                ) : null}

                {trip.orders.length ? (
                  <ul className="order-addons">
                    {trip.orders.map((o) => (
                      <li key={o.id}>
                        <span>{o.addons.map((a) => `${a.name} x${a.qty}`).join(', ')}</span>
                        <span className={`chip ${orderTone(o.status)}`}>{o.statusLabel}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}

                {openTrip === trip.bookingId ? (
                  <div className="activity-buy">
                    {trip.addons.length ? <AddonPicker addons={trip.addons} value={addonSel} onChange={setAddonSel} people={1} peopleLabel="anak" /> : null}
                    <KidversaAddonPicker context="wisata" visitDate={trip.visitDate} value={kvSel} onChange={setKvSel} suggestedQty={1} />
                    <h3 className="sub-title">Bayar</h3>
                    <PaymentMethodChoice payment={trip.payment} value={method} onChange={setMethod} />
                    <div className="step-foot">
                      <button type="button" className="btn btn-ghost" onClick={() => setOpenTrip(null)}>Batal</button>
                      <button type="button" className="btn btn-primary"
                        disabled={busy || (addonLines(trip.addons, addonSel, 1).length === 0 && Object.keys(kvSel).length === 0)}
                        onClick={() => buyAddon(trip)}>
                        {busy ? 'Memproses...' : 'Pesan add-on'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="activity-foot">
                    {trip.canOrder ? (
                      <>
                        <span className="hint">Tutup {trip.lastOrderDate ? formatDateLong(trip.lastOrderDate) : `H-${trip.minLeadDays}`}.</span>
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => startTrip(trip)}>Tambah add-on</button>
                      </>
                    ) : (
                      <span className="hint">
                        {'Pembelian sudah ditutup.'}
                      </span>
                    )}
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {visits.length ? (
        <section className="card">
          <h2 className="card-title">School Visit</h2>
          <div className="activity-list">
            {visits.map((visit) => (
              <article className="activity-card" key={visit.schoolVisitId}>
                <div className="activity-head">
                  <div>
                    <span className="order-code">{visit.requestCode}</span>
                    <h3>{visit.title}</h3>
                    <p className="order-meta">
                      {visit.visitDate ? formatDateLong(visit.visitDate) : 'Tanggal menunggu jadwal'}{visit.startTime ? ` · ${visit.startTime}` : ''}
                    </p>
                  </div>
                  <span className="chip chip-muted">{visit.statusLabel}</span>
                </div>
                <div className="activity-foot">
                  {visit.payer !== 'orang_tua' ? (
                    <span className="hint">Dibayar sekolah.</span>
                  ) : visit.paidStatus ? (
                    <>
                      <span className="hint">Iuran {formatRupiah(visit.amount)} tercatat. Lihat di Pesanan.</span>
                      <span className={`chip ${orderTone(visit.paidStatus)}`}>
                        {(visit.orders.find((o) => o.status === visit.paidStatus) || {}).statusLabel || visit.paidStatus}
                      </span>
                    </>
                  ) : visit.canPay ? (
                    <>
                      <span className="hint">Iuran <strong>{formatRupiah(visit.amount)}</strong></span>
                      <button type="button" className="btn btn-primary btn-sm" disabled={busy || !visit.payment.transfer.available} onClick={() => payVisit(visit)}>
                        Bayar iuran
                      </button>
                    </>
                  ) : (
                    <span className="hint">Kegiatan sudah selesai.</span>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </main>
  );
}
