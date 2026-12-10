require('dotenv').config();
const express = require('express');
const cors = require('cors');
const connectDB = require('./config/db');
const { initAllWhatsAppSessionsOnBoot } = require('./utils/whatsappBot');
const { startDailyReminderScheduler } = require('./jobs/dailyReminder');

const app = express();

const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim());

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
        return cb(null, true);
      }
      cb(new Error('CORS blocked'));
    },
    credentials: true,
  })
);
app.use(express.json());

app.get('/api/health', (_, res) => res.json({ ok: true, service: 'ReadFlix Pro SaaS' }));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/superadmin', require('./routes/superAdmin'));
app.use('/api/branches', require('./routes/branches'));
app.use('/api/staff', require('./routes/staff'));
app.use('/api/seats', require('./routes/seats'));
app.use('/api/students', require('./routes/students'));
app.use('/api/payments', require('./routes/payments'));
app.use('/api/library', require('./routes/library'));
app.use('/api/whatsapp', require('./routes/whatsapp'));

app.use((err, req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({ message: err.message || 'Server error' });
});

const PORT = process.env.PORT || 5000;
connectDB()
  .then(async () => {
    app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
    await initAllWhatsAppSessionsOnBoot();
    startDailyReminderScheduler();
  })
  .catch((err) => {
    console.error('Startup failed:', err);
    process.exit(1);
  });
