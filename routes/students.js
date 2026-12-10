const express = require('express');
const Student = require('../models/Student');
const Seat = require('../models/Seat');
const Branch = require('../models/Branch');
const Payment = require('../models/Payment');
const asyncHandler = require('../middleware/asyncHandler');
const { requireTenantAuth, requirePermission } = require('../middleware/auth');
const { buildSeatState, hasSlotConflict } = require('../utils/seatLogic');
const { expiryInfo } = require('../utils/dates');
const { buildReceiptMessage, generateReceiptNo } = require('../utils/messageTemplates');
const { sendWhatsAppMessage } = require('../utils/whatsappBot');

const router = express.Router();
router.use(requireTenantAuth);

async function trySendReceipt({ library, branchId, student, amount, lateFee = 0, paymentMode, type, receiptNo }) {
  if (!library.features?.whatsapp_automation || !library.auto_receipt_wa || Number(amount) <= 0) {
    return false;
  }
  const branch = await Branch.findById(branchId).lean();
  const msg = buildReceiptMessage({ library, branch, student, amount, lateFee, paymentMode, type, receiptNo });
  const r = await sendWhatsAppMessage(library._id, student.phone, msg);
  return Boolean(r.sent);
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { branch_id, status, q = '', seat_type } = req.query;
    const query = { library_id: req.libraryId };
    if (branch_id) query.branch_id = branch_id;
    if (status && status !== 'all') query.status = status;
    if (seat_type && seat_type !== 'all') query.seat_type = seat_type;

    if (q.trim()) {
      const rx = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const num = Number(q.trim());
      query.$or = [
        { name: rx },
        { phone: rx },
        ...(Number.isFinite(num) ? [{ seat_number: num }] : []),
      ];
    }

    const students = await Student.find(query).sort({ createdAt: -1 }).lean();
    const enriched = students.map((s) => ({ ...s, ...expiryInfo(s.expiry_date) }));
    res.json({ students: enriched });
  })
);

router.get(
  '/:id/details',
  asyncHandler(async (req, res) => {
    const student = await Student.findOne({ _id: req.params.id, library_id: req.libraryId }).lean();
    if (!student) return res.status(404).json({ message: 'Student not found' });

    const [payments, branch] = await Promise.all([
      Payment.find({ student_id: student._id, library_id: req.libraryId }).sort({ paid_at: -1 }).lean(),
      Branch.findById(student.branch_id).lean(),
    ]);

    res.json({
      student: { ...student, ...expiryInfo(student.expiry_date) },
      branch,
      payments,
      total_paid: payments.reduce((sum, p) => sum + Number(p.amount || 0), 0),
    });
  })
);

router.post(
  '/',
  requirePermission('can_assign_student'),
  asyncHandler(async (req, res) => {
    const {
      branch_id,
      seat_type = 'reserved',
      seat_id,
      name,
      phone,
      email = '',
      notes = '',
      start_hour = 0,
      duration_hours = 12,
      plan_months = 1,
      fee_amount = 0,
      payment_mode = 'Cash',
      is_demo = false,
      join_date,
      expiry_date,
    } = req.body;

    if (!name || !phone) return res.status(400).json({ message: 'Name and phone are required' });

    if (seat_type === 'non_reserved' && !req.library.features?.reserve_non_reserve) {
      return res.status(403).json({ message: 'Non-reserved seat mode is not enabled on this plan' });
    }

    let branchId = branch_id;
    let seatDoc = null;

    if (seat_type === 'reserved') {
      seatDoc = await Seat.findOne({ _id: seat_id, library_id: req.libraryId }).lean();
      if (!seatDoc) return res.status(404).json({ message: 'Seat not found' });
      branchId = seatDoc.branch_id;

      const existing = await Student.find({ seat_id: seatDoc._id, status: 'active' }).lean();
      if (hasSlotConflict(existing, Number(start_hour), Number(duration_hours))) {
        return res.status(400).json({ message: 'Selected time slot overlaps with an existing student' });
      }
    } else if (!branchId) {
      const def = await Branch.findOne({ library_id: req.libraryId }).sort({ is_default: -1 }).lean();
      branchId = def._id;
    }

    const student = await Student.create({
      library_id: req.libraryId,
      branch_id: branchId,
      seat_type,
      seat_id: seatDoc ? seatDoc._id : null,
      seat_number: seatDoc ? seatDoc.seat_number : null,
      name,
      phone,
      email,
      notes,
      start_hour: Number(start_hour),
      duration_hours: Number(duration_hours),
      plan_months: Number(plan_months),
      fee_amount: Number(fee_amount),
      is_demo: Boolean(is_demo),
      join_date: join_date ? new Date(join_date) : new Date(),
      expiry_date: expiry_date ? new Date(expiry_date) : new Date(),
      status: 'active',
    });

    const receipt_no = generateReceiptNo();
    if (Number(fee_amount) > 0) {
      await Payment.create({
        library_id: req.libraryId,
        branch_id: branchId,
        student_id: student._id,
        receipt_no,
        student_name: student.name,
        student_phone: student.phone,
        seat_type,
        seat_number: student.seat_number,
        join_date: student.join_date,
        expiry_date: student.expiry_date,
        type: 'join',
        amount: Number(fee_amount),
        payment_mode,
        months: Number(plan_months),
        collected_by: req.user.name,
      });
    }

    const receipt_sent = await trySendReceipt({
      library: req.library,
      branchId,
      student,
      amount: fee_amount,
      paymentMode: payment_mode,
      type: 'join',
      receiptNo: receipt_no,
    });

    let updatedSeat = null;
    if (seatDoc) {
      const allActive = await Student.find({ seat_id: seatDoc._id, status: 'active' }).lean();
      updatedSeat = buildSeatState(seatDoc, allActive);
    }

    res.status(201).json({ student, seat: updatedSeat, receipt_sent, receipt_no });
  })
);

router.post(
  '/:id/renew',
  requirePermission('can_renew_fee'),
  asyncHandler(async (req, res) => {
    const student = await Student.findOne({ _id: req.params.id, library_id: req.libraryId });
    if (!student) return res.status(404).json({ message: 'Student not found' });

    const { months = 1, amount = 0, late_fee = 0, payment_mode = 'Cash' } = req.body;
    const baseDate = new Date(student.expiry_date) > new Date() ? new Date(student.expiry_date) : new Date();
    baseDate.setMonth(baseDate.getMonth() + Number(months));

    student.expiry_date = baseDate;
    student.is_demo = false;
    student.plan_months = Number(months);
    student.fee_amount = Number(amount);
    await student.save();

    const receipt_no = generateReceiptNo();
    if (Number(amount) > 0) {
      await Payment.create({
        library_id: req.libraryId,
        branch_id: student.branch_id,
        student_id: student._id,
        receipt_no,
        student_name: student.name,
        student_phone: student.phone,
        seat_type: student.seat_type,
        seat_number: student.seat_number,
        join_date: student.join_date,
        expiry_date: student.expiry_date,
        type: 'renew',
        amount: Number(amount),
        late_fee: Number(late_fee),
        payment_mode,
        months: Number(months),
        collected_by: req.user.name,
      });
    }

    const receipt_sent = await trySendReceipt({
      library: req.library,
      branchId: student.branch_id,
      student,
      amount,
      lateFee: late_fee,
      paymentMode: payment_mode,
      type: 'renew',
      receiptNo: receipt_no,
    });

    let updatedSeat = null;
    if (student.seat_id) {
      const seatDoc = await Seat.findById(student.seat_id).lean();
      const allActive = await Student.find({ seat_id: student.seat_id, status: 'active' }).lean();
      if (seatDoc) updatedSeat = buildSeatState(seatDoc, allActive);
    }

    res.json({ student, seat: updatedSeat, receipt_sent, receipt_no });
  })
);

// Change Shift (Shift Badlo)
router.post(
  '/:id/change-shift',
  requirePermission('can_assign_student'),
  asyncHandler(async (req, res) => {
    const student = await Student.findOne({ _id: req.params.id, library_id: req.libraryId });
    if (!student) return res.status(404).json({ message: 'Student not found' });

    const { start_hour = 0, duration_hours = 12, fee_amount, extra_amount = 0, payment_mode = 'Cash' } = req.body;

    if (student.seat_type === 'reserved' && student.seat_id) {
      const existing = await Student.find({ seat_id: student.seat_id, status: 'active' }).lean();
      if (hasSlotConflict(existing, Number(start_hour), Number(duration_hours), student._id)) {
        return res.status(400).json({ message: 'Is naye shift mein koi aur student already baitha hai' });
      }
    }

    student.start_hour = Number(duration_hours) >= 24 ? 0 : Number(start_hour);
    student.duration_hours = Number(duration_hours);
    if (fee_amount !== undefined) student.fee_amount = Number(fee_amount);
    await student.save();

    const receipt_no = generateReceiptNo();
    if (Number(extra_amount) > 0) {
      await Payment.create({
        library_id: req.libraryId,
        branch_id: student.branch_id,
        student_id: student._id,
        receipt_no,
        student_name: student.name,
        student_phone: student.phone,
        seat_type: student.seat_type,
        seat_number: student.seat_number,
        join_date: student.join_date,
        expiry_date: student.expiry_date,
        type: 'shift_extra',
        amount: Number(extra_amount),
        payment_mode,
        note: `Shift changed to ${duration_hours}h`,
        collected_by: req.user.name,
      });

      await trySendReceipt({
        library: req.library,
        branchId: student.branch_id,
        student,
        amount: extra_amount,
        paymentMode: payment_mode,
        type: 'shift_extra',
        receiptNo: receipt_no,
      });
    }

    let updatedSeat = null;
    if (student.seat_id) {
      const seatDoc = await Seat.findById(student.seat_id).lean();
      const allActive = await Student.find({ seat_id: student.seat_id, status: 'active' }).lean();
      if (seatDoc) updatedSeat = buildSeatState(seatDoc, allActive);
    }

    res.json({ student, seat: updatedSeat });
  })
);

router.post(
  '/:id/vacate',
  requirePermission('can_vacate_student'),
  asyncHandler(async (req, res) => {
    const student = await Student.findOne({ _id: req.params.id, library_id: req.libraryId });
    if (!student) return res.status(404).json({ message: 'Student not found' });

    const oldSeatId = student.seat_id;
    student.status = 'vacated';
    student.vacated_at = new Date();
    await student.save();

    let updatedSeat = null;
    if (oldSeatId) {
      const seatDoc = await Seat.findById(oldSeatId).lean();
      const allActive = await Student.find({ seat_id: oldSeatId, status: 'active' }).lean();
      if (seatDoc) updatedSeat = buildSeatState(seatDoc, allActive);
    }

    res.json({ student, seat: updatedSeat });
  })
);

router.post(
  '/:id/reopen',
  requirePermission('can_reopen_student'),
  asyncHandler(async (req, res) => {
    const student = await Student.findOne({ _id: req.params.id, library_id: req.libraryId });
    if (!student) return res.status(404).json({ message: 'Student not found' });
    if (student.status === 'active') return res.status(400).json({ message: 'Student is already active' });

    const {
      branch_id,
      seat_type = student.seat_type || 'reserved',
      seat_id,
      start_hour = student.start_hour,
      duration_hours = student.duration_hours,
      plan_months = 1,
      fee_amount = student.fee_amount,
      payment_mode = 'Cash',
      join_date,
      expiry_date,
    } = req.body;

    let seatDoc = null;
    let targetBranchId = branch_id || student.branch_id;

    if (seat_type === 'reserved') {
      seatDoc = await Seat.findOne({ _id: seat_id, library_id: req.libraryId }).lean();
      if (!seatDoc) return res.status(404).json({ message: 'Please select an available seat to reopen' });
      targetBranchId = seatDoc.branch_id;

      const existing = await Student.find({ seat_id: seatDoc._id, status: 'active' }).lean();
      if (hasSlotConflict(existing, Number(start_hour), Number(duration_hours))) {
        return res.status(400).json({ message: 'Selected seat/time slot is already occupied' });
      }
    }

    student.branch_id = targetBranchId;
    student.seat_type = seat_type;
    student.seat_id = seatDoc ? seatDoc._id : null;
    student.seat_number = seatDoc ? seatDoc.seat_number : null;
    student.start_hour = Number(start_hour);
    student.duration_hours = Number(duration_hours);
    student.plan_months = Number(plan_months);
    student.fee_amount = Number(fee_amount);
    student.join_date = join_date ? new Date(join_date) : new Date();
    student.expiry_date = expiry_date ? new Date(expiry_date) : new Date();
    student.status = 'active';
    student.vacated_at = null;
    student.is_demo = false;
    student.reopen_count = (student.reopen_count || 0) + 1;
    await student.save();

    const receipt_no = generateReceiptNo();
    if (Number(fee_amount) > 0) {
      await Payment.create({
        library_id: req.libraryId,
        branch_id: targetBranchId,
        student_id: student._id,
        receipt_no,
        student_name: student.name,
        student_phone: student.phone,
        seat_type,
        seat_number: student.seat_number,
        join_date: student.join_date,
        expiry_date: student.expiry_date,
        type: 'reopen',
        amount: Number(fee_amount),
        payment_mode,
        months: Number(plan_months),
        note: `Re-joined (#${student.reopen_count})`,
        collected_by: req.user.name,
      });
    }

    const receipt_sent = await trySendReceipt({
      library: req.library,
      branchId: targetBranchId,
      student,
      amount: fee_amount,
      paymentMode: payment_mode,
      type: 'reopen',
      receiptNo: receipt_no,
    });

    res.json({ student, receipt_sent, receipt_no });
  })
);

module.exports = router;
