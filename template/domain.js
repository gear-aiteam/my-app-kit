import { z } from 'zod';

// 記録の種類と項目（第4章）。ここに書いた項目から、検査・画面の入力欄・AIの道具の引数が同時にできる。
// 項目の型：text（1行）・textarea（複数行）・date・number・select（選択肢を後ろに並べる）・ref:<種類>（別の記録を指す）
export const entities = {
  book: {
    label: '本',
    refs: {},
    fields: {
      title:      ['書名', 'text'],
      author:     ['著者', 'text'],
      status:     ['状態', 'select', '読みたい', '読書中', '読了'],
      started_on: ['読み始めた日', 'date'],
      memo:       ['メモ', 'textarea'],
    },
    required: ['title'],
  },
  session: {
    label: '読んだ記録',
    refs: { book_id: 'book' },
    fields: {
      book_id: ['本', 'ref:book'],
      read_on: ['日付', 'date'],
      pages:   ['ページ数', 'number'],
      memo:    ['メモ', 'textarea'],
    },
    required: ['book_id'],
  },
};

// 型ごとの検査。エラー文はそのままAIに返るので日本語で書く
const text = z.string().trim().max(10000);
const date = z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日付は YYYY-MM-DD'), z.literal('')]).default('');
const count = z.number().finite().min(0).nullable().default(null);
const ref = z.union([z.string().uuid(), z.literal('')]).default('');
const id = z.string().uuid('id の形が違います');
const byType = { text: text.default(''), textarea: text.default(''), date, number: count };

const schemaOf = (kind) => z.object(Object.fromEntries(
  Object.entries(entities[kind].fields).map(([key, [, type, ...options]]) => {
    let s = type === 'select' ? z.enum(options).default(options[0])
      : type.startsWith('ref:') ? ref
      : byType[type];
    if (entities[kind].required?.includes(key)) s = type.startsWith('ref:') ? id : text.min(1, `${entities[kind].fields[key][0]}を入れてください`);
    return [key, s];
  })));

// 操作の表（第5章）。画面（/api/actions/名前）とAI（MCP）は、どちらもこの表だけを使う
export const operations = {};
const add = (name, description, schema, run, fields = {}) =>
  operations[name] = { description, schema, run, fields };

export const unwrap = (r) => ({ id: r.id, ...r.data, created_at: r.created_at, updated_at: r.updated_at });
const notFound = (message) => Object.assign(new Error(message), { status: 404 });
const conflict = (message) => Object.assign(new Error(message), { status: 409 });

async function list(store, userId, kind) {
  return (await store.listRecords(userId, kind)).map(unwrap);
}
async function get(store, userId, kind, key) {
  const row = (await list(store, userId, kind)).find((r) => r.id === key);
  if (!row) throw notFound(`${entities[kind].label}が見つかりません`);
  return row;
}
async function checkRefs(store, userId, kind, data) {
  for (const [field, target] of Object.entries(entities[kind].refs)) {
    if (data[field]) await get(store, userId, target, data[field]); // 無ければ 404
  }
}
// この記録を指している別の記録があれば、消さずに止める
async function checkReferrers(store, userId, kind, key) {
  for (const [other, def] of Object.entries(entities)) {
    for (const [field, target] of Object.entries(def.refs)) {
      if (target !== kind) continue;
      if ((await list(store, userId, other)).some((r) => r[field] === key)) {
        throw conflict(`${def.label}が付いた${entities[kind].label}です。先に${def.label}を整理してください`);
      }
    }
  }
}

for (const [kind, entity] of Object.entries(entities)) {
  add(`list_${kind}s`, `${entity.label}の一覧を返す。query は全項目の部分一致`,
    z.object({ query: text.optional() }), async (s, u, a) =>
      (await list(s, u, kind)).filter((r) => !a.query || JSON.stringify(r).toLowerCase().includes(a.query.toLowerCase())));

  // 画面はこの説明文の「を1件追加する」の前を、記録の種類の名前として使う
  add(`add_${kind}`, `${entity.label}を1件追加する`,
    schemaOf(kind), async (s, u, a) => {
      await checkRefs(s, u, kind, a);
      return unwrap(await s.addRecord(u, kind, a));
    }, entity.fields);

  add(`update_${kind}`, `${entity.label}を1件直す。id は必須、直す項目だけ渡す`,
    schemaOf(kind).partial().extend({ id }), async (s, u, { id: key, ...a }) => {
      await checkRefs(s, u, kind, a);
      return unwrap(await s.updateRecord(u, kind, key, a));
    }, entity.fields);

  add(`delete_${kind}`, `${entity.label}を1件消す`,
    z.object({ id }), async (s, u, { id: key }) => {
      await get(s, u, kind, key);
      await checkReferrers(s, u, kind, key);
      await s.deleteRecord(u, kind, key);
      return { ok: true };
    });
}

// 種類をまたぐ操作は、1つずつ足す（第5章）
add('pages_this_month', '今月読んだページ数の合計と、本ごとの内訳を返す',
  z.object({}), async (s, u) => {
    const month = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 7);
    const books = await list(s, u, 'book');
    const rows = (await list(s, u, 'session')).filter((r) => r.read_on?.startsWith(month));
    const byBook = {};
    for (const r of rows) byBook[r.book_id] = (byBook[r.book_id] ?? 0) + (r.pages ?? 0);
    return {
      month,
      total: Object.values(byBook).reduce((a, b) => a + b, 0),
      books: Object.entries(byBook).map(([bookId, pages]) => ({ title: books.find((b) => b.id === bookId)?.title ?? '（消した本）', pages })),
    };
  });
