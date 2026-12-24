const mongoose = require('mongoose');
const crypto = require('crypto');
const Booking = require('../../models/Booking.entity.js');
const BookingItem = require('../../models/BookingItem.entity.js');
const DoctorPortfolio = require('../../models/DoctorPortfolio.entity.js');
const Notification = require('../../models/Notification.entity.js');
const AuditLog = require('../../models/AuditLog.entity.js');

const BOOKING_STATUSES = ['pending', 'active', 'expired', 'cancelled'];
const BOOKING_TYPES = ['booking', 'consulting'];
const BOOKING_ITEM_STATUSES = ['pending', 'accepted', 'rejected', 'completed', 'cancelled'];
const INACTIVE_ITEM_STATUSES = ['rejected', 'cancelled'];
const SORTABLE_FIELDS = ['createdAt', 'updatedAt', 'appointment_date', 'appointment_time', 'status', 'total_patients'];

// Small shared parsers only; the API logic itself stays inside each endpoint.
const isObjectId = (value) => typeof value === 'string' && mongoose.Types.ObjectId.isValid(value);

function parseDate(value, endOfDay = false) {
    if (!value) return null;

    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const [year, month, day] = value.split('-').map(Number);
        const date = new Date(
            year,
            month - 1,
            day,
            endOfDay ? 23 : 0,
            endOfDay ? 59 : 0,
            endOfDay ? 59 : 0,
            endOfDay ? 999 : 0
        );

        // Reject rolled-over dates such as 2026-02-31.
        if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
            return null;
        }
        return date;
    }

    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

// ==========================================
// GET /api/bookings
// List booking sessions with their doctor info and booked count.
// Soft-deleted sessions are hidden unless include_deleted=true is sent.
// ==========================================
exports.listBookings = async (req, res) => {
    try {
        const pageNumber = Number(req.query.page);
        const limitNumber = Number(req.query.limit);
        const page = Number.isInteger(pageNumber) && pageNumber > 0 ? pageNumber : 1;
        const limit = Number.isInteger(limitNumber) && limitNumber > 0 ? Math.min(limitNumber, 100) : 20;
        const { type, status, doctor_id, date_from, date_to } = req.query;

        const includeDeleted = req.query.include_deleted === 'true';
        const filter = {};
        if (!includeDeleted) filter.deleted_at = null;

        if (type !== undefined) {
            if (!BOOKING_TYPES.includes(type)) {
                return res.status(400).json({ status: 'error', message: 'نوع الجلسة غير صالح' });
            }
            filter.type = type;
        }

        if (status !== undefined) {
            if (!BOOKING_STATUSES.includes(status)) {
                return res.status(400).json({ status: 'error', message: 'حالة الجلسة غير صالحة' });
            }
            filter.status = status;
        }

        // A doctor only sees his own portfolio sessions. Admin can filter by any doctor.
        if (req.user.role === 'doctor') {
            const ownPortfolios = await DoctorPortfolio.find({ user_id: req.user._id }).distinct('_id');

            if (doctor_id !== undefined) {
                let portfolio = await DoctorPortfolio.findOne({ portfolio_id: String(doctor_id) }).lean();
                if (!portfolio && isObjectId(String(doctor_id))) {
                    portfolio = await DoctorPortfolio.findById(doctor_id).lean();
                }
                if (!portfolio) {
                    return res.status(404).json({ status: 'error', message: 'الدكتور غير موجود' });
                }
                if (!ownPortfolios.some((id) => String(id) === String(portfolio._id))) {
                    return res.status(403).json({ status: 'error', message: 'لا تملك صلاحية لعرض جلسات هذا الدكتور' });
                }
                filter.portfolio_id = portfolio._id;
            } else {
                filter.portfolio_id = { $in: ownPortfolios };
            }
        } else if (doctor_id !== undefined) {
            let portfolio = await DoctorPortfolio.findOne({ portfolio_id: String(doctor_id) }).lean();
            if (!portfolio && isObjectId(String(doctor_id))) {
                portfolio = await DoctorPortfolio.findById(doctor_id).lean();
            }
            if (!portfolio) {
                return res.status(404).json({ status: 'error', message: 'الدكتور غير موجود' });
            }
            filter.portfolio_id = portfolio._id;
        }

        const dateFrom = date_from !== undefined ? parseDate(date_from, false) : null;
        const dateTo = date_to !== undefined ? parseDate(date_to, true) : null;

        if (date_from !== undefined && !dateFrom) {
            return res.status(400).json({ status: 'error', message: 'date_from غير صالح' });
        }
        if (date_to !== undefined && !dateTo) {
            return res.status(400).json({ status: 'error', message: 'date_to غير صالح' });
        }
        if (dateFrom && dateTo && dateFrom > dateTo) {
            return res.status(400).json({ status: 'error', message: 'date_from يجب أن يكون قبل date_to' });
        }
        if (dateFrom || dateTo) {
            filter.appointment_date = {};
            if (dateFrom) filter.appointment_date.$gte = dateFrom;
            if (dateTo) filter.appointment_date.$lte = dateTo;
        }

        const sortField = SORTABLE_FIELDS.includes(req.query.sort) ? req.query.sort : 'createdAt';
        const sortOrder = req.query.order === 'asc' ? 1 : -1;

        const total = await Booking.countDocuments(filter);
        const bookings = await Booking.find(filter)
            .sort({ [sortField]: sortOrder })
            .skip((page - 1) * limit)
            .limit(limit)
            .lean();

        const portfolioIds = [...new Set(bookings.map((booking) => String(booking.portfolio_id)))];
        const portfolios = await DoctorPortfolio.find({ _id: { $in: portfolioIds } }).lean();
        const portfolioMap = new Map(portfolios.map((portfolio) => [String(portfolio._id), portfolio]));

        const items = [];
        for (const booking of bookings) {
            // Cancelled and rejected items do not occupy a seat in the session.
            const bookedCount = await BookingItem.countDocuments({
                booking_id: booking._id,
                deleted_at: null,
                status: { $nin: INACTIVE_ITEM_STATUSES }
            });
            const portfolio = portfolioMap.get(String(booking.portfolio_id));

            items.push({
                _id: booking._id,
                booking_id: booking._id,
                doctor: portfolio
                    ? {
                        portfolio_id: portfolio.portfolio_id,
                        name: portfolio.doctor_name,
                        specialty: portfolio.specialty
                    }
                    : null,
                type: booking.type || 'booking',
                appointment_date: booking.appointment_date,
                appointment_time: booking.appointment_time,
                booked_count: bookedCount,
                total_patients: booking.total_patients,
                status: booking.status,
                deleted_at: booking.deleted_at,
                createdAt: booking.createdAt,
                updatedAt: booking.updatedAt
            });
        }

        return res.status(200).json({
            status: 'success',
            items,
            page,
            limit,
            total,
        });
    } catch (error) {
        console.error('listBookings error:', error);
        return res.status(500).json({ status: 'error', message: 'حدث خطأ في الخادم' });
    }
};

// ==========================================
// GET /api/bookings/slots
// List the available time slots of a doctor on a date.
// A slot is available only when booked items are less than total_patients.
// ==========================================
exports.getAvailableSlots = async (req, res) => {
    try {
        const { portfolio_id, date, type } = req.query;

        if (!portfolio_id || !date) {
            return res.status(400).json({ status: 'error', message: 'portfolio_id و date مطلوبان' });
        }
        if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            return res.status(400).json({ status: 'error', message: 'date يجب أن يكون بصيغة YYYY-MM-DD' });
        }

        const dayStart = parseDate(date, false);
        const dayEnd = parseDate(date, true);
        if (!dayStart || !dayEnd) {
            return res.status(400).json({ status: 'error', message: 'date غير صالح' });
        }

        if (type !== undefined && type !== '' && !BOOKING_TYPES.includes(type)) {
            return res.status(400).json({ status: 'error', message: 'نوع الجلسة غير صالح' });
        }

        let portfolio = await DoctorPortfolio.findOne({ portfolio_id: String(portfolio_id) }).lean();
        if (!portfolio && isObjectId(String(portfolio_id))) {
            portfolio = await DoctorPortfolio.findById(portfolio_id).lean();
        }
        if (!portfolio) {
            return res.status(404).json({ status: 'error', message: 'الدكتور غير موجود' });
        }

        const bookingFilter = {
            portfolio_id: portfolio._id,
            deleted_at: null,
            status: { $nin: ['expired', 'cancelled'] },
            appointment_date: { $gte: dayStart, $lte: dayEnd }
        };
        if (type) bookingFilter.type = type;

        const bookings = await Booking.find(bookingFilter).sort({ appointment_time: 1 }).lean();
        const slots = [];

        for (const booking of bookings) {
            const bookedCount = await BookingItem.countDocuments({
                booking_id: booking._id,
                deleted_at: null,
                status: { $nin: INACTIVE_ITEM_STATUSES }
            });
            const remaining = Number(booking.total_patients || 0) - bookedCount;

            if (remaining > 0) {
                slots.push({
                    appointment_time: booking.appointment_time,
                    remaining,
                    total_patients: booking.total_patients
                });
            }
        }

        return res.status(200).json({ status: 'success', data: { slots } });
    } catch (error) {
        console.error('getAvailableSlots error:', error);
        return res.status(500).json({ status: 'error', message: 'حدث خطأ في الخادم' });
    }
};

// ==========================================
// GET /api/bookings/:id
// Get one booking session with its booking items ordered by queue_number.
// Doctor must own the session, and a patient must have an item in it.
// ==========================================
exports.getBookingById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isObjectId(id)) {
            return res.status(400).json({ status: 'error', message: 'معرف الجلسة غير صالح' });
        }

        const includeDeleted = req.query.include_deleted === 'true';
        const booking = await Booking.findById(id).lean();
        if (!booking || (booking.deleted_at && !includeDeleted)) {
            return res.status(404).json({ status: 'error', message: 'جلسة الحجز غير موجودة' });
        }

        const portfolio = await DoctorPortfolio.findById(booking.portfolio_id).lean();

        if (req.user.role === 'doctor' && !portfolio) {
            return res.status(403).json({ status: 'error', message: 'لا تملك صلاحية لعرض هذه الجلسة' });
        }
        if (req.user.role === 'doctor' && String(portfolio.user_id) !== String(req.user._id)) {
            return res.status(403).json({ status: 'error', message: 'لا تملك صلاحية لعرض هذه الجلسة' });
        }
        if (req.user.role === 'patient') {
            const ownsItem = await BookingItem.exists({
                booking_id: booking._id,
                user_id: req.user._id,
                deleted_at: null
            });
            if (!ownsItem) {
                return res.status(403).json({ status: 'error', message: 'لا تملك صلاحية لعرض هذه الجلسة' });
            }
        }

        const itemFilter = { booking_id: booking._id };
        if (!includeDeleted) itemFilter.deleted_at = null;
        // Patients only see their own item inside the session.
        if (req.user.role === 'patient') itemFilter.user_id = req.user._id;

        const rawItems = await BookingItem.find(itemFilter).sort({ queue_number: 1 }).lean();
        const items = rawItems.map((item) => {
            delete item.__v;
            return {
                ...item,
                booking_item_id: item._id,
                patient: {
                    name: item.patient_name,
                    phone: item.patient_phone,
                    age: item.patient_age
                }
            };
        });

        const serializedBooking = {
            ...booking,
            booking_id: booking._id,
            doctor: portfolio
                ? {
                    portfolio_id: portfolio.portfolio_id,
                    name: portfolio.doctor_name,
                    specialty: portfolio.specialty
                }
                : null
        };
        delete serializedBooking.__v;

        return res.status(200).json({
            status: 'success',
            data: { booking: serializedBooking, items }
        });
    } catch (error) {
        console.error('getBookingById error:', error);
        return res.status(500).json({ status: 'error', message: 'حدث خطأ في الخادم' });
    }
};

// ==========================================
// GET /api/bookings/:id/items
// List the booking items of one session with optional status filter and pagination.
// ==========================================
exports.getBookingItems = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isObjectId(id)) {
            return res.status(400).json({ status: 'error', message: 'معرف الجلسة غير صالح' });
        }

        const booking = await Booking.findById(id).lean();
        if (!booking || booking.deleted_at) {
            return res.status(404).json({ status: 'error', message: 'جلسة الحجز غير موجودة' });
        }

        const portfolio = await DoctorPortfolio.findById(booking.portfolio_id).lean();
        if (req.user.role === 'doctor'
            && (!portfolio || String(portfolio.user_id) !== String(req.user._id))) {
            return res.status(403).json({ status: 'error', message: 'لا تملك صلاحية لعرض عناصر هذه الجلسة' });
        }

        const pageNumber = Number(req.query.page);
        const limitNumber = Number(req.query.limit);
        const page = Number.isInteger(pageNumber) && pageNumber > 0 ? pageNumber : 1;
        const limit = Number.isInteger(limitNumber) && limitNumber > 0 ? Math.min(limitNumber, 100) : 20;
        const { status } = req.query;

        const filter = { booking_id: booking._id, deleted_at: null };
        if (status !== undefined) {
            if (!BOOKING_ITEM_STATUSES.includes(status)) {
                return res.status(400).json({ status: 'error', message: 'حالة الحجز غير صالحة' });
            }
            filter.status = status;
        }

        const total = await BookingItem.countDocuments(filter);
        const rawItems = await BookingItem.find(filter)
            .sort({ queue_number: 1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .lean();

        const items = rawItems.map((item) => {
            delete item.__v;
            return {
                ...item,
                booking_item_id: item._id,
                patient: {
                    name: item.patient_name,
                    phone: item.patient_phone,
                    age: item.patient_age
                }
            };
        });

        return res.status(200).json({
            status: 'success',
            items,
            page,
            limit,
            total
        });
    } catch (error) {
        console.error('getBookingItems error:', error);
        return res.status(500).json({ status: 'error', message: 'حدث خطأ في الخادم' });
    }
};

// ==========================================
// POST /api/bookings
// Create a new booking session and notify the doctor in-app.
// The session belongs to the portfolio doctor and starts as pending.
// ==========================================
exports.createBooking = async (req, res) => {
    try {
        const body = req.body || {};
        const { portfolio_id, type, appointment_date, appointment_time } = body;

        if (!portfolio_id || typeof portfolio_id !== 'string' || !portfolio_id.trim()) {
            return res.status(400).json({ status: 'error', message: 'portfolio_id مطلوب' });
        }
        if (!BOOKING_TYPES.includes(type)) {
            return res.status(400).json({ status: 'error', message: 'type مطلوب ويجب أن يكون booking أو consulting' });
        }

        let totalPatients = 50;
        if (body.total_patients !== undefined) {
            if (body.total_patients === null || body.total_patients === '' || typeof body.total_patients === 'boolean') {
                return res.status(400).json({ status: 'error', message: 'total_patients غير صالح' });
            }
            totalPatients = Number(body.total_patients);
            if (!Number.isInteger(totalPatients) || totalPatients < 1) {
                return res.status(400).json({ status: 'error', message: 'total_patients يجب أن يكون رقمًا صحيحًا موجبًا' });
            }
        }

        const date = parseDate(appointment_date, false);
        if (!appointment_date || !date) {
            return res.status(400).json({ status: 'error', message: 'appointment_date مطلوب وصالح' });
        }

        if (typeof appointment_time !== 'string'
            || !/^([01]\d|2[0-3]):[0-5]\d$/.test(appointment_time.trim())) {
            return res.status(400).json({ status: 'error', message: 'appointment_time يجب أن يكون بصيغة HH:mm' });
        }
        const time = appointment_time.trim();

        let portfolio = await DoctorPortfolio.findOne({ portfolio_id: portfolio_id.trim() }).lean();
        if (!portfolio && isObjectId(portfolio_id.trim())) {
            portfolio = await DoctorPortfolio.findById(portfolio_id.trim()).lean();
        }
        if (!portfolio) {
            return res.status(404).json({ status: 'error', message: 'الدكتور غير موجود' });
        }

        // A doctor can only create sessions for his own portfolio.
        if (req.user.role !== 'admin' && String(portfolio.user_id) !== String(req.user._id)) {
            return res.status(403).json({ status: 'error', message: 'لا تملك صلاحية لإنشاء جلسة لهذا الدكتور' });
        }

        // Duplicate check compares the whole day plus the time.
        const dayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
        const dayEnd = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
        const duplicate = await Booking.findOne({
            portfolio_id: portfolio._id,
            appointment_date: { $gte: dayStart, $lte: dayEnd },
            appointment_time: time,
            deleted_at: null
        }).lean();
        if (duplicate) {
            return res.status(409).json({ status: 'error', message: 'توجد جلسة بالفعل لنفس الدكتور في نفس التاريخ والوقت' });
        }

        const booking = await Booking.create({
            portfolio_id: portfolio._id,
            type,
            total_patients: totalPatients,
            status: 'pending',
            appointment_date: date,
            appointment_time: time
        });

        // Notify the doctor in-app about the new session.
        try {
            await Notification.create({
                notification_id: crypto.randomUUID(),
                user_id: portfolio.user_id,
                type: 'system',
                title: 'جلسة حجز جديدة',
                message: `تم إنشاء جلسة ${type === 'consulting' ? 'استشارة' : 'فحص'} بتاريخ ${date.toISOString().slice(0, 10)} الساعة ${time}.`,
                related_entity_type: 'booking',
                related_entity_id: String(booking._id)
            });
        } catch (notificationError) {
            console.error('createBooking notification error:', notificationError.message);
        }

        try {
            await AuditLog.create({
                actor_id: String(req.user.user_id || req.user._id),
                actor_role: req.user.role,
                action: 'BOOKING_CREATED',
                entity_type: 'Booking',
                entity_id: booking._id,
                ip: req.ip,
                metadata: {
                    portfolio_id: portfolio.portfolio_id,
                    type,
                    appointment_date: date,
                    appointment_time: time,
                    total_patients: totalPatients
                }
            });
        } catch (auditError) {
            console.error('createBooking audit error:', auditError.message);
        }

        const serialized = {
            ...booking.toObject(),
            booking_id: booking._id,
            doctor: {
                portfolio_id: portfolio.portfolio_id,
                name: portfolio.doctor_name,
                specialty: portfolio.specialty
            }
        };
        delete serialized.__v;

        return res.status(201).json({
            status: 'success',
            message: 'تم إنشاء جلسة الحجز بنجاح',
            data: { booking: serialized }
        });
    } catch (error) {
        console.error('createBooking error:', error);
        return res.status(500).json({ status: 'error', message: 'حدث خطأ في الخادم' });
    }
};

// ==========================================
// PATCH /api/bookings/:id
// Update session status, capacity, date or time.
// Cancelling cancels pending/accepted items, and changing date/time notifies patients.
// ==========================================
exports.updateBooking = async (req, res) => {
    try {
        const { id } = req.params;
        const body = req.body || {};

        if (!isObjectId(id)) {
            return res.status(400).json({ status: 'error', message: 'معرف الجلسة غير صالح' });
        }
        if (body.status === undefined
            && body.total_patients === undefined
            && body.appointment_date === undefined
            && body.appointment_time === undefined) {
            return res.status(400).json({ status: 'error', message: 'يجب إرسال حقل واحد على الأقل للتحديث' });
        }
        if (body.status !== undefined && !BOOKING_STATUSES.includes(body.status)) {
            return res.status(400).json({ status: 'error', message: 'حالة الجلسة غير صالحة' });
        }

        let totalPatients;
        if (body.total_patients !== undefined) {
            if (body.total_patients === null || body.total_patients === '' || typeof body.total_patients === 'boolean') {
                return res.status(400).json({ status: 'error', message: 'total_patients غير صالح' });
            }
            totalPatients = Number(body.total_patients);
            if (!Number.isInteger(totalPatients) || totalPatients < 1) {
                return res.status(400).json({ status: 'error', message: 'total_patients يجب أن يكون رقمًا صحيحًا موجبًا' });
            }
        }

        let newDate = null;
        if (body.appointment_date !== undefined) {
            newDate = parseDate(body.appointment_date, false);
            if (!newDate) {
                return res.status(400).json({ status: 'error', message: 'appointment_date غير صالح' });
            }
        }

        let newTime;
        if (body.appointment_time !== undefined) {
            if (typeof body.appointment_time !== 'string'
                || !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.appointment_time.trim())) {
                return res.status(400).json({ status: 'error', message: 'appointment_time يجب أن يكون بصيغة HH:mm' });
            }
            newTime = body.appointment_time.trim();
        }

        const booking = await Booking.findById(id);
        if (!booking || booking.deleted_at) {
            return res.status(404).json({ status: 'error', message: 'جلسة الحجز غير موجودة' });
        }

        const portfolio = await DoctorPortfolio.findById(booking.portfolio_id).lean();
        if (req.user.role !== 'admin'
            && (!portfolio || String(portfolio.user_id) !== String(req.user._id))) {
            return res.status(403).json({ status: 'error', message: 'لا تملك صلاحية لتعديل هذه الجلسة' });
        }

        // Capacity cannot go below the number of accepted items.
        if (totalPatients !== undefined) {
            const acceptedCount = await BookingItem.countDocuments({
                booking_id: booking._id,
                status: 'accepted',
                deleted_at: null
            });
            if (totalPatients < acceptedCount) {
                return res.status(409).json({
                    status: 'error',
                    message: 'لا يمكن أن يكون total_patients أقل من عدد الحجوزات المقبولة'
                });
            }
        }

        const oldDate = new Date(booking.appointment_date);
        const oldDateStart = new Date(oldDate.getFullYear(), oldDate.getMonth(), oldDate.getDate()).getTime();
        const newDateStart = newDate
            ? new Date(newDate.getFullYear(), newDate.getMonth(), newDate.getDate()).getTime()
            : oldDateStart;
        const dateChanged = newDate !== null && newDateStart !== oldDateStart;
        const oldTime = booking.appointment_time;
        const timeChanged = newTime !== undefined && newTime !== oldTime;
        const oldStatus = booking.status;

        // Changing date/time must not collide with another session of the same doctor.
        if (dateChanged || timeChanged) {
            const targetDate = newDate || oldDate;
            const targetTime = newTime !== undefined ? newTime : oldTime;
            const dayStart = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), 0, 0, 0, 0);
            const dayEnd = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), 23, 59, 59, 999);

            const duplicate = await Booking.findOne({
                _id: { $ne: booking._id },
                portfolio_id: booking.portfolio_id,
                appointment_date: { $gte: dayStart, $lte: dayEnd },
                appointment_time: targetTime,
                deleted_at: null
            }).lean();
            if (duplicate) {
                return res.status(409).json({
                    status: 'error',
                    message: 'توجد جلسة أخرى لنفس الدكتور في نفس التاريخ والوقت'
                });
            }
        }

        if (body.status !== undefined) booking.status = body.status;
        if (totalPatients !== undefined) booking.total_patients = totalPatients;
        if (newDate) booking.appointment_date = newDate;
        if (newTime !== undefined) booking.appointment_time = newTime;

        await booking.save();

        // Cancelling the session cancels all pending and accepted items and notifies their patients.
        if (body.status === 'cancelled' && oldStatus !== 'cancelled') {
            const affectedItems = await BookingItem.find({
                booking_id: booking._id,
                status: { $in: ['pending', 'accepted'] },
                deleted_at: null
            }).lean();

            if (affectedItems.length) {
                await BookingItem.updateMany(
                    {
                        booking_id: booking._id,
                        status: { $in: ['pending', 'accepted'] },
                        deleted_at: null
                    },
                    { $set: { status: 'cancelled' } }
                );

                for (const item of affectedItems) {
                    try {
                        await Notification.create({
                            notification_id: crypto.randomUUID(),
                            user_id: item.user_id,
                            type: 'appointment_cancelled',
                            title: 'تم إلغاء الجلسة',
                            message: 'تم إلغاء الجلسة التي حجزت فيها. نعتذر عن الإزعاج.',
                            related_entity_type: 'booking_item',
                            related_entity_id: String(item._id)
                        });
                    } catch (notificationError) {
                        console.error('updateBooking cancel notification error:', notificationError.message);
                    }
                }
            }
        }

        // A date or time change notifies every active patient of the session.
        if ((dateChanged || timeChanged) && booking.status !== 'cancelled') {
            const patients = await BookingItem.find({
                booking_id: booking._id,
                deleted_at: null,
                status: { $nin: INACTIVE_ITEM_STATUSES }
            }).lean();

            for (const item of patients) {
                try {
                    await Notification.create({
                        notification_id: crypto.randomUUID(),
                        user_id: item.user_id,
                        type: 'queue_update',
                        title: 'تم تعديل موعد الجلسة',
                        message: `تم تعديل موعد الجلسة إلى ${new Date(booking.appointment_date).toISOString().slice(0, 10)} الساعة ${booking.appointment_time}.`,
                        related_entity_type: 'booking_item',
                        related_entity_id: String(item._id)
                    });
                } catch (notificationError) {
                    console.error('updateBooking reschedule notification error:', notificationError.message);
                }
            }
        }

        try {
            await AuditLog.create({
                actor_id: String(req.user.user_id || req.user._id),
                actor_role: req.user.role,
                action: 'BOOKING_UPDATED',
                entity_type: 'Booking',
                entity_id: booking._id,
                ip: req.ip,
                metadata: {
                    previous_status: oldStatus,
                    new_status: booking.status,
                    appointment_date: booking.appointment_date,
                    appointment_time: booking.appointment_time,
                    total_patients: booking.total_patients
                }
            });
        } catch (auditError) {
            console.error('updateBooking audit error:', auditError.message);
        }

        const serialized = {
            ...booking.toObject(),
            booking_id: booking._id,
            doctor: portfolio
                ? {
                    portfolio_id: portfolio.portfolio_id,
                    name: portfolio.doctor_name,
                    specialty: portfolio.specialty
                }
                : null
        };
        delete serialized.__v;

        return res.status(200).json({
            status: 'success',
            message: 'تم تحديث جلسة الحجز بنجاح',
            data: { booking: serialized }
        });
    } catch (error) {
        console.error('updateBooking error:', error);
        return res.status(500).json({ status: 'error', message: 'حدث خطأ في الخادم' });
    }
};

// ==========================================
// DELETE /api/bookings/:id
// Soft delete a booking session (admin only).
// A session with accepted items must be cancelled first.
// ==========================================
exports.deleteBooking = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isObjectId(id)) {
            return res.status(400).json({ status: 'error', message: 'معرف الجلسة غير صالح' });
        }

        const booking = await Booking.findById(id);
        if (!booking) {
            return res.status(404).json({ status: 'error', message: 'جلسة الحجز غير موجودة' });
        }
        if (booking.deleted_at) {
            return res.status(409).json({ status: 'error', message: 'جلسة الحجز محذوفة بالفعل' });
        }

        const acceptedCount = await BookingItem.countDocuments({
            booking_id: booking._id,
            status: 'accepted',
            deleted_at: null
        });
        if (acceptedCount > 0) {
            return res.status(409).json({
                status: 'error',
                message: 'لا يمكن حذف جلسة تحتوي على حجوزات مقبولة، قم بإلغاء الجلسة أولاً'
            });
        }

        booking.deleted_at = new Date();
        await booking.save();

        try {
            await AuditLog.create({
                actor_id: String(req.user.user_id || req.user._id),
                actor_role: req.user.role,
                action: 'BOOKING_DELETED',
                entity_type: 'Booking',
                entity_id: booking._id,
                ip: req.ip,
                metadata: {
                    portfolio_id: String(booking.portfolio_id),
                    deleted_at: booking.deleted_at
                }
            });
        } catch (auditError) {
            console.error('deleteBooking audit error:', auditError.message);
        }

        const serialized = { ...booking.toObject(), booking_id: booking._id };
        delete serialized.__v;

        return res.status(200).json({
            status: 'success',
            message: 'تم حذف جلسة الحجز بنجاح',
            data: { booking: serialized }
        });
    } catch (error) {
        console.error('deleteBooking error:', error);
        return res.status(500).json({ status: 'error', message: 'حدث خطأ في الخادم' });
    }
};
