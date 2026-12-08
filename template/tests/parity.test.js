// 第6章の対応表テスト。「画面でできることは全部AIからも」を決まりではなくテストで守る
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { operations } from '../domain.js';
import { connect } from './helpers.js';

// AIに見せない操作と、その理由。理由の無いものは置かない
const hiddenFromAI = {
  // export_all: '全件を1度に返すと、AIの読める量を超えるため',
};

test('operations はすべてAIの道具になっている', async (t) => {
  const { client } = await connect(t);
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((x) => x.name).sort(),
    Object.keys(operations).filter((n) => !(n in hiddenFromAI)).sort(),
  );
});

test('画面の入口に処理が書かれていない', () => {
  const source = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  const routes = [...source.matchAll(/app\.(get|post|patch|put|delete)\(\s*[`'"](\/api\/[^`'"]*)/g)]
    .map((m) => `${m[1]} ${m[2]}`);

  // 許す入口と、その理由
  const allowed = {
    'get /api/operations': '画面が入力欄を作るための定義',
    'post /api/actions/${name}': 'operations を回して作る入口',
    'get /api/health': '動いているかを見るだけ',
    'get /api/config': 'ログイン画面に公開用の鍵を渡すだけ',
    'get /api/auth/token': '自分の合言葉の一覧（AIをつなぐ設定画面）',
    'post /api/auth/token': '合言葉を作る（ログインした人だけ。合言葉では作れない）',
    'post /api/auth/token/reset': '合言葉を作り直す（ログインした人だけ）',
  };
  assert.deepEqual(routes.sort(), Object.keys(allowed).sort());
});

test('画面が呼ぶ操作はすべて operations にある', () => {
  const ui = fs.readdirSync(new URL('../public/', import.meta.url))
    .filter((f) => f.endsWith('.js') || f.endsWith('.html'))
    .map((f) => fs.readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8'))
    .join('\n');
  const called = new Set([...ui.matchAll(/\/api\/actions\/([a-z_]+)/g)].map((m) => m[1]));
  for (const name of called) assert.ok(operations[name], `画面だけが知っている操作: ${name}`);
});

test('画面とAIで同じ結果になる', async (t) => {
  const { post, call, callRaw } = await connect(t);
  const book = { title: '試しの本', author: '', status: '読書中', started_on: '', memo: '' };

  const viaRest = await post('/api/actions/add_book', book);   // 画面の入口
  const viaAI = await call('add_book', book);                  // AIの道具

  const strip = ({ id, created_at, updated_at, ...rest }) => rest;
  assert.deepEqual(strip(viaRest), strip(viaAI));

  // 間違った頼み方も、同じように断られる
  await assert.rejects(post('/api/actions/add_book', { ...book, status: '積読' }));
  assert.equal((await callRaw('add_book', { ...book, status: '積読' })).isError, true);
});
