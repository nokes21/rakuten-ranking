# 楽天デイリーランキング

楽天市場のジャンル別ランキングを毎日取得して、GitHub Pages に公開する静的サイトです。
サーバーは不要で、すべて無料の範囲で動きます。

## データの取得元(2つのモード)

`config/site.json` の `source` で切り替えます。

| source | 取得元 | 表示できるもの |
|---|---|---|
| `sheet`(現在) | GASが毎朝更新しているスプレッドシート(「ウェブに公開」したCSV) | 順位・商品名・画像・リンク。順位変動、NEW、7日推移、連続ランクイン日数、急上昇 |
| `api` | 楽天ウェブサービスのランキングAPI | 上記に加えて、価格・値下がり・レビュー・送料無料・ポイント倍率 |

2026年11月9日から楽天ウェブサービスの管理画面(新規アプリ登録)が停止しているため、当面は `sheet` で運用します。
復旧後は `source` を `api` に変えるだけで切り替えられます。

## 仕組み(sheet モード)

```
GAS(毎朝 8:51 JST、スプレッドシートを更新)
GitHub Actions(毎日 9:30 JST)
  → scripts/build.mjs がスプレッドシートのCSVを取得
  → 商品名から期限つきの宣伝文句(クーポン・セール・日付・価格)を除去
  → data/ に当日の順位を保存(前日比・7日推移の計算に使用)
  → dist/ に静的HTMLを生成して GitHub Pages に公開
```

- シートの更新日時が当日でないジャンルは「更新停止」とみなし、前回データを「○/○時点」と明記して表示します。
- すべてのジャンルが更新停止の場合は、公開を中止します(Actionsが失敗として通知されます)。
- 対象は、`config/genres.json` に `sheet`(タブ名とgid)があるジャンルのみです。

## 初回セットアップ(sheet モード)

1. **スプレッドシートを「ウェブに公開」する**
   スプレッドシート → ファイル → 共有 → ウェブに公開 → 「ドキュメント全体」 → 「ウェブページ」 → 公開
   表示されたURL(`https://docs.google.com/spreadsheets/d/e/2PACX-.../pubhtml`)の `2PACX-...` の部分を、
   GitHub の Secrets に `SHEET_PUB_ID` という名前で登録します
   (Settings → Secrets and variables → Actions → New repository secret)。
   ※ このリポジトリは公開のため、IDをファイルに書かないでください。公開すると、そのURLを知っている人は全タブを読めます(記事キューや設定タブを含む)。
2. **Pages を有効化**
   Settings → Pages → Build and deployment → Source を **GitHub Actions** にする
3. **初回実行**
   Actions タブ → "Update ranking and deploy" → Run workflow
4. 数分後、`https://nokes21.github.io/rakuten-ranking/` に公開されます

## API モードに切り替えるとき

1. 楽天ウェブサービスでアプリを登録する(「許可されたWebサイト」に `nokes21.github.io` を設定)
2. Settings → Secrets and variables → Actions に、次の2つを登録する
   - `RAKUTEN_APP_ID` … アプリID(applicationId)
   - `RAKUTEN_ACCESS_KEY` … アクセスキー(accessKey)
3. `config/site.json` の `source` を `"api"` に変える
4. `.github/workflows/daily.yml` の実行時刻は、そのままで構いません(APIは随時取得できます)

## 各ジャンルページの内容

今日の注目商品 / 急上昇 / 新着ランクイン / 値下がり(APIモードのみ)/ ジャンルの傾向 / ランキング一覧(前日比・7日推移・連続ランクイン日数つき)。
変動系の情報は、前日以前のデータが溜まった2日目以降に表示されます。

## 公開後にやること(SEO)

1. [Google Search Console](https://search.google.com/search-console/) にサイトを登録する(URLプレフィックスで `https://nokes21.github.io/rakuten-ranking/`)。
2. 所有権確認で「HTMLタグ」を選び、表示された `content="..."` の値を `config/site.json` の `googleSiteVerification` に設定する。
3. サイトマップ `sitemap.xml` を送信する(送信しても全ページが登録されるとは限りません)。
4. 数週間後、表示回数・クリック数・検索キーワードを見て、タイトルや掲載ジャンルを調整する。

## 公開前に確認すること(規約)

- データの取得元の利用条件(GASがランキングページから取得している場合は、その規約。APIの場合は楽天ウェブサービスの利用規約)
- 楽天アフィリエイトの規約: サイト(メディア)の登録、商品画像・リンクの利用条件、PR表記
- APIモードでは、楽天ウェブサービスのクレジット表記(フッターに自動で表示されます)

## 設定ファイル

- `config/site.json` … サイト名、公開URL、アフィリエイトID、表示件数(topN)、取得元(source)
- `config/genres.json` … 対象ジャンル(`enabled` で表示のON/OFF、`sheet` でシートのタブとgid)

## ローカルでの動作確認

```bash
MOCK=1 RANKING_SOURCE=api node scripts/build.mjs   # ダミーデータで全37ジャンルの dist/ を生成
SHEET_CSV_DIR=./csv node scripts/build.mjs          # ローカルのCSV(<gid>.csv)で sheet モードを確認
```

出力先は `DIST_DIR`、履歴の保存先は `DATA_DIR` で変更できます(リポジトリの `data/` を汚さずに試せます)。

## 注意

- ページ上部のPR表記は削除しないでください。
- 商品画像・情報の表示は、取得元と楽天アフィリエイトの規約に従ってください。
