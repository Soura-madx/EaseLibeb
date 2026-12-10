const express = require('express');
const bcrypt = require('bcryptjs');
const Library = require('../models/Library');
const asyncHandler = require('../middleware/asyncHandler');
const { requireTenantAuth, requireOwnerOnly, requirePermission } = require('../middleware/auth');

const router = express.Router();
router.use(requireTenantAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ library: req.library });
  })
);

router.put(
  '/settings',
  requirePermission('can_edit_settings'),
  asyncHandler(async (req, res) => {
    const allowed = [
      'name',
      'upi_id',
      'registration_fee',
      'demo_enabled',
      'demo_days',
      'late_fee_grace_days',
      'late_fee_amount',
      'auto_receipt_wa',
      'reminder_time',
      'slot_plans',
      'offers',
    ];
    for (const key of allowed) {
      if (req.body[key] !== undefined) req.library[key] = req.body[key];
    }
    await req.library.save();
    res.json({ library: req.library });
  })
);

// Owner changes own login details (phone/email/password) verified by old_password
router.put(
  '/credentials',
  requireOwnerOnly,
  asyncHandler(async (req, res) => {
    const { old_password, phone, email, new_password } = req.body;
    if (!old_password) {
      return res.status(400).json({ message: 'Old password is required to update login details' });
    }

    const ok = await bcrypt.compare(old_password, req.library.password_hash);
    if (!ok) {
      return res.status(401).json({ message: 'Old password is incorrect' });
    }

    if (phone && String(phone).trim() !== req.library.phone) {
      const cleanPhone = String(phone).replace(/\D/g, '').slice(-10);
      if (cleanPhone.length !== 10) {
        return res.status(400).json({ message: 'Phone must be 10 digits' });
      }
      const dup = await Library.findOne({ phone: cleanPhone, _id: { $ne: req.library._id } });
      if (dup) return res.status(400).json({ message: 'This phone number is already registered' });
      req.library.phone = cleanPhone;
    }

    if (email !== undefined) {
      req.library.email = String(email).toLowerCase().trim();
    }

    if (new_password) {
      if (String(new_password).length < 6) {
        return res.status(400).json({ message: 'New password must be at least 6 characters' });
      }
      req.library.password_hash = await bcrypt.hash(new_password, 10);
    }

    await req.library.save();
    const clean = req.library.toObject();
    delete clean.password_hash;
    res.json({ library: clean, message: 'Login details updated successfully' });
  })
);

module.exports = router;
