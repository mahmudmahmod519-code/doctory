// ==========================================
// MODULE: BOOKING ITEM
// Mounted in routes/index.js as:
//   app.use('/', require('./BookingItem/index.js'))
// Internal mounting:
//   router.use('/api/booking-items', require('./BookingItem.apis.js'));
// Authentication: auth middleware (JWT via 'session_token' cookie)
// Roles: patient for confirm / decline, doctor for the clinical actions,
// admin for the full control.
// ==========================================

const router = require('express').Router();

router.use('/api/booking-items', require('./BookingItem.apis.js'));

module.exports = router;
