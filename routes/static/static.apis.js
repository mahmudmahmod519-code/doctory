const router = require('express').Router();
const Joi = require('joi');
const validate = require('../../middleware/validate');
const controller = require('../../logicModels/static/static.controller.js');

const contactSchema = Joi.object({
    name: Joi.string().trim().min(2).max(80).required(),
    email: Joi.string().email().lowercase().trim().required(),
    message: Joi.string().trim().min(10).max(2000).required()
});

const CONTACT_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
const CONTACT_RATE_LIMIT_MAX = 3;
const contactAttempts = new Map();

function jsonCatchError(handler) {
    return async (req, res) => {
        try {
            await handler(req, res);
        } catch (err) {
            console.error('Static API error:', err);
            if (!res.headersSent) {
                res.status(500).json({
                    status: 'error',
                    message: 'حدث خطأ في الخادم'
                });
            }
        }
    };
}

function contactRateLimiter(req, res, next) {
    const now = Date.now();
    const ip = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';

    if (contactAttempts.size > 1000) {
        for (const [key, entry] of contactAttempts.entries()) {
            if (entry.resetAt <= now) {
                contactAttempts.delete(key);
            }
        }
    }

    const existing = contactAttempts.get(ip);
    if (!existing || existing.resetAt <= now) {
        contactAttempts.set(ip, {
            count: 1,
            resetAt: now + CONTACT_RATE_LIMIT_WINDOW_MS
        });
        return next();
    }

    if (existing.count >= CONTACT_RATE_LIMIT_MAX) {
        return res.status(429).json({
            status: 'error',
            message: 'تم تجاوز الحد المسموح به للرسائل. حاول مرة أخرى لاحقاً.'
        });
    }

    existing.count += 1;
    return next();
}

// POST /api/contact
router.post('/contact', validate(contactSchema), contactRateLimiter, jsonCatchError(controller.postContact));

// GET /api/public/stats
router.get('/public/stats', jsonCatchError(controller.getPublicStats));

module.exports = router;
