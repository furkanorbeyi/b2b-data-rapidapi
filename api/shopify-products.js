import { extractItems } from '../lib/extractors/shopifyProducts.js';
import { checkAuth, getParams, toList, toBool } from '../lib/http.js';

export default async function handler(req, res) {
  if (!checkAuth(req, res)) return;
  try {
    const p = getParams(req);
    const storeUrls = toList(p.storeUrls || p.urls || p.url);
    const maxItems = Math.min(Math.max(Number(p.maxItems || 25), 1), 250);
    const items = await extractItems({
      storeUrls: storeUrls.length ? storeUrls : undefined,
      keyword: p.keyword || '',
      minPrice: p.minPrice ?? null,
      maxPrice: p.maxPrice ?? null,
      onlyInStock: toBool(p.onlyInStock, false),
      includeStoreContact: toBool(p.includeStoreContact, false),
      maxItems,
    });
    res.status(200).json({ ok: true, count: items.length, data: items });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message || 'Internal error' });
  }
}
