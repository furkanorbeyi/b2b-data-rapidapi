import * as cheerio from 'cheerio';

export const DEFAULT_START_URLS = ['https://docs.apify.com/platform/actors'];

function htmlToCleanMarkdown(html) {
  const $ = cheerio.load(html);
  const title = $('title').first().text().trim();
  const description = $('meta[name="description"]').attr('content')?.trim() || '';

  // Remove non-content noise
  $('script, style, noscript, iframe, svg, nav, footer, header, aside, form, .cookie-banner, #cookie-banner').remove();

  const root = $('main').length ? $('main').first() : $('article').length ? $('article').first() : $('body');
  const headings = [];
  const lines = [];

  root.find('h1, h2, h3, h4, p, li, pre, blockquote').each((_, el) => {
    const tag = el.tagName?.toLowerCase();
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (!text || text.length < 2) return;
    if (tag === 'h1') { headings.push(text); lines.push(`# ${text}`); }
    else if (tag === 'h2') { headings.push(text); lines.push(`## ${text}`); }
    else if (tag === 'h3') { headings.push(text); lines.push(`### ${text}`); }
    else if (tag === 'h4') { lines.push(`#### ${text}`); }
    else if (tag === 'li') { lines.push(`- ${text}`); }
    else if (tag === 'blockquote') { lines.push(`> ${text}`); }
    else if (tag === 'pre') { lines.push(`\`\`\`\n${$(el).text().trim()}\n\`\`\``); }
    else { lines.push(text); }
  });

  const markdown = lines.join('\n\n').slice(0, 60000);
  const wordCount = markdown ? markdown.split(/\s+/).filter(Boolean).length : 0;
  return { title, description, headings: headings.slice(0, 20), markdown, wordCount, estimatedTokens: Math.round(wordCount * 1.33) };
}

export async function extractItems({
  startUrls = DEFAULT_START_URLS,
  maxPages = 10,
  sameDomainOnly = true,
} = {}) {
  const seeds = (Array.isArray(startUrls) && startUrls.length ? startUrls : DEFAULT_START_URLS)
    .map((u) => String(u || '').trim())
    .filter((u) => /^https?:\/\//i.test(u));

  const limit = Math.min(Math.max(Number(maxPages || 10), 1), 200);
  const visited = new Set();
  const queue = [...seeds];
  const allowedHosts = new Set(seeds.map((u) => { try { return new URL(u).host; } catch { return ''; } }).filter(Boolean));
  const results = [];

  while (queue.length > 0 && results.length < limit) {
    const currentUrl = queue.shift();
    if (!currentUrl || visited.has(currentUrl)) continue;
    visited.add(currentUrl);

    try {
      const res = await fetch(currentUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; LLMMarkdownCrawler/1.0)',
          Accept: 'text/html,application/xhtml+xml',
        },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) continue;
      const ctype = res.headers.get('content-type') || '';
      if (!ctype.includes('text/html')) continue;

      const html = await res.text();
      const $links = cheerio.load(html);
      const internalLinks = [];
      $links('a[href]').each((_, a) => {
        const href = $links(a).attr('href');
        if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('javascript:')) return;
        try {
          const abs = new URL(href, currentUrl);
          abs.hash = '';
          const clean = abs.toString();
          if (!sameDomainOnly || allowedHosts.has(abs.host)) {
            if (!visited.has(clean) && !internalLinks.includes(clean)) {
              internalLinks.push(clean);
              if (queue.length < limit * 3) queue.push(clean);
            }
          }
        } catch {}
      });

      const parsed = htmlToCleanMarkdown(html);
      results.push({
        url: currentUrl,
        ...parsed,
        internalLinksCount: internalLinks.length,
        internalLinks: internalLinks.slice(0, 25),
        extractedAt: new Date().toISOString(),
      });
    } catch {
      // Skip unreachable page
    }
  }

  return results;
}
