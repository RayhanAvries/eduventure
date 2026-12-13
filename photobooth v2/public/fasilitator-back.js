/**
 * Tombol "Kembali ke Fasilitator".
 * Alamat portal dikirim lewat ?balik= saat photobooth dibuka dari akun
 * fasilitator, lalu diingat di komputer ini.
 */
(function () {
  const KEY = 'kv-booth-back';
  const valid = (value) => {
    try {
      const url = new URL(value);
      return /^https?:$/.test(url.protocol) && url.pathname.startsWith('/fasilitator') ? url.href : '';
    } catch (e) {
      return '';
    }
  };
  let target = valid(new URLSearchParams(window.location.search).get('balik'));
  try {
    if (target) localStorage.setItem(KEY, target);
    else target = valid(localStorage.getItem(KEY));
  } catch (e) { /* abaikan */ }
  if (!target) target = `${window.location.protocol}//${window.location.hostname}:5173/fasilitator/photobooth`;
  document.querySelectorAll('[data-back-fasilitator]').forEach((a) => { a.href = target; });
})();
