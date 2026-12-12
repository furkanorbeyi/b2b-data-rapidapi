async function enrichCompanyWebsite(url) {
  if (!url || !/^https?:\/\//i.test(url)) return { emails: [], linkedin: '', twitter: '' };
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; YCLeadEnricher/1.0)' },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return { emails: [], linkedin: '', twitter: '' };
    const html = await res.text();
    const rawEmails = html.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
    const emails = [...new Set(rawEmails.map((e) => e.toLowerCase()))]
      .filter((e) => !/\.(png|jpg|jpeg|gif|svg|webp|css|js)$/i.test(e) && !e.includes('example.com') && !e.includes('sentry'))
      .slice(0, 5);
    const li = html.match(/https?:\/\/(?:www\.)?linkedin\.com\/company\/[a-zA-Z0-9_.-]+/i)?.[0] || '';
    const tw = html.match(/https?:\/\/(?:www\.)?(?:twitter|x)\.com\/[a-zA-Z0-9_.-]+/i)?.[0] || '';
    return { emails, linkedin: li, twitter: tw };
  } catch {
    return { emails: [], linkedin: '', twitter: '' };
  }
}

export async function extractItems({
  onlyHiring = true,
  batch = '',
  industry = '',
  keyword = '',
  minTeamSize = 0,
  enrichContacts = false,
  maxItems = 50,
} = {}) {
  const endpoint = onlyHiring
    ? 'https://yc-oss.github.io/api/companies/hiring.json'
    : 'https://yc-oss.github.io/api/companies/all.json';

  const res = await fetch(endpoint, {
    headers: { 'User-Agent': 'YCLeadFinder/1.0', Accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`YC API HTTP ${res.status}`);
  const companies = await res.json();
  if (!Array.isArray(companies)) return [];

  const batchFilter = String(batch || '').trim().toLowerCase();
  const indFilter = String(industry || '').trim().toLowerCase();
  const kwFilter = String(keyword || '').trim().toLowerCase();
  const minTeam = Number(minTeamSize || 0);
  const limit = Math.min(Math.max(Number(maxItems || 50), 1), 1000);
  const extractedAt = new Date().toISOString();

  const out = [];
  for (const c of companies) {
    if (out.length >= limit) break;
    if (batchFilter && !String(c.batch || '').toLowerCase().includes(batchFilter)) continue;
    if (minTeam > 0 && Number(c.team_size || 0) < minTeam) continue;
    if (indFilter) {
      const indHay = `${c.industry || ''} ${c.subindustry || ''} ${(c.industries || []).join(' ')}`.toLowerCase();
      if (!indHay.includes(indFilter)) continue;
    }
    if (kwFilter) {
      const hay = `${c.name || ''} ${c.one_liner || ''} ${c.long_description || ''} ${(c.tags || []).join(' ')}`.toLowerCase();
      if (!hay.includes(kwFilter)) continue;
    }

    const record = {
      name: c.name || '',
      website: c.website || '',
      oneLiner: c.one_liner || '',
      batch: c.batch || '',
      industry: c.industry || '',
      subindustry: c.subindustry || '',
      industries: Array.isArray(c.industries) ? c.industries : [],
      tags: Array.isArray(c.tags) ? c.tags : [],
      teamSize: c.team_size ?? null,
      isHiring: Boolean(c.isHiring),
      status: c.status || '',
      location: c.all_locations || '',
      ycUrl: c.url || (c.slug ? `https://www.ycombinator.com/companies/${c.slug}` : ''),
      logoUrl: c.small_logo_thumb_url || '',
      extractedAt,
    };
    out.push(record);
  }

  if (enrichContacts && out.length > 0) {
    // Enrich in small parallel batches of 5 for speed
    for (let i = 0; i < out.length; i += 5) {
      const slice = out.slice(i, i + 5);
      const enriched = await Promise.all(slice.map((item) => enrichCompanyWebsite(item.website)));
      slice.forEach((item, idx) => {
        item.contactEmails = enriched[idx].emails;
        item.linkedinUrl = enriched[idx].linkedin;
        item.twitterUrl = enriched[idx].twitter;
      });
    }
  }

  return out;
}
