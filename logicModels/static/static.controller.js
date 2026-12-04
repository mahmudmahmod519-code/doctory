const User = require('../../models/User.entity.js');
const BookingItem = require('../../models/BookingItem.entity.js');
const mailer = require('../../utils/mailer.js');
const config = require('../../config/env-config.js');

const STATS_CACHE_TTL_MS = 10 * 60 * 1000;
let statsCache = null;

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[char]));
}

// POST /api/contact
exports.postContact = async (req, res) => {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const message = String(req.body.message || '').trim();

    const supportEmail = process.env.SUPPORT_EMAIL || config.email.from || 'support@doctory.app';
    const safeName = escapeHtml(name);
    const safeEmail = escapeHtml(email);
    const safeMessage = escapeHtml(message).replace(/\r?\n/g, '<br>');

    const result = await mailer.sendEmail({
        to: supportEmail,
        subject: `رسالة تواصل جديدة من ${safeName} - Doctory`,
        html: `
            <h2>رسالة جديدة من نموذج اتصل بنا</h2>
            <p><strong>الاسم:</strong> ${safeName}</p>
            <p><strong>البريد الإلكتروني:</strong> ${safeEmail}</p>
            <p><strong>الرسالة:</strong></p>
            <p>${safeMessage}</p>
        `
    });

    if (!result || result.success === false) {
        return res.status(500).json({
            status: 'error',
            message: 'تعذر إرسال الرسالة حالياً. حاول مرة أخرى لاحقاً.'
        });
    }

    return res.status(200).json({
        status: 'success',
        message: 'تم إرسال رسالتك بنجاح. سنرد عليك في أقرب وقت.'
    });
};

// GET /api/public/stats
exports.getPublicStats = async (req, res) => {
    const now = Date.now();
    if (statsCache && statsCache.expiresAt > now) {
        return res.status(200).json({
            status: 'success',
            data: statsCache.data
        });
    }

    const [doctorsCount, bookingsCount, avgResult] = await Promise.all([
        User.countDocuments({ role: 'doctor', status: 'active', deleted_at: null }),
        BookingItem.countDocuments({ status: 'completed', deleted_at: null }),
        BookingItem.aggregate([
            {
                $match: {
                    status: 'completed',
                    deleted_at: null,
                    actual_duration_minutes: { $gt: 0 }
                }
            },
            {
                $group: {
                    _id: null,
                    avg: { $avg: '$actual_duration_minutes' }
                }
            }
        ])
    ]);

    const rawAvg = Array.isArray(avgResult) && avgResult[0] && typeof avgResult[0].avg === 'number'
        ? avgResult[0].avg
        : 0;

    const data = {
        doctors_count: doctorsCount,
        bookings_count: bookingsCount,
        avg_saved_minutes: Math.round(rawAvg)
    };

    statsCache = {
        data,
        expiresAt: now + STATS_CACHE_TTL_MS
    };

    return res.status(200).json({
        status: 'success',
        data
    });
};
