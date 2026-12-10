const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema(
  {
    library_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Library', required: true, index: true },
    branch_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, index: true },
    receipt_no: { type: String, required: true, index: true },

    student_name: { type: String, required: true },
    student_phone: { type: String, default: '' },
    seat_type: { type: String, enum: ['reserved', 'non_reserved'], default: 'reserved' },
    seat_number: { type: Number, default: null },
    join_date: { type: Date, default: null },
    expiry_date: { type: Date, default: null },

    type: {
      type: String,
      enum: ['join', 'renew', 'reopen', 'shift_extra', 'late_fine'],
      default: 'join',
    },
    amount: { type: Number, required: true },
    late_fee: { type: Number, default: 0 },
    payment_mode: { type: String, enum: ['Cash', 'UPI', 'Bank'], default: 'Cash' },
    months: { type: Number, default: 1 },
    note: { type: String, default: '' },
    collected_by: { type: String, default: 'Owner' },
    paid_at: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Payment', paymentSchema);
