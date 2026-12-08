# 自分専用アプリのひな形（付録）

本『お風呂に入っている間に、AIが働いている ― 自分専用アプリにAIの入口を付ける本』の付録です。

- `template/` … アプリのひな形。例として「読書の記録」（本・読んだ記録）が入っています
  - `domain.js` … 記録の種類（`entities`）と操作の表（`operations`）。画面もAIも、ここだけを使います（第4・5章）
  - `server.js` … 画面の入口（`/api/actions/<操作名>`）とAIの入口（`/mcp`）。手元では `127.0.0.1` だけで待ち受けます
  - `store/memory.js` … 止めれば消えるメモリの保存先（第3章）
  - `store/supabase.js` … Supabase の保存先。1,000件ずつ区切って最後まで読みます（第7章）
  - `tests/parity.test.js` … 画面とAIがずれないことを見る4本（第6章）
  - `tests/records.test.js` … 自分の記録しか見えない・参照と削除の確認・503と401の区別
- `scripts/new-app.mjs` … ひな形から新しいアプリのフォルダを作る

## 使い方（第3章）

```
npm install
npm test
npm run new -- --name ReadingLog --desc "読んだ本の記録" --icon 📚 --color "#7fb4ff" --out ./reading-log
cd reading-log
npm install
npm test
npm run dev:memory
```

`http://localhost:3000` を開き、「ローカルで始める」で入ります。

## 鍵について

`.env` は GitHub に上げません（`.gitignore` に入っています）。全権の鍵（service_role key）は `.env` とサーバーだけに置きます（第7章）。

## ライセンス

MIT です（`LICENSE`）。自分のアプリの土台として、自由に書き換えて使ってください。

このひな形は、作者の環境で毎日動いているアプリと同じ作りですが、あなたの環境での動作や、記録の安全を保証するものではありません。消えて困る記録は、ときどき画面から書き出しておいてください。
