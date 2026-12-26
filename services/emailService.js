// services/emailService.js
// Email service using Nodemailer for sending transactional emails.

const nodemailer = require('nodemailer');
const config = require('../config/env-config');

// Create reusable transporter
let transporter = null;

/**
 * Get or create the email transporter.
 */
function getTransporter() {
  if (transporter) {
    return transporter;
  }

  // Check if email is configured
  if (!config.email.host || !config.email.user || !config.email.pass) {
    console.warn('⚠️  Email service not configured. Emails will not be sent.');
    return null;
  }

  transporter = nodemailer.createTransport({
    host: config.email.host,
    port: config.email.port,
    secure: config.email.port === 465, // true for 465, false for other ports
    auth: {
      user: config.email.user,
      pass: config.email.pass
    }
  });

  return transporter;
}

/**
 * Send an email.
 * @param {Object} options - Email options
 * @param {string} options.to - Recipient email address
 * @param {string} options.subject - Email subject
 * @param {string} options.html - HTML content
 * @param {string} options.text - Plain text content (optional)
 * @returns {Promise<Object>} - Send result
 */
async function sendEmail({ to, subject, html, text }) {
  const mailTransporter = getTransporter();

  if (!mailTransporter) {
    // Email not configured - log and return success (for development)
    console.log('📧 Email would be sent (not configured):', { to, subject });
    return { messageId: 'dev-mode', accepted: [to] };
  }

  const mailOptions = {
    from: config.email.from || `"Doctory" <${config.email.user}>`,
    to,
    subject,
    html,
    text: text || html.replace(/<[^>]*>/g, '') // Strip HTML for text version
  };

  try {
    const info = await mailTransporter.sendMail(mailOptions);
    console.log('✅ Email sent:', info.messageId);
    return info;
  } catch (error) {
    console.error('❌ Failed to send email:', error);
    throw error;
  }
}

/**
 * Send a verification email.
 * @param {string} to - Recipient email
 * @param {string} name - User's name
 * @param {string} token - Verification token
 */
async function sendVerificationEmail(to, name, token) {
  const verificationLink = `${config.server.global.url}/auth/verify-email/${token}`;
  
  await sendEmail({
    to,
    subject: 'تأكيد البريد الإلكتروني - Doctory',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #333;">مرحباً ${name}،</h2>
        <p style="color: #666; line-height: 1.6;">
          شكراً لتسجيلك في Doctory.
        </p>
        <p style="color: #666; line-height: 1.6;">
          يرجى تأكيد بريد الإلكتروني عن طريق الضغط على الزر أدناه:
        </p>
        <div style="text-align: center; margin: 30px 0;">
          <a href="${verificationLink}" 
             style="background-color: #4CAF50; color: white; padding: 12px 30px; 
                    text-decoration: none; border-radius: 5px; display: inline-block;">
            تأكيد البريد الإلكتروني
          </a>
        </div>
        <p style="color: #999; font-size: 12px;">
          أو انسخ هذا الرابط في المتصفح:<br>
          <a href="${verificationLink}" style="color: #4CAF50;">${verificationLink}</a>
        </p>
        <p style="color: #999; font-size: 12px;">
          سينتهي صلاحية هذا الرابط خلال 24 ساعة.
        </p>
      </div>
    `
  });
}

/**
 * Send a password reset email.
 * @param {string} to - Recipient email
 * @param {string} name - User's name
 * @param {string} token - Reset token
 */
async function sendPasswordResetEmail(to, name, token) {
  const resetLink = `${config.server.global.url}/auth/reset-password/${token}`;
  
  await sendEmail({
    to,
    subject: 'إعادة تعيين كلمة المرور - Doctory',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #333;">مرحباً ${name}،</h2>
        <p style="color: #666; line-height: 1.6;">
          تلقينا طلباً لإعادة تعيين كلمة المرور الخاصة بحسابك.
        </p>
        <p style="color: #666; line-height: 1.6;">
          يرجى الضغط على الزر أدناه لإعادة تعيين كلمة المرور:
        </p>
        <div style="text-align: center; margin: 30px 0;">
          <a href="${resetLink}" 
             style="background-color: #FF9800; color: white; padding: 12px 30px; 
                    text-decoration: none; border-radius: 5px; display: inline-block;">
            إعادة تعيين كلمة المرور
          </a>
        </div>
        <p style="color: #999; font-size: 12px;">
          أو انسخ هذا الرابط في المتصفح:<br>
          <a href="${resetLink}" style="color: #FF9800;">${resetLink}</a>
        </p>
        <p style="color: #999; font-size: 12px;">
          سينتهي صلاحية هذا الرابط خلال ساعة واحدة.
        </p>
        <p style="color: #999; font-size: 12px;">
          إذا لم تطلب إعادة تعيين كلمة المرور، يمكنك تجاهل هذا البريد الإلكتروني.
        </p>
      </div>
    `
  });
}

module.exports = {
  sendEmail,
  sendVerificationEmail,
  sendPasswordResetEmail
};
