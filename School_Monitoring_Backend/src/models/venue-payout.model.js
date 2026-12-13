const { getDatabase } = require('./database');

/**
 * Setoran ke pengelola wisata.
 *
 * Semua pembayaran tiket masuk ke rekening Kidversa. Bagian wisata = total tiket
 * lunas x persen bagi hasil (share_pct, diatur admin). Admin mencatat setiap
 * transfer ke pengelola; sisa = bagian wisata - total setoran.
 */
const PAID = "('paid', 'visited')";

function nowIso() { return new Date().toISOString(); }
function cleanDate(v) {
  const s = String(v || '').trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}
function fail(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

class VenuePayoutModel {
  constructor(db = getDatabase()) { this.db = db; }

  settings(venue) {
    return {
      sharePct: Number(venue.share_pct == null ? 100 : venue.share_pct),
      bankName: venue.payout_bank_name || '',
      accountNumber: venue.payout_account_number || '',
      accountHolder: venue.payout_account_holder || '',
    };
  }

  saveSettings(venueId, body = {}) {
    const pct = Math.round(Number(body.sharePct));
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) throw fail('Bagi hasil wisata harus 0 sampai 100 persen.');
    this.db.prepare(`
      UPDATE portal_venues SET share_pct = ?, payout_bank_name = ?, payout_account_number = ?, payout_account_holder = ?, updated_at = ?
      WHERE id = ?
    `).run(pct, String(body.bankName || '').trim() || null, String(body.accountNumber || '').replace(/[^0-9]/g, '') || null,
      String(body.accountHolder || '').trim() || null, nowIso(), venueId);
  }

  /** Ringkasan uang satu wisata; from/to (YYYY-MM-DD) membatasi daftar & angka periode. */
  summary(venue, { from = null, to = null } = {}) {
    const { sharePct } = this.settings(venue);
    const share = (gross) => Math.round((Number(gross) || 0) * sharePct / 100);
    const all = this.db.prepare(`SELECT COALESCE(SUM(total), 0) AS gross, COUNT(*) AS n FROM portal_tickets WHERE venue_id = ? AND status IN ${PAID}`).get(venue.id);
    const paidOutAll = this.db.prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM portal_venue_payouts WHERE venue_id = ?').get(venue.id).s;

    const range = [];
    const args = [venue.id];
    if (from) { range.push('visit_date >= ?'); args.push(from); }
    if (to) { range.push('visit_date <= ?'); args.push(to); }
    const where = range.length ? ` AND ${range.join(' AND ')}` : '';
    const tickets = this.db.prepare(`
      SELECT id, ticket_code, title, visit_date, participant_count, total, status, buyer_name
      FROM portal_tickets WHERE venue_id = ? AND status IN ${PAID}${where}
      ORDER BY visit_date DESC, id DESC LIMIT 500
    `).all(...args);
    const periodGross = tickets.reduce((sum, t) => sum + (Number(t.total) || 0), 0);

    const pArgs = [venue.id];
    const pRange = [];
    if (from) { pRange.push('transfer_date >= ?'); pArgs.push(from); }
    if (to) { pRange.push('transfer_date <= ?'); pArgs.push(to); }
    const payouts = this.db.prepare(`
      SELECT * FROM portal_venue_payouts WHERE venue_id = ?${pRange.length ? ` AND ${pRange.join(' AND ')}` : ''}
      ORDER BY transfer_date DESC, id DESC
    `).all(...pArgs);

    const venueShareAll = share(all.gross);
    return {
      venue: { id: venue.id, name: venue.name, code: venue.code, city: venue.city || '' },
      settings: this.settings(venue),
      totals: {
        ticketsAll: Number(all.n) || 0,
        grossAll: Number(all.gross) || 0,
        venueShareAll,
        paidOutAll: Number(paidOutAll) || 0,
        balance: venueShareAll - (Number(paidOutAll) || 0),
      },
      period: {
        from, to,
        tickets: tickets.length,
        participants: tickets.reduce((sum, t) => sum + (Number(t.participant_count) || 0), 0),
        gross: periodGross,
        venueShare: share(periodGross),
        paidOut: payouts.reduce((sum, p) => sum + (Number(p.amount) || 0), 0),
      },
      tickets: tickets.map((t) => ({
        id: t.id, code: t.ticket_code, title: t.title, visitDate: t.visit_date,
        participants: t.participant_count, total: t.total, venueShare: share(t.total), status: t.status, buyerName: t.buyer_name,
      })),
      payouts: payouts.map((p) => this.publicPayout(p)),
    };
  }

  publicPayout(p) {
    return {
      id: p.id, venueId: p.venue_id, periodFrom: p.period_from, periodTo: p.period_to, amount: p.amount,
      transferDate: p.transfer_date, reference: p.reference || '', note: p.note || '', createdAt: p.created_at,
    };
  }

  /** Daftar semua wisata dengan saldo yang belum disetor. */
  overview(venues) {
    return venues.map((v) => {
      const s = this.summary(v, { from: '9999-12-31' });
      return { ...s.venue, settings: s.settings, totals: s.totals };
    });
  }

  create(venueId, body = {}, createdBy = 'Admin Kidversa') {
    const amount = Math.round(Number(String(body.amount || '').replace(/[^0-9]/g, '')));
    if (!amount || amount <= 0) throw fail('Isi jumlah setoran.');
    const transferDate = cleanDate(body.transferDate) || new Date().toISOString().slice(0, 10);
    const info = this.db.prepare(`
      INSERT INTO portal_venue_payouts (venue_id, period_from, period_to, amount, transfer_date, reference, note, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(venueId, cleanDate(body.periodFrom), cleanDate(body.periodTo), amount, transferDate,
      String(body.reference || '').trim().slice(0, 80) || null, String(body.note || '').trim().slice(0, 300) || null, createdBy, nowIso());
    return this.publicPayout(this.db.prepare('SELECT * FROM portal_venue_payouts WHERE id = ?').get(info.lastInsertRowid));
  }

  remove(id) {
    const info = this.db.prepare('DELETE FROM portal_venue_payouts WHERE id = ?').run(id);
    if (!info.changes) throw fail('Setoran tidak ditemukan.', 404);
  }
}

module.exports = new VenuePayoutModel();
module.exports.VenuePayoutModel = VenuePayoutModel;
