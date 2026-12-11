const cron = require('node-cron');
const Library = require('../models/Library');
const Branch = require('../models/Branch');
const Student = require('../models/Student');
const { getISTDateString, getISTTimeHHMM, daysLeft } = require('../utils/dates');
const { buildReminderMessage } = require('../utils/messageTemplates');
const { sendWhatsAppMessage, getWhatsAppStatus } = require('../utils/whatsappBot');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const runningLibraries = new Set();

async function runRemindersForLibrary(library, branchFilterId = null, { force = false } = {}) {
  const libKey = String(library._id);
  if (runningLibraries.has(libKey)) {
    return { total: 0, sent: 0, failed: 0, skipped: true, reason: 'Already running' };
  }

  const wa = getWhatsAppStatus(library._id);
  if (wa.status !== 'connected') {
    console.log(`[AutoReminder:${library.name}] Skipped: WhatsApp status is "${wa.status}"`);
    return { total: 0, sent: 0, failed: 0, skipped: true, reason: 'WhatsApp not connected' };
  }

  runningLibraries.add(libKey);
  try {
    const todayStr = getISTDateString();
    const query = { library_id: library._id, status: 'active' };
    if (branchFilterId) query.branch_id = branchFilterId;

    const [students, branches] = await Promise.all([
      Student.find(query),
      Branch.find({ library_id: library._id }).lean(),
    ]);
    const branchMap = new Map(branches.map((b) => [String(b._id), b]));

    const grace = Number(library.late_fee_grace_days ?? 5);
    let sent = 0;
    let failed = 0;
    let alreadyReminded = 0;
    let totalTargets = 0;
    const details = [];

    for (const s of students) {
      if (!s.phone || !s.expiry_date) continue;
      if (!force && s.last_reminded_date === todayStr) {
        alreadyReminded++;
        continue;
      }

      const d = daysLeft(s.expiry_date);
      const shouldRemind = force
        ? d <= 3
        : s.is_demo
        ? d <= 1
        : d <= 3 && d >= -(grace + 1);

      if (!shouldRemind) continue;

      totalTargets++;
      const text = buildReminderMessage({
        library,
        branch: branchMap.get(String(s.branch_id)),
        student: s,
        daysLeft: d,
      });

      const res = await sendWhatsAppMessage(library._id, s.phone, text);
      if (res.sent) {
        s.last_reminded_date = todayStr;
        await s.save();
        sent++;
        console.log(`[AutoReminder:${library.name}] Sent to ${s.name} (${s.phone}) | daysLeft=${d}`);
      } else {
        failed++;
        console.log(`[AutoReminder:${library.name}] Failed for ${s.name}: ${res.reason}`);
      }
      details.push({ name: s.name, phone: s.phone, ...res });

      const delayMs = 6000 + Math.floor(Math.random() * 4000);
      await sleep(delayMs);
    }

    console.log(
      `[AutoReminder:${library.name}] Done. Active=${students.length}, Sent=${sent}, Failed=${failed}, AlreadyRemindedToday=${alreadyReminded}`
    );
    return { total: totalTargets, sent, failed, details };
  } finally {
    runningLibraries.delete(libKey);
  }
}

function startDailyReminderScheduler() {
  console.log('[AutoReminder] Multi-tenant cron scheduler initialized.');
  cron.schedule('* * * * *', async () => {
    try {
      const todayIST = getISTDateString();
      const nowHHMM = getISTTimeHHMM();

      const libraries = await Library.find({
        is_active: true,
        'features.whatsapp_automation': true,
        last_auto_reminder_date: { $ne: todayIST },
      });

      for (const lib of libraries) {
        const targetTime = lib.reminder_time || '09:30';
        if (nowHHMM < targetTime) continue;

        const wa = getWhatsAppStatus(lib._id);
        if (wa.status !== 'connected') {
          console.log(`[AutoReminder:${lib.name}] Waiting for WhatsApp connection at ${nowHHMM} IST...`);
          continue;
        }

        lib.last_auto_reminder_date = todayIST;
        await lib.save();
        console.log(`[AutoReminder:${lib.name}] Triggered at ${nowHHMM} IST (Target: ${targetTime} IST).`);
        runRemindersForLibrary(lib, null, { force: false });
      }
    } catch (err) {
      console.error('[AutoReminder] Scheduler error:', err.message);
    }
  });
}

module.exports = { startDailyReminderScheduler, runRemindersForLibrary };
