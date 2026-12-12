import { extractItems } from '../lib/extractors/llmMarkdown.js';
import { checkAuth, getParams, toList, toBool } from '../lib/http.js';

export default async function handler(req, res) {
  if (!checkAuth(req, res)) return;
  try {
    const p = getParams(req);
    const startUrls = toList(p.startUrls || p.urls || p.url);
    const maxPages = Math.min(Math.max(Number(p.maxPages || 3), 1), 15);
    const items = await extractItems({
      startUrls: startUrls.length ? startUrls : undefined,
      maxPages,
      sameDomainOnly: toBool(p.sameDomainOnly, true),
    });
    res.status(200).json({ ok: true, count: items.length, data: items });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message || 'Internal error' });
  }
}
