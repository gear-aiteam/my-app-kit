export const $ = id => document.getElementById(id);
export function h(tag, text, className) {
  const el = document.createElement(tag);
  if (text !== undefined && text !== null) el.textContent = text;
  if (className) el.className = className;
  return el;
}
export function button(label, fn, className = '') {
  const el = h('button', label, className); el.type = 'button';
  el.onclick = async () => {
    if (el.disabled) return;
    el.disabled = true;
    try { await fn(); } catch (err) { notify(err.message); } finally { el.disabled = false; }
  };
  return el;
}
export const badge = (text, kind = '') => h('span', text, `badge ${kind}`);
export const when = value => value ? new Date(value).toLocaleString('ja-JP', {month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit'}) : '';
export function notify(message = '') { $('notice').textContent = message; $('notice').hidden = !message; }
let toastTimer;
export function toast(message) { $('toast').textContent=message; $('toast').hidden=false; clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('toast').hidden=true,2500); }
export function section(title, subtitle = '') {
  const el=h('div',null,'section-heading'); const labels=h('div'); labels.append(h('h2',title));
  if(subtitle) labels.append(h('p',subtitle,'muted')); el.append(labels); return el;
}
export function empty(title, description, cta) {
  const el=h('div',null,'empty-state');el.append(h('h3',title),h('p',description,'muted'));if(cta)el.append(cta);return el;
}
export function actions(...items) {const el=h('div',null,'actions');el.append(...items.filter(Boolean));return el;}
export function stats(items) { const el=h('div',null,'stats');for(const [label,value] of items){const card=h('div',null,'stat');card.append(h('strong',String(value)),h('span',label));el.append(card);}return el; }
export function textBlock(title, value, fallback = 'まだ記録がありません') {
  const el=h('div',null,'text-block');el.append(h('h3',title),h('p',value||fallback,value?'':'muted'));return el;
}
export async function copy(value, input, status) {
  try {await navigator.clipboard.writeText(value);status.textContent='コピーしました';}
  catch { const details=input.closest('details');if(details)details.open=true;input.focus();input.select();input.setSelectionRange(0,input.value.length);status.textContent='URLを選択しました。長押ししてコピーしてください。'; }
}

export function createUI({name,tabs,onNavigate,initialView,onOwnerChange}) {
  let client,auth='',userId=null,account='',tokenRows=[],tokenGeneration=0,config,ready=false,view=tabs[0][0],peekTimer;
  const readView=()=>{try{const v=localStorage.getItem(`${name}:view:${userId}`);return tabs.some(([k])=>k===v)?v:tabs[0][0];}catch{return tabs[0][0];}};
  const request=async(path,body,method)=>{
    const response=await fetch(path,{method:method??(body===undefined?'GET':'POST'),headers:{'Content-Type':'application/json',...(auth?{Authorization:`Bearer ${auth}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    const data=await response.json().catch(()=>({}));
    if(!response.ok) throw Object.assign(new Error(data.error||`接続できませんでした（${response.status}）`),{status:response.status});
    return data;
  };
  const call=(name,args={})=>request('/api/actions/'+name,args);
  function clearCredentials(){tokenGeneration++;tokenRows=[];$('mcp-content').replaceChildren();$('settings-panel').hidden=true;$('settings').setAttribute('aria-expanded','false');}
  async function navigate(next,{remember=true}={}) {
    if('speechSynthesis'in window)speechSynthesis.cancel();
    view=tabs.some(([key])=>key===next)?next:tabs[0][0];
    for(const b of $('nav').children)b.setAttribute('aria-current',String(b.dataset.view===view));
    if(remember&&userId)try{localStorage.setItem(`${name}:view:${userId}`,view);}catch{}
    notify();await onNavigate(view);
  }
  function showTokenList(){
    const area=$('mcp-content');area.replaceChildren();
    if(!tokenRows.length){area.append(h('p','AIに接続するときに一度だけ発行します。発行済みのURLは、次回からここに表示されます。','muted'),button('接続URLを発行',async()=>{await request('/api/auth/token',{label:'AI接続'});await loadTokens();toast('接続URLを発行しました');},'primary'));return;}
    area.append(h('p','接続URLは発行済みです。ログインし直しても同じURLを使えます。','connection-status'));
    const select=h('select');select.id='connection-select';select.setAttribute('aria-label','接続キーを選択');
    for(const t of tokenRows){const option=h('option',`${t.label||'AI接続'} · ${when(t.created_at)}`);option.value=t.id;select.append(option);}
    const preferred=tokenRows.find(t=>t.label==='AI接続'||t.label==='default')??tokenRows[0];select.value=preferred.id;
    if(tokenRows.length>1)area.append(select);
    const details=h('details',null,'advanced'),summary=h('summary','接続URLを表示');
    const input=h('input');input.id='connection-url';input.type='url';input.readOnly=true;input.autocomplete='off';input.spellcheck=false;input.setAttribute('aria-label','貼り付け用の接続URL');
    const update=()=>{const url=new URL('/mcp',location.origin);url.searchParams.set('token',select.value);input.value=url.href;};update();select.onchange=update;
    const status=h('p',null,'muted');status.id='copy-status';status.setAttribute('role','status');
    const copyButton=button('接続URLをコピー',()=>copy(input.value,input,status),'primary wide');copyButton.id='copy-connection';
    area.append(copyButton,status,h('p','ChatGPTの「サーバーのURL」に貼り付け、認証は「認証なし」を選びます。URLには本人用の接続キーが含まれます。','hint'));
    details.append(summary,input);area.append(details);
    const resetDetails=h('details',null,'advanced');resetDetails.append(h('summary','接続キーの管理'),h('p','作り直すと、登録済みのAI接続がすべて無効になります。通常はコピーだけで大丈夫です。','hint'),button('接続キーを作り直す',async()=>{if(!confirm('登録済みのAI接続がすべて使えなくなります。接続キーを作り直しますか？'))return;await request('/api/auth/token/reset',{});await loadTokens();toast('接続キーを作り直しました');},'danger'));area.append(resetDetails);
  }
  async function loadTokens(){
    const generation=++tokenGeneration,owner=userId;const area=$('mcp-content');area.replaceChildren(h('p','接続情報を確認しています…','muted'));
    try{const rows=await request('/api/auth/token');if(generation!==tokenGeneration||owner!==userId)return;tokenRows=rows;showTokenList();}
    catch(error){if(generation!==tokenGeneration||owner!==userId)return;tokenRows=[];area.replaceChildren(h('p','接続情報を取得できませんでした。既存の接続キーは変更していません。','error'),button('再読み込み',loadTokens));}
  }
  async function applySession(session){
    auth=session?.access_token??'';
    const nextId=auth?(session.user?.id??'local-user'):null;
    if(nextId===userId&&ready)return; // TOKEN_REFRESHED must not discard drafts or change views.
    if(nextId!==userId){onOwnerChange?.(userId,nextId);if('speechSynthesis'in window)speechSynthesis.cancel();}
    userId=nextId;account=session?.user?.email??'';ready=true;clearTimeout(peekTimer);clearCredentials();
    if($('editor').open)$('editor').close();$('fields').replaceChildren();$('content').replaceChildren();$('account').textContent='ログイン中（タップで表示）';
    $('startup-screen').hidden=true;$('login-screen').hidden=!!auth;$('app').hidden=!auth;
    if(auth)await navigate(initialView?.()||readView(),{remember:false});
  }
  $('settings').onclick=async()=>{const open=$('settings-panel').hidden;$('settings-panel').hidden=!open;$('settings').setAttribute('aria-expanded',String(open));if(open)await loadTokens();};
  $('close-settings').onclick=()=>{$('settings-panel').hidden=true;$('settings').setAttribute('aria-expanded','false');};
  $('account').onclick=()=>{clearTimeout(peekTimer);$('account').textContent=account||'ローカルでログイン中';peekTimer=setTimeout(()=>$('account').textContent='ログイン中（タップで表示）',5000);};
  $('logout').onclick=async()=>{try{if(client){const {error}=await client.auth.signOut();if(error)throw error;}await applySession(null);toast('ログアウトしました');}catch(e){notify(e.message);}};
  $('login').onclick=async()=>{try{const {error}=await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin}});if(error)throw error;}catch(e){$('login-notice').textContent=e.message;}};
  $('startup-retry').onclick=()=>location.reload();
  $('local').onclick=()=>applySession({access_token:'dev-session',user:{id:'dev-user',email:''}});
  for(const[key,label]of tabs){const b=button(label,()=>navigate(key));b.dataset.view=key;$('nav').append(b);}
  return {request,call,navigate,get view(){return view;},get signedIn(){return Boolean(auth);},get owner(){return userId;},
    async start(){
      try{config=await request('/api/config');if(['local','memory'].includes(config.mode)){$('local').hidden=false;$('login').hidden=true;$('login-notice').textContent=config.mode==='local'?'このPCに記録を保存します。':'動作確認用のログインです。';await applySession(null);return;}
      client=window.supabase.createClient(config.supabaseUrl,config.supabaseAnonKey);
      let revision=0;client.auth.onAuthStateChange((_event,session)=>{revision++;setTimeout(()=>applySession(session).catch(e=>notify(e.message)),0);});
      const readRevision=revision;const {data:{session},error}=await client.auth.getSession();if(error)throw error;if(readRevision===revision)await applySession(session);
      }catch(e){if(!ready){$('startup-notice').textContent='読み込めませんでした。通信を確認して、もう一度お試しください。';$('startup-retry').hidden=false;}else notify('接続できませんでした。もう一度お試しください。');}
    }
  };
}

// Schema-driven editing only; everyday views use app-specific cards.
export async function openEditor({kind,row={},definition,call,onSave,isCurrent=()=>true}) {
  const fields=$('fields'),form=$('edit-form');fields.replaceChildren();$('form-error').textContent='';$('edit-title').textContent=`${definition.label}${row.id?'を編集':'を追加'}`;
  // 'ref:post' は1件の参照、'ids:post' は複数の参照。どちらも list_<kind>s から選択肢を作る
  const refs={};
  for(const[,type]of Object.values(definition.fields)){const target=/^(ref|ids):(\w+)$/.exec(type)?.[2];if(target&&!refs[target])refs[target]=await call(`list_${target}s`);}
  if(!isCurrent())return;
  const controls=new Map();
  const labelOf=r=>r.title||r.name||r.id;
  for(const[key,[label,type,...options]]of Object.entries(definition.fields)){
    const wrap=h('div',null,'field'),caption=h('label',label);caption.htmlFor='field-'+key;let input;
    const [refKind,target]=type.split(':');
    if(type==='select'||refKind==='ref'){
      input=h('select');const choices=refKind==='ref'?[['','（なし）'],...refs[target].map(r=>[r.id,labelOf(r)])]:options.map(o=>[o,o||'（未定）']);
      for(const[value,text]of choices){const option=h('option',text);option.value=value;input.append(option);}
    }else if(refKind==='ids'){
      input=h('select');input.multiple=true;input.size=Math.min(5,Math.max(2,refs[target].length));
      for(const r of refs[target]){const option=h('option',labelOf(r));option.value=r.id;option.selected=(row[key]||[]).includes(r.id);input.append(option);}
    }else{input=h(['textarea','lines'].includes(type)?'textarea':'input');if(type==='datetime')input.type='datetime-local';if(type==='date')input.type='date';if(type==='number'){input.type='number';input.min='0';input.step='any';input.inputMode='decimal';}if(type==='checkbox')input.type='checkbox';}
    input.id='field-'+key;input.name=key;
    const defaults=definition.defaults??{};
    const value=row[key]??defaults[key];
    if(type==='checkbox')input.checked=Boolean(value);
    else if(value!==undefined&&value!==null&&!type.startsWith('ids:'))input.value=type==='tags'?value.join(', '):type==='lines'?value.join('\n'):type==='datetime'?(value?new Date(Date.parse(value)-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16):''):value;
    if((definition.required??['title']).includes(key))input.required=true;
    wrap.append(caption,input);fields.append(wrap);controls.set(key,{input,type});
  }
  let saving=false;
  form.onsubmit=async event=>{
    event.preventDefault();if(saving)return;saving=true;const submit=form.querySelector('[type=submit]');submit.disabled=true;
    try{const data={};for(const[key,{input,type}]of controls){const value=input.value;data[key]=type==='checkbox'?input.checked:type.startsWith('ids:')?[...input.selectedOptions].map(o=>o.value):type==='tags'?value.split(',').map(v=>v.trim()).filter(Boolean):type==='lines'?value.split('\n').map(v=>v.trim()).filter(Boolean):type==='datetime'?(value?new Date(value).toISOString():''):type==='number'?(value===''?null:Number(value)):value;}
      if(row.id)data.id=row.id;await call((row.id?'update_':'add_')+kind,data);if(!isCurrent())return;$('editor').close();toast('保存しました');await onSave();
    }catch(error){if(isCurrent())$('form-error').textContent=error.message;}finally{saving=false;submit.disabled=false;}
  };
  $('cancel').onclick=()=>$('editor').close();$('editor').showModal();fields.querySelector('input,textarea,select')?.focus();
}
