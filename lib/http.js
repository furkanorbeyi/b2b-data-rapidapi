export function checkAuth(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-RapidAPI-Key,X-RapidAPI-Host,X-RapidAPI-Proxy-Secret');

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return false;
  }

  const requiredSecret = process.env.RAPIDAPI_PROXY_SECRET;
  if (requiredSecret) {
    const incoming = req.headers['x-rapidapi-proxy-secret'];
    if (incoming !== requiredSecret) {
      res.status(403).json({ ok: false, error: 'Unauthorized: valid RapidAPI proxy secret required.' });
      return false;
    }
  }
  return true;
}

export function getParams(req) {
  const q = req.query || {};
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  return { ...q, ...b };
}

export function toList(val) {
  if (Array.isArray(val)) return val.map((x) => String(x).trim()).filter(Boolean);
  if (typeof val === 'string') return val.split(',').map((x) => x.trim()).filter(Boolean);
  return [];
}

export function toBool(val, fallback = false) {
  if (val === undefined || val === null || val === '') return fallback;
  if (typeof val === 'boolean') return val;
  return String(val).toLowerCase() === 'true' || String(val) === '1';
}
