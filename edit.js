// Live editor for the CV. Loaded only when the page is opened with #edit.
// Edits change the data in cv.json; Publish commits that file to GitHub,
// and GitHub Pages puts it live about a minute later.

const DEFAULTS = { repo: 'glitcher02/cv', branch: 'main', path: 'cv.json' };
const KEY = { token: 'cv-editor-token', cfg: 'cv-editor-config', draft: 'cv-editor-draft' };

const CV = window.CV;
const root = document.getElementById('cv');

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode: drafts just aren't kept */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};
const cfg = () => { try { return { ...DEFAULTS, ...JSON.parse(store.get(KEY.cfg) || '{}') }; } catch { return { ...DEFAULTS }; } };
const token = () => store.get(KEY.token) || '';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
function set(o, p, v) {
  const ks = p.split('.'), last = ks.pop();
  const t = ks.reduce((a, k) => (a[k] ??= {}), o);
  t[last] = v;
}
const split = p => { const i = p.lastIndexOf('.'); return [p.slice(0, i), +p.slice(i + 1)]; };
const json = () => JSON.stringify(CV.data, null, 2) + '\n';
const same = (a, b) => { try { return JSON.stringify(JSON.parse(a)) === JSON.stringify(JSON.parse(b)); } catch { return a === b; } };
const b64 = s => { let bin = ''; new TextEncoder().encode(s).forEach(x => { bin += String.fromCharCode(x); }); return btoa(bin); };
const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(String(s).replace(/\s/g, '')), c => c.charCodeAt(0)));

let base = '';        // the published cv.json these edits started from
let liveText = '';    // the newest published cv.json we've seen
let undoStack = [];
let snap = null;      // state when the current field was focused
let draftTimer;
let linkRange = null, linkField = null;

/* ---------- styles and chrome ---------- */

document.head.insertAdjacentHTML('beforeend', `<style id="ed-css">
  html.editing body{padding-bottom:110px}
  .editing .reveal{opacity:1!important;transform:none!important}
  .editing [data-k]{outline:1px dashed transparent;outline-offset:3px;border-radius:3px;cursor:text;transition:outline-color .15s}
  .editing [data-k]:hover{outline-color:color-mix(in srgb,var(--ed-accent,#7d93d1) 70%,transparent)}
  .editing [data-k]:focus{outline:2px solid var(--ed-accent,#7d93d1);outline-offset:3px}
  .editing [data-k]:empty{display:inline-block;min-width:4ch}
  .editing [data-k]:empty::before{content:attr(data-ph);opacity:.45;font-style:italic}
  .editing [data-item]{position:relative}
  .ed-ctl{position:absolute;top:-12px;right:-8px;display:none;gap:2px;padding:2px;border-radius:9px;background:#13233f;box-shadow:0 3px 10px rgba(0,0,0,.25);z-index:6}
  [data-item]:hover>.ed-ctl,[data-item]:focus-within>.ed-ctl{display:flex}
  .ed-ctl button,.ed-bar button,.ed-add,.ed-dlg button{font:600 13px/1 "Albert Sans",system-ui,sans-serif;cursor:pointer}
  .ed-ctl button{all:unset;cursor:pointer;color:#eef2fb;font:600 13px/1 system-ui,sans-serif;width:26px;height:24px;display:grid;place-items:center;border-radius:7px}
  .ed-ctl button:hover,.ed-ctl button:focus-visible{background:rgba(255,255,255,.18)}
  .ed-ctl button[disabled]{opacity:.3;cursor:default}
  .chip>.ed-ctl{top:-10px;right:-10px;border-radius:50%}
  .chip>.ed-ctl button{width:20px;height:20px;border-radius:50%;font-size:11px}
  .ed-add{all:unset;cursor:pointer;display:inline-block;margin-top:8px;padding:7px 12px;border:1px dashed var(--ed-accent,#7d93d1);border-radius:30px;color:var(--ed-accent-ink,#27406f);font:600 13px/1 system-ui,sans-serif}
  .chips>.ed-add{margin-top:0}
  .ed-add:hover,.ed-add:focus-visible{background:color-mix(in srgb,var(--ed-accent,#7d93d1) 14%,transparent)}
  li.ed-addli{list-style:none;margin-left:-18px}
  .ed-bar{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:100;display:flex;flex-wrap:wrap;align-items:center;gap:6px;width:max-content;max-width:calc(100vw - 24px);padding:8px;border-radius:16px;background:#13233f;color:#eef2fb;box-shadow:0 10px 30px rgba(0,0,0,.3);font:14px/1.3 "Albert Sans",system-ui,sans-serif}
  .ed-bar button{min-height:38px;padding:0 13px;border:0;border-radius:10px;background:rgba(255,255,255,.1);color:inherit}
  .ed-bar button:hover{background:rgba(255,255,255,.2)}
  .ed-bar button:focus-visible{outline:2px solid var(--ed-accent,#7d93d1);outline-offset:1px}
  .ed-bar button[disabled]{opacity:.35;cursor:default;background:rgba(255,255,255,.1)}
  .ed-bar .ed-primary{background:var(--ed-accent,#7d93d1);color:#13233f}
  .ed-bar .ed-primary:hover{filter:brightness(1.08)}
  .ed-tag{padding:0 8px;font-weight:600;color:var(--ed-accent,#7d93d1)}
  .ed-sep{width:1px;align-self:stretch;margin:4px 2px;background:rgba(255,255,255,.15)}
  .ed-status{flex:0 1 auto;max-width:44ch;min-width:0;padding:0 8px;color:rgba(238,242,251,.8)}
  .ed-status a,.ed-status button.ed-act{all:unset;cursor:pointer;margin-left:8px;color:var(--ed-accent,#7d93d1);font-weight:600;text-decoration:underline}
  .ed-status[data-kind=err]{color:#ffb4a0}.ed-status[data-kind=warn]{color:#ffd88a}.ed-status[data-kind=ok]{color:#bfe3c4}
  .ed-link{position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:101;display:flex;gap:6px;width:min(460px,calc(100vw - 24px));padding:8px;border-radius:12px;background:#fff;box-shadow:0 10px 30px rgba(0,0,0,.25)}
  .ed-link[hidden]{display:none}
  .ed-link input{flex:1;min-width:0;font:16px/1.3 system-ui,sans-serif;padding:8px 10px;border:1px solid #d6dceb;border-radius:8px}
  .ed-link button{border:0;border-radius:8px;padding:0 14px;background:#13233f;color:#fff;font:600 14px system-ui,sans-serif;cursor:pointer}
  .ed-dlg{max-width:min(540px,calc(100vw - 32px));padding:26px 28px;border:0;border-radius:16px;color:#13233f;font:15px/1.55 "Albert Sans",system-ui,sans-serif}
  .ed-dlg::backdrop{background:rgba(12,21,38,.5)}
  .ed-dlg h2{font-weight:600;font-size:20px;line-height:1.2;margin:0 0 6px}
  .ed-dlg ol{padding-left:20px;margin:10px 0 16px}.ed-dlg li{margin:4px 0}
  .ed-dlg label{display:block;margin:12px 0 4px;font-weight:600;font-size:14px}
  .ed-dlg input{width:100%;box-sizing:border-box;font:16px/1.3 ui-monospace,Menlo,monospace;padding:10px 12px;border:1px solid #d6dceb;border-radius:9px}
  .ed-dlg .ed-note{color:#b3412e;font-weight:600;margin:0 0 6px}
  .ed-dlg .ed-small{font-size:13px;color:#53627f;margin:12px 0 0}
  .ed-dlg details{margin-top:14px}.ed-dlg summary{cursor:pointer;font-size:14px;color:#53627f}
  .ed-dlg .ed-row{display:flex;gap:8px;margin-top:20px;flex-wrap:wrap}
  .ed-dlg .ed-row span{flex:1}
  .ed-dlg button{min-height:40px;padding:0 16px;border:1px solid #d6dceb;border-radius:10px;background:#fff;color:#13233f}
  .ed-dlg button.ed-primary{background:#13233f;border-color:#13233f;color:#fff}
  @media (max-width:1000px){.ed-status{order:-1;flex-basis:100%;max-width:none;padding:4px 6px 6px}}
  @media (max-width:640px){.ed-bar{bottom:8px;border-radius:14px;gap:5px}.ed-tag,.ed-sep{display:none}.ed-bar button{padding:0 11px}}
  @media print{.ed-bar,.ed-link,.ed-ctl,.ed-add,.ed-addli,.ed-dlg{display:none!important}.editing [data-k]{outline:none!important}html.editing body{padding-bottom:0}}
</style>`);

document.body.insertAdjacentHTML('beforeend', `
<div class="ed-bar" role="toolbar" aria-label="CV editor">
  <span class="ed-tag">Editing</span>
  <button type="button" data-fmt="bold" title="Bold (⌘B)" disabled><b>B</b></button>
  <button type="button" data-fmt="italic" title="Italic (⌘I)" disabled><i>I</i></button>
  <button type="button" data-fmt="link" title="Link (⌘K)" disabled>Link</button>
  <span class="ed-sep"></span>
  <button type="button" data-act="undo" title="Undo (⌘Z)" disabled>Undo</button>
  <span class="ed-status" aria-live="polite"></span>
  <button type="button" data-act="discard" disabled>Discard</button>
  <button type="button" data-act="publish" class="ed-primary">Publish</button>
  <button type="button" data-act="settings" title="GitHub connection">Settings</button>
  <button type="button" data-act="exit">Exit</button>
</div>
<div class="ed-link" hidden>
  <input type="text" inputmode="url" placeholder="https://… or an email address (leave empty to remove)" aria-label="Link address">
  <button type="button">Apply</button>
</div>
<dialog class="ed-dlg" id="ed-settings">
  <form method="dialog">
    <h2>Publishing to GitHub</h2>
    <p class="ed-note" hidden></p>
    <p>Publish saves your edits to <code>cv.json</code> in your GitHub repo. It needs a token, made once:</p>
    <ol>
      <li>Open <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub › new fine-grained token</a>.</li>
      <li>Repository access: <b>Only select repositories</b> › <b>cv</b>.</li>
      <li>Permissions › Repository › <b>Contents: Read and write</b>. Generate it and paste it below.</li>
    </ol>
    <label for="ed-token">Token</label>
    <input id="ed-token" type="password" autocomplete="off" spellcheck="false" placeholder="github_pat_…">
    <details>
      <summary>Repository details</summary>
      <label for="ed-repo">Repository (owner/name)</label><input id="ed-repo" type="text" spellcheck="false">
      <label for="ed-branch">Branch</label><input id="ed-branch" type="text" spellcheck="false">
      <label for="ed-path">Content file</label><input id="ed-path" type="text" spellcheck="false">
    </details>
    <p class="ed-small">The token is stored only in this browser. On a shared computer, use Forget when you're done.</p>
    <div class="ed-row">
      <button type="button" data-dlg="forget">Forget token</button><span></span>
      <button value="cancel">Cancel</button>
      <button value="save" class="ed-primary">Save</button>
    </div>
  </form>
</dialog>`);

const bar = document.querySelector('.ed-bar');
const statusEl = bar.querySelector('.ed-status');
const linkBox = document.querySelector('.ed-link');
const dlg = document.getElementById('ed-settings');

/* ---------- status line ---------- */

function status(msg, kind = '', ...actions) {
  statusEl.dataset.kind = kind;
  statusEl.textContent = msg;
  actions.filter(Boolean).forEach(a => {
    if (a.href) {
      const l = document.createElement('a');
      l.href = a.href; l.target = '_blank'; l.rel = 'noopener'; l.textContent = a.label;
      statusEl.append(l);
    } else {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'ed-act'; b.textContent = a.label; b.onclick = a.fn;
      statusEl.append(b);
    }
  });
}
const dirty = () => !same(json(), base);
function idleStatus() {
  status(dirty() ? 'Unpublished changes, kept on this device until you publish.' : 'Click any text to change it. Nothing to publish yet.');
}

/* ---------- render + decorate ---------- */

function decorate() {
  root.querySelectorAll('[data-k]').forEach(el => {
    const rich = el.hasAttribute('data-rich');
    try { el.contentEditable = rich ? 'true' : 'plaintext-only'; } catch { el.contentEditable = 'true'; }
    el.spellcheck = true;
    if (!rich) el.setAttribute('role', 'textbox');
  });
  root.querySelectorAll('[data-item]').forEach(el => {
    const [p, i] = split(el.dataset.item);
    const n = (get(CV.data, p) || []).length;
    const ctl = el.dataset.ctl || 'udx';
    const btn = (op, label, txt, off) => `<button type="button" data-op="${op}" title="${label}" aria-label="${label}"${off ? ' disabled' : ''}>${txt}</button>`;
    el.insertAdjacentHTML('beforeend', `<span class="ed-ctl" contenteditable="false">${
      (ctl.includes('u') ? btn('up', 'Move up', '↑', i === 0) : '') +
      (ctl.includes('d') ? btn('down', 'Move down', '↓', i === n - 1) : '') +
      btn('remove', 'Remove', '✕')}</span>`);
  });
  root.querySelectorAll('[data-list]').forEach(el => {
    const b = `<button type="button" class="ed-add" contenteditable="false" data-op="add">+ ${esc(el.dataset.add || 'Add')}</button>`;
    el.insertAdjacentHTML('beforeend', /^(UL|OL)$/.test(el.tagName) ? `<li class="ed-addli">${b}</li>` : b);
  });
  root.querySelectorAll('details').forEach(d => { d.open = true; });
}

function rerender() {
  const y = scrollY;
  CV.render();
  decorate();
  scrollTo(0, y);
}

function focusEnd(el) {
  if (!el) return;
  el.focus();
  const r = document.createRange();
  r.selectNodeContents(el);
  r.collapse(false);
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(r);
}
const fieldAt = path => root.querySelector(`[data-k="${CSS.escape(path)}"]`)
  || root.querySelector(`[data-item="${CSS.escape(path)}"] [data-k]`);

/* ---------- history, drafts ---------- */

function remember(state = JSON.stringify(CV.data)) {
  if (undoStack[undoStack.length - 1] !== state) undoStack.push(state);
  if (undoStack.length > 100) undoStack.shift();
  bar.querySelector('[data-act=undo]').disabled = false;
}
function undo() {
  if (!undoStack.length) return status('Nothing to undo.');
  CV.data = JSON.parse(undoStack.pop());
  rerender();
  changed();
  status('Undone.');
}
function changed() {
  bar.querySelector('[data-act=undo]').disabled = !undoStack.length;
  bar.querySelector('[data-act=discard]').disabled = !dirty();
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    if (dirty()) store.set(KEY.draft, JSON.stringify({ base, json: json(), at: Date.now() }));
    else store.del(KEY.draft);
  }, 300);
  idleStatus();
}

/* ---------- field editing ---------- */

const fieldOf = n => (n && n.closest ? n.closest('[data-k]') : null);

function readField(el) {
  const k = el.dataset.k;
  const rich = el.hasAttribute('data-rich');
  const v = rich ? CV.clean(el.innerHTML) : el.textContent.replace(/[\s ]+/g, ' ').trim();
  if (!v && el.innerHTML) el.innerHTML = '';
  set(CV.data, k, v);
  // Keep other copies of the same field (e.g. email in header and footer) in step.
  root.querySelectorAll(`[data-k="${CSS.escape(k)}"]`).forEach(o => {
    if (o === el) return;
    if (o.hasAttribute('data-rich')) o.innerHTML = CV.clean(v); else o.textContent = v;
  });
  changed();
}

root.addEventListener('input', e => { const el = fieldOf(e.target); if (el) readField(el); });

root.addEventListener('focusin', e => {
  const el = fieldOf(e.target);
  if (!el) return;
  snap = JSON.stringify(CV.data);
  const rich = el.hasAttribute('data-rich');
  bar.querySelectorAll('[data-fmt]').forEach(b => { b.disabled = !rich; });
});
root.addEventListener('focusout', e => {
  const el = fieldOf(e.target);
  if (!el) return;
  if (snap && snap !== JSON.stringify(CV.data)) remember(snap);
  snap = null;
  setTimeout(() => {
    if (!fieldOf(document.activeElement)) bar.querySelectorAll('[data-fmt]').forEach(b => { b.disabled = true; });
  }, 0);
});

root.addEventListener('paste', e => {
  const el = fieldOf(e.target);
  if (!el) return;
  e.preventDefault();
  const text = (e.clipboardData || window.clipboardData).getData('text/plain').replace(/[\s ]+/g, ' ');
  document.execCommand('insertText', false, text);
});

root.addEventListener('keydown', e => {
  const el = fieldOf(e.target);
  const mod = e.metaKey || e.ctrlKey;
  if (!el || e.isComposing) return;

  if (mod && e.key.toLowerCase() === 'k' && el.hasAttribute('data-rich')) { e.preventDefault(); openLink(el); return; }
  if (mod && e.key.toLowerCase() === 'b' && !el.hasAttribute('data-rich')) { e.preventDefault(); return; }
  if (mod && e.key.toLowerCase() === 'i' && !el.hasAttribute('data-rich')) { e.preventDefault(); return; }

  const k = el.dataset.k;
  const [pp, i] = split(k);
  const arr = get(CV.data, pp);
  const inStringList = Array.isArray(arr) && typeof arr[i] === 'string';

  if (e.key === 'Enter') {
    e.preventDefault();
    if (inStringList) {           // Enter in a bullet or skill adds the next one
      readField(el);
      remember();
      arr.splice(i + 1, 0, '');
      rerender();
      changed();
      focusEnd(fieldAt(`${pp}.${i + 1}`));
    } else {
      el.blur();
    }
    return;
  }
  if (e.key === 'Backspace' && inStringList && !el.textContent.trim() && arr.length > 1) {
    e.preventDefault();           // Backspace in an empty bullet removes it
    remember();
    arr.splice(i, 1);
    rerender();
    changed();
    focusEnd(fieldAt(`${pp}.${Math.max(0, i - 1)}`));
  }
});

/* ---------- add / move / remove ---------- */

root.addEventListener('click', e => {
  const op = e.target.closest('[data-op]');
  if (op) {
    e.preventDefault();
    if (op.dataset.op === 'add') {
      const listEl = op.closest('[data-list]');
      const p = listEl.dataset.list;
      if (!Array.isArray(get(CV.data, p))) set(CV.data, p, []);
      const arr = get(CV.data, p);
      remember();
      arr.push(JSON.parse(listEl.dataset.new || '""'));
      rerender();
      changed();
      focusEnd(fieldAt(`${p}.${arr.length - 1}`));
      return;
    }
    const itemEl = op.closest('[data-item]');
    const [p, i] = split(itemEl.dataset.item);
    const arr = get(CV.data, p);
    remember();
    if (op.dataset.op === 'remove') {
      arr.splice(i, 1);
      rerender();
      changed();
      status('Removed.', '', { label: 'Undo', fn: undo });
      return;
    }
    const j = op.dataset.op === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    rerender();
    changed();
    const moved = root.querySelector(`[data-item="${CSS.escape(`${p}.${j}`)}"] [data-op="${op.dataset.op}"]`);
    if (moved && !moved.disabled) moved.focus();
    return;
  }
  // While editing, links and the "Earlier roles" toggle shouldn't navigate or collapse.
  if (e.target.closest('a') || e.target.closest('summary')) e.preventDefault();
});

/* ---------- formatting ---------- */

bar.addEventListener('mousedown', e => { if (e.target.closest('[data-fmt]')) e.preventDefault(); });

function openLink(el) {
  const s = getSelection();
  linkRange = s.rangeCount ? s.getRangeAt(0).cloneRange() : null;
  linkField = el;
  const a = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement).closest('a');
  linkBox.hidden = false;
  const input = linkBox.querySelector('input');
  input.value = a && el.contains(a) ? a.getAttribute('href') : '';
  input.focus();
}
function applyLink() {
  const input = linkBox.querySelector('input');
  let url = input.value.trim();
  linkBox.hidden = true;
  if (!linkField) return;
  linkField.focus();
  const s = getSelection();
  if (linkRange) { s.removeAllRanges(); s.addRange(linkRange); }
  if (url && !/^(https?:|mailto:|tel:)/i.test(url)) url = url.includes('@') ? 'mailto:' + url : 'https://' + url;
  if (!url) document.execCommand('unlink');
  else if (s.isCollapsed) document.execCommand('insertHTML', false, `<a href="${esc(url)}">${esc(url.replace(/^(https?:\/\/|mailto:)/, ''))}</a>`);
  else document.execCommand('createLink', false, url);
  readField(linkField);
  linkField = linkRange = null;
}
linkBox.querySelector('button').addEventListener('click', applyLink);
linkBox.querySelector('input').addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); applyLink(); }
  if (e.key === 'Escape') { linkBox.hidden = true; if (linkField) linkField.focus(); }
});

/* ---------- GitHub ---------- */

async function gh(url, opts = {}) {
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (token()) headers.Authorization = 'Bearer ' + token();
  if (opts.body) headers['Content-Type'] = 'application/json';
  const r = await fetch('https://api.github.com' + url, { ...opts, headers, cache: 'no-store' });
  if (r.ok) return r.json();
  const { repo, path } = cfg();
  const msg = {
    401: 'GitHub didn’t accept the token. Check it in Settings.',
    403: `This token can’t write to ${repo}. It needs Contents: Read and write on that repo.`,
    404: `Couldn’t reach ${repo}/${path}. Check Settings, and that the token has access to the cv repo.`,
    409: 'GitHub saw a conflicting change. Publish again.',
    422: 'GitHub refused the update because the file changed meanwhile. Publish again.',
  }[r.status] || `GitHub returned an error (${r.status}).`;
  const err = new Error(msg);
  err.status = r.status;
  throw err;
}
const fileUrl = () => {
  const { repo, branch, path } = cfg();
  return `/repos/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`;
};

async function fetchLive() {
  const cur = await gh(fileUrl());
  const text = unb64(cur.content || '');
  JSON.parse(text);
  return { text, sha: cur.sha };
}

// index.html keeps a static copy of the CV between two marks, for readers that
// don't run JavaScript (hiring systems, link previews). This brings it in line
// with what was just published; it only commits when something changed.
const PAGE = 'index.html', MARKS = ['<!--cv:start-->', '<!--cv:end-->'];
async function syncPage() {
  if (typeof CV.staticHtml !== 'function') return false;
  const { repo, branch } = cfg();
  const url = `/repos/${repo}/contents/${PAGE}`;
  const cur = await gh(`${url}?ref=${encodeURIComponent(branch)}`);
  const text = unb64(cur.content || '');
  const i = text.indexOf(MARKS[0]), j = text.indexOf(MARKS[1]);
  if (i < 0 || j < i) return false;
  const next = text.slice(0, i + MARKS[0].length) + CV.staticHtml() + text.slice(j);
  if (next === text) return false;
  await gh(url, { method: 'PUT', body: JSON.stringify({ message: 'Refresh the static copy of the CV', content: b64(next), sha: cur.sha, branch }) });
  return true;
}
const syncNote = async () => {
  try { await syncPage(); return ''; } catch { return ' The copy for readers without JavaScript didn’t refresh; it will next time you publish.'; }
};

async function publish(force = false) {
  if (!token()) return openSettings('Add a GitHub token to publish.');
  const { repo, branch, path } = cfg();
  bar.querySelector('[data-act=publish]').disabled = true;
  status('Publishing…');
  try {
    let live = null;
    try { live = await fetchLive(); } catch (err) { if (err.status !== 404) throw err; }
    if (live && same(live.text, json())) {
      base = json(); store.del(KEY.draft); changed();
      return status('Already live. Nothing new to publish.' + await syncNote(), 'ok');
    }
    if (live && !force && base && !same(live.text, base)) {
      return status('The live CV changed somewhere else since you opened the editor.', 'warn',
        { label: 'Publish mine anyway', fn: () => publish(true) },
        { label: 'Load the live one', fn: () => { remember(); CV.data = JSON.parse(live.text); base = liveText = live.text; rerender(); changed(); } });
    }
    const res = await gh(fileUrl().split('?')[0], {
      method: 'PUT',
      body: JSON.stringify({ message: 'Update CV from the live editor', content: b64(json()), branch, ...(live ? { sha: live.sha } : {}) }),
    });
    base = liveText = json();
    store.del(KEY.draft);
    changed();
    const note = await syncNote();
    status('Published. The site updates in about a minute.' + note, note ? 'warn' : 'ok', res.commit && res.commit.html_url ? { label: 'See the change', href: res.commit.html_url } : null);
  } catch (err) {
    status(err.message || 'Publishing failed.', 'err', err.status === 401 || err.status === 403 || err.status === 404 ? { label: 'Settings', fn: () => openSettings() } : null);
  } finally {
    bar.querySelector('[data-act=publish]').disabled = false;
  }
}

/* ---------- settings dialog ---------- */

function openSettings(note) {
  const c = cfg();
  dlg.querySelector('.ed-note').hidden = !note;
  dlg.querySelector('.ed-note').textContent = note || '';
  dlg.querySelector('#ed-token').value = token();
  dlg.querySelector('#ed-repo').value = c.repo;
  dlg.querySelector('#ed-branch').value = c.branch;
  dlg.querySelector('#ed-path').value = c.path;
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
}
dlg.addEventListener('close', () => {
  if (dlg.returnValue !== 'save') return;
  const t = dlg.querySelector('#ed-token').value.trim();
  if (t) store.set(KEY.token, t);
  const c = {
    repo: dlg.querySelector('#ed-repo').value.trim() || DEFAULTS.repo,
    branch: dlg.querySelector('#ed-branch').value.trim() || DEFAULTS.branch,
    path: dlg.querySelector('#ed-path').value.trim() || DEFAULTS.path,
  };
  store.set(KEY.cfg, JSON.stringify(c));
  status(t ? 'Token saved on this device. You can publish now.' : 'Settings saved.', 'ok');
});
dlg.querySelector('[data-dlg=forget]').addEventListener('click', () => {
  store.del(KEY.token);
  dlg.querySelector('#ed-token').value = '';
  dlg.close('cancel');
  status('Token removed from this device.');
});

/* ---------- toolbar ---------- */

bar.addEventListener('click', e => {
  const f = e.target.closest('[data-fmt]');
  if (f) {
    const el = fieldOf(document.activeElement);
    if (!el || !el.hasAttribute('data-rich')) return;
    if (f.dataset.fmt === 'link') openLink(el);
    else { document.execCommand(f.dataset.fmt); readField(el); }
    return;
  }
  const a = e.target.closest('[data-act]');
  if (!a) return;
  ({
    undo,
    publish: () => publish(),
    settings: () => openSettings(),
    discard: () => {
      remember();
      if (liveText) base = liveText;
      CV.data = JSON.parse(base);
      store.del(KEY.draft);
      rerender();
      changed();
      status('Changes discarded. You’re back to the live version.', '', { label: 'Undo', fn: undo });
    },
    exit: () => {
      if (dirty()) store.set(KEY.draft, JSON.stringify({ base, json: json(), at: Date.now() }));
      location.assign(location.pathname);
    },
  })[a.dataset.act]();
});

document.addEventListener('keydown', e => {
  const mod = e.metaKey || e.ctrlKey;
  if (!mod) return;
  const k = e.key.toLowerCase();
  if (k === 's') { e.preventDefault(); status(dirty() ? 'Draft kept on this device. Press Publish to put it live.' : 'Nothing to publish yet.'); }
  if (k === 'z' && !e.shiftKey && !fieldOf(e.target) && !e.target.closest('input,textarea')) { e.preventDefault(); undo(); }
});

addEventListener('beforeunload', () => {
  if (dirty()) store.set(KEY.draft, JSON.stringify({ base, json: json(), at: Date.now() }));
});

/* ---------- start ---------- */

(async function start() {
  document.documentElement.classList.add('editing');
  CV.editing = true;
  base = json();
  rerender();
  status('Loading the latest published version…');

  try {
    const live = await fetchLive();     // GitHub's copy is fresher than the page's cached one
    base = liveText = live.text;
    if (!same(live.text, json())) { CV.data = JSON.parse(live.text); rerender(); }
  } catch { /* offline or not published yet: edit what the page loaded */ }

  let draft = null;
  try { draft = JSON.parse(store.get(KEY.draft) || 'null'); } catch { draft = null; }
  if (draft && draft.json && !same(draft.json, base)) {
    CV.data = JSON.parse(draft.json);
    if (draft.base) base = draft.base;
    rerender();
    changed();
    const when = new Date(draft.at || Date.now()).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    status(`Picked up your unpublished changes from ${when}.`, '', {
      label: 'Discard them', fn: () => bar.querySelector('[data-act=discard]').click(),
    });
    return;
  }
  changed();
})();
