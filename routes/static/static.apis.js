const router = require('express').Router();
const validate = require('../../middleware/validate');
const controller = require('../../logicModels/static/static.controller.js');

router.post('/contact', validate(controller.contactSchema), controller.contactRateLimiter, controller.postContact);
router.get('/public/stats', controller.getPublicStats);

module.exports = router;
