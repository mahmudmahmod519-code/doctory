const router = require('express').Router();

const auth = require('../../middleware/auth');
const roles = require('../../middleware/roles');
const catchError = require('../../utils/catchError');
const controller = require('../../logicModels/BookingItem/BookingItem.controller');

// GET /api/booking-items
// List booking items. Patients only receive their own items; doctors only
// receive the items of their own sessions; admins can see everything.
// Query: booking_id, user_id (admin), status, type, doctor_id, date_from,
// date_to, q, page, limit, sort, order, include_deleted (admin).
router.get('/', auth, roles('patient', 'doctor', 'admin'), catchError(controller.listBookingItems));

// POST /api/booking-items
// Add a patient to a booking session (create a queue entry).
// Body: { booking_id, user_id, queue_number, type, patient_name, patient_phone,
// patient_age, patient_address, status, work_id, service_type,
// visit_reason_category, problem_description, chronic_conditions, consent }.
// Returns 400 on validation errors and 409 when the session is full or the
// queue number / patient already exists in the session.
router.post('/', auth, roles('patient', 'doctor', 'admin'), catchError(controller.createBookingItem));

// GET /api/booking-items/:id
// Get one booking item. Returns 404 when the item does not exist or is not
// visible to the caller.
router.get('/:id', auth, roles('patient', 'doctor', 'admin'), catchError(controller.getBookingItem));

// PATCH /api/booking-items/:id/complete
// Complete an accepted consultation and record the real outcome.
// Body: { actual_started_at, actual_ended_at, actual_duration_minutes,
// no_show, report_description, medicines }.
// Returns 409 when the item is not in the accepted state.
router.patch('/:id/complete', auth, roles('doctor', 'admin'), catchError(controller.completeBookingItem));

// PATCH /api/booking-items/:id/no-show
// Mark a patient as a no-show (cancelled + no_show = true) and notify the
// next waiting patient.
// Body: { reason } (optional, max 500 characters).
router.patch('/:id/no-show', auth, roles('doctor', 'admin'), catchError(controller.markBookingItemNoShow));

// PATCH /api/booking-items/:id/restore
// Restore a soft-deleted booking item. Returns 409 when the parent session
// is cancelled or already full, or when the queue number is taken.
router.patch('/:id/restore', auth, roles('admin'), catchError(controller.restoreBookingItem));

// PATCH /api/booking-items/:id
// Update a patient entry inside a booking session.
// Body: { status, queue_number }.
// queue_number must stay unique inside the session; completing an item also
// records completed_at and the actual duration.
router.patch('/:id', auth, roles('doctor', 'admin'), catchError(controller.updateBookingItem));

// DELETE /api/booking-items/:id
// Soft delete a patient entry from a booking session (admin only).
// The item moves to the "removed" group of the waiting list without losing
// its historical record.
router.delete('/:id', auth, roles('admin'), catchError(controller.deleteBookingItem));

module.exports = router;
