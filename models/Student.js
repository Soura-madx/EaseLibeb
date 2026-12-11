const mongoose = require('mongoose');

const studentSchema = new mongoose.Schema(
  {
    library_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Library', required: true, index: true },
    branch_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
    seat_type: { type: String, enum: ['reserved', 'non_reserved'], default: 'reserved' },
    seat_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Seat', default: null },
    seat_number: { type: Number, default: null },

    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, default: '', trim: true },
    notes: { type: String, default: '', trim: true },

    start_hour: { type: Number, default: 0, min: 0, max: 23 },
    duration_hours: { type: Number, default: 12, min: 1, max: 24 },
    plan_months: { type: Number, default: 1 },
    fee_amount: { type: Number, default: 0 },
    is_demo: { type: Boolean, default: false },

    join_date: { type: Date, required: true },
    expiry_date: { type: Date, required: true },
    status: { type: String, enum: ['active', 'vacated'], default: 'active', index: true },
    vacated_at: { type: Date, default: null },
    reopen_count: { type: Number, default: 0 },
    last_reminded_date: { type: String, default: '' }, // YYYY-MM-DD IST
  },
  { timestamps: true }
);

module.exports = mongoose.model('Student', studentSchema);
