const config = require('../config');
const venue = require('../services/venue_client');
const managementService = require('../services/avries.service');

/**
 * MetaController - Identitas portal, venue, dan kesehatan.
 *
 * Frontend membaca endpoint ini saat memuat agar branding dan nama venue
 * selalu dinamis. Mengganti venue tidak memerlukan build ulang frontend.
 */

/** GET /api/v1/meta */
function meta(req, res) {
  res.json({
    success: true,
    data: {
      version: config.version,
      contract: config.contract,
      features: {
        registration: 'text-input (nama sekolah diketik, dibuat otomatis)',
        booking: 'portal',
      },
      brand: config.brand,
      // Platform administrasi Kidversa: branding, 4 layanan, 6 tahap alur layanan.
      management: managementService.metaPayload(),
      venue: venue.describe(),
      venues: venue.listVenues(),
      limits: {
        maxUploadMb: config.portal.maxUploadMb,
        accessCodePrefix: config.accessCode.prefix,
      },
    },
  });
}

/** GET /api/v1/health */
async function health(req, res) {
  const venueHealth = await venue.health();
  const degraded = !venueHealth.ok;
  res.json({
    success: true,
    status: degraded ? 'degraded' : 'ok',
    service: config.serviceName,
    version: config.version,
    contract: config.contract,
    env: config.env,
    brand: config.brand.name,
    dependencies: {
      venue: venueHealth,
    },
  });
}

module.exports = { meta, health };
