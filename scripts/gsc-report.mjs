// Search Console の週次レポートを取得して data/seo/ に保存する(依存パッケージなし)。
// 必要な環境変数: GSC_SERVICE_ACCOUNT (サービスアカウント鍵のJSON全文)
// 任意: GSC_SITE_URL (既定: config/site.json の baseUrl + "/")
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import crypto from 'node:crypto';

const site = JSON.parse(await readFile(new URL('../config/site.json', import.meta.url), 'utf8'));
const SITE_URL = process.env.GSC_SITE_URL || `${site.baseUrl.replace(/\/$/, '')}/`;
const OUT = new URL('../data/seo/', import.meta.url).pathname;
const key = JSON.parse(process.env.GSC_SERVICE_ACCOUNT || 'null');
if (!key?.client_email) throw new Error('GSC_SERVICE_ACCOUNT が未設定です(GitHub の Secrets に鍵JSONを登録してください)');

const b64 = (b) => Buffer.from(b).toString('base64url');
async function token() {
  const now = Math.floor(Date.now() / 1000);
  const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64(JSON.stringify({
    iss: key.client_email, scope: 'https://www.googleapis.com/auth/webmasters.readonly',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  }));
  const sig = crypto.createSign('RSA-SHA256').update(`${head}.${claim}`).sign(key.private_key, 'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }),
  });
  if (!r.ok) throw new Error(`認証に失敗: ${r.status} ${await r.text()}`);
  return (await r.json()).access_token;
}
const T = await token();
const api = async (url, body) => {
  const r = await fetch(url, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${T}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${r.status} ${url}\n${await r.text()}`);
  return r.json();
};
const enc = encodeURIComponent(SITE_URL);
const ymd = (d) => d.toISOString().slice(0, 10);
const daysAgo = (n) => ymd(new Date(Date.now() - n * 864e5));
// Search Console のデータは2〜3日遅れ。直近7日(3日前まで)と、その前の7日を比べる
const cur = { startDate: daysAgo(9), endDate: daysAgo(3) };
const prev = { startDate: daysAgo(16), endDate: daysAgo(10) };
const q = (range, dimensions, rowLimit = 25) =>
  api(`https://www.googleapis.com/webmasters/v3/sites/${enc}/searchAnalytics/query`, { ...range, dimensions, rowLimit })
    .then((j) => (j.rows ?? []).map((r) => ({ keys: r.keys, clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })));

const tot = async (range) => {
  const j = await api(`https://www.googleapis.com/webmasters/v3/sites/${enc}/searchAnalytics/query`, { ...range, rowLimit: 1 });
  const r = (j.rows ?? [])[0];
  return r ? { clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position } : { clicks: 0, impressions: 0, ctr: 0, position: 0 };
};

const report = { generated: new Date().toISOString(), site: SITE_URL, period: cur, prevPeriod: prev };
report.total = await tot(cur);
report.prevTotal = await tot(prev);
report.queries = await q(cur, ['query']);
report.pages = await q(cur, ['page']);
report.daily = await q(cur, ['date'], 10);

// サイトマップの状態
try {
  const sm = await api(`https://www.googleapis.com/webmasters/v3/sites/${enc}/sitemaps`);
  report.sitemaps = (sm.sitemap ?? []).map((s) => ({ path: s.path, lastDownloaded: s.lastDownloaded, errors: s.errors, warnings: s.warnings, submitted: (s.contents ?? []).map((c) => c.submitted) }));
} catch (e) { report.sitemaps = { error: String(e.message).slice(0, 200) }; }

// インデックス登録の状況(サイトマップ内の全URLを検査)
try {
  const xml = await readFile(new URL('../dist/sitemap.xml', import.meta.url), 'utf8').catch(async () =>
    (await fetch(`${site.baseUrl}/sitemap.xml`)).text());
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).slice(0, 60);
  report.index = [];
  for (const u of urls) {
    try {
      const j = await api('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', { inspectionUrl: u, siteUrl: SITE_URL, languageCode: 'ja' });
      const s = j.inspectionResult?.indexStatusResult ?? {};
      report.index.push({ url: u, verdict: s.verdict, state: s.coverageState, lastCrawl: s.lastCrawlTime });
    } catch (e) { report.index.push({ url: u, error: String(e.message).slice(0, 120) }); }
  }
} catch (e) { report.index = { error: String(e.message).slice(0, 200) }; }

await mkdir(OUT, { recursive: true });
const day = ymd(new Date());
await writeFile(`${OUT}${day}.json`, JSON.stringify(report, null, 1));
await writeFile(`${OUT}latest.json`, JSON.stringify(report, null, 1));
const idx = Array.isArray(report.index) ? report.index : [];
console.log(`保存: ${day} / クリック${report.total.clicks} 表示${report.total.impressions} / 登録済み ${idx.filter((i) => i.verdict === 'PASS').length}/${idx.length}`);
