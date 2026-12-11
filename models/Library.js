const mongoose = require('mongoose');

const slotPlanSchema = new mongoose.Schema(
  {
    hours: { type: Number, required: true },
    monthly_fee: { type: Number, required: true },
    non_reserved_fee: { type: Number, default: 0 },
  },
  { _id: false }
);

const offerSchema = new mongoose.Schema(
  {
    label: { type: String, required: true, trim: true },
    type: { type: String, enum: ['percent', 'flat', 'fixed'], default: 'percent' },
    value: { type: Number, required: true, min: 0 },
    hours: { type: Number, default: 0 }, // 0 = sab slots
    min_months: { type: Number, default: 1, min: 1 },
    new_only: { type: Boolean, default: false },
  },
  { _id: false }
);

const librarySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    owner_name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, unique: true, trim: true },
    email: { type: String, lowercase: true, trim: true, default: '' },
    password_hash: { type: String, required: true },
    is_active: { type: Boolean, default: true },

    // Super Admin Controlled Configuration (Multi-select supported)
    business_type: {
      type: String,
      enum: ['library', 'hostel', 'coaching'],
      default: 'library',
    },
    business_types: {
      type: [{ type: String, enum: ['library', 'hostel', 'coaching'] }],
      default: ['library'],
    },
    features: {
      multi_branch: { type: Boolean, default: false },
      reserve_non_reserve: { type: Boolean, default: false },
      whatsapp_automation: { type: Boolean, default: false },
      whatsapp_bulk_only: { type: Boolean, default: false },
      staff_enabled: { type: Boolean, default: false },
    },

    // Owner Configurable Settings
    upi_id: { type: String, default: '', trim: true },
    registration_fee: { type: Number, default: 0 },
    demo_enabled: { type: Boolean, default: true },
    demo_days: { type: Number, default: 2, min: 1, max: 30 },
    late_fee_grace_days: { type: Number, default: 5, min: 0 },
    late_fee_amount: { type: Number, default: 100, min: 0 },
    auto_receipt_wa: { type: Boolean, default: true },
    reminder_time: { type: String, default: '14:15' }, // HH:mm in IST
    last_auto_reminder_date: { type: String, default: '' },
    slot_plans: {
      type: [slotPlanSchema],
      default: [
        { hours: 6, monthly_fee: 600, non_reserved_fee: 450 },
        { hours: 12, monthly_fee: 900, non_reserved_fee: 700 },
        { hours: 24, monthly_fee: 1400, non_reserved_fee: 1000 },
      ],
    },
    offers: {
      type: [offerSchema],
      default: [],
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Library', librarySchema);
