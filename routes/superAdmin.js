const express = require('express');
const bcrypt = require('bcryptjs');
const Library = require('../models/Library');
const Branch = require('../models/Branch');
const Seat = require('../models/Seat');
const asyncHandler = require('../middleware/asyncHandler');
const { requireSuperAdmin } = require('../middleware/auth');

const router = express.Router();
router.use(requireSuperAdmin);

router.get(
  '/libraries',
  asyncHandler(async (req, res) => {
    const libraries = await Library.find().select('-password_hash').sort({ createdAt: -1 }).lean();
    const branchCounts = await Branch.aggregate([
      { $group: { _id: '$library_id', count: { $sum: 1 } } },
    ]);
    const countMap = new Map(branchCounts.map((b) => [String(b._id), b.count]));
    res.json({
      libraries: libraries.map((l) => ({
        ...l,
        business_types: l.business_types?.length ? l.business_types : [l.business_type || 'library'],
        branch_count: countMap.get(String(l._id)) || 0,
      })),
    });
  })
);

router.post(
  '/libraries',
  asyncHandler(async (req, res) => {
    const {
      name,
      owner_name,
      phone,
      email,
      password,
      total_seats = 30,
      business_type = 'library',
      business_types,
      features = {},
    } = req.body;

    if (!name || !owner_name || !phone || !password) {
      return res.status(400).json({ message: 'Name, owner name, phone, and password are required' });
    }

    const exists = await Library.findOne({ phone: String(phone).trim() });
    if (exists) return res.status(400).json({ message: 'Phone already registered' });

    const types = Array.isArray(business_types) && business_types.length
      ? [...new Set(business_types)]
      : [business_type || 'library'];

    const password_hash = await bcrypt.hash(password, 10);
    const waAuto = Boolean(features.whatsapp_automation);

    const library = await Library.create({
      name,
      owner_name,
      phone: String(phone).trim(),
      email: String(email || '').toLowerCase().trim(),
      password_hash,
      business_type: types[0],
      business_types: types,
      features: {
        multi_branch: Boolean(features.multi_branch),
        reserve_non_reserve: Boolean(features.reserve_non_reserve),
        whatsapp_automation: waAuto,
        whatsapp_bulk_only: waAuto ? true : Boolean(features.whatsapp_bulk_only),
        staff_enabled: Boolean(features.staff_enabled),
      },
    });

    const branch = await Branch.create({
      library_id: library._id,
      name: 'Main Branch',
      total_seats: Number(total_seats) || 30,
      is_default: true,
    });

    const seatCount = Math.max(1, Math.min(500, Number(total_seats) || 30));
    const seatDocs = Array.from({ length: seatCount }, (_, idx) => ({
      library_id: library._id,
      branch_id: branch._id,
      seat_number: idx + 1,
    }));
    await Seat.insertMany(seatDocs);

    res.status(201).json({ library, default_branch: branch });
  })
);

router.put(
  '/libraries/:id',
  asyncHandler(async (req, res) => {
    const { is_active, business_type, business_types, features } = req.body;
    const lib = await Library.findById(req.params.id);
    if (!lib) return res.status(404).json({ message: 'Organization not found' });

    if (typeof is_active === 'boolean') lib.is_active = is_active;
    if (Array.isArray(business_types) && business_types.length) {
      lib.business_types = [...new Set(business_types)];
      lib.business_type = lib.business_types[0];
    } else if (business_type) {
      lib.business_type = business_type;
      lib.business_types = [business_type];
    }
    if (features) {
      const waAuto = Boolean(features.whatsapp_automation);
      lib.features = {
        multi_branch: Boolean(features.multi_branch),
        reserve_non_reserve: Boolean(features.reserve_non_reserve),
        whatsapp_automation: waAuto,
        whatsapp_bulk_only: waAuto ? true : Boolean(features.whatsapp_bulk_only),
        staff_enabled: Boolean(features.staff_enabled),
      };
    }

    await lib.save();
    res.json({ library: lib });
  })
);

module.exports = router;
