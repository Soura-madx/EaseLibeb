const express = require('express');
const bcrypt = require('bcryptjs');
const Staff = require('../models/Staff');
const asyncHandler = require('../middleware/asyncHandler');
const { requireTenantAuth, requireOwnerOnly } = require('../middleware/auth');

const router = express.Router();
router.use(requireTenantAuth, requireOwnerOnly);

router.use((req, res, next) => {
  if (!req.library.features?.staff_enabled) {
    return res.status(403).json({ message: 'Staff feature is not enabled for this organization' });
  }
  next();
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const staff = await Staff.find({ library_id: req.libraryId })
      .select('-password_hash')
      .sort({ createdAt: -1 })
      .lean();
    res.json({ staff });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { name, phone, email = '', password, branch_ids = [], is_full_access = false, permissions = {} } = req.body;
    if (!name || !phone || !password) {
      return res.status(400).json({ message: 'Name, phone, and password are required' });
    }
    const exists = await Staff.findOne({ phone: String(phone).trim() });
    if (exists) return res.status(400).json({ message: 'Phone already in use by another staff member' });

    const password_hash = await bcrypt.hash(password, 10);
    const member = await Staff.create({
      library_id: req.libraryId,
      name,
      phone: String(phone).trim(),
      email: String(email).toLowerCase().trim(),
      password_hash,
      branch_ids,
      is_full_access: Boolean(is_full_access),
      permissions,
    });

    const clean = member.toObject();
    delete clean.password_hash;
    res.status(201).json({ staff: clean });
  })
);

router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const member = await Staff.findOne({ _id: req.params.id, library_id: req.libraryId });
    if (!member) return res.status(404).json({ message: 'Staff not found' });

    const { name, is_active, branch_ids, is_full_access, permissions, password } = req.body;
    if (name !== undefined) member.name = name;
    if (typeof is_active === 'boolean') member.is_active = is_active;
    if (Array.isArray(branch_ids)) member.branch_ids = branch_ids;
    if (typeof is_full_access === 'boolean') member.is_full_access = is_full_access;
    if (permissions) member.permissions = { ...member.permissions.toObject(), ...permissions };
    if (password) member.password_hash = await bcrypt.hash(password, 10);

    await member.save();
    const clean = member.toObject();
    delete clean.password_hash;
    res.json({ staff: clean });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    await Staff.deleteOne({ _id: req.params.id, library_id: req.libraryId });
    res.json({ ok: true });
  })
);

module.exports = router;
