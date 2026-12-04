const router = require('express').Router();
const Joi = require('joi');
const auth = require('../../middleware/auth');
const roles = require('../../middleware/roles');
const validate = require('../../middleware/validate');
const controller = require('../../logicModels/patient/patient.controller.js');

const createBookingSchema = Joi.object({
    portfolio_id: Joi.string().trim().required(),
    type: Joi.string().valid('booking', 'consulting').required(),
    appointment_date: Joi.date().iso().required(),
    appointment_time: Joi.string().pattern(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/).required()
});

const cancelBookingSchema = Joi.object({
    id: Joi.string().required(),
    reason: Joi.string().trim().max(500).optional()
});

const rescheduleBookingSchema = Joi.object({
    id: Joi.string().required(),
    appointment_date: Joi.date().iso().required(),
    appointment_time: Joi.string().pattern(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/).required()
});

const createReviewSchema = Joi.object({
    portfolio_id: Joi.string().trim().required(),
    booking_item_id: Joi.string().trim().required(),
    rating: Joi.number().integer().min(1).max(5).required(),
    feedback: Joi.string().trim().max(1000).optional()
});

const declineQueueSchema = Joi.object({
    bookingItemId: Joi.string().required(),
    reason: Joi.string().trim().max(500).optional()
});

function jsonCatchError(handler) {
    return async (req, res) => {
        try {
            await handler(req, res);
        } catch (err) {
            console.error('Patient API error:', err);
            if (!res.headersSent) {
                res.status(500).json({
                    status: 'error',
                    message: 'حدث خطأ في الخادم'
                });
            }
        }
    };
}

router.use(auth, roles('patient'));

// Dashboard
router.get('/dashboard', jsonCatchError(controller.getDashboard));

// Bookings
router.get('/bookings', jsonCatchError(controller.getBookings));
router.get('/bookings/:id', jsonCatchError(controller.getBookingById));
router.post('/bookings', validate(createBookingSchema), jsonCatchError(controller.createBooking));
router.patch('/bookings/:id/cancel', validate(cancelBookingSchema), jsonCatchError(controller.cancelBooking));
router.patch('/bookings/:id/reschedule', validate(rescheduleBookingSchema), jsonCatchError(controller.rescheduleBooking));

// Medical History
router.get('/medical-history', jsonCatchError(controller.getMedicalHistory));
router.post('/medical-history/:section', jsonCatchError(controller.addMedicalHistoryEntry));
router.patch('/medical-history/:section/:entryId', jsonCatchError(controller.updateMedicalHistoryEntry));
router.delete('/medical-history/:section/:entryId', jsonCatchError(controller.deleteMedicalHistoryEntry));

// Reports & Reviews
router.get('/reports', jsonCatchError(controller.getReports));
router.get('/reports/:id', jsonCatchError(controller.getReportById));
router.get('/reviews', jsonCatchError(controller.getReviews));
router.post('/reviews', validate(createReviewSchema), jsonCatchError(controller.createReview));

// Queue & Turn Management (register /queue/current before /queue/:bookingItemId)
router.get('/queue/current', jsonCatchError(controller.getCurrentQueue));
router.get('/queue/:bookingItemId', jsonCatchError(controller.getQueueStatus));
router.patch('/queue/:bookingItemId/confirm', jsonCatchError(controller.confirmQueueTurn));
router.patch('/queue/:bookingItemId/decline', validate(declineQueueSchema), jsonCatchError(controller.declineQueueTurn));

module.exports = router;
