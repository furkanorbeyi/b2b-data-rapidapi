import { extractItems } from '../lib/extractors/ycStartups.js';
import { checkAuth, getParams, toBool } from '../lib/http.js';

export default async function handler(req, res) {
  if (!checkAuth(req, res)) return;
  try {
    const p = getParams(req);
    const maxItems = Math.min(Math.max(Number(p.maxItems || 25), 1), 200);
    const items = await extractItems({
      onlyHiring: toBool(p.onlyHiring, true),
      batch: p.batch || '',
      industry: p.industry || '',
      keyword: p.keyword || '',
      minTeamSize: Number(p.minTeamSize || 0),
      enrichContacts: toBool(p.enrichContacts, false),
      maxItems,
    });
    res.status(200).json({ ok: true, count: items.length, data: items });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message || 'Internal error' });
  }
}
