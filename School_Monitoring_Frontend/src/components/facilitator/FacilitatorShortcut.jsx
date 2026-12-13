import React, { useEffect, useState } from 'react';
import api from '../../api/client.js';
import '../../styles/facilitator.css';

/** Akses cepat fasilitator dari beranda: panggilan, kunjungan kosong, penilaian anak. */
export default function FacilitatorShortcut() {
  const [data, setData] = useState(null);

  useEffect(() => {
    let alive = true;
    api.facilitatorPulse().then((res) => { if (alive) setData(res); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const calls = data ? data.pendingCalls.length : 0;
  const open = data ? data.openJobs.length : 0;
  const assess = data ? data.scheduleCount || 0 : 0;

  return (
    <nav className="fs-card" aria-label="Fasilitator">
      <a className="fs-title" href="/fasilitator">
        <strong>Fasilitator</strong>
        {calls ? <span className="fs-call">{calls} panggilan</span> : <span>Buka</span>}
      </a>
      <a className="fs-tile" href="/fasilitator?tab=kosong">
        <b>{data ? open : '-'}</b>
        <span>Kunjungan kosong</span>
      </a>
      <a className="fs-tile" href="/fasilitator?tab=nilai">
        <b>{data ? assess : '-'}</b>
        <span>Nilai anak</span>
      </a>
    </nav>
  );
}
