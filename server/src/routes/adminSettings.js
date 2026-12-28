const express = require('express');
const { requireAuth, requireAdmin } = require('../auth');
const { normalizeGrowthAcademyUrl, getGrowthAcademyUrl, saveGrowthAcademyUrl } = require('../services/settings');
const { sourceHealth } = require('../services/research');

const router = express.Router();
router.use(requireAuth, requireAdmin);

router.get('/', async (req, res, next) => {
  try {
    return res.json({ success: true, settings: { growthAcademyUrl: await getGrowthAcademyUrl() } });
  } catch (error) { next(error); }
});

// Which research sources have their keys set and how each one last went. Only admins see this; members only see findings.
router.get('/research', (req, res) => res.json({ success: true, sources: sourceHealth() }));

router.put('/', async (req, res, next) => {
  try {
    const { url, error } = normalizeGrowthAcademyUrl(req.body?.growthAcademyUrl);
    if (error) return res.status(400).json({ success: false, error, requestId: req.requestId });
    await saveGrowthAcademyUrl(url, req.adminUser._id);
    return res.json({ success: true, settings: { growthAcademyUrl: url } });
  } catch (error) { next(error); }
});

module.exports = router;
