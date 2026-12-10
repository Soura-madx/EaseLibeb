const mongoose = require('mongoose');

const waAuthSchema = new mongoose.Schema(
  {
    library_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Library', required: true, index: true },
    key: { type: String, required: true },
    value: { type: String, required: true },
  },
  { timestamps: true }
);

waAuthSchema.index({ library_id: 1, key: 1 }, { unique: true });

module.exports = mongoose.model('WaAuth', waAuthSchema);
