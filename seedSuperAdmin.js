require('dotenv').config();
const bcrypt = require('bcryptjs');
const connectDB = require('./config/db');
const SuperAdmin = require('./models/SuperAdmin');

(async () => {
  await connectDB();
  const email = (process.env.SUPERADMIN_EMAIL || 'admin@readflix.in').toLowerCase();
  const password = process.env.SUPERADMIN_PASSWORD || 'Admin@12345';
  const password_hash = await bcrypt.hash(password, 10);

  await SuperAdmin.findOneAndUpdate(
    { email },
    { name: 'Super Admin', email, password_hash },
    { upsert: true, new: true }
  );
  console.log(`Super Admin ready -> ${email} / ${password}`);
  process.exit(0);
})();
