const mongoose = require('mongoose');

const superAdminSchema = new mongoose.Schema(
  {
    name: { type: String, default: 'Super Admin' },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password_hash: { type: String, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('SuperAdmin', superAdminSchema);
