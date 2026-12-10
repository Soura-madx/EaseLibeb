const jwt = require('jsonwebtoken');
const Library = require('../models/Library');
const Staff = require('../models/Staff');
const SuperAdmin = require('../models/SuperAdmin');

function signToken(payload) {
  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '30d' });
}

async function requireSuperAdmin(req, res, next) {
  try {
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!token) return res.status(401).json({ message: 'Unauthorized' });

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.role !== 'superadmin') {
      return res.status(403).json({ message: 'Super Admin access required' });
    }
    const admin = await SuperAdmin.findById(decoded.id).lean();
    if (!admin) return res.status(401).json({ message: 'Invalid session' });

    req.user = { id: admin._id, role: 'superadmin', name: admin.name, email: admin.email };
    next();
  } catch {
    res.status(401).json({ message: 'Invalid or expired token' });
  }
}

async function requireTenantAuth(req, res, next) {
  try {
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!token) return res.status(401).json({ message: 'Unauthorized' });

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.role !== 'owner' && decoded.role !== 'staff') {
      return res.status(403).json({ message: 'Forbidden' });
    }

    const library = await Library.findById(decoded.library_id);
    if (!library || !library.is_active) {
      return res.status(403).json({ message: 'Organization account is inactive' });
    }

    req.library = library;
    req.libraryId = library._id;

    if (decoded.role === 'owner') {
      req.user = {
        id: library._id,
        role: 'owner',
        name: library.owner_name,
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
        branch_ids: [],
      };
      return next();
    }

    // Staff auth
    if (!library.features?.staff_enabled) {
      return res.status(403).json({ message: 'Staff feature is disabled for this organization' });
    }
    const staff = await Staff.findOne({ _id: decoded.id, library_id: library._id, is_active: true }).lean();
    if (!staff) return res.status(401).json({ message: 'Staff account inactive or not found' });

    req.user = {
      id: staff._id,
      role: 'staff',
      name: staff.name,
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
      branch_ids: (staff.branch_ids || []).map((b) => String(b)),
    };
    next();
  } catch {
    res.status(401).json({ message: 'Invalid or expired token' });
  }
}

function requireOwnerOnly(req, res, next) {
  if (req.user?.role !== 'owner') {
    return res.status(403).json({ message: 'Only Owner can perform this action' });
  }
  next();
}

function requirePermission(permKey) {
  return (req, res, next) => {
    if (req.user?.role === 'owner' || req.user?.is_full_access) return next();
    if (req.user?.permissions?.[permKey]) return next();
    return res.status(403).json({ message: `Permission denied: ${permKey}` });
  };
}

module.exports = {
  signToken,
  requireSuperAdmin,
  requireTenantAuth,
  requireOwnerOnly,
  requirePermission,
};
