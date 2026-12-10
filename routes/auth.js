const express = require('express');
const bcrypt = require('bcryptjs');
const SuperAdmin = require('../models/SuperAdmin');
const Library = require('../models/Library');
const Staff = require('../models/Staff');
const Branch = require('../models/Branch');
const asyncHandler = require('../middleware/asyncHandler');
const { signToken, requireTenantAuth } = require('../middleware/auth');

const router = express.Router();

// Super Admin Login
router.post(
  '/superadmin/login',
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;
    const admin = await SuperAdmin.findOne({ email: String(email || '').toLowerCase().trim() });
    if (!admin || !(await bcrypt.compare(password || '', admin.password_hash))) {
      return res.status(401).json({ message: 'Invalid Super Admin credentials' });
    }
    const token = signToken({ id: admin._id, role: 'superadmin' });
    res.json({
      token,
      user: { id: admin._id, name: admin.name, email: admin.email, role: 'superadmin' },
    });
  })
);

// Unified Owner + Staff Login (phone or email)
router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { identifier, password } = req.body;
    const idClean = String(identifier || '').trim();
    const idLower = idClean.toLowerCase();

    // 1. Check Owner (Library)
    const lib = await Library.findOne({
      $or: [{ phone: idClean }, { email: idLower }],
    });

    if (lib) {
      if (!lib.is_active) return res.status(403).json({ message: 'Account disabled by Super Admin' });
      const ok = await bcrypt.compare(password || '', lib.password_hash);
      if (!ok) return res.status(401).json({ message: 'Wrong password' });

      const branches = await Branch.find({ library_id: lib._id }).sort({ is_default: -1, createdAt: 1 }).lean();
      const token = signToken({ id: lib._id, library_id: lib._id, role: 'owner' });

      return res.json({
        token,
        user: {
          id: lib._id,
          role: 'owner',
          name: lib.owner_name,
          phone: lib.phone,
          is_full_access: true,
          permissions: {
            can_assign_student: true,
            can_renew_fee: true,
            can_vacate_student: true,
            can_reopen_student: true,
            can_view_payments: true,
            can_manage_seats: true,
            can_send_bulk_wa: true,
            can_edit_settings: true,
          },
        },
        library: lib,
        branches,
      });
    }

    // 2. Check Staff
    const staff = await Staff.findOne({
      $or: [{ phone: idClean }, { email: idLower }],
    });
    if (!staff) return res.status(401).json({ message: 'Account not found' });
    if (!staff.is_active) return res.status(403).json({ message: 'Staff account is disabled' });

    const staffLib = await Library.findById(staff.library_id);
    if (!staffLib || !staffLib.is_active) {
      return res.status(403).json({ message: 'Organization is inactive' });
    }
    if (!staffLib.features?.staff_enabled) {
      return res.status(403).json({ message: 'Staff access is not enabled for this organization' });
    }

    const ok = await bcrypt.compare(password || '', staff.password_hash);
    if (!ok) return res.status(401).json({ message: 'Wrong password' });

    let branchQuery = { library_id: staffLib._id };
    if (staff.branch_ids && staff.branch_ids.length > 0) {
      branchQuery._id = { $in: staff.branch_ids };
    }
    const branches = await Branch.find(branchQuery).sort({ is_default: -1, createdAt: 1 }).lean();
    const token = signToken({ id: staff._id, library_id: staffLib._id, role: 'staff' });

    res.json({
      token,
      user: {
        id: staff._id,
        role: 'staff',
        name: staff.name,
        phone: staff.phone,
        is_full_access: Boolean(staff.is_full_access),
        permissions: staff.is_full_access
          ? {
              can_assign_student: true,
              can_renew_fee: true,
              can_vacate_student: true,
              can_reopen_student: true,
              can_view_payments: true,
              can_manage_seats: true,
              can_send_bulk_wa: true,
              can_edit_settings: true,
            }
          : staff.permissions,
      },
      library: staffLib,
      branches,
    });
  })
);

// Session hydrate
router.get(
  '/me',
  requireTenantAuth,
  asyncHandler(async (req, res) => {
    let branchQuery = { library_id: req.libraryId };
    if (req.user.role === 'staff' && req.user.branch_ids.length > 0) {
      branchQuery._id = { $in: req.user.branch_ids };
    }
    const branches = await Branch.find(branchQuery).sort({ is_default: -1, createdAt: 1 }).lean();
    res.json({ user: req.user, library: req.library, branches });
  })
);

module.exports = router;
