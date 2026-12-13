const config = require('../config');

/**
 * VenueClient - Satu-satunya pintu portal ke aplikasi wisata (venue).
 *
 * MULTI-VENUE: portal bisa menampilkan beberapa wisata sekaligus
 * (`PORTAL_VENUES`). Setiap fungsi menerima `venueCode` opsional; bila kosong
 * dipakai wisata pertama. Dengan cara ini penambahan wisata baru cukup
 * melalui konfigurasi, tanpa mengubah kode portal.
 *
 * Kontrak yang diharapkan dari setiap venue:
 *   GET  /api/v1/integration/portal/ping
 *   GET  /api/v1/integration/portal/schools
 *   POST /api/v1/integration/portal/schools
 *   GET  /api/v1/integration/portal/sessions
 *   POST /api/v1/integration/portal/apply
 *   GET  /api/v1/integration/portal/reservations/:id
 *
 * Semua permintaan memakai header `x-integration-key`.
 */

class VenueError extends Error {
  constructor(message, statusCode = 502, code = 'VENUE_ERROR') {
    super(message);
    this.name = 'VenueError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

/** Mengambil konfigurasi satu wisata. */
function resolveVenue(venueCode) {
  if (!venueCode) return config.venue;
  return config.venues.find((item) => item.code === venueCode) || config.venue;
}

function describe(venueCode) {
  const venue = resolveVenue(venueCode);
  return {
    code: venue.code,
    name: venue.name,
    kind: venue.kind,
    siteLabel: venue.siteLabel,
    whatsapp: venue.whatsapp || '',
    city: venue.city || null,
    description: venue.description || null,
    baseUrl: venue.baseUrl,
  };
}

function listVenues() {
  return config.venues.map((venue) => describe(venue.code));
}

function hasExternalVenue() {
  return config.venues.length > 0;
}

async function request(venueCode, pathname, options = {}) {
  const venue = resolveVenue(venueCode);
  if (!venue.baseUrl) {
    throw new VenueError(
      'Venue eksternal tidak dikonfigurasi. Gunakan venue lokal melalui /pengelola-wisata.',
      503,
      'VENUE_NOT_CONFIGURED'
    );
  }
  const url = `${venue.baseUrl}${pathname}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), venue.timeoutMs);

  try {
    const response = await fetch(url, {
      method: options.method || 'GET',
      headers: {
        'x-integration-key': venue.integrationKey,
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    const text = await response.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch (err) {
      throw new VenueError(`Venue membalas bukan JSON: ${text.slice(0, 160)}`, 502, 'BAD_RESPONSE');
    }

    if (!response.ok) {
      const message = (body && (body.message || body.error)) || `Venue membalas HTTP ${response.status}.`;
      const code = response.status === 401 ? 'VENUE_UNAUTHORIZED'
        : response.status === 404 ? 'VENUE_NOT_FOUND'
          : response.status === 409 ? 'VENUE_REJECTED'
            : 'VENUE_ERROR';
      throw new VenueError(message, response.status === 401 ? 502 : response.status, code);
    }

    if (body && body.success === false) {
      throw new VenueError(body.message || 'Permintaan ditolak venue.', 409, 'VENUE_REJECTED');
    }

    return body ? body.data : null;
  } catch (err) {
    if (err instanceof VenueError) throw err;
    const reason = err.name === 'AbortError'
      ? `timeout ${venue.timeoutMs} ms`
      : err.message;
    throw new VenueError(
      `Tidak dapat menghubungi ${venue.name}: ${reason}`,
      503,
      'VENUE_DOWN'
    );
  } finally {
    clearTimeout(timer);
  }
}

async function health(venueCode) {
  const described = describe(venueCode);
  if (!described.baseUrl) {
    return {
      ok: true,
      disabled: true,
      ...described,
      detail: { mode: 'local', message: 'Venue eksternal tidak dikonfigurasi; venue lokal aktif melalui /pengelola-wisata.' },
    };
  }
  try {
    const data = await request(venueCode, '/api/v1/integration/portal/ping');
    return { ok: true, ...described, detail: data };
  } catch (err) {
    return { ok: false, ...described, error: err.message, code: err.code };
  }
}

/** Kesehatan seluruh wisata (untuk /health). */
async function healthAll() {
  const list = await Promise.all(config.venues.map((venue) => health(venue.code)));
  return list;
}

async function listSchools(venueCode) {
  if (!hasExternalVenue()) return [];
  const data = await request(venueCode, '/api/v1/integration/portal/schools');
  return data || [];
}

/**
 * Mencari atau membuat sekolah di venue berdasarkan nama yang DIKETIK guru.
 * @returns {Promise<{id:number, name:string, created:boolean}>}
 */
async function ensureSchool(payload, venueCode) {
  return request(venueCode, '/api/v1/integration/portal/schools', {
    method: 'POST',
    body: payload,
  });
}

/** Sesi kunjungan + katalog paket satu wisata. */
async function listSessions(venueCode) {
  const data = await request(venueCode, '/api/v1/integration/portal/sessions');
  return {
    venue: describe(venueCode),
    today: data && data.today ? data.today : null,
    sessions: (data && data.sessions) || [],
    packages: (data && data.packages) || [],
  };
}

/** Mengajukan kunjungan ke wisata terpilih. */
async function applyBooking(payload, venueCode) {
  return request(venueCode, '/api/v1/integration/portal/apply', {
    method: 'POST',
    body: payload,
  });
}

/** Status reservasi terkini (tombol "Perbarui Status"). */
async function getReservationStatus(reservationId, venueCode) {
  const data = await request(
    venueCode,
    `/api/v1/integration/portal/reservations/${encodeURIComponent(reservationId)}`
  );
  return data || {};
}

module.exports = {
  VenueError,
  resolveVenue,
  describe,
  listVenues,
  hasExternalVenue,
  health,
  healthAll,
  listSchools,
  ensureSchool,
  listSessions,
  applyBooking,
  getReservationStatus,
};
