export const DEFAULT_STORE_URLS = ['https://www.allbirds.com'];

function normalizeStoreBase(rawUrl) {
  let u = String(rawUrl || '').trim();
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try {
    const parsed = new URL(u);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}

function extractContactsFromHtml(html) {
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  const rawEmails = html.match(emailRegex) || [];
  const emails = [...new Set(rawEmails.map((e) => e.toLowerCase()))].filter(
    (e) => !/\.(png|jpg|jpeg|gif|svg|webp|css|js)$/i.test(e) && !e.includes('example.com') && !e.includes('sentry')
  );
  const socialPatterns = {
    instagram: /https?:\/\/(?:www\.)?instagram\.com\/[a-zA-Z0-9_.-]+/i,
    tiktok: /https?:\/\/(?:www\.)?tiktok\.com\/@[a-zA-Z0-9_.-]+/i,
    facebook: /https?:\/\/(?:www\.)?facebook\.com\/[a-zA-Z0-9_.-]+/i,
    twitter: /https?:\/\/(?:www\.)?(?:twitter|x)\.com\/[a-zA-Z0-9_.-]+/i,
  };
  const socials = {};
  for (const [k, rx] of Object.entries(socialPatterns)) {
    const m = html.match(rx);
    if (m) socials[k] = m[0];
  }
  return { emails: emails.slice(0, 5), socials };
}

async function fetchStoreContact(base) {
  try {
    const res = await fetch(base, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ShopifyCatalogBot/1.0)' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { emails: [], socials: {} };
    const html = await res.text();
    return extractContactsFromHtml(html);
  } catch {
    return { emails: [], socials: {} };
  }
}

export async function extractItems({
  storeUrls = DEFAULT_STORE_URLS,
  keyword = '',
  minPrice = null,
  maxPrice = null,
  onlyInStock = false,
  includeStoreContact = false,
  maxItems = 50,
} = {}) {
  const urls = (Array.isArray(storeUrls) && storeUrls.length > 0 ? storeUrls : DEFAULT_STORE_URLS)
    .map(normalizeStoreBase)
    .filter(Boolean);

  const kw = String(keyword || '').trim().toLowerCase();
  const minP = minPrice !== null && minPrice !== '' && !Number.isNaN(Number(minPrice)) ? Number(minPrice) : null;
  const maxP = maxPrice !== null && maxPrice !== '' && !Number.isNaN(Number(maxPrice)) ? Number(maxPrice) : null;
  const limit = Math.min(Math.max(Number(maxItems || 50), 1), 2000);

  const results = [];
  const extractedAt = new Date().toISOString();

  for (const base of urls) {
    const storeMeta = includeStoreContact ? await fetchStoreContact(base) : null;
    let page = 1;
    while (results.length < limit && page <= 15) {
      const apiUrl = `${base}/products.json?limit=250&page=${page}`;
      const res = await fetch(apiUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; ShopifyCatalogBot/1.0)',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) break;
      const data = await res.json();
      const products = Array.isArray(data?.products) ? data.products : [];
      if (products.length === 0) break;

      for (const p of products) {
        if (results.length >= limit) break;
        const variants = Array.isArray(p.variants) ? p.variants : [];
        const firstVar = variants[0] || {};
        const price = firstVar.price ? Number(firstVar.price) : null;
        const compareAt = firstVar.compare_at_price ? Number(firstVar.compare_at_price) : null;
        const discountPercent =
          price !== null && compareAt !== null && compareAt > price
            ? Math.round(((compareAt - price) / compareAt) * 100)
            : 0;
        const inStock = variants.some((v) => v.available === true);
        const tags = Array.isArray(p.tags)
          ? p.tags
          : typeof p.tags === 'string'
            ? p.tags.split(',').map((t) => t.trim()).filter(Boolean)
            : [];

        if (onlyInStock && !inStock) continue;
        if (minP !== null && (price === null || price < minP)) continue;
        if (maxP !== null && (price === null || price > maxP)) continue;
        if (kw) {
          const hay = `${p.title || ''} ${p.vendor || ''} ${p.product_type || ''} ${tags.join(' ')}`.toLowerCase();
          if (!hay.includes(kw)) continue;
        }

        const item = {
          store: base,
          productId: p.id,
          title: p.title || '',
          handle: p.handle || '',
          productUrl: p.handle ? `${base}/products/${p.handle}` : base,
          vendor: p.vendor || '',
          productType: p.product_type || '',
          tags,
          price,
          compareAtPrice: compareAt,
          discountPercent,
          inStock,
          variantsCount: variants.length,
          sku: firstVar.sku || '',
          imageUrl: p.images?.[0]?.src || '',
          createdAt: p.created_at || null,
          updatedAt: p.updated_at || null,
          extractedAt,
        };
        if (storeMeta) {
          item.storeEmails = storeMeta.emails;
          item.storeSocials = storeMeta.socials;
        }
        results.push(item);
      }

      if (products.length < 250) break;
      page++;
    }
  }

  return results;
}
