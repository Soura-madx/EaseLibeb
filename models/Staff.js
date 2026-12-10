const mongoose = require('mongoose');

const staffSchema = new mongoose.Schema(
  {
    library_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Library', required: true, index: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, unique: true, trim: true },
    email: { type: String, lowercase: true, trim: true, default: '' },
    password_hash: { type: String, required: true },
    is_active: { type: Boolean, default: true },
    // Empty array means access to all branches
    branch_ids: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Branch' }],
    is_full_access: { type: Boolean, default: false },
    permissions: {
      can_assign_student: { type: Boolean, default: true },
      can_renew_fee: { type: Boolean, default: true },
      can_vacate_student: { type: Boolean, default: false },
      can_reopen_student: { type: Boolean, default: true },
      can_view_payments: { type: Boolean, default: false },
      can_manage_seats: { type: Boolean, default: false },
      can_send_bulk_wa: { type: Boolean, default: false },
      can_edit_settings: { type: Boolean, default: false },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Staff', staffSchema);
