const cron = require('node-cron');
const Library = require('../models/Library');
const Branch = require('../models/Branch');
const Student = require('../models/Student');
const { getISTDateString, getISTTimeHHMM, expiryInfo } = require('../utils/dates');
const { buildReminderMessage } = require('../utils/messageTemplates');
const { sendBulkWhatsAppMessages, getWhatsAppStatus } = require('../utils/whatsappBot');

async function runRemindersForLibrary(library, branchFilterId = null) {
  const query = { library_id: library._id, status: 'active' };
  if (branchFilterId) query.branch_id = branchFilterId;

  const [students, branches] = await Promise.all([
    Student.find(query).lean(),
    Branch.find({ library_id: library._id }).lean(),
  ]);
  const branchMap = new Map(branches.map((b) => [String(b._id), b]));

  const targets = [];
  for (const s of students) {
    if (!s.phone || !s.expiry_date) continue;
    const { days_left } = expiryInfo(s.expiry_date);
    if (days_left <= 3 && days_left >= -15) {
      targets.push({
        name: s.name,
        phone: s.phone,
        text: buildReminderMessage({
          library,
          branch: branchMap.get(String(s.branch_id)),
          student: s,
          daysLeft: days_left,
        }),
      });
    }
  }

  if (targets.length === 0) {
    return { total: 0, sent: 0, failed: 0, details: [] };
  }
  return sendBulkWhatsAppMessages(library._id, targets);
}

function startDailyReminderScheduler() {
  // Runs every minute to match each library's custom reminder_time (IST)
  cron.schedule('* * * * *', async () => {
    try {
      const todayIST = getISTDateString();
      const nowHHMM = getISTTimeHHMM();

      const dueLibraries = await Library.find({
        is_active: true,
        'features.whatsapp_automation': true,
        reminder_time: nowHHMM,
        last_auto_reminder_date: { $ne: todayIST },
      });

      for (const lib of dueLibraries) {
        const wa = getWhatsAppStatus(lib._id);
        if (wa.status !== 'connected') {
          console.log(`[Cron] Skipping ${lib.name}: WhatsApp not connected`);
          continue;
        }
        lib.last_auto_reminder_date = todayIST;
        await lib.save();
        console.log(`[Cron] Running ${nowHHMM} IST auto reminders for ${lib.name}`);
        runRemindersForLibrary(lib).then((res) => {
          console.log(`[Cron] ${lib.name} done: sent ${res.sent}/${res.total}`);
        });
      }
    } catch (err) {
      console.error('[Cron] Scheduler error:', err.message);
    }
  });
}

module.exports = { startDailyReminderScheduler, runRemindersForLibrary };
