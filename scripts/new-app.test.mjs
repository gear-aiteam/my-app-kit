import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generate, placeholders } from './new-app.mjs';

test('名前から接頭辞とURLの予定を作り、雛形の置き換え漏れが無い', () => {
  const values = placeholders({ name: 'ReadingLog', desc: '読んだ本の記録', icon: '📚', color: '#7fb4ff' });
  assert.equal(values.__APP_ID__, 'readinglog');
  assert.equal(values.__APP_SLUG__, 'reading-log');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'my-app-kit-'));
  try {
    const files = generate(out, values);
    assert.ok(files.includes('server.js') && files.includes(path.join('public', 'index.html')));
    for (const file of files) {
      const text = fs.readFileSync(path.join(out, file), 'utf8');
      assert.doesNotMatch(text, /__APP_[A-Z]+__/, `${file} に置き換え漏れ`);
    }
    const sql = fs.readFileSync(path.join(out, 'supabase_schema.sql'), 'utf8');
    assert.match(sql, /create table if not exists readinglog_api_tokens/);
    assert.match(sql, /create table if not exists readinglog_records/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(out, 'package.json'), 'utf8')).name, 'readinglog');
    assert.throws(() => generate(out, values), /上書きはしません/);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('使えない名前・足りない引数は断る', () => {
  assert.throws(() => placeholders({ name: 'reading-log', desc: 'x' }), /英大文字/);
  assert.throws(() => placeholders({ name: 'StoryLog' }), /desc/);
  assert.throws(() => placeholders({ name: 'StoryLog', desc: 'x', color: 'blue' }), /color/);
});
