import * as cheerio from 'cheerio';

export const DEFAULT_SOURCES = ['remoteok', 'remotive', 'arbeitnow', 'weworkremotely'];

function parseSalary(raw) {
  const text = String(raw || '').trim();
  if (!text) return { salaryRaw: '', salaryMin: null, salaryMax: null, salaryCurrency: null, salaryUnknown: true };

  let currency = 'USD';
  if (/€|EUR/i.test(text)) currency = 'EUR';
  else if (/£|GBP/i.test(text)) currency = 'GBP';
  else if (/CAD/i.test(text)) currency = 'CAD';
  else if (/AUD/i.test(text)) currency = 'AUD';

  const nums = [...text.matchAll(/(\d{2,3}(?:[,.]\d{3})+|[1-9]\d{1,2}\s?[kK]|\d{4,6})/g)]
    .map((m) => {
      const s = m[1].toLowerCase().replace(/,/g, '').trim();
      if (s.endsWith('k')) return Math.round(parseFloat(s) * 1000);
      return Number(s);
    })
    .filter((n) => Number.isFinite(n) && n >= 1000 && n <= 1000000);

  if (nums.length === 0) {
    return { salaryRaw: text, salaryMin: null, salaryMax: null, salaryCurrency: currency, salaryUnknown: true };
  }
  const min = Math.min(...nums);
  const max = nums.length > 1 ? Math.max(...nums) : min;
  return { salaryRaw: text, salaryMin: min, salaryMax: max, salaryCurrency: currency, salaryUnknown: false };
}

async function fetchRemoteOK() {
  try {
    const res = await fetch('https://remoteok.com/api', {
      headers: { 'User-Agent': 'RemoteJobsAggregator/1.2', Accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return [];
    const arr = await res.json();
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((x) => x && x.position && x.company)
      .slice(0, 60)
      .map((x) => {
        const rawSal = x.salary_min || x.salary_max ? `${x.salary_min || ''}-${x.salary_max || ''} USD` : '';
        return {
          source: 'remoteok',
          sourceJobId: String(x.id || x.slug || ''),
          title: String(x.position).trim(),
          company: String(x.company).trim(),
          location: x.location || 'Worldwide',
          ...parseSalary(rawSal),
          tags: Array.isArray(x.tags) ? x.tags : [],
          url: x.url || (x.slug ? `https://remoteok.com/remote-jobs/${x.slug}` : ''),
          publishedAt: x.date || null,
        };
      });
  } catch {
    return [];
  }
}

async function fetchRemotive() {
  try {
    const res = await fetch('https://remotive.com/api/remote-jobs?limit=60', {
      headers: { 'User-Agent': 'RemoteJobsAggregator/1.2', Accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
    return jobs.map((x) => ({
      source: 'remotive',
      sourceJobId: String(x.id || ''),
      title: String(x.title || '').trim(),
      company: String(x.company_name || '').trim(),
      location: x.candidate_required_location || 'Worldwide',
      ...parseSalary(x.salary || ''),
      tags: Array.isArray(x.tags) ? x.tags : x.category ? [x.category] : [],
      url: x.url || '',
      publishedAt: x.publication_date || null,
    }));
  } catch {
    return [];
  }
}

async function fetchArbeitnow() {
  try {
    const res = await fetch('https://www.arbeitnow.com/api/job-board-api', {
      headers: { 'User-Agent': 'RemoteJobsAggregator/1.2', Accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const jobs = Array.isArray(data?.data) ? data.data : [];
    return jobs.slice(0, 60).map((x) => ({
      source: 'arbeitnow',
      sourceJobId: String(x.slug || ''),
      title: String(x.title || '').trim(),
      company: String(x.company_name || '').trim(),
      location: x.location || (x.remote ? 'Remote / Europe' : 'Europe'),
      ...parseSalary(''),
      tags: Array.isArray(x.tags) ? x.tags : [],
      url: x.url || '',
      publishedAt: x.created_at ? new Date(x.created_at * 1000).toISOString() : null,
    }));
  } catch {
    return [];
  }
}

async function fetchWeWorkRemotely() {
  try {
    const res = await fetch('https://weworkremotely.com/categories/remote-programming-jobs.rss', {
      headers: { 'User-Agent': 'RemoteJobsAggregator/1.2' },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const $ = cheerio.load(xml, { xmlMode: true });
    const out = [];
    $('item').each((_, el) => {
      const fullTitle = $(el).find('title').text().trim();
      const [companyPart, ...rest] = fullTitle.split(':');
      const title = rest.length ? rest.join(':').trim() : fullTitle;
      const company = rest.length ? companyPart.trim() : '';
      const guid = $(el).find('guid').text().trim();
      const link = $(el).find('link').text().trim();
      out.push({
        source: 'weworkremotely',
        sourceJobId: guid || link,
        title,
        company,
        location: $(el).find('region').text().trim() || 'Worldwide',
        ...parseSalary(''),
        tags: ['programming', 'remote'],
        url: link,
        publishedAt: $(el).find('pubDate').text().trim() || null,
      });
    });
    return out.slice(0, 60);
  } catch {
    return [];
  }
}

function detectVisaAndScope(job) {
  const hay = `${job.title || ''} ${job.location || ''} ${(job.tags || []).join(' ')} ${job._rawDesc || ''}`.toLowerCase();
  let visaSponsorship = 'unknown';
  if (/no\s+visa|without\s+visa|no\s+sponsorship|not\s+sponsor|must\s+be\s+authorized|us\s+citizens?\s+only|work\s+authorization\s+required/i.test(hay)) {
    visaSponsorship = 'no';
  } else if (/visa\s+sponsor|sponsorship\s+available|relocation\s+and\s+visa|offers?\s+visa/i.test(hay)) {
    visaSponsorship = 'yes';
  }
  const loc = String(job.location || '').toLowerCase();
  const remoteScope = !loc || /worldwide|anywhere|global|international|all\s+countries/i.test(loc) ? 'worldwide' : 'regional';
  return { visaSponsorship, remoteScope };
}

export async function extractItems({
  keyword = '',
  location = '',
  sources = DEFAULT_SOURCES,
  maxItems = 50,
} = {}) {
  const active = new Set((Array.isArray(sources) && sources.length ? sources : DEFAULT_SOURCES).map((s) => s.toLowerCase()));
  const tasks = [];
  if (active.has('remoteok')) tasks.push(fetchRemoteOK());
  if (active.has('remotive')) tasks.push(fetchRemotive());
  if (active.has('arbeitnow')) tasks.push(fetchArbeitnow());
  if (active.has('weworkremotely')) tasks.push(fetchWeWorkRemotely());

  const chunks = await Promise.all(tasks);
  const all = chunks.flat();

  const kw = String(keyword || '').trim().toLowerCase();
  const loc = String(location || '').trim().toLowerCase();
  const limit = Math.min(Math.max(Number(maxItems || 50), 1), 500);
  const nowIso = new Date().toISOString();

  const seenIds = new Set();
  const seenCrossBoard = new Set();
  const filtered = [];

  for (const job of all) {
    if (filtered.length >= limit) break;
    if (!job.title) continue;

    // 1) Primary dedupe on source's own stable job ID
    const idKey = job.sourceJobId ? `${job.source}:${job.sourceJobId}` : null;
    if (idKey && seenIds.has(idKey)) continue;

    // 2) Cross-board dedupe on company + title + location
    const crossKey = `${job.company.toLowerCase()}|${job.title.toLowerCase()}|${String(job.location).toLowerCase()}`;
    if (seenCrossBoard.has(crossKey)) continue;

    if (kw) {
      const hay = `${job.title} ${job.company} ${(job.tags || []).join(' ')}`.toLowerCase();
      if (!hay.includes(kw)) continue;
    }
    if (loc) {
      if (!String(job.location || '').toLowerCase().includes(loc)) continue;
    }

    if (idKey) seenIds.add(idKey);
    seenCrossBoard.add(crossKey);
    const { visaSponsorship, remoteScope } = detectVisaAndScope(job);
    const { _rawDesc, ...cleanJob } = job;
    filtered.push({
      ...cleanJob,
      visaSponsorship,
      remoteScope,
      firstSeenAt: nowIso,
      extractedAt: nowIso,
    });
  }

  return filtered;
}
