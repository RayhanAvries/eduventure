const { getDatabase } = require('../models/database');
const venueModel = require('../models/venue.model');
const teacherTraining = require('../models/teacher-training.model');
const facilitatorJobs = require('../models/facilitator-jobs.model');
const regionsData = require('../data/indonesia-regions');
const { todayLocal } = require('../utils/cert-validity');

/**
 * Titik peta Portal Fasilitator: tempat wisata dan sekolah tujuan School Visit.
 *
 * Nama & alamat sekolah hanya dibuka untuk tugas milik fasilitator sendiri, atau
 * tugas terbuka bila sertifikat School Visit-nya masih berlaku. Selain itu hanya
 * ringkasan per kota.
 */

function point(lat, lng) {
  const a = Number(lat);
  const b = Number(lng);
  return lat !== null && lat !== undefined && lng !== null && lng !== undefined && Number.isFinite(a) && Number.isFinite(b)
    ? { lat: a, lng: b }
    : null;
}

function cityPoint(city, venues) {
  const name = String(city || '').trim();
  if (!name) return null;
  const sameCity = venues.find((v) => String(v.city || '').trim().toLowerCase() === name.toLowerCase() && point(v.latitude, v.longitude));
  if (sameCity) return point(sameCity.latitude, sameCity.longitude);
  const region = regionsData.findRegion(name, '');
  return region ? point(region.lat, region.lng) : null;
}

function mapFor(teacher) {
  const db = getDatabase();
  const today = todayLocal();
  const venues = venueModel.listVenues({ status: 'active' });
  const certRows = facilitatorJobs.certifiedRows(teacher.id);
  const svCertified = teacherTraining.isSvCertified(teacher.id);

  const places = venues.map((v) => {
    const certified = certRows.some((r) => Number(r.venue_id) === Number(v.id) || Number(r.placement_venue_id) === Number(v.id));
    const at = point(v.latitude, v.longitude);
    return {
      key: `venue-${v.id}`,
      type: 'venue',
      name: v.name,
      detail: [v.kind, v.city].filter(Boolean).join(' · '),
      address: v.address || [v.name, v.city].filter(Boolean).join(', '),
      tag: certified ? 'Anda bersertifikat' : 'Tempat wisata',
      mine: certified,
      date: null,
      approx: false,
      ...(at || { lat: null, lng: null }),
    };
  });

  const rows = db.prepare(`
    SELECT v.id, v.school_name, v.school_address, v.city, v.status, v.payment_status, v.participants,
           v.preferred_date, v.scheduled_date, v.scheduled_time, v.preferred_time, v.assigned_teacher_id,
           v.school_latitude, v.school_longitude, p.title AS program_title,
           EXISTS (SELECT 1 FROM portal_facilitator_calls c WHERE c.source_type = 'school_visit'
                     AND c.source_id = v.id AND c.teacher_id = ? AND c.status IN ('pending', 'hadir')) AS in_team
    FROM portal_school_visits v
    LEFT JOIN portal_school_visit_programs p ON p.id = v.program_id
    WHERE v.status IN ('submitted', 'approved')
      AND COALESCE(v.scheduled_date, v.preferred_date) >= ?
    ORDER BY COALESCE(v.scheduled_date, v.preferred_date)
  `).all(teacher.id, today);
  const openIds = new Set(svCertified ? facilitatorJobs.openVisitRows().map((v) => v.id) : []);

  const byCity = new Map();
  for (const v of rows) {
    const mine = Number(v.assigned_teacher_id) === Number(teacher.id) || Boolean(v.in_team);
    const date = v.scheduled_date || v.preferred_date;
    if (!mine && !openIds.has(v.id)) {
      const key = String(v.city || '').trim();
      if (key && !v.assigned_teacher_id) byCity.set(key, [...(byCity.get(key) || []), date]);
      continue;
    }
    const exact = point(v.school_latitude, v.school_longitude);
    const at = exact || cityPoint(v.city, venues);
    places.push({
      key: `visit-${v.id}`,
      type: 'visit',
      name: v.school_name,
      detail: [v.program_title, v.participants ? `${v.participants} anak` : null].filter(Boolean).join(' · '),
      address: [v.school_address, v.city].filter(Boolean).join(', ') || v.school_name,
      tag: mine ? 'Tugas Anda' : 'Tugas terbuka',
      mine,
      date,
      time: v.scheduled_time || v.preferred_time || '',
      approx: !exact,
      ...(at || { lat: null, lng: null }),
    });
  }

  for (const [city, dates] of byCity) {
    const at = cityPoint(city, venues);
    places.push({
      key: `city-${city}`,
      type: 'visit',
      name: `Sekolah di ${city}`,
      detail: `${dates.length} permintaan School Visit`,
      address: city,
      tag: 'Menunggu',
      mine: false,
      date: dates.sort()[0],
      approx: true,
      ...(at || { lat: null, lng: null }),
    });
  }

  return { places, schoolVisitCertified: svCertified };
}

module.exports = { mapFor };
