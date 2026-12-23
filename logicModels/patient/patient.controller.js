const crypto = require('crypto');
const Joi = require('joi');
const mongoose = require('mongoose');
const Booking = require('../../models/Booking.entity.js');
const BookingItem = require('../../models/BookingItem.entity.js');
const DoctorPortfolio = require('../../models/DoctorPortfolio.entity.js');
const Notification = require('../../models/Notification.entity.js');
const Report = require('../../models/Report.entity.js');
const Review = require('../../models/Review.entity.js');
const config = require('../../config/env-config.js');

function asyncHandler(handler) {
    return async (req, res) => {
        try {
            await handler(req, res);
        } catch (err) {
            console.error('Patient API error:', err);
            if (!res.headersSent) {
                res.status(500).json({ status: 'error', message: 'حدث خطأ في الخادم' });
            }
        }
    };
}

exports.schemas = {
    createBooking: Joi.object({
        portfolio_id: Joi.string().trim().required(),
        type: Joi.string().valid('booking', 'consulting').required(),
        appointment_date: Joi.date().iso().required(),
        appointment_time: Joi.string().pattern(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/).required()
    }),
    cancelBooking: Joi.object({
        id: Joi.string().required(),
        reason: Joi.string().trim().max(500).optional()
    }),
    rescheduleBooking: Joi.object({
        id: Joi.string().required(),
        appointment_date: Joi.date().iso().required(),
        appointment_time: Joi.string().pattern(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/).required()
    }),
    createReview: Joi.object({
        portfolio_id: Joi.string().trim().required(),
        booking_item_id: Joi.string().trim().required(),
        rating: Joi.number().integer().min(1).max(5).required(),
        feedback: Joi.string().trim().max(1000).optional()
    }),
    declineQueue: Joi.object({
        bookingItemId: Joi.string().required(),
        reason: Joi.string().trim().max(500).optional()
    })
};

const medicalHistorySchema = new mongoose.Schema(
    {
        user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
        chronic_diseases: { type: [mongoose.Schema.Types.Mixed], default: [] },
        allergies: { type: [mongoose.Schema.Types.Mixed], default: [] },
        medications: { type: [mongoose.Schema.Types.Mixed], default: [] },
        past_history: { type: [mongoose.Schema.Types.Mixed], default: [] }
    },
    { timestamps: true }
);
const MedicalHistory = mongoose.models.MedicalHistory || mongoose.model('MedicalHistory', medicalHistorySchema);

const HISTORY_ALLOWED = {
    chronic_diseases: ['name', 'since', 'status', 'doctor'],
    allergies: ['name', 'severity', 'reaction'],
    medications: ['name', 'dosage', 'frequency', 'doctor', 'since', 'ongoing'],
    past_history: ['title', 'date', 'note']
};

const isOid = (id) => mongoose.Types.ObjectId.isValid(id) && String(new mongoose.Types.ObjectId(id)) === String(id);
const fail = (res, code, message) => res.status(code).json({ status: 'error', message });
const ok = (res, payload, code = 200) => res.status(code).json({ status: 'success', ...payload });

function dayBounds(dateInput) {
    const d = new Date(dateInput);
    return {
        start: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0)),
        end: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999))
    };
}

function paginate(query) {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
    return { page, limit, skip: (page - 1) * limit };
}

async function notify(user_id, type, title, message, related_entity_type, related_entity_id) {
    if (!user_id) return;
    try {
        await Notification.create({ notification_id: crypto.randomUUID(), user_id, type, title, message, related_entity_type, related_entity_id });
    } catch (err) {
        console.error('Notification error:', err.message);
    }
}

async function findPortfolio(id) {
    if (isOid(id)) {
        const doc = await DoctorPortfolio.findById(id).lean();
        if (doc) return doc;
    }
    return DoctorPortfolio.findOne({ portfolio_id: id }).lean();
}

async function resolveTargetSession(portfolioId, date, time) {
    const { start, end } = dayBounds(date);
    let session = await Booking.findOne({ portfolio_id: portfolioId, appointment_date: { $gte: start, $lte: end }, appointment_time: time, deleted_at: null });
    if (session && ['cancelled', 'expired'].includes(session.status)) return { error: 'هذا الموعد غير متاح' };
    if (!session) {
        session = await Booking.create({ portfolio_id: portfolioId, appointment_date: new Date(date), appointment_time: time, status: 'active', total_patients: 50 });
    }
    return { session };
}

// GET /api/patient/dashboard
exports.getDashboard = async (req, res) => {
    const userId = req.user._id;
    const { start, end } = dayBounds(new Date());
    const [items, recentNotifications] = await Promise.all([
        BookingItem.find({ user_id: userId, deleted_at: null })
            .populate({ path: 'booking_id', populate: { path: 'portfolio_id', select: 'doctor_name specialty' } })
            .sort({ createdAt: -1 }).lean(),
        Notification.find({ user_id: userId }).sort({ createdAt: -1 }).limit(10).lean()
    ]);

    const counts = { upcoming: 0, completed: 0, pending: 0, cancelled: 0 };
    const active = [];
    for (const it of items) {
        if (it.status === 'completed') counts.completed++;
        else if (['cancelled', 'rejected'].includes(it.status)) counts.cancelled++;
        else if (['pending', 'accepted'].includes(it.status)) {
            if (it.status === 'pending') counts.pending++;
            counts.upcoming++;
            active.push(it);
        }
    }
    active.sort((a, b) => new Date(a.booking_id?.appointment_date || 0) - new Date(b.booking_id?.appointment_date || 0));

    const first = active[0];
    const upcoming_booking = first?.booking_id ? {
        booking_id: first.booking_id._id, booking_item_id: first._id,
        doctor: first.booking_id.portfolio_id?.doctor_name || null, specialty: first.booking_id.portfolio_id?.specialty || null,
        date: first.booking_id.appointment_date, time: first.booking_id.appointment_time,
        queue_number: first.queue_number, status: first.status
    } : null;

    const todayItem = active.find((it) => {
        const dt = it.booking_id?.appointment_date ? new Date(it.booking_id.appointment_date) : null;
        return dt && dt >= start && dt <= end;
    });
    let today_queue_position = null;
    if (todayItem?.booking_id) {
        const ahead = await BookingItem.countDocuments({
            booking_id: todayItem.booking_id._id, deleted_at: null,
            status: { $in: ['pending', 'accepted'] }, queue_number: { $lt: todayItem.queue_number }
        });
        today_queue_position = { booking_item_id: todayItem._id, queue_number: todayItem.queue_number, patients_ahead: ahead };
    }

    return ok(res, { data: { upcoming_booking, today_queue_position, counts, recent_notifications: recentNotifications } });
};

// GET /api/patient/bookings
exports.getBookings = async (req, res) => {
    const { status, date_from, date_to, sort = 'createdAt', order = 'desc', include_deleted } = req.query;
    const { page, limit, skip } = paginate(req.query);
    const filter = { user_id: req.user._id };
    if (include_deleted !== 'true' && include_deleted !== true) filter.deleted_at = null;
    if (status) filter.status = status;

    const sortField = ['createdAt', 'queue_number', 'status'].includes(sort) ? sort : 'createdAt';
    let items = await BookingItem.find(filter)
        .populate({ path: 'booking_id', populate: { path: 'portfolio_id', select: 'doctor_name specialty' } })
        .sort({ [sortField]: order === 'asc' ? 1 : -1 }).lean();

    if (date_from || date_to) {
        const from = date_from ? new Date(date_from) : null;
        const to = date_to ? new Date(date_to) : null;
        items = items.filter((it) => {
            const dt = it.booking_id?.appointment_date ? new Date(it.booking_id.appointment_date) : null;
            return dt && (!from || dt >= from) && (!to || dt <= to);
        });
    }

    const mapped = items.slice(skip, skip + limit).map((it) => ({
        booking_item_id: it._id, booking_id: it.booking_id?._id || null,
        doctor: it.booking_id?.portfolio_id?.doctor_name || null, specialty: it.booking_id?.portfolio_id?.specialty || null,
        date: it.booking_id?.appointment_date || null, time: it.booking_id?.appointment_time || null,
        queue_number: it.queue_number, type: it.type, status: it.status
    }));
    return res.status(200).json({ items: mapped, page, limit, total: items.length });
};

// GET /api/patient/bookings/:id
exports.getBookingById = async (req, res) => {
    const { id } = req.params;
    if (!isOid(id)) return fail(res, 404, 'الحجز غير موجود');

    const own = await BookingItem.findOne({ booking_id: id, user_id: req.user._id, deleted_at: null }).lean();
    if (!own) return fail(res, 404, 'الحجز غير موجود');

    const booking = await Booking.findOne({ _id: id, deleted_at: null }).populate('portfolio_id', 'doctor_name specialty').lean();
    if (!booking) return fail(res, 404, 'الحجز غير موجود');

    const items = await BookingItem.find({ booking_id: id, deleted_at: null }).select('queue_number status type user_id').sort({ queue_number: 1 }).lean();
    return ok(res, {
        data: {
            booking: {
                booking_id: booking._id, doctor: booking.portfolio_id?.doctor_name || null, specialty: booking.portfolio_id?.specialty || null,
                date: booking.appointment_date, time: booking.appointment_time, capacity: booking.total_patients, status: booking.status
            },
            items: items.map((it) => ({ booking_item_id: it._id, queue_number: it.queue_number, status: it.status, type: it.type, is_mine: String(it.user_id) === String(req.user._id) }))
        }
    });
};

// POST /api/patient/bookings
exports.createBooking = async (req, res) => {
    const { portfolio_id, type, appointment_date, appointment_time } = req.body;
    const portfolio = await findPortfolio(portfolio_id);
    if (!portfolio) return fail(res, 404, 'الطبيب غير موجود');

    const { session, error } = await resolveTargetSession(portfolio._id, appointment_date, appointment_time);
    if (error) return fail(res, 409, error);

    if (await BookingItem.findOne({ booking_id: session._id, user_id: req.user._id }).lean()) {
        return fail(res, 409, 'لديك حجز مسبق في هذا الموعد');
    }
    const activeCount = await BookingItem.countDocuments({ booking_id: session._id, deleted_at: null, status: { $in: ['pending', 'accepted'] } });
    if (activeCount >= session.total_patients) return fail(res, 409, 'الموعد مكتمل العدد');

    const last = await BookingItem.findOne({ booking_id: session._id }).sort({ queue_number: -1 }).select('queue_number').lean();
    const item = await BookingItem.create({
        booking_id: session._id, user_id: req.user._id, queue_number: last ? last.queue_number + 1 : 1,
        patient_name: req.user.name, patient_phone: req.user.phone || '', status: 'pending', type
    });

    return ok(res, {
        message: 'تم إنشاء الحجز بنجاح',
        data: { booking: { booking_id: session._id, booking_item_id: item._id, portfolio_id: portfolio._id, doctor: portfolio.doctor_name, specialty: portfolio.specialty, appointment_date: session.appointment_date, appointment_time: session.appointment_time, queue_number: item.queue_number, type: item.type, status: item.status } }
    }, 201);
};

// PATCH /api/patient/bookings/:id/cancel
exports.cancelBooking = async (req, res) => {
    const { id } = req.params;
    if (!isOid(id)) return fail(res, 404, 'الحجز غير موجود');

    const item = await BookingItem.findOne({ booking_id: id, user_id: req.user._id, deleted_at: null });
    if (!item) return fail(res, 404, 'الحجز غير موجود');
    if (!['pending', 'accepted'].includes(item.status)) return fail(res, 409, 'لا يمكن إلغاء هذا الحجز في حالته الحالية');

    item.status = 'cancelled';
    if (req.body?.reason) item.problem_description = String(req.body.reason).trim().slice(0, 500);
    await item.save();

    const booking = await Booking.findById(id).populate('portfolio_id', 'user_id').lean();
    await notify(booking?.portfolio_id?.user_id, 'appointment_cancelled', 'تم إلغاء حجز', `قام المريض ${req.user.name} بإلغاء حجزه رقم #${item.queue_number}`, 'BookingItem', item._id);
    return ok(res, { message: 'تم إلغاء الحجز بنجاح', data: { booking: item } });
};

// PATCH /api/patient/bookings/:id/reschedule
exports.rescheduleBooking = async (req, res) => {
    const { id } = req.params;
    const { appointment_date, appointment_time } = req.body;
    if (!isOid(id)) return fail(res, 404, 'الحجز غير موجود');

    const oldItem = await BookingItem.findOne({ booking_id: id, user_id: req.user._id, deleted_at: null });
    if (!oldItem) return fail(res, 404, 'الحجز غير موجود');
    if (!['pending', 'accepted'].includes(oldItem.status)) return fail(res, 409, 'لا يمكن إعادة جدولة هذا الحجز');

    const oldBooking = await Booking.findById(id).populate('portfolio_id', 'user_id').lean();
    if (!oldBooking) return fail(res, 404, 'الحجز غير موجود');

    const portfolioOid = oldBooking.portfolio_id?._id || oldBooking.portfolio_id;
    const { session: target, error } = await resolveTargetSession(portfolioOid, appointment_date, appointment_time);
    if (error) return fail(res, 409, error);
    if (await BookingItem.findOne({ booking_id: target._id, user_id: req.user._id }).lean()) return fail(res, 409, 'لديك حجز مسبق في الموعد الجديد');

    const targetCount = await BookingItem.countDocuments({ booking_id: target._id, deleted_at: null, status: { $in: ['pending', 'accepted'] } });
    if (targetCount >= target.total_patients) return fail(res, 409, 'الموعد الجديد مكتمل العدد');

    oldItem.deleted_at = new Date();
    oldItem.status = 'cancelled';
    await oldItem.save();

    const remaining = await BookingItem.find({ booking_id: id, deleted_at: null, status: { $in: ['pending', 'accepted'] } }).sort({ queue_number: 1 });
    for (let i = 0; i < remaining.length; i++) {
        if (remaining[i].queue_number !== i + 1) {
            remaining[i].queue_number = i + 1;
            await remaining[i].save();
        }
    }

    const lastTarget = await BookingItem.findOne({ booking_id: target._id }).sort({ queue_number: -1 }).select('queue_number').lean();
    const newItem = await BookingItem.create({
        booking_id: target._id, user_id: req.user._id, queue_number: lastTarget ? lastTarget.queue_number + 1 : 1,
        patient_name: oldItem.patient_name || req.user.name, patient_phone: oldItem.patient_phone || req.user.phone || '',
        status: 'pending', type: oldItem.type, rescheduled_from: oldItem._id
    });

    await notify(oldBooking.portfolio_id?.user_id, 'queue_update', 'إعادة جدولة موعد', `قام المريض ${req.user.name} بتغيير موعده إلى ${appointment_date} ${appointment_time}`, 'BookingItem', newItem._id);
    await Promise.all(remaining.map((p) => notify(p.user_id, 'queue_update', 'تحديث رقم الدور', `تم تحديث رقم دورك في الطابور إلى #${p.queue_number}`, 'BookingItem', p._id)));

    return ok(res, {
        message: 'تم إعادة جدولة الموعد بنجاح',
        data: { booking: { booking_id: target._id, booking_item_id: newItem._id, appointment_date: target.appointment_date, appointment_time: target.appointment_time, queue_number: newItem.queue_number, status: newItem.status } }
    });
};

// GET /api/patient/medical-history
exports.getMedicalHistory = async (req, res) => {
    const [history, reports] = await Promise.all([
        MedicalHistory.findOne({ user_id: req.user._id }).lean(),
        Report.find({ user_id: req.user._id }).populate('portfolio_id', 'doctor_name specialty').sort({ createdAt: -1 }).lean()
    ]);
    return ok(res, {
        data: {
            chronic_diseases: history?.chronic_diseases || [],
            allergies: history?.allergies || [],
            medications: history?.medications || [],
            past_history: history?.past_history || [],
            visits: reports.map((r) => ({ report_id: r._id, doctor: r.portfolio_id?.doctor_name || null, specialty: r.portfolio_id?.specialty || null, date: r.createdAt, description: r.description, medicines: r.medicines }))
        }
    });
};

// POST /api/patient/medical-history/:section
exports.addMedicalHistoryEntry = async (req, res) => {
    const { section } = req.params;
    const body = req.body || {};
    const allowed = HISTORY_ALLOWED[section];
    if (!allowed) return fail(res, 404, 'القسم غير موجود');

    const requiredKey = section === 'past_history' ? 'title' : 'name';
    if (!body[requiredKey] || !String(body[requiredKey]).trim()) return fail(res, 400, 'بيانات غير صالحة');
    if (section === 'allergies' && body.severity && !['mild', 'moderate', 'critical'].includes(body.severity)) {
        return fail(res, 400, 'قيمة الخطورة غير صالحة');
    }

    const entry = { entry_id: crypto.randomUUID(), source: 'patient', created_at: new Date() };
    for (const key of allowed) {
        if (body[key] !== undefined) entry[key] = typeof body[key] === 'string' ? body[key].trim() : body[key];
    }

    await MedicalHistory.findOneAndUpdate({ user_id: req.user._id }, { $push: { [section]: entry } }, { upsert: true, new: true });
    return ok(res, { message: 'تمت الإضافة بنجاح', data: { entry } }, 201);
};

// PATCH /api/patient/medical-history/:section/:entryId
exports.updateMedicalHistoryEntry = async (req, res) => {
    const { section, entryId } = req.params;
    const body = req.body || {};
    const allowed = HISTORY_ALLOWED[section];
    if (!allowed) return fail(res, 404, 'القسم غير موجود');

    const updates = {};
    for (const key of allowed) if (body[key] !== undefined) updates[key] = body[key];
    if (!Object.keys(updates).length) return fail(res, 400, 'لا توجد بيانات للتحديث');
    if (section === 'allergies' && updates.severity && !['mild', 'moderate', 'critical'].includes(updates.severity)) {
        return fail(res, 400, 'قيمة الخطورة غير صالحة');
    }

    const history = await MedicalHistory.findOne({ user_id: req.user._id });
    const idx = history?.[section]?.findIndex((e) => e.entry_id === entryId) ?? -1;
    if (idx === -1) return fail(res, 404, 'العنصر غير موجود');
    if (history[section][idx].source === 'doctor') return fail(res, 403, 'لا يمكن تعديل سجل أضافه الطبيب');

    history[section][idx] = { ...history[section][idx], ...updates, updated_at: new Date() };
    history.markModified(section);
    await history.save();
    return ok(res, { message: 'تم التحديث بنجاح', data: { entry: history[section][idx] } });
};

// DELETE /api/patient/medical-history/:section/:entryId
exports.deleteMedicalHistoryEntry = async (req, res) => {
    const { section, entryId } = req.params;
    if (!HISTORY_ALLOWED[section]) return fail(res, 404, 'القسم غير موجود');

    const history = await MedicalHistory.findOne({ user_id: req.user._id });
    const entry = history?.[section]?.find((e) => e.entry_id === entryId);
    if (!entry) return fail(res, 404, 'العنصر غير موجود');
    if (entry.source === 'doctor') return fail(res, 403, 'لا يمكن حذف سجل أضافه الطبيب');

    history[section] = history[section].filter((e) => e.entry_id !== entryId);
    history.markModified(section);
    await history.save();
    return ok(res, { message: 'تم الحذف بنجاح' });
};

// GET /api/patient/reports
exports.getReports = async (req, res) => {
    const { date_from, date_to } = req.query;
    const { page, limit, skip } = paginate(req.query);
    const filter = { user_id: req.user._id };
    if (date_from || date_to) {
        filter.createdAt = {};
        if (date_from) filter.createdAt.$gte = new Date(date_from);
        if (date_to) filter.createdAt.$lte = new Date(date_to);
    }

    const [reports, total] = await Promise.all([
        Report.find(filter).populate('portfolio_id', 'doctor_name specialty').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        Report.countDocuments(filter)
    ]);

    return res.status(200).json({
        items: reports.map((r) => ({
            report_id: r._id, doctor: r.portfolio_id?.doctor_name || null, specialty: r.portfolio_id?.specialty || null,
            visit_date: r.createdAt, description: r.description ? String(r.description).slice(0, 200) : '',
            medicines_count: Array.isArray(r.medicines) ? r.medicines.length : 0, download_url: `/api/patient/reports/${r._id}`
        })),
        page, limit, total
    });
};

// GET /api/patient/reports/:id
exports.getReportById = async (req, res) => {
    if (!isOid(req.params.id)) return fail(res, 404, 'التقرير غير موجود');
    const report = await Report.findOne({ _id: req.params.id, user_id: req.user._id }).populate('portfolio_id', 'doctor_name specialty title phone_number').lean();
    if (!report) return fail(res, 404, 'التقرير غير موجود');
    return ok(res, { data: { report: { report_id: report._id, description: report.description, medicines: report.medicines, visit_date: report.createdAt, doctor: report.portfolio_id } } });
};

// GET /api/patient/reviews
exports.getReviews = async (req, res) => {
    const { page, limit, skip } = paginate(req.query);
    const [reviews, total] = await Promise.all([
        Review.find({ user_id: req.user._id }).populate('portfolio_id', 'doctor_name specialty').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        Review.countDocuments({ user_id: req.user._id })
    ]);
    return res.status(200).json({
        items: reviews.map((r) => ({ review_id: r._id, doctor: r.portfolio_id?.doctor_name || null, specialty: r.portfolio_id?.specialty || null, rating: r.rating, feedback: r.feedback, date: r.createdAt })),
        page, limit, total
    });
};

// POST /api/patient/reviews
exports.createReview = async (req, res) => {
    const { portfolio_id, booking_item_id, rating, feedback } = req.body;
    if (!isOid(booking_item_id)) return fail(res, 400, 'بيانات الحجز غير صالحة');

    const portfolio = await findPortfolio(portfolio_id);
    if (!portfolio) return fail(res, 404, 'الطبيب غير موجود');

    const item = await BookingItem.findOne({ _id: booking_item_id, user_id: req.user._id, deleted_at: null }).populate('booking_id', 'portfolio_id').lean();
    if (!item) return fail(res, 404, 'الحجز غير موجود');
    if (item.status !== 'completed') return fail(res, 400, 'يمكن التقييم فقط بعد اكتمال الكشف');
    if (String(item.booking_id?.portfolio_id) !== String(portfolio._id)) return fail(res, 400, 'الحجز لا يتبع هذا الطبيب');
    if (await Review.findOne({ user_id: req.user._id, portfolio_id: portfolio._id }).lean()) return fail(res, 409, 'تم تقييم هذا الطبيب مسبقاً');

    const review = await Review.create({ user_id: req.user._id, portfolio_id: portfolio._id, rating, feedback: feedback ? String(feedback).trim() : undefined });
    const avgAgg = await Review.aggregate([{ $match: { portfolio_id: portfolio._id } }, { $group: { _id: null, avg: { $avg: '$rating' } } }]);
    return ok(res, { message: 'تم إضافة التقييم بنجاح', data: { review, average_rating: avgAgg[0]?.avg ? Number(avgAgg[0].avg.toFixed(2)) : rating } }, 201);
};

// GET /api/patient/queue/current
exports.getCurrentQueue = async (req, res) => {
    const { start, end } = dayBounds(new Date());
    const items = await BookingItem.find({ user_id: req.user._id, deleted_at: null, status: { $in: ['pending', 'accepted'] } })
        .populate({ path: 'booking_id', match: { appointment_date: { $gte: start, $lte: end }, deleted_at: null } })
        .sort({ createdAt: 1 }).lean();
    const active = items.find((it) => it.booking_id);
    return ok(res, { data: { booking_item_id: active ? active._id : null } });
};

// GET /api/patient/queue/:bookingItemId
exports.getQueueStatus = async (req, res) => {
    const { bookingItemId } = req.params;
    if (!isOid(bookingItemId)) return fail(res, 404, 'عنصر الطابور غير موجود');

    const item = await BookingItem.findOne({ _id: bookingItemId, user_id: req.user._id, deleted_at: null })
        .populate({ path: 'booking_id', populate: { path: 'portfolio_id', select: 'doctor_name' } }).lean();
    if (!item?.booking_id) return fail(res, 404, 'عنصر الطابور غير موجود');

    const sessionItems = await BookingItem.find({ booking_id: item.booking_id._id, deleted_at: null, status: { $in: ['pending', 'accepted'] } })
        .sort({ queue_number: 1 }).select('queue_number status').lean();
    const accepted = sessionItems.find((s) => s.status === 'accepted');
    const ahead = sessionItems.filter((s) => s.queue_number < item.queue_number).length;

    return ok(res, {
        data: {
            queue_number: item.queue_number,
            current_number: accepted ? accepted.queue_number : (sessionItems[0]?.queue_number || item.queue_number),
            patients_ahead: ahead,
            estimated_wait_minutes: ahead * (config.prediction.defaultConsultationMinutes || 20),
            status: item.status,
            doctor: item.booking_id.portfolio_id?.doctor_name || null,
            appointment_date: item.booking_id.appointment_date,
            appointment_time: item.booking_id.appointment_time
        }
    });
};

// PATCH /api/patient/queue/:bookingItemId/confirm
exports.confirmQueueTurn = async (req, res) => {
    const { bookingItemId } = req.params;
    if (!isOid(bookingItemId)) return fail(res, 404, 'عنصر الطابور غير موجود');

    const item = await BookingItem.findOne({ _id: bookingItemId, user_id: req.user._id, deleted_at: null });
    if (!item) return fail(res, 404, 'عنصر الطابور غير موجود');
    if (!['pending', 'accepted'].includes(item.status)) return fail(res, 409, 'الحجز غير نشط');

    const currentOwner = await BookingItem.findOne({ booking_id: item.booking_id, deleted_at: null, status: { $in: ['pending', 'accepted'] } }).sort({ queue_number: 1 }).lean();
    if (!currentOwner || String(currentOwner._id) !== String(item._id)) return fail(res, 409, 'لم يحن دورك الحالي بعد');

    item.reminder_state = 'confirmed';
    await item.save();

    const booking = await Booking.findById(item.booking_id).populate('portfolio_id', 'user_id').lean();
    await notify(booking?.portfolio_id?.user_id, 'queue_update', 'تأكيد حضور المريض', `أكد المريض ${req.user.name} جاهزيته للدور رقم #${item.queue_number}`, 'BookingItem', item._id);
    return ok(res, { message: 'تم تأكيد جاهزيتك للدور', data: { booking_item: item } });
};

// PATCH /api/patient/queue/:bookingItemId/decline
exports.declineQueueTurn = async (req, res) => {
    const { bookingItemId } = req.params;
    if (!isOid(bookingItemId)) return fail(res, 404, 'عنصر الطابور غير موجود');

    const item = await BookingItem.findOne({ _id: bookingItemId, user_id: req.user._id, deleted_at: null });
    if (!item) return fail(res, 404, 'عنصر الطابور غير موجود');
    if (!['pending', 'accepted'].includes(item.status)) return fail(res, 409, 'لا يمكن رفض هذا الدور في حالته الحالية');

    const reason = req.body?.reason ? String(req.body.reason).trim().slice(0, 500) : '';
    if (reason) item.problem_description = reason;

    if (item.reminder_state !== 'declined') {
        item.reminder_state = 'declined';
        await item.save();
        return ok(res, { message: 'تم تسجيل الاعتذار الأول، ما زال حجزك فعالاً', data: { attempts_remaining: 1, booking_item: item } });
    }

    item.status = 'cancelled';
    await item.save();

    const next = await BookingItem.findOne({
        booking_id: item.booking_id, deleted_at: null, status: { $in: ['pending', 'accepted'] }, queue_number: { $gt: item.queue_number }
    }).sort({ queue_number: 1 }).lean();
    if (next) {
        await notify(next.user_id, 'turn_warning', 'تقدم دورك في الطابور', `حان دورك الآن أو اقترب بشدة (رقم #${next.queue_number})`, 'BookingItem', next._id);
    }

    return ok(res, { message: 'تم إلغاء الدور لتجاوز عدد مرات الاعتذار', data: { attempts_remaining: 0, booking_item: item } });
};

for (const key of Object.keys(exports)) {
    if (typeof exports[key] === 'function') {
        exports[key] = asyncHandler(exports[key]);
    }
}
