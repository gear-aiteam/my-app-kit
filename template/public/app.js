// 画面。記録の種類ごとにタブを1つ作り、一覧・追加・編集・削除はすべて /api/actions/<操作名> を呼ぶ。
// 種類や項目は /api/operations から読むので、domain.js の entities を変えれば画面も変わる。
import {$,h,button,badge,notify,toast,section,empty,actions,createUI,openEditor} from './ui.js';

const ops = await (await fetch('/api/operations')).json();
const kinds = Object.keys(ops).filter(n => n.startsWith('add_')).map(n => n.slice(4));
const definitions = Object.fromEntries(kinds.map(kind => [kind, {
  label: ops['add_' + kind].description.replace(/を1件追加する$/, ''),
  fields: ops['add_' + kind].fields,
  required: [],
}]));
let epoch = 0;
const ui = createUI({ name: '__APP_ID__', tabs: kinds.map(k => [k, definitions[k].label]), onOwnerChange: () => { epoch++; }, onNavigate: render });
const call = (...a) => ui.call(...a);
const edit = (kind, row = {}) => { const owner = ui.owner; return openEditor({ kind, row, definition: definitions[kind], call, isCurrent: () => ui.signedIn && ui.owner === owner, onSave: () => render(ui.view) }); };
async function remove(kind, row) {
  if (!confirm(`この${definitions[kind].label}を削除しますか？`)) return;
  try { await call('delete_' + kind, { id: row.id }); toast('削除しました'); await render(ui.view); }
  catch (error) { toast(error.message); }
}
const nameOf = r => r?.title || r?.name || '';

function card(kind, row, refs) {
  const fields = Object.entries(definitions[kind].fields);
  const show = ([key, [, type]]) => type.startsWith('ref:') ? nameOf(refs[type.slice(4)]?.find(r => r.id === row[key])) || '（消した記録）' : row[key];
  const el = h('article', null, 'card'), top = h('div', null, 'card-top');
  top.append(h('h2', String(show(fields[0]) ?? '')));
  const select = fields.find(([, [, type]]) => type === 'select');
  if (select && row[select[0]]) top.append(badge(row[select[0]]));
  el.append(top);
  const meta = h('div', null, 'meta');
  for (const f of fields.slice(1)) {
    const [key, [label, type]] = f;
    if (f === select || type === 'textarea' || row[key] === '' || row[key] == null) continue;
    meta.append(h('span', `${label} ${show(f)}`));
  }
  el.append(meta);
  for (const [key, [label, type]] of fields) if (type === 'textarea' && row[key]) { el.append(h('p', row[key], 'muted')); }
  el.append(actions(button('編集', () => edit(kind, row)), button('削除', () => remove(kind, row), 'quiet')));
  return el;
}

async function render(kind) {
  const generation = ++epoch, area = $('content');
  area.replaceChildren(h('p', '読み込んでいます…', 'loading')); notify();
  try {
    const rows = await call(`list_${kind}s`);
    const refs = {};
    for (const [, type] of Object.values(definitions[kind].fields)) if (type.startsWith('ref:')) refs[type.slice(4)] = await call(`list_${type.slice(4)}s`);
    if (generation !== epoch || !ui.signedIn) return;
    area.replaceChildren(section(definitions[kind].label, `${rows.length}件`));
    const toolbar = h('div', null, 'toolbar'), query = h('input');
    query.type = 'search'; query.placeholder = '検索'; query.setAttribute('aria-label', '検索');
    toolbar.append(query, button('追加', () => edit(kind), 'primary')); area.append(toolbar);
    const list = h('div', null, 'card-grid'); area.append(list);
    const draw = () => {
      list.replaceChildren();
      const q = query.value.toLowerCase();
      const found = [...rows].reverse().filter(r => !q || JSON.stringify(r).toLowerCase().includes(q));
      for (const r of found) list.append(card(kind, r, refs));
      if (!found.length) list.append(empty(rows.length ? '見つかりませんでした' : `${definitions[kind].label}はまだありません`, rows.length ? '検索の語を変えてみてください。' : '「追加」から最初の記録を作れます。AIとの会話から足してもらうこともできます。'));
    };
    query.oninput = draw; draw();
  } catch (error) {
    if (generation !== epoch) return;
    area.replaceChildren(empty('読み込めませんでした', error.message, button('もう一度試す', () => render(ui.view))));
  }
}
await ui.start();
