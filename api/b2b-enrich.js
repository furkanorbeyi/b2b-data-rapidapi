import { extractItems } from '../lib/extractors/b2bEnrich.js';
import { checkAuth, getParams, toList, toBool } from '../lib/http.js';

export default async function handler(req, res) {
  if (!checkAuth(req, res)) return;
  try {
    const p = getParams(req);
    const urls = toList(p.urls || p.url || p.domains);
    const maxItems = Math.min(Math.max(Number(p.maxItems || 10), 1), 25);
    const items = await extractItems({
      urls: urls.length ? urls : undefined,
      crawlSubpages: toBool(p.crawlSubpages, true),
      maxItems,
    });
    res.status(200).json({ ok: true, count: items.length, data: items });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message || 'Internal error' });
  }
}
