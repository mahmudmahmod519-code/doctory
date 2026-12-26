// Integration tests — User API endpoints (routes/User/User.apis.js).
// Tests the actual HTTP endpoints with a real database.

const request = require('supertest');
const express = require('express');
const { connect, disconnect, clear } = require('../../helpers/db');
const { createUser, authCookie } = require('../../helpers/auth');
const User = require('../../../models/User.entity');

let app;

beforeAll(async () => {
  await connect();
  
  // Build a minimal Express app with the User routes
  app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use('/api/user', require('../../../routes/User/User.apis'));
});

beforeEach(async () => {
  await clear();
});

afterAll(async () => {
  await disconnect();
});

describe('PATCH /api/user/profile', () => {
  test('updates user profile successfully', async () => {
    const user = await createUser({ role: 'patient' });
    const cookie = authCookie(user);

    const res = await request(app)
      .patch('/api/user/profile')
      .set('Cookie', cookie)
      .send({
        name: 'Updated Name',
        phone: '+201099999999',
        address: 'New Address, Cairo'
      })
      .expect(200);

    expect(res.body.status).toBe('success');
    expect(res.body.message).toBe('تم تحديث البيانات بنجاح');
    expect(res.body.data.name).toBe('Updated Name');
    expect(res.body.data.phone).toBe('+201099999999');
    expect(res.body.data.address).toBe('New Address, Cairo');
  });

  test('rejects invalid email format', async () => {
    const user = await createUser({ role: 'patient' });
    const cookie = authCookie(user);

    const res = await request(app)
      .patch('/api/user/profile')
      .set('Cookie', cookie)
      .send({ email: 'not-an-email' })
      .expect(400);

    expect(res.body.success).toBe(false);
    expect(res.body.errors).toBeDefined();
  });

  test('rejects duplicate email', async () => {
    const user1 = await createUser({ role: 'patient', email: 'user1@test.com' });
    const user2 = await createUser({ role: 'patient', email: 'user2@test.com' });
    const cookie = authCookie(user2);

    const res = await request(app)
      .patch('/api/user/profile')
      .set('Cookie', cookie)
      .send({ email: 'user1@test.com' })
      .expect(409);

    expect(res.body.status).toBe('error');
    expect(res.body.message).toBe('البريد الإلكتروني مستخدم بالفعل');
  });

  test('rejects empty update', async () => {
    const user = await createUser({ role: 'patient' });
    const cookie = authCookie(user);

    const res = await request(app)
      .patch('/api/user/profile')
      .set('Cookie', cookie)
      .send({})
      .expect(400);

    expect(res.body.status).toBe('error');
    expect(res.body.message).toBe('لا توجد بيانات للتحديث');
  });

  test('rejects non-patient role', async () => {
    const doctor = await createUser({ role: 'doctor' });
    const cookie = authCookie(doctor);

    const res = await request(app)
      .patch('/api/user/profile')
      .set('Cookie', cookie)
      .send({ name: 'New Name' })
      .expect(403);

    expect(res.body.status).toBe('error');
  });

  test('rejects unauthenticated request', async () => {
    const res = await request(app)
      .patch('/api/user/profile')
      .send({ name: 'New Name' })
      .expect(302); // Current behavior: redirects to login

    expect(res.headers.location).toBe('/auth/login');
  });
});

describe('DELETE /api/user/account', () => {
  test('soft deletes user account', async () => {
    const user = await createUser({ role: 'patient' });
    const cookie = authCookie(user);

    const res = await request(app)
      .delete('/api/user/account')
      .set('Cookie', cookie)
      .expect(200);

    expect(res.body.status).toBe('success');
    expect(res.body.message).toBe('تم حذف الحساب بنجاح');

    // Verify user is soft deleted
    const deletedUser = await User.findOne({ user_id: user.user_id }).lean();
    expect(deletedUser.deleted_at).toBeDefined();
    expect(deletedUser.deleted_by).toEqual(user._id);
  });

  test('rejects non-patient role', async () => {
    const doctor = await createUser({ role: 'doctor' });
    const cookie = authCookie(doctor);

    const res = await request(app)
      .delete('/api/user/account')
      .set('Cookie', cookie)
      .expect(403);

    expect(res.body.status).toBe('error');
  });
});

describe('POST /api/user/2fa/enable', () => {
  test('enables 2FA successfully', async () => {
    const user = await createUser({ role: 'patient', enable_2fa: false });
    const cookie = authCookie(user);

    const res = await request(app)
      .post('/api/user/2fa/enable')
      .set('Cookie', cookie)
      .expect(200);

    expect(res.body.status).toBe('success');
    expect(res.body.message).toBe('تم تفعيل المصادقة الثنائية');
    expect(res.body.data.secret).toBeDefined();
    expect(res.body.data.otpauth_url).toBeDefined();

    // Verify 2FA is enabled in database
    const updatedUser = await User.findOne({ user_id: user.user_id }).lean();
    expect(updatedUser.enable_2fa).toBe(true);
    expect(updatedUser.secure_key).toBeDefined();
  });

  test('rejects when 2FA already enabled', async () => {
    const user = await createUser({ role: 'patient', enable_2fa: true, secure_key: 'existing_key' });
    const cookie = authCookie(user);

    const res = await request(app)
      .post('/api/user/2fa/enable')
      .set('Cookie', cookie)
      .expect(400);

    expect(res.body.status).toBe('error');
    expect(res.body.message).toBe('المصادقة الثنائية مفعلة بالفعل');
  });
});

describe('POST /api/user/2fa/disable', () => {
  test('disables 2FA successfully for patient', async () => {
    const user = await createUser({ role: 'patient', enable_2fa: true, secure_key: 'test_key' });
    const cookie = authCookie(user);

    const res = await request(app)
      .post('/api/user/2fa/disable')
      .set('Cookie', cookie)
      .expect(200);

    expect(res.body.status).toBe('success');
    expect(res.body.message).toBe('تم إلغاء المصادقة الثنائية');

    // Verify 2FA is disabled
    const updatedUser = await User.findOne({ user_id: user.user_id }).lean();
    expect(updatedUser.enable_2fa).toBe(false);
    expect(updatedUser.secure_key).toBeNull();
  });

  test('rejects for doctor role', async () => {
    const doctor = await createUser({ role: 'doctor', enable_2fa: true, secure_key: 'test_key' });
    const cookie = authCookie(doctor);

    const res = await request(app)
      .post('/api/user/2fa/disable')
      .set('Cookie', cookie)
      .expect(403);

    expect(res.body.status).toBe('error');
    expect(res.body.message).toBe('لا يمكن إلغاء المصادقة الثنائية لهذا الدور');
  });

  test('rejects for admin role', async () => {
    const admin = await createUser({ role: 'admin', enable_2fa: true, secure_key: 'test_key' });
    const cookie = authCookie(admin);

    const res = await request(app)
      .post('/api/user/2fa/disable')
      .set('Cookie', cookie)
      .expect(403);

    expect(res.body.status).toBe('error');
  });
});

describe('POST /api/user/change-role', () => {
  test('returns 501 Not Implemented', async () => {
    const user = await createUser({ role: 'patient' });
    const cookie = authCookie(user);

    const res = await request(app)
      .post('/api/user/change-role')
      .set('Cookie', cookie)
      .expect(501);

    expect(res.body.status).toBe('error');
    expect(res.body.message).toBe('لم يتم تنفيذ هذه الخاصية بعد');
  });

  test('rejects non-patient role', async () => {
    const doctor = await createUser({ role: 'doctor' });
    const cookie = authCookie(doctor);

    const res = await request(app)
      .post('/api/user/change-role')
      .set('Cookie', cookie)
      .expect(403);

    expect(res.body.status).toBe('error');
  });
});
