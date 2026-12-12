import { extractItems } from '../lib/extractors/remoteJobs.js';
import { checkAuth, getParams, toList } from '../lib/http.js';

export default async function handler(req, res) {
  if (!checkAuth(req, res)) return;
  try {
    const p = getParams(req);
    const sources = toList(p.sources);
    const maxItems = Math.min(Math.max(Number(p.maxItems || 25), 1), 200);
    const items = await extractItems({
      keyword: p.keyword || '',
      location: p.location || '',
      sources: sources.length ? sources : undefined,
      maxItems,
    });
    res.status(200).json({ ok: true, count: items.length, data: items });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message || 'Internal error' });
  }
}
