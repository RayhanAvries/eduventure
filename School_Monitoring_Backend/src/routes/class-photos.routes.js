const express = require('express');
const classPhotos = require('../services/class-photos.service');
const { requireTeacher } = require('../middleware/auth');

/** Foto photobooth untuk guru kelas (/api/v1/class-photos). */
const router = express.Router();

router.use(requireTeacher);

router.get('/', (req, res, next) => {
  try {
    res.json({ success: true, data: { visits: classPhotos.listFor(req.teacher.id) } });
  } catch (err) {
    next(err);
  }
});

router.get('/:type/:id.zip', async (req, res, next) => {
  try {
    const type = req.params.type === 'ticket' ? 'ticket' : 'school_visit';
    const sent = await classPhotos.streamZip(res, req.teacher.id, type, req.params.id);
    if (!sent) res.status(404).json({ success: false, code: 'NO_PHOTOS', message: 'Belum ada foto untuk kunjungan ini.' });
  } catch (err) {
    if (res.headersSent) res.destroy();
    else next(err);
  }
});

module.exports = router;
