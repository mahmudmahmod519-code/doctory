const mongoose = require('mongoose');
const BookingItem = require('../../models/BookingItem.entity.js');
const Booking = require('../../models/Booking.entity.js');

const DEFAULT_DURATION_MINUTES = 20;
const WAITING_STATUSES = ['pending', 'accepted'];

// Uses only stored predictions; the prediction model is never called here.
async function getQueueState(item) {
    const sessionItems = await BookingItem.find({ booking_id: item.booking_id, deleted_at: null })
        .select('queue_number status no_show prediction')
        .sort({ queue_number: 1 })
        .lean();

    const isWaiting = WAITING_STATUSES.includes(item.status) && !item.deleted_at;
    const before = sessionItems.filter((other) => other.queue_number < item.queue_number);
    const ahead = isWaiting ? before.filter((other) => WAITING_STATUSES.includes(other.status)) : [];
    const served = before.filter((other) => other.status === 'completed' || other.no_show).length;

    // Number being served: the first accepted item still in the queue.
    const current = sessionItems.find((other) => other.status === 'accepted');

    const estimatedWait = ahead.reduce(
        (total, other) => total + (other.prediction?.predicted_duration_minutes ?? DEFAULT_DURATION_MINUTES),
        0
    );

    let progress = 0;
    if (item.status === 'completed') {
        progress = 100;
    } else if (isWaiting) {
        progress = served + ahead.length ? Math.round((served / (served + ahead.length)) * 100) : 100;
    }

    return {
        status: item.status,
        queueNumber: item.queue_number,
        currentNumber: current ? current.queue_number : null,
        patientsAhead: ahead.length,
        estimatedWaitMinutes: Math.round(estimatedWait),
        progress
    };
}

// GET /patient/queue/:bookingItemId
exports.renderWaitingQueue = async (req, res) => {
    try {
        const { bookingItemId } = req.params;

        if (!req.user) {
            return res.status(401).send('يجب تسجيل الدخول أولاً');
        }
        if (req.user.role !== 'patient') {
            return res.status(403).send('هذه الصفحة متاحة للمرضى فقط');
        }
        if (!mongoose.Types.ObjectId.isValid(bookingItemId)) {
            return res.status(404).send('عنصر الحجز غير موجود');
        }

        const item = await BookingItem.findById(bookingItemId).lean();

        // Same 404 for missing and not owned, so other bookings are not revealed.
        if (!item || item.deleted_at || String(item.user_id) !== String(req.user._id)) {
            return res.status(404).send('عنصر الحجز غير موجود');
        }

        const booking = await Booking.findById(item.booking_id).lean();
        if (!booking || booking.deleted_at) {
            return res.status(404).send('الجلسة غير موجودة');
        }

        return res.render('patient/waiting-queue', {
            user: req.user,
            item,
            booking,
            queue: await getQueueState(item)
        });
    } catch (error) {
        console.error('renderWaitingQueue error:', error);
        return res.status(500).send('حدث خطأ في الخادم');
    }
};

// Shared with the queue API, so the page and its refresh show the same numbers.
exports.getQueueState = getQueueState;