/**
 * store-smoke.js - uji Toko Kidversa: identitas pembeli, logout, produk add-on
 * kunjungan (wisata & School Visit), dan pesanan "diserahkan saat kunjungan".
 *
 * Jalankan terhadap server UJI:
 *   PORT=3199 PORTAL_DB_PATH=<salinan.sqlite> node server.js
 *   node scripts/store-smoke.js
 */
const BASE = (process.env.SMOKE_BASE || 'http://127.0.0.1:3199/api/v1').replace(/\/+$/, '');
const ADMIN_KEY = process.env.SMOKE_ADMIN_KEY || 'kidversa-admin-2026';

let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) { passed += 1; console.log(`  OK  ${name}`); } else { failed += 1; console.log(`  FAIL ${name}${detail ? ` - ${detail}` : ''}`); }
}

/** Toples cookie sederhana: menyimpan dan menghapus cookie seperti peramban. */
function jar() {
  const store = new Map();
  return {
    header() { return [...store.entries()].map(([k, v]) => `${k}=${v}`).join('; '); },
    absorb(res) {
      const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
      for (const c of list) {
        const [pair, ...attrs] = c.split(';');
        const idx = pair.indexOf('=');
        const k = pair.slice(0, idx).trim();
        const v = pair.slice(idx + 1).trim();
        const expired = attrs.some((a) => /expires=Thu, 01 Jan 1970/i.test(a)) || v === '';
        if (expired) store.delete(k); else store.set(k, v);
      }
    },
    has(k) { return store.has(k); },
  };
}

async function req(path, { method = 'GET', body, headers = {}, cookies = null } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cookies ? { Cookie: cookies.header() } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (cookies) cookies.absorb(res);
  const text = await res.text();
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch (e) { payload = { raw: text }; }
  return { status: res.status, payload };
}
const brief = (r) => `HTTP ${r.status} ${JSON.stringify(r.payload).slice(0, 200)}`;

async function main() {
  const stamp = Date.now().toString(36).toUpperCase();
  const admin = { 'x-admin-key': ADMIN_KEY };
  console.log(`SMOKE TEST - Toko Kidversa (${BASE})`);

  console.log('\n1. Admin mengatur produk add-on');
  const item = await req('/admin/teacher-member/merchandise', {
    method: 'POST', headers: admin,
    body: { name: `Kaos Petualang ${stamp}`, price: 45000, stock: 20, category: 'Atribut', addonContexts: ['wisata', 'school_visit'], addonNote: 'Dibagikan saat kunjungan' },
  });
  check('produk dibuat dengan konteks add-on', item.status === 201 && item.payload.data.item.addonContexts.length === 2, brief(item));
  const itemId = item.payload.data.item.id;
  const plain = await req('/admin/teacher-member/merchandise', {
    method: 'POST', headers: admin, body: { name: `Buku Biasa ${stamp}`, price: 30000, stock: 5 },
  });
  const plainId = plain.payload.data.item.id;
  const upd = await req(`/admin/teacher-member/merchandise/${itemId}`, { method: 'PUT', headers: admin, body: { addonContexts: ['wisata'] } });
  check('konteks add-on bisa diubah', upd.status === 200 && JSON.stringify(upd.payload.data.item.addonContexts) === '["wisata"]', brief(upd));
  await req(`/admin/teacher-member/merchandise/${itemId}`, { method: 'PUT', headers: admin, body: { addonContexts: ['wisata', 'school_visit'] } });

  const ad = await req('/store/addons?context=wisata');
  check('daftar add-on wisata memuat produk', ad.status === 200 && ad.payload.data.items.some((i) => i.id === itemId)
    && !ad.payload.data.items.some((i) => i.id === plainId), brief(ad));
  const noCtx = await req('/store/addons');
  check('add-on tanpa konteks ditolak', noCtx.status === 400);

  console.log('\n2. Pesanan diserahkan saat kunjungan');
  const bank = ad.payload.data.bankAccounts[0];
  const guest = jar();
  const pickup = await req('/store/orders', {
    method: 'POST', cookies: guest,
    body: {
      items: [{ itemId, qty: 2 }], payment_method: bank && bank.code, recipient_name: 'Ibu Uji', recipient_phone: '081200000000',
      fulfillment: 'pickup_visit', context: { type: 'wisata', ref: 'PO-UJI', label: 'Paket Keluarga - Wisata Uji', date: '2026-12-10' },
    },
  });
  check('pesanan add-on tanpa alamat', pickup.status === 201 && pickup.payload.data.order.fulfillment === 'pickup_visit'
    && pickup.payload.data.order.context.label.includes('Wisata Uji'), brief(pickup));
  const wrong = await req('/store/orders', {
    method: 'POST', cookies: guest,
    body: { items: [{ itemId: plainId, qty: 1 }], payment_method: bank && bank.code, recipient_name: 'Ibu Uji', fulfillment: 'pickup_visit', context: { type: 'wisata', label: 'X' } },
  });
  check('produk non-add-on ditolak untuk kunjungan', wrong.status === 400, brief(wrong));
  const ship = await req('/store/orders', {
    method: 'POST', cookies: guest,
    body: { items: [{ itemId: plainId, qty: 1 }], payment_method: bank && bank.code, recipient_name: 'Ibu Uji', shipping_address: 'Jl. Uji No. 1, Bandung' },
  });
  check('pesanan kirim biasa tetap jalan', ship.status === 201 && ship.payload.data.order.fulfillment === 'shipping', brief(ship));

  console.log('\n3. Identitas & logout');
  check('tamu mendapat cookie toko', guest.has('nn.store.sid'));
  const guestCat = await req('/store/catalog', { cookies: guest });
  check('tamu melihat pesanannya', guestCat.payload.data.orders.length >= 2);
  await req('/store/session/end', { method: 'POST', cookies: guest });
  const afterEnd = await req('/store/catalog', { cookies: guest });
  check('"Bukan Anda?" menghapus identitas tamu', !guest.has('nn.store.sid') && afterEnd.payload.data.orders.length === 0, brief(afterEnd));

  const school = await req('/auth/register-school', { method: 'POST', body: { school_name: `SDN Toko ${stamp}`, city: 'Bandung', education_level: 'SD', headmaster_name: 'Kepala' } });
  const t = jar();
  const reg = await req('/auth/register', {
    method: 'POST', cookies: t,
    body: { name: 'Guru Toko', email: `guru.toko.${stamp.toLowerCase()}@example.com`, password: 'rahasia123', school_code: school.payload.data.codes.schoolCode },
  });
  check('guru terdaftar', reg.status === 201, brief(reg));
  await req('/facilitator/dashboard', { cookies: t });
  const asTeacher = await req('/store/catalog', { cookies: t });
  check('guru tercatat sebagai Guru', asTeacher.payload.data.buyer.role === 'guru', JSON.stringify(asTeacher.payload.data.buyer));
  // Simulasikan cookie fasilitator lama yang tertinggal.
  const fac = await req('/facilitator/me', { cookies: t });
  await req('/auth/logout', { method: 'POST', body: {}, cookies: t });
  const after = await req('/store/catalog', { cookies: t });
  check('setelah logout guru, toko kembali Umum', after.payload.data.buyer.role === 'umum' && !after.payload.data.buyer.isAuthenticated,
    `${JSON.stringify(after.payload.data.buyer)} fac=${fac.status}`);
  check('cookie fasilitator ikut terhapus', !t.has('nn.facilitator.sid'));

  console.log(`\nHasil: ${passed} OK, ${failed} gagal`);
  if (failed) process.exit(1);
}

main().catch((err) => { console.error(err); process.exit(1); });
