// Unit tests — User controllers (logicModels/User/User.controller.js).
// Mock the models; no database.

const { createUser, signAccessToken } = require('../../helpers/auth');
const User = require('../../../models/User.entity');
const UserController = require('../../../logicModels/User/User.controller');

describe('User controller', () => {
  let req, res;

  beforeEach(() => {
    req = {
      body: {},
      params: {},
      query: {},
      user: null,
      file: null
    };
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      clearCookie: jest.fn().mockReturnThis()
    };
  });

  describe('updateProfile', () => {
    test('updates user profile successfully', async () => {
      const mockUser = {
        _id: 'user123',
        user_id: 'uuid-123',
        name: 'Old Name',
        email: 'old@test.com',
        phone: '+201000000000',
        role: 'patient',
        status: 'active'
      };

      req.user = mockUser;
      req.body = { name: 'New Name', phone: '+201099999999' };

      const mockQuery = {
        lean: jest.fn().mockResolvedValue({
          ...mockUser,
          name: 'New Name',
          phone: '+201099999999'
        })
      };

      User.findByIdAndUpdate = jest.fn().mockReturnValue(mockQuery);

      await UserController.updateProfile(req, res);

      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'success',
          message: 'تم تحديث البيانات بنجاح'
        })
      );
    });

    test('rejects empty update', async () => {
      req.user = { _id: 'user123', role: 'patient' };
      req.body = {};

      await UserController.updateProfile(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'error',
          message: 'لا توجد بيانات للتحديث'
        })
      );
    });

    test('rejects duplicate email', async () => {
      req.user = { _id: 'user123', role: 'patient', email: 'user1@test.com' };
      req.body = { email: 'user2@test.com' };

      User.findOne = jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({ email: 'user2@test.com' })
      });

      await UserController.updateProfile(req, res);

      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'error',
          message: 'البريد الإلكتروني مستخدم بالفعل'
        })
      );
    });
  });

  describe('deleteAccount', () => {
    test('soft deletes user account', async () => {
      req.user = { _id: 'user123', user_id: 'uuid-123' };

      User.updateOne = jest.fn().mockResolvedValue({ acknowledged: true });

      await UserController.deleteAccount(req, res);

      expect(User.updateOne).toHaveBeenCalledWith(
        { _id: 'user123' },
        {
          $set: expect.objectContaining({
            deleted_at: expect.any(Date),
            deleted_by: 'user123'
          })
        }
      );
      expect(res.clearCookie).toHaveBeenCalledWith('session_token');
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'success',
          message: 'تم حذف الحساب بنجاح'
        })
      );
    });
  });

  describe('uploadImage', () => {
    test('uploads image successfully', async () => {
      req.user = { _id: 'user123' };
      req.file = { filename: 'test-image.jpg' };

      User.updateOne = jest.fn().mockResolvedValue({ acknowledged: true });

      await UserController.uploadImage(req, res);

      expect(User.updateOne).toHaveBeenCalledWith(
        { _id: 'user123' },
        { $set: { image_profile: '/uploads/test-image.jpg' } }
      );
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'success',
          message: 'تم رفع الصورة بنجاح',
          data: { image_profile: '/uploads/test-image.jpg' }
        })
      );
    });

    test('rejects when no file uploaded', async () => {
      req.user = { _id: 'user123' };
      req.file = null;

      await UserController.uploadImage(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'error',
          message: 'يجب رفع صورة'
        })
      );
    });
  });

  describe('enable2fa', () => {
    test('enables 2FA successfully', async () => {
      req.user = {
        _id: 'user123',
        user_id: 'uuid-123',
        email: 'test@test.com',
        enable_2fa: false
      };

      User.updateOne = jest.fn().mockResolvedValue({ acknowledged: true });

      await UserController.enable2fa(req, res);

      expect(User.updateOne).toHaveBeenCalledWith(
        { _id: 'user123' },
        {
          $set: expect.objectContaining({
            enable_2fa: true,
            secure_key: expect.any(String)
          })
        }
      );
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'success',
          message: 'تم تفعيل المصادقة الثنائية',
          data: expect.objectContaining({
            secret: expect.any(String),
            otpauth_url: expect.any(String)
          })
        })
      );
    });

    test('rejects when 2FA already enabled', async () => {
      req.user = { _id: 'user123', enable_2fa: true };

      await UserController.enable2fa(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'error',
          message: 'المصادقة الثنائية مفعلة بالفعل'
        })
      );
    });
  });

  describe('disable2fa', () => {
    test('disables 2FA successfully for patient', async () => {
      req.user = { _id: 'user123', role: 'patient', enable_2fa: true };

      User.updateOne = jest.fn().mockResolvedValue({ acknowledged: true });

      await UserController.disable2fa(req, res);

      expect(User.updateOne).toHaveBeenCalledWith(
        { _id: 'user123' },
        {
          $set: {
            enable_2fa: false,
            secure_key: null
          }
        }
      );
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'success',
          message: 'تم إلغاء المصادقة الثنائية'
        })
      );
    });

    test('rejects for doctor role', async () => {
      req.user = { _id: 'user123', role: 'doctor', enable_2fa: true };

      await UserController.disable2fa(req, res);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'error',
          message: 'لا يمكن إلغاء المصادقة الثنائية لهذا الدور'
        })
      );
    });

    test('rejects for admin role', async () => {
      req.user = { _id: 'user123', role: 'admin', enable_2fa: true };

      await UserController.disable2fa(req, res);

      expect(res.status).toHaveBeenCalledWith(403);
    });
  });

  describe('changeRole', () => {
    test('returns 501 Not Implemented', async () => {
      req.user = { _id: 'user123', role: 'patient' };

      await UserController.changeRole(req, res);

      expect(res.status).toHaveBeenCalledWith(501);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'error',
          message: 'لم يتم تنفيذ هذه الخاصية بعد'
        })
      );
    });
  });
});
