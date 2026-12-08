// 第2章・第4章で約束したこと：自分の記録しか見えない／参照を確かめる／付いている記録があれば消さない／止まったら503
import test from 'node:test';
import assert from 'node:assert/strict';
import { operations } from '../domain.js';
import { connect } from './helpers.js';

test('記録は自分のものだけ。参照と削除は確かめてから', async (t) => {
  const { raw, call } = await connect(t);
  const book = await call('add_book', { title: '自分の本' });
  assert.equal(book.status, '読みたい', '選択肢の最初が既定値');
  assert.equal((await raw('list_books', {}, 'jwt-b')).value.length, 0, '別の人には見えない');
  assert.equal((await raw('update_book', { id: book.id, title: '盗む' }, 'jwt-b')).status, 404);
  assert.equal((await raw('add_book', { author: '書名なし' })).status, 400);
  assert.equal((await raw('add_session', { book_id: '00000000-0000-4000-8000-000000000000', pages: 10 })).status, 404, '無い本は指せない');
  const month = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  await call('add_session', { book_id: book.id, read_on: month, pages: 30 });
  await call('add_session', { book_id: book.id, read_on: month, pages: 12 });
  assert.equal((await raw('delete_book', { id: book.id })).status, 409, '読んだ記録が付いた本は消さない');
  const sum = await call('pages_this_month');
  assert.equal(sum.total, 42);
  assert.deepEqual(sum.books, [{ title: '自分の本', pages: 42 }]);
});

test('保存先が止まったら 503（合言葉が違う 401 と分ける）', async (t) => {
  const { raw } = await connect(t, { failLookups: true });
  assert.equal((await raw('list_books', {}, 'api-token')).status, 503);
});

test('合言葉ではAIの入口は使えるが、新しい合言葉は作れない。作り直すと古いものは効かない', async (t) => {
  const { base, raw, store } = await connect(t);
  const token = await store.createToken('a', 'test');
  assert.equal((await raw('list_books', {}, token.id)).status, 200);
  const make = await fetch(base + '/api/auth/token', { method: 'POST', headers: { Authorization: 'Bearer ' + token.id, 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(make.status, 401);
  const reset = await fetch(base + '/api/auth/token/reset', { method: 'POST', headers: { Authorization: 'Bearer jwt-a', 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(reset.status, 200);
  assert.equal((await raw('list_books', {}, token.id)).status, 401);
  assert.ok(Object.keys(operations).length > 0);
});
