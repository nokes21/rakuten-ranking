// data/seo/*.json(週次レポートの履歴)から、自己完結の分析ページ HTML を作る。
// 使い方: node scripts/seo-dashboard.mjs [出力先 既定 /tmp/seo-dashboard/index.html]
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const DIR = new URL('../data/seo/', import.meta.url).pathname;
const OUT = process.argv[2] || '/tmp/seo-dashboard/index.html';
const files = (await readdir(DIR)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
if (!files.length) throw new Error('data/seo にレポートがありません');
const reps = await Promise.all(files.map(async (f) => ({ date: f.slice(0, -5), ...JSON.parse(await readFile(DIR + f, 'utf8')) })));
const last = reps.at(-1), prev = reps.at(-2);

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n = (v) => Math.round(v).toLocaleString('ja-JP');
const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const base = last.site;
const shortUrl = (u) => u.replace(base, '/') || '/';
const idxOf = (r) => (Array.isArray(r.index) ? r.index : []);
const indexed = (r) => idxOf(r).filter((i) => i.verdict === 'PASS').length;
const GENRE = { '/': 'トップ' };

function delta(cur, pre, { lowerBetter = false, digits = 0 } = {}) {
  if (pre == null) return '<span class="d flat">比較なし</span>';
  const diff = cur - pre;
  if (Math.abs(diff) < 1e-9) return '<span class="d flat">±0</span>';
  const good = lowerBetter ? diff < 0 : diff > 0;
  const v = digits ? Math.abs(diff).toFixed(digits) : n(Math.abs(diff));
  return `<span class="d ${good ? 'good' : 'bad'}">${diff > 0 ? '▲' : '▼'}${v}</span>`;
}
function tile(label, value, d, hint = '') {
  return `<div class="tile"><span class="tl">${label}</span><b>${value}</b>${d}<small>${hint}</small></div>`;
}
// 週ごとの棒グラフ(SVG)。値ラベルを各棒の上に出す
function bars(title, vals, labels, fmt = n) {
  const W = 520, H = 150, pl = 8, pr = 8, pt = 22, pb = 24;
  const max = Math.max(...vals, 1), bw = Math.min(56, (W - pl - pr) / vals.length - 10);
  const step = (W - pl - pr) / vals.length;
  const g = vals.map((v, i) => {
    const h = (H - pt - pb) * (v / max), x = pl + step * i + (step - bw) / 2, y = H - pb - h;
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw}" height="${Math.max(h, 1).toFixed(1)}" rx="3" class="${i === vals.length - 1 ? 'bar now' : 'bar'}"/><text x="${(x + bw / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" class="val">${fmt(v)}</text><text x="${(x + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" class="lab">${labels[i]}</text>`;
  }).join('');
  return `<figure class="chart"><figcaption>${title}</figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}"><line x1="${pl}" x2="${W - pr}" y1="${H - pb}" y2="${H - pb}" class="axis"/>${g}</svg></figure>`;
}
const weeks = reps.slice(-8);
const wl = weeks.map((r) => md(r.period.endDate));

const total = last.total, pt = prev?.total;
const tiles = [
  tile('クリック数', n(total.clicks), delta(total.clicks, prev ? prev.total.clicks : null), '直近7日'),
  tile('表示回数', n(total.impressions), delta(total.impressions, prev ? prev.total.impressions : null), '検索結果に出た回数'),
  tile('平均掲載順位', total.impressions ? total.position.toFixed(1) : '-', total.impressions && prev?.total.impressions ? delta(total.position, prev.total.position, { lowerBetter: true, digits: 1 }) : '<span class="d flat">比較なし</span>', '小さいほど上位'),
  tile('登録済みページ', `${indexed(last)}<span class="of"> / ${idxOf(last).length}</span>`, prev && idxOf(prev).length ? delta(indexed(last), indexed(prev)) : '<span class="d flat">比較なし</span>', 'Googleに登録された数'),
].join('');

const qRows = (last.queries ?? []).slice(0, 15).map((q) => {
  const p = prev?.queries?.find((x) => x.keys[0] === q.keys[0]);
  return `<tr><td>${esc(q.keys[0])}${p ? '' : ' <span class="new">新</span>'}</td><td class="num">${n(q.clicks)}</td><td class="num">${n(q.impressions)}</td><td class="num">${(q.ctr * 100).toFixed(1)}%</td><td class="num">${q.position.toFixed(1)}</td></tr>`;
}).join('') || '<tr><td colspan="5" class="empty">まだ検索語のデータがありません。公開から2〜3週間ほどで表示され始めます。</td></tr>';
const pRows = (last.pages ?? []).slice(0, 15).map((q) =>
  `<tr><td><code>${esc(shortUrl(q.keys[0]))}</code></td><td class="num">${n(q.clicks)}</td><td class="num">${n(q.impressions)}</td><td class="num">${(q.ctr * 100).toFixed(1)}%</td><td class="num">${q.position.toFixed(1)}</td></tr>`).join('')
  || '<tr><td colspan="5" class="empty">まだページ別のデータがありません。</td></tr>';

const prevState = new Map(idxOf(prev ?? {}).map((i) => [i.url, i.verdict]));
const iRows = idxOf(last).map((i) => {
  const ok = i.verdict === 'PASS';
  const was = prevState.get(i.url);
  const chg = was && was !== i.verdict ? ' <span class="new">変化</span>' : '';
  return `<tr><td><code>${esc(shortUrl(i.url))}</code></td><td><span class="pill ${ok ? 'ok' : i.error ? 'bad' : 'wait'}">${ok ? '登録済み' : i.error ? '取得エラー' : '未登録'}</span>${chg}</td><td>${esc(i.state ?? i.error ?? '')}</td></tr>`;
}).join('');

const sm = Array.isArray(last.sitemaps) ? last.sitemaps : [];
const smTxt = sm.length ? sm.map((s) => `${esc(shortUrl(s.path))}: エラー${esc(s.errors)} / 警告${esc(s.warnings)}`).join(' ・ ') : '情報なし';

// 状況の一言
const zero = total.impressions === 0;
const say = zero
  ? `まだ検索結果への表示がありません。登録済みは${indexed(last)}/${idxOf(last).length}ページで、公開直後は想定どおりです。まず登録ページ数が増えるのを待ちます。`
  : `直近7日の表示は${n(total.impressions)}回、クリックは${n(total.clicks)}回です。`;

const html = `<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>楽天ランキング アクセス分析</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;500;700&display=swap">
<style>
/* layout: 1カラム。要約タイル → 推移 → 検索語 → ページ → 登録状況 */
:root{--bg:#f4f5f7;--surface:#fff;--fg:#1b2130;--muted:#5d6678;--line:#dfe2e8;--accent:#b3122a;--good:#17663f;--bad:#b3261e;--good-bg:#e3f4ea;--bad-bg:#fbe4e1;--wait-bg:#e6eaf2;--wait:#3d4b66;--bar:#c9ced8;--mono:ui-monospace,Menlo,Consolas,monospace;--body:"Noto Sans JP","Hiragino Sans",Meiryo,sans-serif}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#0f1218;--surface:#171b24;--fg:#e8ebf2;--muted:#a2abbd;--line:#2b3140;--accent:#ff7d90;--good:#6fd49b;--bad:#ff8b80;--good-bg:#153023;--bad-bg:#3a1a17;--wait-bg:#1e2535;--wait:#a9b8d6;--bar:#3a4357;color-scheme:dark}}
:root[data-theme="dark"]{--bg:#0f1218;--surface:#171b24;--fg:#e8ebf2;--muted:#a2abbd;--line:#2b3140;--accent:#ff7d90;--good:#6fd49b;--bad:#ff8b80;--good-bg:#153023;--bad-bg:#3a1a17;--wait-bg:#1e2535;--wait:#a9b8d6;--bar:#3a4357;color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.7 var(--body);padding-block:28px 64px;padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px))}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
.page{max-width:920px;margin:0 auto;display:grid;gap:32px}
h1{font-size:26px;margin:0;line-height:1.35;text-wrap:balance}h2{font-size:18px;margin:0 0 10px;padding-bottom:6px;border-bottom:2px solid var(--line)}
.meta{color:var(--muted);font-size:13px}.say{background:var(--surface);border:1px solid var(--line);border-left:4px solid var(--accent);border-radius:8px;padding:12px 14px;margin:10px 0 0}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}
.tile{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:12px 14px;display:grid;gap:2px;align-content:start}
.tile .tl{font-size:13px;color:var(--muted)}.tile b{font-size:28px;line-height:1.2;font-variant-numeric:tabular-nums}.tile .of{font-size:15px;font-weight:400;color:var(--muted)}.tile small{color:var(--muted);font-size:12px}
.d{font-size:13px;font-weight:700;font-variant-numeric:tabular-nums}.d.good{color:var(--good)}.d.bad{color:var(--bad)}.d.flat{color:var(--muted);font-weight:400}
.charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px}
.chart{margin:0;background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:10px 12px}.chart figcaption{font-size:13px;color:var(--muted);margin-bottom:4px}.chart svg{width:100%;height:auto;display:block}
.bar{fill:var(--bar)}.bar.now{fill:var(--accent)}.val{font-size:11px;fill:var(--fg);font-variant-numeric:tabular-nums}.lab{font-size:10px;fill:var(--muted)}.axis{stroke:var(--line)}
.tw{overflow-x:auto;background:var(--surface);border:1px solid var(--line);border-radius:10px}
table{border-collapse:collapse;width:100%;min-width:520px;font-size:14px}th,td{text-align:left;padding:8px 12px;border-bottom:1px solid var(--line);vertical-align:top}tr:last-child td{border-bottom:0}th{font-size:12px;color:var(--muted);font-weight:500;background:var(--bg)}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}td.empty{color:var(--muted);text-align:center;padding:18px}
code{font-family:var(--mono);font-size:.9em;overflow-wrap:anywhere}
.pill{display:inline-block;font-size:12px;font-weight:700;padding:0 10px;border-radius:999px;white-space:nowrap}.pill.ok{background:var(--good-bg);color:var(--good)}.pill.bad{background:var(--bad-bg);color:var(--bad)}.pill.wait{background:var(--wait-bg);color:var(--wait)}
.new{font-size:11px;font-weight:700;background:var(--accent);color:var(--bg);border-radius:4px;padding:0 5px}
.note{font-size:13px;color:var(--muted)}
</style></head><body><div class="page">
<header><div class="meta">週次レポート ・ 対象期間 ${md(last.period.startDate)}〜${md(last.period.endDate)} ・ 取得 ${esc(last.date)}</div><h1>楽天ランキング アクセス分析</h1><p class="say">${say}</p></header>
<section><div class="tiles">${tiles}</div></section>
<section><h2>週ごとの推移</h2><div class="charts">${bars('クリック数(週)', weeks.map((r) => r.total.clicks), wl)}${bars('表示回数(週)', weeks.map((r) => r.total.impressions), wl)}${bars('登録済みページ数', weeks.map(indexed), wl)}</div><p class="note">横軸は各週の期間の最終日です。赤が最新の週です。${weeks.length < 3 ? '履歴が溜まるほど、推移が見やすくなります。' : ''}</p></section>
<section><h2>検索語の上位</h2><div class="tw"><table><thead><tr><th>検索語</th><th class="num">クリック</th><th class="num">表示</th><th class="num">クリック率</th><th class="num">平均順位</th></tr></thead><tbody>${qRows}</tbody></table></div></section>
<section><h2>表示が多いページ</h2><div class="tw"><table><thead><tr><th>ページ</th><th class="num">クリック</th><th class="num">表示</th><th class="num">クリック率</th><th class="num">平均順位</th></tr></thead><tbody>${pRows}</tbody></table></div></section>
<section><h2>インデックス登録の状況</h2><p class="note">サイトマップ: ${smTxt}</p><div class="tw"><table><thead><tr><th>ページ</th><th>状態</th><th>Googleの判定</th></tr></thead><tbody>${iRows}</tbody></table></div></section>
</div></body></html>
`;
await mkdir(path.dirname(OUT), { recursive: true });
await writeFile(OUT, html);
console.log(`出力: ${OUT} (${reps.length}週分)`);
