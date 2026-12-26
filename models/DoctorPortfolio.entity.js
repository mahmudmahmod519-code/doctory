const mongoose = require('mongoose');

const doctorPortfolioSchema = new mongoose.Schema(
  {
    portfolio_id: {
      type: String,
      unique: true,
      required: true,
      trim: true
    },
    user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    doctor_name: {
      type: String,
      required: true,
      trim: true
    },
    specialty: {
      type: String,
      required: true,
      trim: true
    },
    title: {
      type: String,
      trim: true
    },
    background_image: {
      type: String,
      trim: true
    },
    profile_image: {
      type: String,
      trim: true
    },
    phone_number: {
      type: String,
      trim: true
    },
    working_hours: {
      type: String,
      trim: true
    },
    // ── Doctor verification fields ──────────────────────────────────────────
    verification_status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      trim: true
    },
    medical_id_image: {
      type: String,
      trim: true
    },
    medical_id_submitted_at: {
      type: Date
    },
    rejection_reason: {
      type: String,
      trim: true
    },
    reviewed_by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    reviewed_at: {
      type: Date
    }
  },
  {
    timestamps: true
  }
);

doctorPortfolioSchema.index({ user_id: 1 });
doctorPortfolioSchema.index({ portfolio_id: 1 });
doctorPortfolioSchema.index({ specialty: 1 });
doctorPortfolioSchema.index({ verification_status: 1 });

module.exports = mongoose.model('DoctorPortfolio', doctorPortfolioSchema);
