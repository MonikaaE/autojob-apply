import crypto from 'crypto';
import https from 'https';
import { URL } from 'url';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/database';
import { JobListing, JobSource, ApplicationMethod } from '../types';

type DraftJob = Omit<JobListing, 'id' | 'createdAt'>;

export interface FetchReport {
  at: string;
  counts: Record<string, number>;
  errors: Record<string, string>;
}

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9'
};

export class AggregatorService {
  static lastReport: FetchReport = { at: '', counts: {}, errors: {} };

  static generateDedupHash(company: string, title: string, location: string): string {
    const raw = `${company.trim().toLowerCase()}_${title.trim().toLowerCase()}_${location.trim().toLowerCase()}`;
    return crypto.createHash('sha256').update(raw).digest('hex');
  }

  static async fetchNewJobs(searchTitles: string[], location: string = 'Dubai'): Promise<JobListing[]> {
    const db = await getDb();
    await this.removeInventedListings();

    const titles = (searchTitles.length > 0 ? searchTitles : ['Software Engineer']).slice(0, 2);
    const counts: Record<string, number> = {};
    const errors: Record<string, string> = {};
    const fetched: DraftJob[] = [];

    const tasks: Array<Promise<void>> = [
      this.collect('LinkedIn', () => this.fetchLinkedIn(titles, location), fetched, counts, errors),
      this.collect('Naukrigulf', () => this.fetchNaukrigulf(titles, location), fetched, counts, errors),
      this.collect('Bayt', () => this.fetchBayt(titles, location), fetched, counts, errors),
      this.collect('Indeed', () => this.fetchIndeed(titles, location), fetched, counts, errors),
      this.collect('Remote DXB', () => this.fetchRemoteDxb(titles), fetched, counts, errors)
    ];

    await Promise.all(tasks);
    this.lastReport = { at: new Date().toISOString(), counts, errors };

    const activeJobs: JobListing[] = [];
    const now = new Date().toISOString();

    for (const item of fetched) {
      if (!item.title || !item.company || !item.url) continue;
      const dedupHash = item.dedupHash || this.generateDedupHash(item.company, item.title, item.location);
      const existing = await db.get(`SELECT * FROM job_listings WHERE dedupHash = ?`, [dedupHash]);
      if (existing) {
        activeJobs.push(existing as JobListing);
        continue;
      }

      const newJob: JobListing = {
        id: uuidv4(),
        title: item.title,
        company: item.company,
        location: item.location || location,
        description: item.description || `${item.title} at ${item.company}`,
        url: item.url,
        source: item.source,
        applicationMethod: item.applicationMethod,
        dedupHash,
        postedAt: item.postedAt || now,
        createdAt: now
      };

      await db.run(
        `INSERT INTO job_listings (id, title, company, location, description, url, source, applicationMethod, dedupHash, postedAt, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newJob.id, newJob.title, newJob.company, newJob.location, newJob.description,
          newJob.url, newJob.source, newJob.applicationMethod, newJob.dedupHash, newJob.postedAt, newJob.createdAt
        ]
      );
      activeJobs.push(newJob);
    }

    console.log(`[Aggregator] Stored ${activeJobs.length} listings`, counts, errors);
    return activeJobs;
  }

  private static async collect(
    source: string,
    load: () => Promise<DraftJob[]>,
    into: DraftJob[],
    counts: Record<string, number>,
    errors: Record<string, string>
  ) {
    try {
      const jobs = await load();
      counts[source] = jobs.length;
      into.push(...jobs);
      if (jobs.length === 0) errors[source] = 'No listings returned';
    } catch (err: any) {
      counts[source] = 0;
      errors[source] = err?.message || 'Request failed';
      console.warn(`[Aggregator] ${source}:`, errors[source]);
    }
  }

  private static async removeInventedListings() {
    const db = await getDb();
    const fake = await db.all(
      `SELECT id FROM job_listings WHERE url LIKE '%/careers/job-%' OR company IN ('Careem (Uber Group)', 'Noon E-commerce', 'Talabat Tech Hub', 'Emirates NBD Digital', 'G42 AI Cloud')`
    );
    for (const row of fake) {
      const matches = await db.all(`SELECT id FROM matches WHERE jobId = ?`, [row.id]);
      for (const match of matches) {
        await db.run(`DELETE FROM tailored_cvs WHERE matchId = ?`, [match.id]);
        await db.run(`DELETE FROM applications WHERE matchId = ?`, [match.id]);
      }
      await db.run(`DELETE FROM matches WHERE jobId = ?`, [row.id]);
      await db.run(`DELETE FROM job_listings WHERE id = ?`, [row.id]);
    }
  }

  private static async fetchLinkedIn(titles: string[], location: string): Promise<DraftJob[]> {
    const jobs: DraftJob[] = [];
    for (const title of titles) {
      const windows = ['r86400', 'r604800'];
      let parsed: DraftJob[] = [];
      for (const window of windows) {
        const url = `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=${encodeURIComponent(title)}&location=${encodeURIComponent(location)}&f_TPR=${window}&sortBy=DD&start=0`;
        const response = await requestText(url, { headers: BROWSER_HEADERS, timeoutMs: 12000 });
        if (response.status === 429) {
          await new Promise((resolve) => setTimeout(resolve, 2500));
          const retry = await requestText(url, { headers: BROWSER_HEADERS, timeoutMs: 12000 });
          if (retry.status === 429) {
            throw new Error('LinkedIn guest search is rate-limiting this network (429)');
          }
          if (retry.status !== 200 || !retry.body.includes('base-search-card__title')) {
            throw new Error(`LinkedIn guest search returned ${retry.status}`);
          }
          parsed = parseLinkedInGuest(retry.body);
          if (parsed.length > 0) break;
          continue;
        }
        if (response.status !== 200 || !response.body.includes('base-search-card__title')) {
          throw new Error(`LinkedIn guest search returned ${response.status}`);
        }
        parsed = parseLinkedInGuest(response.body);
        if (parsed.length > 0) break;
      }
      jobs.push(...parsed);
    }
    return dedupe(jobs);
  }

  private static async fetchNaukrigulf(titles: string[], location: string): Promise<DraftJob[]> {
    const keyword = titles[0];
    const body = JSON.stringify({ Keywords: keyword, Location: location, Limit: 20, Offset: 0, clusterOnly: false });
    const response = await requestText('https://www.naukrigulf.com/spapi/jobapi/search', {
      method: 'POST',
      headers: {
        ...BROWSER_HEADERS,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        appId: '205',
        systemId: '2321'
      },
      body,
      timeoutMs: 10000
    });
    if (response.status !== 200) {
      throw new Error(`Naukrigulf search returned ${response.status}`);
    }
    let payload: unknown;
    try {
      payload = JSON.parse(response.body);
    } catch {
      throw new Error('Naukrigulf did not return job JSON');
    }
    const found: DraftJob[] = [];
    walk(payload, (node) => {
      const title = textField(node, ['designation', 'jobTitle', 'JobTitle', 'title']);
      const company = textField(node, ['companyName', 'company']) || nestedName(node.company);
      const loc = textField(node, ['location', 'city', 'jobLocation']) || location;
      const url = textField(node, ['jdURL', 'jobUrl', 'url', 'seoUrl']);
      if (!title || !company) return;
      const absolute = url
        ? (url.startsWith('http') ? url : `https://www.naukrigulf.com${url.startsWith('/') ? '' : '/'}${url}`)
        : `https://www.naukrigulf.com/search-jobs?keyword=${encodeURIComponent(title)}`;
      found.push(draft('Naukrigulf', title, company, loc, absolute, textField(node, ['description', 'jobDesc']) || `${title} at ${company}, ${loc}`, textField(node, ['postedDate', 'freshness'])));
    });
    return dedupe(found).slice(0, 20);
  }

  private static async fetchBayt(titles: string[], location: string): Promise<DraftJob[]> {
    const url = `https://www.bayt.com/en/uae/jobs/?keywords=${encodeURIComponent(titles[0])}`;
    const response = await requestText(url, { headers: BROWSER_HEADERS, timeoutMs: 12000 });
    if (response.status === 403 || /Just a moment|cf-browser-verification|Attention Required/i.test(response.body.slice(0, 800))) {
      throw new Error('Bayt blocked the request (Cloudflare)');
    }
    if (response.status !== 200) throw new Error(`Bayt returned ${response.status}`);
    const jobs: DraftJob[] = [];
    const pattern = /<h2[^>]*class="[^"]*jb-title[^"]*"[^>]*>[\s\S]*?<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(response.body)) && jobs.length < 20) {
      const title = clean(match[2]);
      const href = match[1].startsWith('http') ? match[1] : `https://www.bayt.com${match[1]}`;
      const after = response.body.slice(match.index, match.index + 700);
      const company = clean((after.match(/class="[^"]*jb-company[^"]*"[^>]*>([\s\S]*?)<\//i) || [])[1] || 'Bayt employer');
      const loc = clean((after.match(/class="[^"]*jb-loc[^"]*"[^>]*>([\s\S]*?)<\//i) || [])[1] || location);
      if (title) jobs.push(draft('Bayt', title, company, loc, href.split('?')[0], `${title} at ${company}, ${loc}`));
    }
    return dedupe(jobs);
  }

  private static async fetchIndeed(titles: string[], location: string): Promise<DraftJob[]> {
    const url = `https://ae.indeed.com/jobs?q=${encodeURIComponent(titles[0])}&l=${encodeURIComponent(location)}&fromage=7&sort=date`;
    const response = await requestText(url, { headers: BROWSER_HEADERS, timeoutMs: 12000 });
    if (response.status === 403 || /Security Check|Authenticating/i.test(response.body.slice(0, 500))) {
      throw new Error('Indeed UAE blocked the anonymous request');
    }
    if (response.status !== 200) throw new Error(`Indeed returned ${response.status}`);
    const jobs: DraftJob[] = [];
    const parts = response.body.split('data-jk="').slice(1);
    for (const part of parts) {
      if (jobs.length >= 15) break;
      const jk = (part.match(/^([^"]+)"/) || [])[1];
      const title = clean((part.match(/jobTitle[^>]*>([^<]+)/) || part.match(/<h2[^>]*>([\s\S]*?)<\/h2>/) || [])[1] || '');
      const company = clean((part.match(/companyName[^>]*>([^<]+)/) || [])[1] || '');
      const loc = clean((part.match(/companyLocation[^>]*>([^<]+)/) || [])[1] || location);
      if (!jk || !title || !company) continue;
      jobs.push(draft('Indeed', title, company, loc, `https://ae.indeed.com/viewjob?jk=${jk}`, `${title} at ${company}, ${loc}`));
    }
    return dedupe(jobs);
  }

  private static async fetchRemoteDxb(titles: string[]): Promise<DraftJob[]> {
    const search = encodeURIComponent(titles[0] || '');
    const url = `https://www.remotedxb.com/?search=${search}&locations%5B%5D=dubai`;
    const response = await requestText(url, { headers: BROWSER_HEADERS, timeoutMs: 15000 });
    if (response.status !== 200) throw new Error(`Remote DXB returned ${response.status}`);
    const marker = 'type="application/json">';
    const start = response.body.indexOf(marker);
    if (start < 0) throw new Error('Remote DXB page had no job payload');
    const jsonStart = start + marker.length;
    const jsonEnd = response.body.indexOf('</script>', jsonStart);
    const page = JSON.parse(response.body.slice(jsonStart, jsonEnd));
    const rows = page?.props?.listings?.data;
    if (!Array.isArray(rows)) throw new Error('Remote DXB payload had no listings');
    return rows.slice(0, 20).map((row: any) => {
      const href = String(row.href || '');
      const absolute = href.startsWith('http') ? href : `https://www.remotedxb.com${href}`;
      const loc = row.location || row.remoteLabel || 'UAE';
      const description = clean(String(row.excerpt || row.description || '')) || `${row.title} at ${row.companyName}`;
      return draft('Remote DXB', String(row.title || ''), String(row.companyName || 'Employer'), String(loc), absolute, description.slice(0, 400), row.postedDate);
    }).filter((job: DraftJob) => job.title && job.url);
  }
}

function draft(source: JobSource, title: string, company: string, location: string, url: string, description: string, postedAt?: string): DraftJob {
  const posted = postedAt && !Number.isNaN(Date.parse(postedAt)) ? new Date(postedAt).toISOString() : new Date().toISOString();
  return {
    title: clean(title),
    company: clean(company),
    location: clean(location),
    description: clean(description).slice(0, 500),
    url,
    source,
    applicationMethod: 'direct_link' as ApplicationMethod,
    dedupHash: AggregatorService.generateDedupHash(company, title, location),
    postedAt: posted
  };
}

function parseLinkedInGuest(html: string): DraftJob[] {
  const cards = html.split('<li').slice(1);
  const jobs: DraftJob[] = [];
  for (const card of cards) {
    const jobId = (card.match(/urn:li:jobPosting:(\d+)/) || [])[1];
    const title = clean((card.match(/<h3 class="base-search-card__title">\s*([\s\S]*?)<\/h3>/) || [])[1] || '');
    const company = clean((card.match(/<h4 class="base-search-card__subtitle">[\s\S]*?<a[^>]*>\s*([\s\S]*?)\s*<\/a>/) || [])[1] || '');
    const location = clean((card.match(/<span class="job-search-card__location">\s*([\s\S]*?)<\/span>/) || [])[1] || '');
    const href = (card.match(/<a class="base-card__full-link[^"]*" href="([^"]+)"/) || [])[1];
    const posted = (card.match(/<time[^>]*datetime="([^"]+)"/) || [])[1];
    const relative = clean((card.match(/<time[^>]*>([\s\S]*?)<\/time>/) || [])[1] || '');
    if (!title || !company) continue;
    const url = (href || (jobId ? `https://www.linkedin.com/jobs/view/${jobId}` : '')).split('?')[0];
    if (!url) continue;
    const easy = /Easy Apply/i.test(card);
    jobs.push({
      ...draft('LinkedIn', title, company, location || 'United Arab Emirates', url, [title, company, location, relative].filter(Boolean).join(' · '), posted),
      applicationMethod: easy ? 'easy_apply' : 'direct_link'
    });
  }
  return jobs;
}

function walk(node: unknown, visit: (record: any) => void) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((item) => walk(item, visit));
    return;
  }
  const record = node as Record<string, unknown>;
  if (textField(record, ['designation', 'jobTitle', 'JobTitle'])) visit(record);
  Object.values(record).forEach((value) => walk(value, visit));
}

function textField(node: any, keys: string[]): string {
  if (!node || typeof node !== 'object') return '';
  for (const key of keys) {
    const value = node[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function nestedName(value: unknown): string {
  if (!value || typeof value !== 'object') return '';
  const name = (value as { name?: string }).name;
  return typeof name === 'string' ? name : '';
}

function clean(value: string): string {
  return String(value || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function dedupe(jobs: DraftJob[]): DraftJob[] {
  const seen = new Set<string>();
  return jobs.filter((job) => {
    if (seen.has(job.dedupHash)) return false;
    seen.add(job.dedupHash);
    return true;
  });
}

function requestText(url: string, options: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number }): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const headers = { ...(options.headers || {}) };
    if (options.body && !headers['Content-Length']) {
      headers['Content-Length'] = String(Buffer.byteLength(options.body));
    }
    const req = https.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        path: `${target.pathname}${target.search}`,
        method: options.method || 'GET',
        headers,
        timeout: options.timeoutMs ?? 12000,
        family: 4
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          const next = new URL(res.headers.location, url).toString();
          requestText(next, options).then(resolve, reject);
          return;
        }
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve({ status, body: Buffer.concat(chunks).toString('utf8') }));
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    if (options.body) req.write(options.body);
    req.end();
  });
}
