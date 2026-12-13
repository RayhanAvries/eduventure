/**
 * Tabel tanpa geser kanan-kiri.
 *
 * Setiap sel diberi `data-label` dari judul kolomnya. Di layar sempit, CSS
 * (styles/superapp.css) menampilkan setiap baris sebagai kartu: "Judul: isi",
 * sehingga tabel lebar tetap terbaca tanpa menggeser ke samping.
 */
function labelTable(table) {
  if (table.classList.contains('no-stack')) return; // tabel kecil yang sudah muat di HP
  const head = table.tHead && table.tHead.rows[table.tHead.rows.length - 1];
  if (!head) return;
  const labels = [];
  for (const th of head.cells) {
    const text = (th.innerText || th.textContent || '').replace(/\s+/g, ' ').trim();
    for (let i = 0; i < (th.colSpan || 1); i += 1) labels.push(text);
  }
  for (const body of table.tBodies) {
    for (const row of body.rows) {
      let col = 0;
      for (const cell of row.cells) {
        const label = labels[col] || '';
        if (cell.getAttribute('data-label') !== label) cell.setAttribute('data-label', label);
        col += cell.colSpan || 1;
      }
    }
  }
  table.classList.add('is-stackable');
}

let queued = false;
function run() {
  queued = false;
  document.querySelectorAll('table').forEach(labelTable);
}
function queue() {
  if (queued) return;
  queued = true;
  window.requestAnimationFrame(run);
}

export function startStackTables() {
  if (typeof window === 'undefined' || !window.MutationObserver) return;
  queue();
  new MutationObserver(queue).observe(document.body, { childList: true, subtree: true });
}
