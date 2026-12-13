import React, { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../api/client.js';
import { ShellIcon } from '../layout/AppShell.jsx';

/**
 * VenueScanPanel - petugas memindai QR E-Tiket PIC rombongan di pintu masuk.
 *   - Kamera: pembaca QR bawaan peramban (BarcodeDetector) bila ada; selain itu
 *     memakai pustaka jsQR, jadi bisa di laptop Windows, iPhone, dan Android.
 *   - Ketik kode: kode pemesanan di bawah QR E-Tiket PIC.
 *   - Tidak ada QR per anak.
 */

function timeOf(iso) {
  return iso ? new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '';
}

function scanMeta(res) {
  if (!res) return { icon: '', title: '', next: '' };
  if (res.mode === 'pic') {
    if (res.checkinDone) {
      return {
        icon: 'OK',
        title: 'Rombongan masuk',
        next: 'Semua anak tercatat hadir. Penilaian dilakukan fasilitator.',
      };
    }
    return {
      icon: 'OK',
      title: 'E-Tiket PIC Valid, Rombongan Siap Masuk',
      next: 'Cocokkan peserta yang datang dengan daftar di bawah, lalu tekan Masukkan rombongan.',
    };
  }
  switch (res.state) {
    case 'ok':
      return {
        icon: 'OK',
        title: 'Berhasil Masuk (Valid)',
        next: 'Silakan arahkan peserta masuk. Penilaian dilakukan fasilitator.',
      };
    case 'already':
      return {
        icon: '!',
        title: 'Sudah Pernah Check-in',
        next: 'Tiket ini sudah dipindai sebelumnya. Pastikan pemegang tiket adalah peserta yang sama.',
      };
    case 'NOT_PAID':
      return {
        icon: '!',
        title: 'Tiket Belum Lunas',
        next: 'Arahkan PIC menyelesaikan transfer / menunggu verifikasi admin sebelum rombongan diizinkan masuk.',
      };
    case 'ALREADY_USED':
      return {
        icon: '!',
        title: 'QR Sudah Dipakai',
        next: 'Satu QR hanya berlaku satu kali. Rombongan ini sudah tercatat masuk, jadi QR tidak bisa dipakai lagi.',
      };
    case 'WRONG_DATE':
      return {
        icon: '!',
        title: 'Bukan Tanggal Kunjungannya',
        next: 'QR hanya berlaku pada tanggal kunjungan yang tertera di tiket. Minta pemesan menjadwalkan ulang melalui Admin Kidversa.',
      };
    case 'WRONG_SESSION':
      return {
        icon: '!',
        title: 'Bukan Jam Sesinya',
        next: 'QR hanya berlaku di sesi yang dipesan. Masuk boleh 60 menit sebelum sesi sampai sesi selesai.',
      };
    case 'WRONG_VENUE':
      return {
        icon: '!',
        title: 'Bukan Tiket Destinasi Ini',
        next: 'Periksa kembali nama tempat wisata pada e-tiket PIC.',
      };
    case 'TICKET_CANCELLED':
      return {
        icon: 'X',
        title: 'Tiket Dibatalkan',
        next: 'Pesanan ini telah dibatalkan dan tidak berlaku lagi untuk kunjungan.',
      };
    case 'QR_NOT_FOUND':
    default:
      return {
        icon: '?',
        title: 'QR / Kode Tidak Ditemukan',
        next: 'Pastikan kode pemesanan pada E-Tiket PIC diketik benar. QR per anak tidak berlaku.',
      };
  }
}

/**
 * scanFn: fungsi pemanggil API scan. Bawaan: sesi pengelola wisata.
 * Petugas scan (akun User yang dipercaya) memakai api.scanAsOfficer.
 */
export default function VenueScanPanel({ onChanged, onOpenRoster, scanFn = api.venueScanEticket, title = 'Scan Tiket Masuk' }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const loopRef = useRef(null);
  const lastRef = useRef({ code: '', at: 0 });
  const [supported] = useState(() => typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia));
  const canvasRef = useRef(null);
  const [camOn, setCamOn] = useState(false);
  const [camError, setCamError] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);

  const stopCam = useCallback(() => {
    window.clearTimeout(loopRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCamOn(false);
  }, []);

  useEffect(() => stopCam, [stopCam]);

  const submit = useCallback(async (raw, force = false, checkinAll = true, reason = '', participantIds = null) => {
    const value = String(raw || '').trim();
    if (!value) return;
    setBusy(true);
    try {
      const data = await scanFn({ token: value, checkinAll, participantIds: participantIds || undefined });
      const tone = data.result === 'ok' ? 'ok' : 'warn';
      if (data.mode === 'pic' && data.ticket) {
        const participants = data.ticket.participants || [];
        const checkedIn = participants.filter((p) => p.checkedInAt).length;
        setResult({
          tone,
          state: data.result === 'ok' ? 'ok' : 'already',
          mode: 'pic',
          checkinDone: Boolean(checkinAll),
          forced: Boolean(force),
          forceReason: reason || '',
          text: data.message,
          ticket: data.ticket,
          raw: value,
        });
        setHistory((h) => [{
          tone,
          name: `${data.ticket.institutionName || data.ticket.buyerName} (PIC)`,
          type: `${data.ticket.ticketCode} · ${checkedIn}/${participants.length} hadir`,
          at: new Date().toISOString(),
          text: checkinAll ? 'Check-in Rombongan' : 'PIC Terverifikasi',
        }, ...h].slice(0, 12));
        setCode('');
        if (onChanged) onChanged();
      }
    } catch (err) {
      const codeName = err.code || (err.status === 404 ? 'QR_NOT_FOUND' : 'ERROR');
      setResult({
        tone: 'error',
        state: codeName,
        text: err.message,
        ticket: err.ticket || null,
        e: err.eticket || null,
        raw: value,
      });
      setHistory((h) => [{
        tone: 'error',
        name: value,
        type: err.ticket ? err.ticket.ticketCode : codeName,
        at: new Date().toISOString(),
        text: err.message || 'Ditolak',
      }, ...h].slice(0, 12));
    } finally {
      setBusy(false);
    }
  }, [onChanged, scanFn]);

  async function startCam() {
    setCamError('');
    if (!supported) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      streamRef.current = stream;
      const video = videoRef.current;
      video.srcObject = stream;
      await video.play();
      setCamOn(true);
      // Pembaca bawaan peramban bila tersedia, selain itu jsQR (dimuat saat dibutuhkan).
      let detect;
      if ('BarcodeDetector' in window) {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        detect = async () => {
          const codes = await detector.detect(video);
          return codes && codes[0] ? codes[0].rawValue : '';
        };
      } else {
        const { default: jsQR } = await import('jsqr');
        const canvas = canvasRef.current || document.createElement('canvas');
        canvasRef.current = canvas;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        detect = async () => {
          const w = video.videoWidth;
          const h = video.videoHeight;
          if (!w || !h) return '';
          // Perkecil bingkai agar ringan di ponsel.
          const scale = Math.min(1, 640 / Math.max(w, h));
          canvas.width = Math.round(w * scale);
          canvas.height = Math.round(h * scale);
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const found = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
          return found ? found.data : '';
        };
      }
      const tick = async () => {
        if (!streamRef.current) return;
        try {
          const found = await detect();
          const now = Date.now();
          // Kode yang sama tidak diproses ulang dalam 4 detik.
          if (found && !(found === lastRef.current.code && now - lastRef.current.at < 4000)) {
            lastRef.current = { code: found, at: now };
            submit(found);
          }
        } catch (err) { /* bingkai belum siap */ }
        loopRef.current = window.setTimeout(tick, 150);
      };
      tick();
    } catch (err) {
      setCamError('Kamera tidak dapat dibuka. Izinkan akses kamera di peramban, atau ketik kode e-tiket.');
      stopCam();
    }
  }

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">{title}</h2>
          <p className="card-desc">Pindai QR E-Tiket PIC, atau ketik kodenya.</p>
        </div>
      </div>

      <div className="sc-grid">
        <div className="sc-cam">
          <div className={`sc-video ${camOn ? 'is-on' : ''}`}>
            <video ref={videoRef} playsInline muted />
            {!camOn ? (
              <div className="sc-placeholder">
                {supported
                  ? 'Tekan "Nyalakan kamera" lalu arahkan ke QR E-Tiket PIC.'
                  : 'Kamera tidak tersedia di peramban ini (halaman harus dibuka lewat https atau localhost). Ketik kode pemesanan E-Tiket PIC di samping.'}
              </div>
            ) : <div className="sc-frame" aria-hidden="true" />}
          </div>
          {supported ? (
            camOn
              ? <button type="button" className="btn btn-ghost btn-block" onClick={stopCam}>Matikan kamera</button>
              : <button type="button" className="btn btn-primary btn-block" onClick={startCam}>Nyalakan kamera</button>
          ) : null}
          {camError ? <div className="alert alert-error" style={{ marginTop: 8 }}>{camError}</div> : null}
        </div>

        <div className="sc-side">
          <form className="sc-manual" onSubmit={(e) => { e.preventDefault(); submit(code); }}>
            <label className="label" htmlFor="sc-code">Ketik kode pemesanan E-Tiket PIC</label>
            <div className="sc-manual-row">
              <input
                id="sc-code"
                className="input et-mono"
                placeholder="Mis. TK-261206-ABCDEF atau 8XF9AN6V3W"
                value={code}
                autoComplete="off"
                onChange={(e) => setCode(e.target.value.toUpperCase())}
              />
              <button type="submit" className="btn btn-primary" disabled={busy || code.replace(/\s/g, '').length < 6}>Cek &amp; Arahkan</button>
            </div>
          </form>

          {result ? (() => {
            const meta = scanMeta(result);
            const parts = result.ticket ? (result.ticket.participants || []) : [];
            const checkedInCount = parts.filter((p) => p.checkedInAt).length;
            return (
              <div className={`sc-result is-${result.tone}`} role="status">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span
                    aria-hidden="true"
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: '50%',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 800,
                      fontSize: 16,
                      background: result.tone === 'ok' ? '#dcfce7' : result.tone === 'warn' ? '#fef3c7' : '#fee2e2',
                      color: result.tone === 'ok' ? '#166534' : result.tone === 'warn' ? '#92400e' : '#991b1b',
                      flexShrink: 0,
                    }}
                  >
                    <ShellIcon name={result.tone === 'ok' ? 'check' : result.tone === 'warn' ? 'shield' : 'close'} size={18} />
                  </span>
                  <div>
                    <strong style={{ display: 'block' }}>{meta.title}</strong>
                    <div style={{ fontSize: 12.5, opacity: 0.9 }}>{result.text}</div>
                  </div>
                </div>
                <p style={{ marginTop: 8, fontSize: 12.5, opacity: 0.85 }}>{meta.next}</p>

                {result.mode === 'pic' && result.ticket ? (
                  <>
                    <dl>
                      {result.ticket.institutionName ? (
                        <div><dt>Instansi / Rombongan</dt><dd>{result.ticket.institutionName}</dd></div>
                      ) : null}
                      <div><dt>PIC / Pemesan</dt><dd>{result.ticket.buyerName}</dd></div>
                      <div><dt>Kode PIC</dt><dd className="et-mono">{result.ticket.ticketCode}</dd></div>
                      <div><dt>Tanggal &amp; Sesi</dt><dd>{result.ticket.visitDate} · {String(result.ticket.startTime || '').slice(0, 5)}</dd></div>
                      <div><dt>Hadir</dt><dd>{checkedInCount} / {parts.length} anak</dd></div>
                    </dl>
                    <div className="sc-journey" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {onOpenRoster ? (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { stopCam(); onOpenRoster(result.ticket.ticketCode); }}>
                          Lihat daftar peserta
                        </button>
                      ) : null}
                    </div>
                  </>
                ) : null}


              </div>
            );
          })() : null}

          {history.length ? (
            <div className="sc-history">
              <h3>Pindaian terakhir</h3>
              <ul>
                {history.map((h, i) => (
                  <li key={i} className={`is-${h.tone}`}>
                    <span>{timeOf(h.at)}</span>
                    <strong>{h.name}</strong>
                    <small>{h.type}</small>
                    <em>{h.text}</em>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
