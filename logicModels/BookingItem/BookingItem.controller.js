
const crypto = require('crypto');
const mongoose = require('mongoose');
const BookingItem = require('../../models/BookingItem.entity.js');
const Booking = require('../../models/Booking.entity.js');
const User = require('../../models/User.entity.js');
const DoctorPortfolio = require('../../models/DoctorPortfolio.entity.js');
const DoctorWork = require('../../models/DoctorWork.entity.js');
const Notification = require('../../models/Notification.entity.js');
const AuditLog = require('../../models/AuditLog.entity.js');
const Report = require('../../models/Report.entity.js');
const config = require('../../config/env-config.js');
const { sendEmail } = require('../../utils/mailer.js');


let aiService = {};
try {
    aiService = require('../../services/aiService.js');
} catch (error) {
    // AI service is optional
}

const BOOKING_ITEM_STATUSES = ['pending', 'accepted', 'rejected', 'completed', 'cancelled'];
const INACTIVE_STATUSES = ['rejected', 'cancelled'];
const BOOKING_ITEM_TYPES = ['booking', 'consulting'];
const SORTABLE_FIELDS = ['createdAt', 'updatedAt', 'queue_number', 'status', 'completed_at'];

// ==========================================
// Helpers
// ==========================================

const isObjectId = (value) => typeof value === 'string' && mongoose.Types.ObjectId.isValid(value);

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const escapeHtml = (value) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function handleError(res, context, error) {
    console.error(`${context} error:`, error);
    return res.status(500).json({ status: 'error', message: 'حدث خطأ في الخادم' });
}

function parsePositiveInteger(value) {
    const number = Number(value);
    return Number.isInteger(number) && number > 0 ? number : null;
}

function parseDate(value, endOfDay = false) {
    if (!value) return null;

    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const [year, month, day] = value.split('-').map(Number);
        return endOfDay
            ? new Date(year, month - 1, day, 23, 59, 59, 999)
            : new Date(year, month - 1, day);
    }

    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

function calculateAge(birthDate) {
    const birth = parseDate(birthDate);
    if (!birth) return undefined;

    const now = new Date();
    let age = now.getFullYear() - birth.getFullYear();
    const monthDiff = now.getMonth() - birth.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < birth.getDate())) age -= 1;

    return age >= 0 ? age : undefined;
}

function calculateDuration(start, end) {
    if (!start || !end) return undefined;

    const milliseconds = new Date(end) - new Date(start);
    return milliseconds >= 0 ? Math.round(milliseconds / 60000) : undefined;
}

function serializeBookingItem(item) {
    const raw = typeof item.toObject === 'function' ? item.toObject() : { ...item };
    delete raw.__v;
    return { ...raw, booking_item_id: raw._id };
}

// Finds a document by _id or by its public id (user_id / portfolio_id).
async function findByAnyId(Model, publicField, value) {
    if (typeof value !== 'string' || !value) return null;

    const byId = isObjectId(value) ? await Model.findById(value) : null;
    return byId || Model.findOne({ [publicField]: value });
}

async function doctorOwnsBooking(user, bookingId) {
    const booking = await Booking.findById(bookingId).select('portfolio_id').lean();
    if (!booking) return false;

    return Boolean(await DoctorPortfolio.exists({ _id: booking.portfolio_id, user_id: user._id }));
}

async function canAccessBookingItem(user, item) {
    if (user.role === 'admin') return true;
    if (user.role === 'patient') return String(item.user_id) === String(user._id);
    if (user.role === 'doctor') return doctorOwnsBooking(user, item.booking_id);
    return false;
}

async function queueNumberTaken(bookingId, queueNumber, excludeId) {
    const filter = { booking_id: bookingId, queue_number: queueNumber, deleted_at: null };
    if (excludeId) filter._id = { $ne: excludeId };

    return Boolean(await BookingItem.exists(filter));
}

async function isSessionFull(booking, excludeId) {
    if (!booking.total_patients) return false;

    const filter = { booking_id: booking._id, deleted_at: null, status: { $nin: INACTIVE_STATUSES } };
    if (excludeId) filter._id = { $ne: excludeId };

    return (await BookingItem.countDocuments(filter)) >= Number(booking.total_patients);
}

async function logAudit(req, action, item, metadata = {}) {
    try {
        await AuditLog.create({
            actor_id: String(req.user.user_id || req.user._id),
            actor_role: req.user.role,
            action,
            entity_type: 'BookingItem',
            entity_id: item._id,
            ip: req.ip,
            metadata
        });
    } catch (error) {
        console.error('BookingItem audit log error:', error.message);
    }
}

async function notifyInApp(userId, type, title, message, item) {
    try {
        if (!userId) return null;

        return await Notification.create({
            notification_id: crypto.randomUUID(),
            user_id: userId,
            type,
            title,
            message,
            related_entity_type: 'booking_item',
            related_entity_id: String(item._id)
        });
    } catch (error) {
        console.error('BookingItem notification error:', error.message);
        return null;
    }
}

async function sendCriticalEmail(userId, subject, html) {
    try {
        if (!config.email.user) return;

        const user = await User.findById(userId).select('name email').lean();
        if (!user || !user.email) return;

        await sendEmail({ to: user.email, subject, html });
    } catch (error) {
        console.error('BookingItem email error:', error.message);
    }
}

// ==========================================
// GET /api/booking-items
// ==========================================
exports.listBookingItems = async (req, res) => {
    try {
        const page = parsePositiveInteger(req.query.page) || 1;
        const limit = Math.min(parsePositiveInteger(req.query.limit) || 20, 100);
        const {
            booking_id,
            user_id,
            status,
            type,
            doctor_id,
            date_from,
            date_to,
            q
        } = req.query;

        const filter = {};

        const includeDeleted = req.user.role === 'admin' && req.query.include_deleted === 'true';
        if (!includeDeleted) filter.deleted_at = null;

        if (booking_id !== undefined) {
            if (!isObjectId(booking_id)) {
                return res.status(400).json({ status: 'error', message: 'booking_id غير صالح' });
            }
            filter.booking_id = booking_id;
        }

        if (status !== undefined) {
            if (!BOOKING_ITEM_STATUSES.includes(status)) {
                return res.status(400).json({ status: 'error', message: 'حالة الحجز غير صالحة' });
            }
            filter.status = status;
        }

        if (type !== undefined) {
            if (!BOOKING_ITEM_TYPES.includes(type)) {
                return res.status(400).json({ status: 'error', message: 'نوع الحجز غير صالح' });
            }
            filter.type = type;
        }

        if (typeof q === 'string' && q) {
            const search = { $regex: escapeRegex(q), $options: 'i' };
            filter.$or = [{ patient_name: search }, { patient_phone: search }];
        }

        // Patients only see their own items. Admins can filter by any user and
        // doctors can filter the patients of their own sessions.
        if (req.user.role !== 'admin' && req.user.role !== 'doctor') {
            if (user_id !== undefined
                && String(user_id) !== String(req.user.user_id)
                && String(user_id) !== String(req.user._id)) {
                return res.status(403).json({ status: 'error', message: 'لا تملك صلاحية لعرض حجوزات مستخدم آخر' });
            }
            filter.user_id = req.user._id;
        } else if (user_id !== undefined) {
            const targetUser = await findByAnyId(User, 'user_id', user_id);
            if (!targetUser) {
                return res.status(404).json({ status: 'error', message: 'المستخدم غير موجود' });
            }
            filter.user_id = targetUser._id;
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

        const bookingFilter = {};

        if (dateFrom || dateTo) {
            bookingFilter.appointment_date = {};
            if (dateFrom) bookingFilter.appointment_date.$gte = dateFrom;
            if (dateTo) bookingFilter.appointment_date.$lte = dateTo;
        }

        if (doctor_id !== undefined) {
            const portfolio = await findByAnyId(DoctorPortfolio, 'portfolio_id', doctor_id);
            if (!portfolio) {
                return res.status(404).json({ status: 'error', message: 'الدكتور غير موجود' });
            }

            if (req.user.role === 'doctor') {
                const ownsPortfolio = await DoctorPortfolio.exists({
                    _id: portfolio._id,
                    user_id: req.user._id
                });
                if (!ownsPortfolio) {
                    return res.status(403).json({ status: 'error', message: 'لا تملك صلاحية لعرض حجوزات هذا الدكتور' });
                }
            }

            bookingFilter.portfolio_id = portfolio._id;
        } else if (req.user.role === 'doctor') {
            const portfolioIds = await DoctorPortfolio.find({ user_id: req.user._id }).distinct('_id');
            bookingFilter.portfolio_id = { $in: portfolioIds };
        }

        if (Object.keys(bookingFilter).length > 0) {
            if (booking_id !== undefined) bookingFilter._id = booking_id;

            const bookingIds = await Booking.find(bookingFilter).distinct('_id');
            filter.booking_id = { $in: bookingIds };
        }

        const sortField = SORTABLE_FIELDS.includes(req.query.sort)
            ? req.query.sort
            : 'createdAt';
        const sortOrder = req.query.order === 'asc' ? 1 : -1;

        const total = await BookingItem.countDocuments(filter);
        const items = await BookingItem.find(filter)
            .sort({ [sortField]: sortOrder })
            .skip((page - 1) * limit)
            .limit(limit)
            .lean();

        const serialized = items.map(serializeBookingItem);

        return res.status(200).json({
            status: 'success',
            items: serialized,
            page,
            limit,
            total,
            data: {
                items: serialized,
                page,
                limit,
                total
            }
        });
    } catch (error) {
        return handleError(res, 'listBookingItems', error);
    }
};

// ==========================================
// GET /api/booking-items/:id
// ==========================================
exports.getBookingItem = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isObjectId(id)) {
            return res.status(400).json({ status: 'error', message: 'معرف الحجز غير صالح' });
        }

        const item = await BookingItem.findById(id).lean();
        const includeDeleted = req.user.role === 'admin' && req.query.include_deleted === 'true';

        if (!item || (item.deleted_at && !includeDeleted) || !(await canAccessBookingItem(req.user, item))) {
            return res.status(404).json({ status: 'error', message: 'عنصر الحجز غير موجود' });
        }

        return res.status(200).json({
            status: 'success',
            data: { booking_item: serializeBookingItem(item) }
        });
    } catch (error) {
        return handleError(res, 'getBookingItem', error);
    }
};

// ==========================================
// POST /api/booking-items
// ==========================================
exports.createBookingItem = async (req, res) => {
    try {
        const body = req.body || {};
        const {
            booking_id,
            user_id,
            queue_number,
            type,
            status,
            work_id,
            service_type,
            visit_reason_category,
            problem_description,
            chronic_conditions
        } = body;

        if (!isObjectId(booking_id)) {
            return res.status(400).json({ status: 'error', message: 'booking_id مطلوب وغير صالح' });
        }

        if (!BOOKING_ITEM_TYPES.includes(type)) {
            return res.status(400).json({ status: 'error', message: 'type مطلوب ويجب أن يكون booking أو consulting' });
        }

        const queueNumber = parsePositiveInteger(queue_number);
        if (queueNumber === null) {
            return res.status(400).json({ status: 'error', message: 'queue_number يجب أن يكون رقمًا صحيحًا موجبًا' });
        }

        if (status !== undefined && !BOOKING_ITEM_STATUSES.includes(status)) {
            return res.status(400).json({ status: 'error', message: 'حالة الحجز غير صالحة' });
        }

        if (problem_description !== undefined
            && (typeof problem_description !== 'string' || problem_description.trim().length > 1000)) {
            return res.status(400).json({ status: 'error', message: 'problem_description يجب ألا يزيد عن 1000 حرف' });
        }

        if (chronic_conditions !== undefined
            && (chronic_conditions === null
                || typeof chronic_conditions !== 'object'
                || Array.isArray(chronic_conditions))) {
            return res.status(400).json({ status: 'error', message: 'chronic_conditions يجب أن يكون كائنًا' });
        }

        const optionalStringFields = [
            ['patient_name', 200],
            ['patient_phone', 30],
            ['patient_address', 300],
            ['service_type', 100],
            ['visit_reason_category', 100],
            ['consent_version', 50]
        ];

        for (const [field, maxLength] of optionalStringFields) {
            if (body[field] !== undefined
                && (typeof body[field] !== 'string' || body[field].trim().length > maxLength)) {
                return res.status(400).json({ status: 'error', message: `${field} غير صالح` });
            }
        }

        if (body.patient_age !== undefined
            && (body.patient_age === '' || body.patient_age === null
                || !Number.isInteger(Number(body.patient_age))
                || Number(body.patient_age) < 0
                || Number(body.patient_age) > 120)) {
            return res.status(400).json({ status: 'error', message: 'patient_age غير صالح' });
        }

        if (body.reminder_state !== undefined
            && !['none', 'sent', 'confirmed', 'declined'].includes(body.reminder_state)) {
            return res.status(400).json({ status: 'error', message: 'reminder_state غير صالح' });
        }

        const booking = await Booking.findById(booking_id).lean();
        if (!booking || booking.deleted_at) {
            return res.status(404).json({ status: 'error', message: 'الجلسة غير موجودة' });
        }

        if (booking.status !== 'active') {
            return res.status(409).json({ status: 'error', message: 'لا يمكن الحجز في جلسة غير نشطة' });
        }

        if (req.user.role === 'doctor' && !(await doctorOwnsBooking(req.user, booking._id))) {
            return res.status(403).json({ status: 'error', message: 'لا تملك صلاحية لإضافة مرضى لهذه الجلسة' });
        }

        let patientUser;

        if (req.user.role === 'patient') {
            if (user_id !== undefined
                && String(user_id) !== String(req.user.user_id)
                && String(user_id) !== String(req.user._id)) {
                return res.status(403).json({ status: 'error', message: 'لا يمكنك إضافة حجز لمستخدم آخر' });
            }
            patientUser = req.user;
        } else {
            if (user_id === undefined) {
                return res.status(400).json({ status: 'error', message: 'user_id مطلوب' });
            }

            patientUser = await findByAnyId(User, 'user_id', user_id);
            if (!patientUser) {
                return res.status(404).json({ status: 'error', message: 'المستخدم غير موجود' });
            }
            if (patientUser.role !== 'patient') {
                return res.status(400).json({ status: 'error', message: 'user_id يجب أن يشير إلى مريض' });
            }
        }

        if (await isSessionFull(booking)) {
            return res.status(409).json({ status: 'error', message: 'الجلسة ممتلئة' });
        }

        const duplicate = await BookingItem.findOne({
            booking_id: booking._id,
            user_id: patientUser._id
        });

        if (duplicate) {
            return res.status(409).json({ status: 'error', message: 'المريض لديه حجز بالفعل في هذه الجلسة' });
        }

        if (await queueNumberTaken(booking._id, queueNumber)) {
            return res.status(409).json({ status: 'error', message: 'رقم الدور مستخدم بالفعل في هذه الجلسة' });
        }

        let work = null;
        if (work_id !== undefined) {
            if (typeof work_id !== 'string' || !work_id.trim()) {
                return res.status(400).json({ status: 'error', message: 'work_id غير صالح' });
            }

            work = await DoctorWork.findOne({
                work_id: work_id.trim(),
                portfolio_id: booking.portfolio_id,
                deleted_at: null
            }).lean();

            if (!work) {
                return res.status(400).json({ status: 'error', message: 'الخدمة غير موجودة أو لا تنتمي لهذا الدكتور' });
            }
        }

        const patientAge = body.patient_age !== undefined
            ? Number(body.patient_age)
            : calculateAge(patientUser.birth_date);

        // Default prediction, replaced by the AI result when the patient consented.
        let prediction = {
            status: 'fallback',
            predicted_duration_minutes: work?.duration_session || 20,
            risk_level: 'normal',
            predicted_at: new Date(),
            data_quality: { used_fallback_features: true, missing_optional_fields: [] }
        };

        if (body.consent === true && typeof aiService.predictBooking === 'function') {
            try {
                const result = await aiService.predictBooking({
                    booking_id: String(booking._id),
                    portfolio_id: String(booking.portfolio_id),
                    appointment_date: booking.appointment_date,
                    appointment_time: booking.appointment_time,
                    type,
                    patient_age: calculateAge(patientUser.birth_date),
                    patient_phone: patientUser.phone,
                    visit_reason_category,
                    problem_description,
                    chronic_conditions,
                    service_duration_minutes: work?.duration_session
                });

                if (typeof result?.predicted_duration_minutes === 'number') {
                    prediction = {
                        status: 'available',
                        predicted_duration_minutes: Math.max(0, Math.min(480, result.predicted_duration_minutes)),
                        risk_level: result.risk_level === 'high' ? 'high' : 'normal',
                        predicted_at: result.predicted_at ? new Date(result.predicted_at) : new Date(),
                        data_quality: result.data_quality || {
                            used_fallback_features: false,
                            missing_optional_fields: []
                        }
                    };

                    if (typeof result.no_show_probability === 'number') {
                        prediction.no_show_probability = Math.max(0, Math.min(1, result.no_show_probability));
                    }
                    for (const field of ['correlation_id', 'model_version', 'feature_schema_version']) {
                        if (result[field]) prediction[field] = result[field];
                    }
                }
            } catch (error) {
                console.error('BookingItem AI prediction error:', error.message);
            }
        }

        // Patients cannot accept their own booking or change staff-only settings.
        const isStaff = req.user.role !== 'patient';

        const itemData = {
            booking_id: booking._id,
            user_id: patientUser._id,
            queue_number: queueNumber,
            type,
            status: (isStaff && status) || 'pending',
            patient_name: body.patient_name || patientUser.name,
            patient_phone: body.patient_phone || patientUser.phone,
            patient_address: body.patient_address || patientUser.address,
            prediction
        };

        if (patientAge !== undefined) itemData.patient_age = patientAge;
        if (work_id !== undefined) itemData.work_id = work_id.trim();
        if (service_type !== undefined) itemData.service_type = service_type;
        if (visit_reason_category !== undefined) itemData.visit_reason_category = visit_reason_category;
        if (problem_description !== undefined) itemData.problem_description = problem_description.trim();
        if (chronic_conditions !== undefined) itemData.chronic_conditions = chronic_conditions;

        if (body.consent === true) {
            itemData.consent_at = new Date();
            itemData.consent_version = body.consent_version || 'v1';
        }

        if (isStaff && typeof body.confirmation_required === 'boolean') {
            itemData.confirmation_required = body.confirmation_required;
        } else if (prediction.risk_level === 'high') {
            itemData.confirmation_required = true;
        }

        if (isStaff && typeof body.deposit_required === 'boolean') {
            itemData.deposit_required = body.deposit_required;
        }

        if (isStaff && body.reminder_state !== undefined) {
            itemData.reminder_state = body.reminder_state;
        }

        let item;

        try {
            item = await BookingItem.create(itemData);
        } catch (error) {
            if (error && error.code === 11000) {
                return res.status(409).json({ status: 'error', message: 'المريض لديه حجز بالفعل في هذه الجلسة' });
            }
            throw error;
        }

        await logAudit(req, 'BOOKING_ITEM_CREATED', item, {
            booking_id: String(booking._id),
            user_id: String(patientUser._id),
            queue_number: queueNumber,
            prediction_status: prediction.status
        });

        const serialized = serializeBookingItem(item);

        return res.status(201).json({
            status: 'success',
            message: 'تم إضافة المريض إلى الجلسة بنجاح',
            data: {
                booking_item: serialized,
                prediction: serialized.prediction || prediction
            }
        });
    } catch (error) {
        return handleError(res, 'createBookingItem', error);
    }
};

// ==========================================
// PATCH /api/booking-items/:id
// ==========================================
exports.updateBookingItem = async (req, res) => {
    try {
        const { id } = req.params;
        const body = req.body || {};

        if (!isObjectId(id)) {
            return res.status(400).json({ status: 'error', message: 'معرف الحجز غير صالح' });
        }

        if (body.status === undefined && body.queue_number === undefined) {
            return res.status(400).json({ status: 'error', message: 'يجب إرسال status أو queue_number على الأقل' });
        }

        if (body.status !== undefined && !BOOKING_ITEM_STATUSES.includes(body.status)) {
            return res.status(400).json({ status: 'error', message: 'حالة الحجز غير صالحة' });
        }

        let queueNumber;
        if (body.queue_number !== undefined) {
            queueNumber = parsePositiveInteger(body.queue_number);
            if (queueNumber === null) {
                return res.status(400).json({ status: 'error', message: 'queue_number يجب أن يكون رقمًا صحيحًا موجبًا' });
            }
        }

        const item = await BookingItem.findById(id);
        if (!item || item.deleted_at) {
            return res.status(404).json({ status: 'error', message: 'عنصر الحجز غير موجود' });
        }

        if (req.user.role !== 'admin' && !(await doctorOwnsBooking(req.user, item.booking_id))) {
            return res.status(403).json({ status: 'error', message: 'لا تملك صلاحية لتعديل هذا الحجز' });
        }

        if (queueNumber !== undefined) {
            if (await queueNumberTaken(item.booking_id, queueNumber, item._id)) {
                return res.status(409).json({ status: 'error', message: 'رقم الدور مستخدم بالفعل في هذه الجلسة' });
            }
            item.queue_number = queueNumber;
        }

        const previousStatus = item.status;

        if (body.status !== undefined) {
            if (body.status === 'completed' && !['accepted', 'completed'].includes(previousStatus)) {
                return res.status(409).json({ status: 'error', message: 'لا يمكن إكمال حجز غير مقبول' });
            }

            // Re-activating a rejected/cancelled item takes a seat again.
            if (INACTIVE_STATUSES.includes(previousStatus) && !INACTIVE_STATUSES.includes(body.status)) {
                const booking = await Booking.findById(item.booking_id).lean();
                if (booking && await isSessionFull(booking, item._id)) {
                    return res.status(409).json({ status: 'error', message: 'الجلسة ممتلئة' });
                }
                item.no_show = false;
            }

            item.status = body.status;

            if (body.status === 'completed') {
                const now = new Date();
                item.completed_at = item.completed_at || now;
                item.actual_ended_at = item.actual_ended_at || now;

                if (item.actual_started_at && item.actual_duration_minutes === undefined) {
                    const duration = calculateDuration(item.actual_started_at, item.actual_ended_at);
                    if (duration !== undefined) item.actual_duration_minutes = duration;
                }
            } else {
                item.completed_at = null;
            }
        }

        await item.save();

        if (body.status === 'accepted' && previousStatus !== 'accepted') {
            await notifyInApp(
                item.user_id,
                'booking_accepted',
                'تم قبول حجزك',
                `تم قبول حجزك. رقم دورك هو ${item.queue_number}.`,
                item
            );

            void sendCriticalEmail(
                item.user_id,
                'تم قبول حجزك',
                `<p>تم قبول حجزك. رقم دورك هو <strong>${item.queue_number}</strong>.</p>`
            );
        }

        await logAudit(req, 'BOOKING_ITEM_UPDATED', item, {
            previous_status: previousStatus,
            new_status: item.status,
            queue_number: item.queue_number
        });

        return res.status(200).json({
            status: 'success',
            message: 'تم تحديث عنصر الحجز بنجاح',
            data: { booking_item: serializeBookingItem(item) }
        });
    } catch (error) {
        return handleError(res, 'updateBookingItem', error);
    }
};

// ==========================================
// PATCH /api/booking-items/:id/complete
// ==========================================
exports.completeBookingItem = async (req, res) => {
    try {
        const { id } = req.params;
        const body = req.body || {};

        if (!isObjectId(id)) {
            return res.status(400).json({ status: 'error', message: 'معرف الحجز غير صالح' });
        }

        const item = await BookingItem.findById(id);
        if (!item || item.deleted_at) {
            return res.status(404).json({ status: 'error', message: 'عنصر الحجز غير موجود' });
        }

        if (req.user.role !== 'admin' && !(await doctorOwnsBooking(req.user, item.booking_id))) {
            return res.status(403).json({ status: 'error', message: 'لا تملك صلاحية لإكمال هذا الحجز' });
        }

        if (item.status !== 'accepted') {
            return res.status(409).json({ status: 'error', message: 'لا يمكن إكمال حجز غير مقبول' });
        }

        let startedAt = item.actual_started_at;
        if (body.actual_started_at !== undefined) {
            startedAt = parseDate(body.actual_started_at);
            if (!startedAt) {
                return res.status(400).json({ status: 'error', message: 'actual_started_at غير صالح' });
            }
        }

        let endedAt = new Date();
        if (body.actual_ended_at !== undefined) {
            endedAt = parseDate(body.actual_ended_at);
            if (!endedAt) {
                return res.status(400).json({ status: 'error', message: 'actual_ended_at غير صالح' });
            }
        }

        if (startedAt && endedAt < startedAt) {
            return res.status(400).json({ status: 'error', message: 'actual_ended_at يجب أن يكون بعد actual_started_at' });
        }

        let duration;
        if (body.actual_duration_minutes !== undefined) {
            duration = Number(body.actual_duration_minutes);
            if (body.actual_duration_minutes === null || body.actual_duration_minutes === ''
                || !Number.isFinite(duration) || duration < 0) {
                return res.status(400).json({ status: 'error', message: 'actual_duration_minutes غير صالح' });
            }
        } else {
            duration = calculateDuration(startedAt, endedAt);
        }

        // Report fields can be sent at the top level or inside "report".
        const description = body.report_description ?? body.description ?? body.report?.description;
        const medicines = body.medicines ?? body.report?.medicines;
        const reportUpdate = {};

        if (description !== undefined) {
            if (typeof description !== 'string') {
                return res.status(400).json({ status: 'error', message: 'report description must be a string' });
            }
            if (description.trim().length > 2000) {
                return res.status(400).json({ status: 'error', message: 'report description must be at most 2000 characters' });
            }
            reportUpdate.description = description.trim();
        }

        if (medicines !== undefined) {
            if (!Array.isArray(medicines) || medicines.length > 50) {
                return res.status(400).json({ status: 'error', message: 'medicines must be an array of at most 50 items' });
            }
            if (medicines.some((medicine) => typeof medicine !== 'string' || medicine.trim().length > 100)) {
                return res.status(400).json({ status: 'error', message: 'every medicine must be a string of at most 100 characters' });
            }
            reportUpdate.medicines = medicines.map((medicine) => medicine.trim());
        }

        item.status = 'completed';
        item.completed_at = new Date();
        item.actual_started_at = startedAt || null;
        item.actual_ended_at = endedAt;
        item.no_show = body.no_show === true || body.no_show === 'true';

        if (duration !== undefined) item.actual_duration_minutes = duration;

        await item.save();

        const booking = await Booking.findById(item.booking_id).select('portfolio_id').lean();
        const report = booking && await Report.findOneAndUpdate(
            { user_id: item.user_id, portfolio_id: booking.portfolio_id },
            Object.keys(reportUpdate).length
                ? { $set: reportUpdate }
                : { $setOnInsert: { description: '', medicines: [] } },
            { new: true, upsert: true, setDefaultsOnInsert: true }
        );

        await notifyInApp(
            item.user_id,
            'queue_update',
            'تمت زيارتك',
            'تم إكمال زيارتك بنجاح. نتمنى لك الشفاء العاجل.',
            item
        );

        await logAudit(req, 'BOOKING_ITEM_COMPLETED', item, {
            actual_duration_minutes: item.actual_duration_minutes ?? null,
            no_show: item.no_show
        });

        return res.status(200).json({
            status: 'success',
            message: 'تم إكمال الحجز بنجاح',
            data: {
                booking_item: serializeBookingItem(item),
                report
            }
        });
    } catch (error) {
        return handleError(res, 'completeBookingItem', error);
    }
};

// ==========================================
// PATCH /api/booking-items/:id/no-show
// ==========================================
exports.markBookingItemNoShow = async (req, res) => {
    try {
        const { id } = req.params;
        const body = req.body || {};

        if (!isObjectId(id)) {
            return res.status(400).json({ status: 'error', message: 'معرف الحجز غير صالح' });
        }

        if (body.reason !== undefined
            && (typeof body.reason !== 'string' || body.reason.trim().length > 500)) {
            return res.status(400).json({ status: 'error', message: 'reason يجب ألا يزيد عن 500 حرف' });
        }

        const item = await BookingItem.findById(id);
        if (!item || item.deleted_at) {
            return res.status(404).json({ status: 'error', message: 'عنصر الحجز غير موجود' });
        }

        if (req.user.role !== 'admin' && !(await doctorOwnsBooking(req.user, item.booking_id))) {
            return res.status(403).json({ status: 'error', message: 'لا تملك صلاحية لتعديل هذا الحجز' });
        }

        if (['completed', 'rejected', 'cancelled'].includes(item.status) || item.no_show) {
            return res.status(409).json({ status: 'error', message: 'لا يمكن تسجيل عدم حضور لهذا الحجز' });
        }

        const reason = body.reason !== undefined ? body.reason.trim() : '';

        item.status = 'cancelled';
        item.no_show = true;
        item.completed_at = null;
        if (reason) item.cancellation_reason = reason;

        await item.save();

        await notifyInApp(
            item.user_id,
            'appointment_cancelled',
            'تم إلغاء موعدك',
            reason || 'تم تسجيل عدم حضورك، وتم إلغاء موعدك.',
            item
        );

        void sendCriticalEmail(
            item.user_id,
            'تم إلغاء موعدك',
            `<p>${escapeHtml(reason) || 'تم تسجيل عدم حضورك، وتم إلغاء موعدك.'}</p>`
        );

        const nextItem = await BookingItem.findOne({
            booking_id: item.booking_id,
            deleted_at: null,
            status: { $in: ['pending', 'accepted'] },
            queue_number: { $gt: item.queue_number }
        })
            .sort({ queue_number: 1 })
            .lean();

        if (nextItem) {
            await notifyInApp(
                nextItem.user_id,
                'queue_update',
                'اقترب دورك',
                `اقترب دورك في قائمة الانتظار. رقم دورك هو ${nextItem.queue_number}.`,
                nextItem
            );
        }

        await logAudit(req, 'BOOKING_ITEM_NO_SHOW', item, {
            reason: reason || null,
            next_booking_item_id: nextItem ? String(nextItem._id) : null
        });

        return res.status(200).json({
            status: 'success',
            message: 'تم تسجيل عدم الحضور بنجاح',
            data: { booking_item: serializeBookingItem(item) }
        });
    } catch (error) {
        return handleError(res, 'markBookingItemNoShow', error);
    }
};

// ==========================================
// DELETE /api/booking-items/:id
// ==========================================
exports.deleteBookingItem = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isObjectId(id)) {
            return res.status(400).json({ status: 'error', message: 'معرف الحجز غير صالح' });
        }

        const item = await BookingItem.findById(id);
        if (!item || !(await canAccessBookingItem(req.user, item))) {
            return res.status(404).json({ status: 'error', message: 'عنصر الحجز غير موجود' });
        }

        if (item.deleted_at) {
            return res.status(409).json({ status: 'error', message: 'عنصر الحجز محذوف بالفعل' });
        }

        item.deleted_at = new Date();
        item.deleted_by = req.user._id;

        await item.save();

        await logAudit(req, 'BOOKING_ITEM_DELETED', item, {
            booking_id: String(item.booking_id),
            user_id: String(item.user_id)
        });

        return res.status(200).json({
            status: 'success',
            message: 'تم حذف عنصر الحجز بنجاح',
            data: { booking_item: serializeBookingItem(item) }
        });
    } catch (error) {
        return handleError(res, 'deleteBookingItem', error);
    }
};

// ==========================================
// PATCH /api/booking-items/:id/restore
// ==========================================
exports.restoreBookingItem = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isObjectId(id)) {
            return res.status(400).json({ status: 'error', message: 'معرف الحجز غير صالح' });
        }

        const item = await BookingItem.findById(id);
        if (!item || !(await canAccessBookingItem(req.user, item))) {
            return res.status(404).json({ status: 'error', message: 'عنصر الحجز غير موجود' });
        }

        if (!item.deleted_at) {
            return res.status(400).json({ status: 'error', message: 'عنصر الحجز غير محذوف' });
        }

        const booking = await Booking.findById(item.booking_id).lean();
        if (!booking || booking.deleted_at || booking.status === 'cancelled') {
            return res.status(409).json({ status: 'error', message: 'لا يمكن استرجاع الحجز لأن الجلسة ملغاة أو غير موجودة' });
        }

        if (await queueNumberTaken(item.booking_id, item.queue_number, item._id)) {
            return res.status(409).json({ status: 'error', message: 'رقم الدور مستخدم بالفعل في هذه الجلسة' });
        }

        if (!INACTIVE_STATUSES.includes(item.status) && await isSessionFull(booking, item._id)) {
            return res.status(409).json({ status: 'error', message: 'لا يمكن استرجاع الحجز لأن الجلسة ممتلئة' });
        }

        item.deleted_at = null;
        item.deleted_by = null;

        await item.save();

        await logAudit(req, 'BOOKING_ITEM_RESTORED', item, {
            booking_id: String(item.booking_id),
            user_id: String(item.user_id)
        });

        return res.status(200).json({
            status: 'success',
            message: 'تم استرجاع عنصر الحجز بنجاح',
            data: { booking_item: serializeBookingItem(item) }
        });
    } catch (error) {
        return handleError(res, 'restoreBookingItem', error);
    }
};
