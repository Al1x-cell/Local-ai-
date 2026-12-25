const CDN = 'https://cdn.jsdelivr.net/npm/@wllama/wllama@3.1.0/esm/';
const MODELS = [
  { name: 'Qwen2.5 0.5B (~0,5 Go, conseillé)', repo: 'Qwen/Qwen2.5-0.5B-Instruct-GGUF', file: 'qwen2.5-0.5b-instruct-q4_k_m.gguf' },
  { name: 'SmolLM2 360M (~0,4 Go, surtout anglais)', repo: 'HuggingFaceTB/SmolLM2-360M-Instruct-GGUF', file: 'smollm2-360m-instruct-q8_0.gguf' }
];
const $ = id => document.getElementById(id);
let S = { chats: [], mem: [], cur: null, model: 0, gpu: false };
let engine = null, ready = false, busy = null, loading = false, doc = null;

const db = await new Promise((ok, ko) => {
  const r = indexedDB.open('local-ai', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
});
const save = () => db.transaction('kv', 'readwrite').objectStore('kv').put(S, 'state');
S = await new Promise(ok => {
  const r = db.transaction('kv').objectStore('kv').get('state');
  r.onsuccess = () => ok(r.result || S);
});

function chat() {
  let c = S.chats.find(c => c.id === S.cur);
  if (!c) { c = { id: Date.now(), title: 'Nouvelle conversation', msgs: [] }; S.chats.unshift(c); S.cur = c.id; }
  return c;
}
function el(tag, text, cls) { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; }
function bubble(m) { const e = el('div', m.content, 'msg ' + m.role); $('chat').append(e); $('chat').scrollTop = 1e9; return e; }
function render() {
  $('chat').textContent = '';
  if (!chat().msgs.length) $('chat').append(el('small', 'Ouvre ☰ et charge un modèle. Le premier téléchargement demande Internet (Wi-Fi conseillé).'));
  chat().msgs.forEach(bubble);
}
const status = t => $('status').textContent = t || `${ready ? MODELS[S.model].name : 'Aucun modèle chargé'}, ${navigator.onLine ? 'en ligne' : 'hors ligne'}`;
addEventListener('online', () => status()); addEventListener('offline', () => status());

function row(box, label, open, remove) {
  const d = el('div', '', 'row'), a = el('button', label), b = el('button', '✕');
  b.setAttribute('aria-label', 'Supprimer');
  a.onclick = open; b.onclick = () => { if (confirm('Supprimer ?')) { remove(); save(); lists(); render(); } };
  d.append(a, b); box.append(d);
}
async function lists() {
  $('history').textContent = ''; $('mem').textContent = '';
  S.chats.forEach(c => row($('history'), c.title, () => { if (busy) return; S.cur = c.id; save(); render(); $('panel').close(); }, () => { if (!busy) S.chats = S.chats.filter(x => x !== c); }));
  S.mem.forEach((m, i) => row($('mem'), m, () => { const v = prompt('Modifier', m); if (v) { S.mem[i] = v; save(); lists(); } }, () => S.mem.splice(i, 1)));
  const e = await navigator.storage?.estimate?.();
  if (e) $('space').textContent = `${(e.usage / 1e6).toFixed(0)} Mo utilisés par l’application`;
}

async function load() {
  if (loading || busy) return;
  loading = true; ready = false;
  try {
    const { Wllama } = await import(CDN + 'index.js');
    if (engine) await engine.exit();
    engine = new Wllama({ default: CDN + 'wasm/wllama.wasm' }, { parallelDownloads: 1 });
    await navigator.storage?.persist?.();
    const { repo, file } = MODELS[S.model];
    status('Préparation du modèle…');
    await engine.loadModelFromHF({ repo, file }, {
      n_ctx: 2048, n_gpu_layers: S.gpu ? 999 : 0,
      progressCallback: ({ loaded, total }) => status(`Chargement ${Math.round(loaded / total * 100)} %`)
    });
    ready = true; status(); $('panel').close();
  } catch (e) { status('Échec du chargement'); alert('Le modèle ne s’est pas chargé : ' + e.message); }
  loading = false; lists();
}

async function send() {
  if (busy) { busy.abort(); return; }
  const text = $('input').value.trim();
  if (!text) return;
  if (!ready) { $('panel').showModal(); return; }
  const c = chat();
  if (!c.msgs.length) { c.title = text.slice(0, 40); $('chat').textContent = ''; }
  const shown = { role: 'user', content: doc ? `${text}\n\n[${doc.name}]\n${doc.text}` : text };
  c.msgs.push(shown); bubble(shown); $('input').value = ''; doc = null; $('attach').textContent = '＋';
  const answer = { role: 'assistant', content: '' }, box = bubble(answer);
  box.textContent = '…';
  busy = new AbortController(); $('send').textContent = 'Stop';
  const system = 'Tu es Local AI, un assistant qui répond en français, clairement et honnêtement.' +
    (S.mem.length ? '\nInformations sur l’utilisateur : ' + S.mem.join(' ; ').slice(0, 1000) : '');
  try {
    const out = await engine.createChatCompletion({
      messages: [{ role: 'system', content: system }, ...c.msgs.slice(-6)],
      max_tokens: 400, temperature: 0.6, stream: true, abortSignal: busy.signal
    });
    for await (const part of out) {
      answer.content += part.choices[0]?.delta?.content || '';
      box.textContent = answer.content; $('chat').scrollTop = 1e9;
    }
  } catch (e) { if (!busy.signal.aborted) box.textContent = 'Erreur : ' + e.message + '. Essaie un nouveau fil ou un message plus court.'; }
  if (answer.content) c.msgs.push(answer);
  busy = null; $('send').textContent = 'Envoyer'; save();
}

MODELS.forEach((m, i) => $('model').add(new Option(m.name, i)));
$('model').value = S.model; $('gpu').checked = S.gpu; $('gpu').disabled = !navigator.gpu;
$('model').onchange = () => { S.model = +$('model').value; ready = false; status(); save(); };
$('gpu').onchange = () => { S.gpu = $('gpu').checked; ready = false; status(); save(); };
$('load').onclick = load; $('send').onclick = send;
$('menu').onclick = () => { lists(); $('panel').showModal(); };
$('close').onclick = () => $('panel').close();
$('new').onclick = () => { if (busy) return; if (chat().msgs.length) S.cur = null; render(); save(); };
$('addmem').onclick = () => { const v = prompt('Que dois-je retenir ?'); if (v) { S.mem.push(v); save(); lists(); } };
$('attach').onclick = () => $('file').click();
$('file').onchange = async () => {
  const f = $('file').files[0]; if (!f) return;
  doc = { name: f.name, text: (await f.text()).slice(0, 2500) };
  $('attach').textContent = '📄'; $('file').value = '';
};
$('exp').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(S)], { type: 'application/json' }));
  a.download = 'local-ai-sauvegarde.json'; a.click();
};
$('impb').onclick = () => $('imp').click();
$('imp').onchange = async () => {
  try {
    const d = JSON.parse(await $('imp').files[0].text());
    if (!Array.isArray(d.chats) || !Array.isArray(d.mem)) throw 0;
    if (confirm('Remplacer les données actuelles ?')) { S.chats = d.chats; S.mem = d.mem; S.cur = d.cur; save(); render(); lists(); }
  } catch { alert('Ce fichier n’est pas une sauvegarde Local AI.'); }
  $('imp').value = '';
};
$('wipe').onclick = async () => {
  if (busy || loading || !confirm('Supprimer les modèles téléchargés ?')) return;
  if (engine) await engine.exit().catch(() => {});
  engine = null; ready = false;
  const root = await navigator.storage.getDirectory();
  for await (const name of root.keys()) await root.removeEntry(name, { recursive: true });
  status(); lists();
};
render(); status();
navigator.serviceWorker?.register('sw.js');
