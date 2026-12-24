const router = require('express').Router();

router.use('/api/booking-items', require('./BookingItem.apis.js'));

module.exports = router;
