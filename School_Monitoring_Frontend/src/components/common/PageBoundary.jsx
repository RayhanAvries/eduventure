import React, { Suspense } from 'react';

/** Kerangka ringan selagi halaman dimuat, agar layar tidak pernah kosong. */
function PageLoading() {
  return (
    <main className="page" aria-busy="true" aria-label="Memuat halaman">
      <div className="skeleton" style={{ height: 28, width: '55%' }} />
      <div className="skeleton" style={{ height: 120, marginTop: 12 }} />
      <div className="skeleton" style={{ height: 80, marginTop: 12 }} />
    </main>
  );
}

const RELOAD_KEY = 'kidversa.reload-once';

/** Bila halaman gagal dimuat atau galat, tampilkan tombol muat ulang, bukan layar putih. */
class ErrorCatcher extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    // Berkas halaman lama sudah diganti (versi baru) atau sinyal putus: coba sekali lagi.
    if (/dynamically imported module|Importing a module script failed|Loading chunk/i.test(String(error && error.message))) {
      try {
        const last = Number(window.sessionStorage.getItem(RELOAD_KEY) || 0);
        if (Date.now() - last > 15000) {
          window.sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
          window.location.reload();
        }
      } catch (err) { /* penyimpanan diblokir */ }
    }
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="page" style={{ maxWidth: 520 }}>
        <section className="card">
          <h2 className="card-title">Halaman gagal dimuat</h2>
          <p className="card-desc">Periksa sinyal Anda, lalu coba lagi.</p>
          <button type="button" className="btn btn-primary" style={{ marginTop: 14 }} onClick={() => window.location.reload()}>Muat ulang</button>
        </section>
      </main>
    );
  }
}

export default function PageBoundary({ children }) {
  return (
    <ErrorCatcher>
      <Suspense fallback={<PageLoading />}>{children}</Suspense>
    </ErrorCatcher>
  );
}
