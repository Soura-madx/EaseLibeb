const express = require('express');
const Seat = require('../models/Seat');
const Student = require('../models/Student');
const Branch = require('../models/Branch');
const asyncHandler = require('../middleware/asyncHandler');
const { requireTenantAuth, requirePermission } = require('../middleware/auth');
const { buildSeatState } = require('../utils/seatLogic');
const { expiryInfo } = require('../utils/dates');

const router = express.Router();
router.use(requireTenantAuth);

async function resolveBranchId(req) {
  const requested = req.query.branch_id || req.body.branch_id;
  if (requested) return requested;
  const def = await Branch.findOne({ library_id: req.libraryId }).sort({ is_default: -1, createdAt: 1 }).lean();
  return def?._id;
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const branchId = await resolveBranchId(req);
    const filter = req.query.filter || 'all';

    const [seats, activeStudents] = await Promise.all([
      Seat.find({ library_id: req.libraryId, branch_id: branchId }).sort({ seat_number: 1 }).lean(),
      Student.find({ library_id: req.libraryId, branch_id: branchId, status: 'active' }).lean(),
    ]);

    const bySeat = new Map();
    const allNonReserved = [];

    for (const st of activeStudents) {
      const info = expiryInfo(st.expiry_date);
      if (st.seat_type === 'non_reserved' || !st.seat_id) {
        allNonReserved.push({ ...st, ...info });
      } else {
        const k = String(st.seat_id);
        if (!bySeat.has(k)) bySeat.set(k, []);
        bySeat.get(k).push(st);
      }
    }

    let seatStates = seats.map((s) => buildSeatState(s, bySeat.get(String(s._id)) || []));
    let filteredNonReserved = [...allNonReserved];

    if (filter === 'available') {
      seatStates = seatStates.filter((s) => !s.is_fully_occupied);
    } else if (filter === 'expiring') {
      seatStates = seatStates.filter((s) => s.students.some((x) => x.color_status === 'expiring'));
      filteredNonReserved = filteredNonReserved.filter((x) => x.color_status === 'expiring');
    } else if (filter === 'expired') {
      seatStates = seatStates.filter((s) => s.students.some((x) => x.color_status === 'expired'));
      filteredNonReserved = filteredNonReserved.filter((x) => x.color_status === 'expired');
    } else if (filter === 'demo') {
      seatStates = seatStates.filter((s) => s.students.some((x) => x.is_demo));
      filteredNonReserved = filteredNonReserved.filter((x) => x.is_demo);
    }

    const expiringOrDue = activeStudents.filter((s) => {
      const { color_status } = expiryInfo(s.expiry_date);
      return color_status === 'expiring' || color_status === 'expired';
    }).length;
    const demoCount = activeStudents.filter((s) => s.is_demo).length;

    res.json({
      seats: seatStates,
      non_reserved_students: filteredNonReserved,
      summary: {
        total_seats: seats.length,
        active_students: activeStudents.length,
        reserved_students: activeStudents.length - allNonReserved.length,
        non_reserved_count: allNonReserved.length,
        expiring_or_due: expiringOrDue,
        demo_count: demoCount,
      },
    });
  })
);

// Increase or decrease total seats for a branch safely
router.put(
  '/total',
  requirePermission('can_manage_seats'),
  asyncHandler(async (req, res) => {
    const branchId = await resolveBranchId(req);
    const target = Math.max(1, Math.min(500, Number(req.body.total_seats || 0)));
    if (!target) return res.status(400).json({ message: 'Valid total_seats is required' });

    const existing = await Seat.find({ library_id: req.libraryId, branch_id: branchId })
      .sort({ seat_number: 1 })
      .lean();
    const currentCount = existing.length;

    if (target > currentCount) {
      const startNum = (existing[currentCount - 1]?.seat_number || 0) + 1;
      const toAdd = target - currentCount;
      const docs = Array.from({ length: toAdd }, (_, i) => ({
        library_id: req.libraryId,
        branch_id: branchId,
        seat_number: startNum + i,
      }));
      await Seat.insertMany(docs);
    } else if (target < currentCount) {
      const toRemove = existing.slice(target);
      const removeIds = toRemove.map((s) => s._id);
      const occupied = await Student.countDocuments({
        seat_id: { $in: removeIds },
        status: 'active',
      });
      if (occupied > 0) {
        return res.status(400).json({
          message: `Cannot decrease to ${target}: ${occupied} active student(s) are sitting on seats above #${target}. Vacate them first.`,
        });
      }
      await Seat.deleteMany({ _id: { $in: removeIds } });
    }

    await Branch.findByIdAndUpdate(branchId, { total_seats: target });
    res.json({ total_seats: target });
  })
);

// Backward-compatible add seats endpoint
router.post(
  '/add',
  requirePermission('can_manage_seats'),
  asyncHandler(async (req, res) => {
    const branchId = await resolveBranchId(req);
    const count = Math.max(1, Math.min(200, Number(req.body.count || 1)));
    const last = await Seat.findOne({ branch_id: branchId }).sort({ seat_number: -1 }).lean();
    const startNum = (last?.seat_number || 0) + 1;

    const docs = Array.from({ length: count }, (_, i) => ({
      library_id: req.libraryId,
      branch_id: branchId,
      seat_number: startNum + i,
    }));
    await Seat.insertMany(docs);
    await Branch.findByIdAndUpdate(branchId, { $inc: { total_seats: count } });

    res.status(201).json({ added: count, last_seat_number: startNum + count - 1 });
  })
);

module.exports = router;
