# Research Desk（deep-research 版）

[jamisonl/deep-research](https://github.com/jamisonl/deep-research)（dzhng/deep-research のフォーク、MIT）を `engine/` に同梱し、
個人用のWebサイトから使えるようにしたものです。元のライセンスは `LICENSE-deep-research`。

- `docs/index.html` … 画面（GitHub Pages）
- `engine/` … 元のコード。変更は `ai/providers.ts` の1か所のみ（ジョブごとにモデルを切り替え）、`run.ts`（CLI）は除外
- `worker/worker.ts` … 依頼を拾ってエンジンを実行し、報告書をSupabaseに保存
- `.github/workflows/worker.yml` … 30分おきに実行（1回最大約5.5時間）

## セットアップ
1. Supabase: SQL Editorで `supabase/migrations/001_init.sql` を実行。Authenticationで新規登録をオフにし、自分のメールをUsersに追加。Site URLにGitHub PagesのURLを設定。
2. `docs/index.html` 先頭の `SB_URL` と `SB_KEY`（anon）を書き換える。
3. GitHubにpushし、Settings → Pages で `main` / `/docs` を公開。
4. Settings → Secrets: `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`（service_role。公開厳禁）, `FIRECRAWL_KEY`, `OPENAI_KEY`
   Settings → Variables（任意）: `OPENAI_ENDPOINT`, `OPENAI_MODEL`, `CONTEXT_SIZE`
5. Actions → worker → Run workflow。サイトから調査を依頼。

## 注意
- 検索とスクレイピングには Firecrawl が必要です（有料APIか、自前でホストしたもの）。
- 元のコードは構造化出力（JSON Schema）を使うため、`OPENAI_ENDPOINT` 先のモデルが対応している必要があります。オープンモデルは、対応状況をモデルごとに確認してください。
- 元のCLIにあった「追加質問」の対話は省いています。観点は依頼フォームの指示欄に書いてください。
