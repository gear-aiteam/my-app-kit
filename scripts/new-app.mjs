#!/usr/bin/env node
// ひな形（template/）から、新しいアプリのフォルダを作る。作るのはファイルだけ。
//
//   npm run new -- --name ReadingLog --desc "読んだ本の記録" --icon 📚 --color "#7fb4ff" --out ./reading-log
//
// GitHub・Supabase・Vercel への登録は本の第7〜9章の手順で別にやる。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEMPLATE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'template');
const TEXT = new Set(['.js', '.mjs', '.json', '.html', '.sql', '.md', '.example', '']);
const SKIP = new Set(['node_modules', '.env', '.vercel']);

export function placeholders({ name, desc, icon = '📘', color = '#7fb4ff' }) {
  if (!/^[A-Z][A-Za-z0-9]*$/.test(name ?? '')) throw new Error('--name は ReadingLog のように、英大文字で始まる英数字で指定してください');
  if (!desc) throw new Error('--desc（ひとことの説明）を指定してください');
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new Error('--color は #7fb4ff の形で指定してください');
  const id = name.toLowerCase();
  const slug = name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  return { __APP_NAME__: name, __APP_ID__: id, __APP_SLUG__: slug, __APP_DESC__: desc, __APP_ICON__: icon, __APP_COLOR__: color };
}

export function generate(out, values) {
  if (fs.existsSync(out) && fs.readdirSync(out).length) throw new Error(`${out} は空ではありません。上書きはしません`);
  const written = [];
  const walk = (from, to) => {
    fs.mkdirSync(to, { recursive: true });
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
      if (SKIP.has(entry.name)) continue;
      const src = path.join(from, entry.name);
      const dst = path.join(to, entry.name);
      if (entry.isDirectory()) { walk(src, dst); continue; }
      if (TEXT.has(path.extname(entry.name))) {
        let text = fs.readFileSync(src, 'utf8');
        for (const [key, value] of Object.entries(values)) text = text.split(key).join(value);
        fs.writeFileSync(dst, text);
      } else {
        fs.copyFileSync(src, dst);
      }
      written.push(path.relative(out, dst));
    }
  };
  walk(TEMPLATE, out);
  return written;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--')) throw new Error(`引数の形が違います: ${argv[i]}`);
    args[argv[i].slice(2)] = argv[i + 1];
  }
  return args;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (!args.out) throw new Error('--out（作る先のフォルダ）を指定してください');
    const values = placeholders(args);
    const files = generate(path.resolve(args.out), values);
    console.log(`${values.__APP_NAME__} を ${args.out} に作りました（${files.length} ファイル）。`);
    console.log(`URL の予定: https://${values.__APP_SLUG__}.vercel.app / テーブル接頭辞: ${values.__APP_ID__}_`);
    console.log('次: cd で作ったフォルダへ → npm install → npm test → npm run dev:memory（本の第3章）');
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
