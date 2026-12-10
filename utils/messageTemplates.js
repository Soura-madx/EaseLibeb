const { fmtDate } = require('./dates');

function spaceUnit(businessType) {
  if (businessType === 'hostel') return 'Bed';
  if (businessType === 'coaching') return 'Batch Seat';
  return 'Seat';
}

function generateReceiptNo() {
  const d = new Date();
  const ymd = `${String(d.getFullYear()).slice(-2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `RF-${ymd}-${rand}`;
}

function buildReceiptMessage({ library, branch, student, amount, lateFee = 0, paymentMode, type, receiptNo }) {
  const unit = spaceUnit(library.business_type);
  const seatText =
    student.seat_type === 'non_reserved'
      ? 'Non-Reserved (Flexible)'
      : `${unit} #${student.seat_number}`;
  const title =
    type === 'renew'
      ? 'Fee Renewal Receipt'
      : type === 'reopen'
      ? 'Welcome Back — Re-Admission Receipt'
      : type === 'shift_extra'
      ? 'Shift Upgrade Receipt'
      : 'Admission & Fee Receipt';

  const lines = [
    `*${library.name}*${branch && library.features?.multi_branch ? ` (${branch.name})` : ''}`,
    `${title}`,
    receiptNo ? `Receipt No: *${receiptNo}*` : null,
    `------------------------`,
    `Name: *${student.name}*`,
    `Allocation: ${seatText}`,
    `Amount Paid: *₹${amount}* (${paymentMode})`,
    Number(lateFee) > 0 ? `Includes Late Fee: ₹${lateFee}` : null,
    `Join Date: ${fmtDate(student.join_date)}`,
    `Valid Till: *${fmtDate(student.expiry_date)}*`,
    `------------------------`,
    `Thank you! Wishing you focused & productive study.`,
  ].filter(Boolean);

  return lines.join('\n');
}

function buildReminderMessage({ library, branch, student, daysLeft }) {
  const unit = spaceUnit(library.business_type);
  const seatText =
    student.seat_type === 'non_reserved'
      ? 'Non-Reserved plan'
      : `${unit} #${student.seat_number}`;

  const grace = Number(library.late_fee_grace_days ?? 5);
  const fineAmt = Number(library.late_fee_amount ?? 0);
  const overdueDays = daysLeft < 0 ? Math.abs(daysLeft) : 0;
  const fineApplies = fineAmt > 0 && overdueDays > grace;

  const statusLine =
    daysLeft < 0
      ? `your ${seatText} membership expired *${overdueDays} day(s) ago* (${fmtDate(student.expiry_date)}).`
      : daysLeft === 0
      ? `your ${seatText} membership expires *today* (${fmtDate(student.expiry_date)}).`
      : `your ${seatText} membership will expire in *${daysLeft} day(s)* (${fmtDate(student.expiry_date)}).`;

  const lines = [
    `Namaste *${student.name}*,`,
    `A gentle reminder from *${library.name}*${branch && library.features?.multi_branch ? ` (${branch.name})` : ''}:`,
    statusLine,
    fineApplies
      ? `Note: ${grace} din ka grace period cross ho chuka hai, isliye *₹${fineAmt} late fee* applicable hai.`
      : fineAmt > 0 && daysLeft <= 0
      ? `Note: Expiry ke ${grace} din ke andar fee jama na karne par *₹${fineAmt} late fee* lagegi.`
      : null,
    library.upi_id ? `UPI ID: *${library.upi_id}*` : null,
    `Please renew your fee at your convenience to continue without interruption. Thank you!`,
  ].filter(Boolean);

  return lines.join('\n\n');
}

module.exports = { buildReceiptMessage, buildReminderMessage, generateReceiptNo };
