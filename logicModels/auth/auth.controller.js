// logicModels/auth/auth.controller.js
// Authentication controller — handles user registration, login, password management, and email verification.

const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const speakeasy = require('speakeasy');
const User = require('../../models/User.entity');
const RefreshToken = require('../../models/RefreshToken.entity');
const DoctorPortfolio = require('../../models/DoctorPortfolio.entity');
const config = require('../../config/env-config');
const { sendEmail } = require('../../services/emailService');

// ==========================================
// Helper Functions
// ==========================================

/**
 * Generate access token (JWT) for a user.
 */
function generateAccessToken(user) {
  return jwt.sign(
    {
      user_id: user.user_id,
      email: user.email,
      role: user.role
    },
    config.auth.jwt.secret,
    { expiresIn: config.auth.jwt.expires_in }
  );
}

/**
 * Generate refresh token and store in database.
 */
async function generateRefreshToken(user) {
  const token = crypto.randomBytes(64).toString('hex');
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 7); // 7 days

  await RefreshToken.create({
    user_id: user._id,
    token,
    expires_at: expiresAt
  });

  return token;
}

/**
 * Set authentication cookies on the response.
 */
function setAuthCookies(res, accessToken, refreshToken) {
  res.cookie('session_token', accessToken, {
    httpOnly: true,
    secure: config.server.global.env === 'production',
    sameSite: 'strict',
    maxAge: 24 * 60 * 60 * 1000 // 1 day
  });

  res.cookie('refresh_token', refreshToken, {
    httpOnly: true,
    secure: config.server.global.env === 'production',
    sameSite: 'strict',
    maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
  });
}

/**
 * Clear authentication cookies from the response.
 */
function clearAuthCookies(res) {
  res.clearCookie('session_token');
  res.clearCookie('refresh_token');
}

/**
 * Safe user object (without sensitive data).
 */
function safeUser(user) {
  return {
    user_id: user.user_id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    address: user.address,
    birth_date: user.birth_date,
    role: user.role,
    status: user.status,
    image_profile: user.image_profile,
    email_verified: user.email_verified,
    enable_2fa: user.enable_2fa
  };
}

// ==========================================
// Registration
// ==========================================

/**
 * POST /api/auth/register/patient
 * Register a new patient account.
 */
exports.registerPatient = async (req, res) => {
  const { name, email, password, phone, address } = req.body;

  // Check if email already exists
  const existingUser = await User.findOne({ email: email.toLowerCase() });
  if (existingUser) {
    return res.status(409).json({
      status: 'error',
      message: 'البريد الإلكتروني مسجل بالفعل'
    });
  }

  // Hash password
  const saltRounds = config.auth.bcrypt.salt || 12;
  const password_hash = await bcrypt.hash(password, saltRounds);

  // Create user
  const user = await User.create({
    user_id: crypto.randomUUID(),
    role: 'patient',
    status: 'active',
    name,
    email: email.toLowerCase(),
    password_hash,
    phone,
    address,
    email_verified: false,
    enable_2fa: false
  });

  // Generate tokens
  const accessToken = generateAccessToken(user);
  const refreshToken = await generateRefreshToken(user);

  // Set cookies
  setAuthCookies(res, accessToken, refreshToken);

  // Send verification email (optional - don't fail if email fails)
  try {
    const verificationToken = crypto.randomBytes(32).toString('hex');
    user.token = verificationToken;
    await user.save();

    const verificationLink = `${config.server.global.url}/auth/verify-email/${verificationToken}`;
    await sendEmail({
      to: user.email,
      subject: 'تأكيد البريد الإلكتروني - Doctory',
      html: `
        <h2>مرحباً ${user.name}،</h2>
        <p>شكراً لتسجيلك في Doctory.</p>
        <p>يرجى تأكيد بريد الإلكتروني عن طريق الضغط على الرابط التالي:</p>
        <a href="${verificationLink}">تأكيد البريد الإلكتروني</a>
        <p>سيexpira هذا الرابط خلال 24 ساعة.</p>
      `
    });
  } catch (emailError) {
    console.error('Failed to send verification email:', emailError);
    // Don't fail the registration if email fails
  }

  res.status(201).json({
    status: 'success',
    message: 'تم إنشاء الحساب بنجاح',
    data: { user: safeUser(user) }
  });
};

/**
 * POST /api/auth/register/doctor
 * Register a new doctor account.
 */
exports.registerDoctor = async (req, res) => {
  const { name, email, password, phone, specialty, title, working_hours } = req.body;

  // Check if email already exists
  const existingUser = await User.findOne({ email: email.toLowerCase() });
  if (existingUser) {
    return res.status(409).json({
      status: 'error',
      message: 'البريد الإلكتروني مسجل بالفعل'
    });
  }

  // Check if medical ID was uploaded
  if (!req.file) {
    return res.status(400).json({
      status: 'error',
      message: 'يجب رفع صورة بطاقة النقابة الطبية'
    });
  }

  // Hash password
  const saltRounds = config.auth.bcrypt.salt || 12;
  const password_hash = await bcrypt.hash(password, saltRounds);

  // Create user (pending until admin approves)
  const user = await User.create({
    user_id: crypto.randomUUID(),
    role: 'doctor',
    status: 'pending',
    name,
    email: email.toLowerCase(),
    password_hash,
    phone,
    email_verified: false,
    enable_2fa: true // 2FA is mandatory for doctors
  });

  // Create doctor portfolio
  const portfolio = await DoctorPortfolio.create({
    portfolio_id: crypto.randomUUID(),
    user_id: user._id,
    doctor_name: name,
    specialty,
    title,
    phone_number: phone,
    working_hours: working_hours || 'Sat-Thu 09:00-17:00',
    verification_status: 'pending',
    medical_id_image: `/uploads/${req.file.filename}`,
    medical_id_submitted_at: new Date()
  });

  // Generate tokens
  const accessToken = generateAccessToken(user);
  const refreshToken = await generateRefreshToken(user);

  // Set cookies
  setAuthCookies(res, accessToken, refreshToken);

  // Send notification to admins (optional)
  try {
    // TODO: Send notification to admins about new doctor registration
  } catch (notificationError) {
    console.error('Failed to notify admins:', notificationError);
  }

  res.status(201).json({
    status: 'success',
    message: 'تم إرسال طلب التسجيل. سيتم مراجعته من قبل الإدارة.',
    data: {
      user: safeUser(user),
      portfolio: {
        portfolio_id: portfolio.portfolio_id,
        verification_status: portfolio.verification_status
      }
    }
  });
};

// ==========================================
// Login & Authentication
// ==========================================

/**
 * POST /api/auth/login
 * Authenticate a user and issue JWT tokens.
 */
exports.login = async (req, res) => {
  const { email, password } = req.body;

  // Find user
  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) {
    return res.status(401).json({
      status: 'error',
      message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة'
    });
  }

  // Check if account is suspended or deleted
  if (user.status === 'suspended' || user.deleted_at) {
    return res.status(403).json({
      status: 'error',
      message: 'الحساب موقوف أو محذوف'
    });
  }

  // Verify password
  const isPasswordValid = await bcrypt.compare(password, user.password_hash);
  if (!isPasswordValid) {
    return res.status(401).json({
      status: 'error',
      message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة'
    });
  }

  // Check if 2FA is required
  if (user.enable_2fa) {
    // For 2FA, we don't issue tokens yet - user needs to verify TOTP first
    return res.status(200).json({
      status: 'success',
      message: 'يرجى إدخال رمز التحقق ثنائي الخطوة',
      data: {
        requires_2fa: true,
        user_id: user.user_id
      }
    });
  }

  // Generate tokens
  const accessToken = generateAccessToken(user);
  const refreshToken = await generateRefreshToken(user);

  // Set cookies
  setAuthCookies(res, accessToken, refreshToken);

  // Update last login
  user.last_login = new Date();
  await user.save();

  res.status(200).json({
    status: 'success',
    message: 'تم تسجيل الدخول بنجاح',
    data: { user: safeUser(user) }
  });
};

/**
 * POST /api/auth/2fa/verify
 * Verify the TOTP code generated by the authenticator app.
 */
exports.verify2FA = async (req, res) => {
  const { token, user_id } = req.body;

  if (!token || token.length !== 6) {
    return res.status(400).json({
      status: 'error',
      message: 'رمز التحقق يجب أن يكون 6 أرقام'
    });
  }

  // Find user
  const user = await User.findOne({ user_id });
  if (!user || !user.enable_2fa || !user.secure_key) {
    return res.status(400).json({
      status: 'error',
      message: 'المصادقة الثنائية غير مفعلة لهذا الحساب'
    });
  }

  // Verify TOTP code
  const isValid = speakeasy.totp.verify({
    secret: user.secure_key,
    encoding: 'base32',
    token,
    window: 1 // Allow 30 seconds window
  });

  if (!isValid) {
    return res.status(401).json({
      status: 'error',
      message: 'رمز التحقق غير صحيح'
    });
  }

  // Generate tokens
  const accessToken = generateAccessToken(user);
  const refreshToken = await generateRefreshToken(user);

  // Set cookies
  setAuthCookies(res, accessToken, refreshToken);

  // Update last login
  user.last_login = new Date();
  await user.save();

  res.status(200).json({
    status: 'success',
    message: 'تم التحقق وتسجيل الدخول بنجاح',
    data: { user: safeUser(user) }
  });
};

/**
 * POST /api/auth/refresh
 * Issue a new Access token from a valid refresh token.
 */
exports.refresh = async (req, res) => {
  const { refresh_token } = req.body;

  if (!refresh_token) {
    return res.status(401).json({
      status: 'error',
      message: 'رمز التحديث مطلوب'
    });
  }

  // Find refresh token
  const refreshTokenDoc = await RefreshToken.findOne({ token: refresh_token })
    .populate('user_id');

  if (!refreshTokenDoc) {
    return res.status(401).json({
      status: 'error',
      message: 'رمز التحديث غير صحيح'
    });
  }

  // Check if expired or revoked
  if (refreshTokenDoc.revoked_at || refreshTokenDoc.expires_at < new Date()) {
    return res.status(401).json({
      status: 'error',
      message: 'رمز التحديث منتهي الصلاحية'
    });
  }

  // Revoke old token
  refreshTokenDoc.revoked_at = new Date();
  await refreshTokenDoc.save();

  // Generate new tokens
  const user = refreshTokenDoc.user_id;
  const accessToken = generateAccessToken(user);
  const newRefreshToken = await generateRefreshToken(user);

  // Set cookies
  setAuthCookies(res, accessToken, newRefreshToken);

  res.status(200).json({
    status: 'success',
    message: 'تم تحديث رمز الدخول',
    data: { token: accessToken }
  });
};

/**
 * GET /api/auth/me
 * Get the information of the current authenticated user.
 */
exports.me = async (req, res) => {
  const user = await User.findOne({ user_id: req.user.user_id });

  if (!user) {
    return res.status(404).json({
      status: 'error',
      message: 'المستخدم غير موجود'
    });
  }

  res.status(200).json({
    status: 'success',
    data: { user: safeUser(user) }
  });
};

/**
 * POST /api/auth/logout
 * Revoke the refresh token and clear the HTTP-Only cookies.
 */
exports.logout = async (req, res) => {
  const refreshToken = req.cookies.refresh_token;

  if (refreshToken) {
    // Revoke refresh token
    await RefreshToken.updateOne(
      { token: refreshToken },
      { revoked_at: new Date() }
    );
  }

  // Clear cookies
  clearAuthCookies(res);

  res.status(200).json({
    status: 'success',
    message: 'تم تسجيل الخروج بنجاح'
  });
};

// ==========================================
// Password Management
// ==========================================

/**
 * POST /api/auth/forgot-password
 * Start the password reset flow.
 */
exports.forgotPassword = async (req, res) => {
  const { email } = req.body;

  // Always return success (anti-enumeration)
  const user = await User.findOne({ email: email.toLowerCase() });

  if (user && !user.deleted_at) {
    // Generate reset token
    const resetToken = crypto.randomBytes(32).toString('hex');
    user.token = resetToken;
    await user.save();

    // Send reset email
    try {
      const resetLink = `${config.server.global.url}/auth/reset-password/${resetToken}`;
      await sendEmail({
        to: user.email,
        subject: 'إعادة تعيين كلمة المرور - Doctory',
        html: `
          <h2>مرحباً ${user.name}،</h2>
          <p>تلقينا طلباً لإعادة تعيين كلمة المرور الخاصة بحسابك.</p>
          <p>يرجى الضغط على الرابط التالي لإعادة تعيين كلمة المرور:</p>
          <a href="${resetLink}">إعادة تعيين كلمة المرور</a>
          <p>سيexpira هذا الرابط خلال ساعة واحدة.</p>
          <p>إذا لم تطلب إعادة تعيين كلمة المرور، يمكنك تجاهل هذا البريد.</p>
        `
      });
    } catch (emailError) {
      console.error('Failed to send reset email:', emailError);
    }
  }

  // Always return the same message (anti-enumeration)
  res.status(200).json({
    status: 'success',
    message: 'إذا كان البريد الإلكتروني مسجلاً، فستتلقى رابط إعادة تعيين كلمة المرور'
  });
};

/**
 * POST /api/auth/reset-password
 * Set a new password using a valid reset token.
 */
exports.resetPassword = async (req, res) => {
  const { token, new_password } = req.body;

  if (!token || !new_password) {
    return res.status(400).json({
      status: 'error',
      message: 'الرمز وكلمة المرور الجديدة مطلوبان'
    });
  }

  // Find user with this token
  const user = await User.findOne({ token });

  if (!user) {
    return res.status(400).json({
      status: 'error',
      message: 'رمز إعادة التعيين غير صحيح أو منتهي الصلاحية'
    });
  }

  // Hash new password
  const saltRounds = config.auth.bcrypt.salt || 12;
  const password_hash = await bcrypt.hash(new_password, saltRounds);

  // Update password and clear token
  user.password_hash = password_hash;
  user.token = null;
  await user.save();

  // Revoke all refresh tokens
  await RefreshToken.updateMany(
    { user_id: user._id },
    { revoked_at: new Date() }
  );

  res.status(200).json({
    status: 'success',
    message: 'تم إعادة تعيين كلمة المرور بنجاح'
  });
};

/**
 * POST /api/auth/change-password
 * Change the password from the settings page.
 */
exports.changePassword = async (req, res) => {
  const { current_password, new_password } = req.body;

  if (!current_password || !new_password) {
    return res.status(400).json({
      status: 'error',
      message: 'كلمة المرور الحالية والجديدة مطلوبتان'
    });
  }

  // Find user
  const user = await User.findOne({ user_id: req.user.user_id });

  if (!user) {
    return res.status(404).json({
      status: 'error',
      message: 'المستخدم غير موجود'
    });
  }

  // Verify current password
  const isPasswordValid = await bcrypt.compare(current_password, user.password_hash);
  if (!isPasswordValid) {
    return res.status(401).json({
      status: 'error',
      message: 'كلمة المرور الحالية غير صحيحة'
    });
  }

  // Hash new password
  const saltRounds = config.auth.bcrypt.salt || 12;
  const password_hash = await bcrypt.hash(new_password, saltRounds);

  // Update password
  user.password_hash = password_hash;
  await user.save();

  // Revoke all refresh tokens
  await RefreshToken.updateMany(
    { user_id: user._id },
    { revoked_at: new Date() }
  );

  res.status(200).json({
    status: 'success',
    message: 'تم تغيير كلمة المرور بنجاح'
  });
};

// ==========================================
// Email Verification
// ==========================================

/**
 * POST /api/auth/verify-email
 * Confirm the account email address.
 */
exports.verifyEmail = async (req, res) => {
  const { token } = req.body;

  if (!token) {
    return res.status(400).json({
      status: 'error',
      message: 'رمز التحقق مطلوب'
    });
  }

  // Find user with this token
  const user = await User.findOne({ token });

  if (!user) {
    return res.status(400).json({
      status: 'error',
      message: 'رمز التحقق غير صحيح'
    });
  }

  // Mark email as verified
  user.email_verified = true;
  user.token = null;
  await user.save();

  res.status(200).json({
    status: 'success',
    message: 'تم تأكيد البريد الإلكتروني بنجاح'
  });
};

/**
 * POST /api/auth/resend-verification
 * Send a new email verification link.
 */
exports.resendVerification = async (req, res) => {
  const { email } = req.body;

  // Always return success (anti-enumeration)
  const user = await User.findOne({ email: email.toLowerCase() });

  if (user && !user.email_verified && !user.deleted_at) {
    // Generate new verification token
    const verificationToken = crypto.randomBytes(32).toString('hex');
    user.token = verificationToken;
    await user.save();

    // Send verification email
    try {
      const verificationLink = `${config.server.global.url}/auth/verify-email/${verificationToken}`;
      await sendEmail({
        to: user.email,
        subject: 'تأكيد البريد الإلكتروني - Doctory',
        html: `
          <h2>مرحباً ${user.name}،</h2>
          <p>يرجى تأكيد بريد الإلكتروني عن طريق الضغط على الرابط التالي:</p>
          <a href="${verificationLink}">تأكيد البريد الإلكتروني</a>
          <p>سيexpira هذا الرابط خلال 24 ساعة.</p>
        `
      });
    } catch (emailError) {
      console.error('Failed to send verification email:', emailError);
    }
  }

  // Always return the same message (anti-enumeration)
  res.status(200).json({
    status: 'success',
    message: 'إذا كان البريد الإلكتروني غير مؤكد، فستتلقى رابط تأكيد جديد'
  });
};
