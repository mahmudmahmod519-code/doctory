const router = require('express').Router();
const auth = require('../../middleware/auth');
const roles = require('../../middleware/roles');
const validate = require('../../middleware/validate');
const controller = require('../../logicModels/patient/patient.controller.js');

router.use(auth, roles('patient'));

// Dashboard
router.get('/dashboard', controller.getDashboard);

// Bookings
router.get('/bookings', controller.getBookings);
router.get('/bookings/:id', controller.getBookingById);
router.post('/bookings', validate(controller.schemas.createBooking), controller.createBooking);
router.patch('/bookings/:id/cancel', validate(controller.schemas.cancelBooking), controller.cancelBooking);
router.patch('/bookings/:id/reschedule', validate(controller.schemas.rescheduleBooking), controller.rescheduleBooking);

// Medical History
router.get('/medical-history', controller.getMedicalHistory);
router.post('/medical-history/:section', controller.addMedicalHistoryEntry);
router.patch('/medical-history/:section/:entryId', controller.updateMedicalHistoryEntry);
router.delete('/medical-history/:section/:entryId', controller.deleteMedicalHistoryEntry);

// Reports & Reviews
router.get('/reports', controller.getReports);
router.get('/reports/:id', controller.getReportById);
router.get('/reviews', controller.getReviews);
router.post('/reviews', validate(controller.schemas.createReview), controller.createReview);

// Queue & Turn Management (keep /queue/current before /queue/:bookingItemId)
router.get('/queue/current', controller.getCurrentQueue);
router.get('/queue/:bookingItemId', controller.getQueueStatus);
router.patch('/queue/:bookingItemId/confirm', controller.confirmQueueTurn);
router.patch('/queue/:bookingItemId/decline', validate(controller.schemas.declineQueue), controller.declineQueueTurn);

module.exports = router;
