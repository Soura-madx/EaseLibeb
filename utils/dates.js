const MS_DAY = 24 * 60 * 60 * 1000;

function getISTNow() {
  const now = new Date();
  const istOffset = 5.5 * 60 * 60 * 1000;
  return new Date(now.getTime() + now.getTimezoneOffset() * 60000 + istOffset);
}

function getISTDateString() {
  const d = getISTNow();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getISTTimeHHMM() {
  const d = getISTNow();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function expiryInfo(expiryDate) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const exp = new Date(expiryDate);
  const expDay = new Date(exp.getFullYear(), exp.getMonth(), exp.getDate());
  const days_left = Math.round((expDay - today) / MS_DAY);
  let color_status = 'active';
  if (days_left < 0) color_status = 'expired';
  else if (days_left <= 3) color_status = 'expiring';
  return { days_left, color_status };
}

function fmtDate(d) {
  if (!d) return '-';
  return new Date(d).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

module.exports = { getISTNow, getISTDateString, getISTTimeHHMM, expiryInfo, fmtDate };
