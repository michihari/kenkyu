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
4. Settings → Secrets: `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`（service_role。公開厳禁）, `FIRECRAWL_KEY`, `GEMINI_KEY`（Gemini を使う場合。`OPENAI_KEY` は不要）
   Settings → Variables（任意）: `GEMINI_MODEL`（既定 `gemini-3.8-flash`）, `CONTEXT_SIZE`
   ※ `GEMINI_KEY` を設定すると Gemini が使われます。未設定なら従来どおり OpenAI 互換（`OPENAI_KEY` / `OPENAI_ENDPOINT` / `OPENAI_MODEL`）
5. Actions → worker → Run workflow。サイトから調査を依頼。

## 注意
- 検索とスクレイピングには Firecrawl が必要です（有料APIか、自前でホストしたもの）。
- Gemini 使用時は、ネイティブの Google プロバイダ経由で構造化出力を使います。OpenAI互換の場合、元のコードは構造化出力（JSON Schema）を使うため、`OPENAI_ENDPOINT` 先のモデルが対応している必要があります。オープンモデルは、対応状況をモデルごとに確認してください。
- 元のCLIにあった「追加質問」の対話は省いています。観点は依頼フォームの指示欄に書いてください。

## 文献アップロード分析（追加機能）
- Supabase の SQL Editor で `supabase/migrations/002_documents.sql` を実行（Storage の非公開バケットと `documents` テーブルを作成）。
- サイトの「文献ライブラリ」に PDF / docx / txt / md を選ぶ（100件ほどまとめて可）。
- 分析したい文献にチェックを入れ、テーマを書いて「選択した文献を分析」。
- ワーカーが各文献から知見を抽出して `documents.learnings` に保存し、全文献の知見をもとに報告書を作ります。抽出済みの文献は次回以降は再利用されます。
- スキャン画像のPDFは文字を読み取れません（OCR未対応）。1文献あたり約64万字（80,000字×8区分）まで読みます。
