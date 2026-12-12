import * as cheerio from 'cheerio';

export const DEFAULT_URLS = ['https://apify.com', 'https://n8n.io'];

function normalizeUrl(raw) {
  let u = String(raw || '').trim();
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try {
    const parsed = new URL(u);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}

const TECH_SIGNATURES = [
  ['Shopify', /cdn\.shopify\.com|Shopify\.theme/i],
  ['WordPress', /wp-content|wp-includes/i],
  ['WooCommerce', /wc-blocks|woocommerce-smallscreen|wp-content\/plugins\/woocommerce/i],
  ['Webflow', /webflow\.com|w-webflow-badge/i],
  ['Next.js', /_next\/static|__NEXT_DATA__/i],
  ['React', /react-dom|data-reactroot/i],
  ['Vue.js', /__VUE__|vue\.runtime|nuxt/i],
  ['Stripe', /js\.stripe\.com|stripe\.com/i],
  ['HubSpot', /js\.hs-scripts\.com|hsforms\.net/i],
  ['Intercom', /widget\.intercom\.io|intercomSettings/i],
  ['Zendesk', /static\.zdassets\.com|zendesk/i],
  ['Crisp', /client\.crisp\.chat/i],
  ['Google Analytics', /googletagmanager\.com|gtag\(/i],
  ['Meta Pixel', /connect\.facebook\.net.*fbevents/i],
  ['Cloudflare', /cloudflareinsights\.com|cf-ray/i],
  ['Segment', /cdn\.segment\.com/i],
  ['PostHog', /posthog\.com|us\.i\.posthog\.com/i],
];

function detectHeaderTech(headers) {
  const found = [];
  const h = (name) => String(headers.get(name) || '').toLowerCase();
  if (h('cf-ray') || h('server').includes('cloudflare')) found.push('Cloudflare');
  if (h('x-shopify-stage') || h('x-shopid')) found.push('Shopify');
  if (h('x-vercel-id') || h('server').includes('vercel')) found.push('Vercel');
  if (h('x-nf-request-id') || h('server').includes('netlify')) found.push('Netlify');
  if (h('x-amz-cf-id') || h('x-amz-cf-pop')) found.push('AWS CloudFront');
  if (h('x-powered-by').includes('next.js')) found.push('Next.js');
  if (h('x-powered-by').includes('express')) found.push('Express.js');
  if (h('x-powered-by').includes('php')) found.push('PHP');
  return found;
}

function extractJsonLdSignals($) {
  const emails = [];
  const phones = [];
  const sameAs = [];

  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const parsed = JSON.parse($(el).text());
      const walk = (node) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
          node.forEach(walk);
          return;
        }
        if (typeof node.email === 'string') emails.push(node.email.replace(/^mailto:/i, '').trim().toLowerCase());
        if (typeof node.telephone === 'string') phones.push(node.telephone.trim());
        if (Array.isArray(node.sameAs)) {
          node.sameAs.forEach((u) => typeof u === 'string' && sameAs.push(u));
        } else if (typeof node.sameAs === 'string') {
          sameAs.push(node.sameAs);
        }
        Object.values(node).forEach(walk);
      };
      walk(parsed);
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  return { emails, phones, sameAs };
}

function extractSignals(html, $, headerTech = []) {
  const jsonLd = extractJsonLdSignals($);

  const rawEmails = html.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  const emails = [...new Set([...jsonLd.emails, ...rawEmails.map((e) => e.toLowerCase())])].filter(
    (e) =>
      !/\.(png|jpg|jpeg|gif|svg|webp|css|js|woff|woff2)$/i.test(e) &&
      !e.includes('example.com') &&
      !e.includes('sentry') &&
      !e.includes('wixpress')
  );

  const telLinks = [...html.matchAll(/href=["']tel:([^"']+)["']/gi)].map((m) => m[1].trim());
  const visibleText = $.root().clone().find('script,style,noscript,svg').remove().end().text();
  const rawPhones = visibleText.match(/(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}\b/g) || [];
  const phones = [...new Set([...jsonLd.phones, ...telLinks, ...rawPhones.map((p) => p.trim())])].filter(
    (p) => p.replace(/\D/g, '').length >= 10 && p.replace(/\D/g, '').length <= 15 && !/^\d{4}\./.test(p)
  );

  const socialSource = `${html}\n${jsonLd.sameAs.join('\n')}`;
  const socials = {
    linkedin: socialSource.match(/https?:\/\/(?:www\.)?linkedin\.com\/(?:company|in)\/[a-zA-Z0-9_.-]+/i)?.[0] || '',
    twitter: socialSource.match(/https?:\/\/(?:www\.)?(?:twitter|x)\.com\/[a-zA-Z0-9_.-]+/i)?.[0] || '',
    instagram: socialSource.match(/https?:\/\/(?:www\.)?instagram\.com\/[a-zA-Z0-9_.-]+/i)?.[0] || '',
    facebook: socialSource.match(/https?:\/\/(?:www\.)?facebook\.com\/[a-zA-Z0-9_.-]+/i)?.[0] || '',
    github: socialSource.match(/https?:\/\/(?:www\.)?github\.com\/[a-zA-Z0-9_.-]+/i)?.[0] || '',
    youtube: socialSource.match(/https?:\/\/(?:www\.)?youtube\.com\/(?:@|channel\/|c\/)[a-zA-Z0-9_.-]+/i)?.[0] || '',
  };

  const techSet = new Set(headerTech);
  for (const [name, rx] of TECH_SIGNATURES) {
    if (rx.test(html)) techSet.add(name);
  }

  return { emails, phones, socials, techStack: [...techSet] };
}

async function fetchPage(url) {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return { html: '', headerTech: [] };
    const html = await res.text();
    return { html, headerTech: detectHeaderTech(res.headers) };
  } catch {
    return { html: '', headerTech: [] };
  }
}

async function enrichDomain(baseUrl, crawlSubpages = true) {
  const home = await fetchPage(baseUrl);
  if (!home.html) {
    return {
      domain: baseUrl,
      reachable: false,
      title: '',
      description: '',
      emails: [],
      phones: [],
      socials: {},
      techStack: [],
      needsBrowserFallback: true,
      extractedAt: new Date().toISOString(),
    };
  }

  const $ = cheerio.load(home.html);
  const title = $('title').first().text().trim();
  const description = $('meta[name="description"]').attr('content')?.trim() || '';

  let combinedHtml = home.html;
  const allHeaderTech = [...home.headerTech];
  if (crawlSubpages) {
    const subPages = ['/contact', '/about'];
    const extras = await Promise.all(subPages.map((p) => fetchPage(baseUrl + p)));
    for (const ex of extras) {
      if (ex.html) combinedHtml += '\n' + ex.html;
      allHeaderTech.push(...ex.headerTech);
    }
  }

  const { emails, phones, socials, techStack } = extractSignals(combinedHtml, $, allHeaderTech);
  const looksLikeSpa = /<div\s+id=["'](root|app|__next)["']\s*><\/div>/i.test(home.html);
  const needsBrowserFallback = emails.length === 0 && looksLikeSpa;

  return {
    domain: baseUrl,
    reachable: true,
    title,
    description,
    emails: emails.slice(0, 10),
    phones: phones.slice(0, 5),
    socials,
    techStack,
    needsBrowserFallback,
    extractedAt: new Date().toISOString(),
  };
}

export async function extractItems({
  urls = DEFAULT_URLS,
  crawlSubpages = true,
  maxItems = 50,
} = {}) {
  const cleanUrls = [...new Set((Array.isArray(urls) && urls.length ? urls : DEFAULT_URLS).map(normalizeUrl).filter(Boolean))].slice(
    0,
    Math.min(Math.max(Number(maxItems || 50), 1), 500)
  );

  const results = [];
  for (let i = 0; i < cleanUrls.length; i += 5) {
    const batch = cleanUrls.slice(i, i + 5);
    const enriched = await Promise.all(batch.map((u) => enrichDomain(u, crawlSubpages)));
    results.push(...enriched);
  }
  return results;
}
