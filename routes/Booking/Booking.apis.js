const router = require('express').Router();

const auth = require('../../middleware/auth');
const roles = require('../../middleware/roles');
const catchError = require('../../utils/catchError');
const controller = require('../../logicModels/Booking/Booking.controller');

// GET /api/bookings
// List booking sessions with filters (type, status, doctor_id, date range),
// pagination and optional include_deleted. Available to patient, doctor and admin.
router.get('/', auth, roles('patient', 'doctor', 'admin'), catchError(controller.listBookings));

// GET /api/bookings/slots
// List the available time slots of a doctor for a given date.
// Must be declared before /:id so "slots" is not treated as a session id.
router.get('/slots', auth, roles('patient', 'doctor', 'admin'), catchError(controller.getAvailableSlots));

// GET /api/bookings/:id/items
// List the booking items of one session (doctor owner or admin).
router.get('/:id/items', auth, roles('doctor', 'admin'), catchError(controller.getBookingItems));

// GET /api/bookings/:id
// Get one booking session with its items (owner doctor, session patient or admin).
router.get('/:id', auth, roles('patient', 'doctor', 'admin'), catchError(controller.getBookingById));

// POST /api/bookings
// Create a new booking session for a doctor portfolio (doctor owner or admin).
router.post('/', auth, roles('doctor', 'admin'), catchError(controller.createBooking));

// PATCH /api/bookings/:id
// Update a session's status, capacity, date or time (doctor owner or admin).
router.patch('/:id', auth, roles('doctor', 'admin'), catchError(controller.updateBooking));

// DELETE /api/bookings/:id
// Soft delete a booking session (admin only).
router.delete('/:id', auth, roles('admin'), catchError(controller.deleteBooking));

module.exports = router;
