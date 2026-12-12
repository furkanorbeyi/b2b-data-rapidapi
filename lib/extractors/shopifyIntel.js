import * as cheerio from 'cheerio';

export const DEFAULT_STORES = ['https://www.allbirds.com', 'https://www.gymshark.com'];

const SHOPIFY_APPS = [
  ['Klaviyo', /klaviyo\.com|static\.klaviyo/i],
  ['Judge.me', /judge\.me|jdgm/i],
  ['Loox Reviews', /loox\.io/i],
  ['Yotpo', /yotpo\.com|staticw2\.yotpo/i],
  ['Okendo', /okendo\.io/i],
  ['ReCharge Subscriptions', /rechargepayments\.com|rechargeapps/i],
  ['Gorgias Helpdesk', /gorgias\.chat|gorgias\.io/i],
  ['Privy', /privy\.com/i],
  ['Attentive SMS', /attn\.tv|attentivemobile/i],
  ['Postscript SMS', /postscript\.io/i],
  ['Smile.io Loyalty', /smile\.io/i],
  ['Triple Whale', /triplewhale\.com/i],
  ['PageFly', /pagefly\.io/i],
  ['Shogun', /getshogun\.com/i],
  ['Meta Pixel', /connect\.facebook\.net.*fbevents/i],
  ['TikTok Pixel', /analytics\.tiktok\.com/i],
  ['Google Analytics / GTM', /googletagmanager\.com|gtag\(/i],
  ['Hotjar', /static\.hotjar\.com/i],
  ['Microsoft Clarity', /clarity\.ms/i],
];

function normalizeStore(raw) {
  let u = String(raw || '').trim();
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try {
    const p = new URL(u);
    return `${p.protocol}//${p.host}`;
  } catch {
    return null;
  }
}

async function analyzeStore(baseUrl) {
  const extractedAt = new Date().toISOString();
  let homeHtml = '';
  let isShopify = false;

  try {
    const res = await fetch(baseUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(12000),
    });
    if (res.ok) {
      if (res.headers.get('x-shopify-stage') || res.headers.get('x-shopid')) isShopify = true;
      homeHtml = await res.text();
      if (/cdn\.shopify\.com|Shopify\.theme/i.test(homeHtml)) isShopify = true;
    }
  } catch {}

  let products = [];
  try {
    const pRes = await fetch(`${baseUrl}/products.json?limit=250`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ShopifyIntelBot/1.0)', Accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
    });
    if (pRes.ok) {
      const pJson = await pRes.json();
      if (Array.isArray(pJson?.products)) {
        products = pJson.products;
        isShopify = true;
      }
    }
  } catch {}

  const $ = cheerio.load(homeHtml || '');
  const storeTitle = $('title').first().text().trim();
  const description = $('meta[name="description"]').attr('content')?.trim() || '';

  const prices = [];
  const vendors = new Set();
  const productTypes = new Set();
  for (const p of products) {
    if (p.vendor) vendors.add(p.vendor);
    if (p.product_type) productTypes.add(p.product_type);
    const pr = Number(p.variants?.[0]?.price);
    if (Number.isFinite(pr) && pr > 0) prices.push(pr);
  }

  const avgPrice = prices.length ? Number((prices.reduce((a, b) => a + b, 0) / prices.length).toFixed(2)) : null;
  const minPrice = prices.length ? Math.min(...prices) : null;
  const maxPrice = prices.length ? Math.max(...prices) : null;

  const detectedApps = [];
  for (const [name, rx] of SHOPIFY_APPS) {
    if (rx.test(homeHtml)) detectedApps.push(name);
  }

  const rawEmails = (homeHtml.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []).map((e) => e.toLowerCase());
  const emails = [...new Set(rawEmails)].filter(
    (e) => !/\.(png|jpg|jpeg|gif|svg|webp|css|js)$/i.test(e) && !e.includes('example.com') && !e.includes('sentry') && !e.includes('shopify')
  );

  const socials = {
    instagram: homeHtml.match(/https?:\/\/(?:www\.)?instagram\.com\/[a-zA-Z0-9_.-]+/i)?.[0] || '',
    tiktok: homeHtml.match(/https?:\/\/(?:www\.)?tiktok\.com\/@[a-zA-Z0-9_.-]+/i)?.[0] || '',
    facebook: homeHtml.match(/https?:\/\/(?:www\.)?facebook\.com\/[a-zA-Z0-9_.-]+/i)?.[0] || '',
    twitter: homeHtml.match(/https?:\/\/(?:www\.)?(?:twitter|x)\.com\/[a-zA-Z0-9_.-]+/i)?.[0] || '',
    youtube: homeHtml.match(/https?:\/\/(?:www\.)?youtube\.com\/(?:@|channel\/|c\/)[a-zA-Z0-9_.-]+/i)?.[0] || '',
  };

  return {
    domain: baseUrl,
    isShopify,
    storeTitle,
    description,
    catalogSampleCount: products.length,
    avgPrice,
    minPrice,
    maxPrice,
    vendors: [...vendors].slice(0, 10),
    productTypes: [...productTypes].slice(0, 10),
    detectedApps,
    appsCount: detectedApps.length,
    emails: emails.slice(0, 8),
    socials,
    extractedAt,
  };
}

export async function extractItems({ storeUrls = DEFAULT_STORES, maxItems = 50 } = {}) {
  const urls = [...new Set((Array.isArray(storeUrls) && storeUrls.length ? storeUrls : DEFAULT_STORES).map(normalizeStore).filter(Boolean))].slice(
    0,
    Math.min(Math.max(Number(maxItems || 50), 1), 300)
  );
  const out = [];
  for (let i = 0; i < urls.length; i += 4) {
    const batch = urls.slice(i, i + 4);
    const res = await Promise.all(batch.map(analyzeStore));
    out.push(...res);
  }
  return out;
}
