'use strict';
/* Fuat'ın Panosu: sadece telefonda çalışan, hesapsız, çevrimdışı PWA.
   Veriler IndexedDB'de durur. Hiçbir yere gönderilmez. */

const START = { date: '2026-12-09', w: 192.9 };
const END = '2027-12-31', T1 = 140, T2 = 130;
const GOAL = { eng: 210, posts: 3, desk: 5, walk: 5, weigh: 3 };
const DEF_CATS = ['Market', 'Dışarıda yemek', 'Ulaşım', 'Kira/Fatura', 'Eğitim', 'Sağlık/Spor', 'Eğlence', 'Diğer'];
const MEALS = ['Kahvaltı', 'Öğle', 'Akşam', 'Atıştırmalık'];
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

/* ---------- yardımcılar ---------- */
const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');
const ds = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const pd = s => { const [a, b, c] = s.split('-').map(Number); return new Date(a, b - 1, c); };
const today = () => ds(new Date());
const dayDiff = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
const addDays = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ds(d); };
const monday = s => addDays(s, -((pd(s).getDay() + 6) % 7));
const fmt = n => Number(n).toLocaleString('tr-TR', { maximumFractionDigits: 0 });
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { const n = parseFloat(String(v).replace(',', '.')); return isNaN(n) ? undefined : n; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const shortDate = s => { const d = pd(s); return d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3); };
function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 1900); }

/* ---------- veritabanı (IndexedDB) ---------- */
let db;
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('fuatpano', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('days', { keyPath: 'date' });
      d.createObjectStore('expenses', { keyPath: 'id' });
      d.createObjectStore('meals', { keyPath: 'id' });
      d.createObjectStore('meta', { keyPath: 'k' });
    };
    r.onsuccess = () => { db = r.result; res(); };
    r.onerror = () => rej(r.error);
  });
}
function tx(store, mode, fn) {
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => res(r && r.result);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}
const dbAll = s => tx(s, 'readonly', o => o.getAll());
const dbPut = (s, v) => tx(s, 'readwrite', o => o.put(v));
const dbDel = (s, k) => tx(s, 'readwrite', o => o.delete(k));
const dbClear = s => tx(s, 'readwrite', o => o.clear());

let C = { days: {}, exp: [], meals: [], meta: {} };
async function loadAll() {
  const [days, exp, meals, meta] = await Promise.all([dbAll('days'), dbAll('expenses'), dbAll('meals'), dbAll('meta')]);
  C.days = {}; days.forEach(d => C.days[d.date] = d);
  C.exp = exp; C.meals = meals;
  C.meta = {}; meta.forEach(m => C.meta[m.k] = m.v);
}
const cats = () => C.meta.cats && C.meta.cats.length ? C.meta.cats : DEF_CATS;
const setMeta = async (k, v) => { C.meta[k] = v; await dbPut('meta', { k, v }); };

/* ---------- fotoğraf ---------- */
function compress(file, max = 1024, q = 0.72) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => { URL.revokeObjectURL(url); b ? res(b) : rej(new Error('blob')); }, 'image/jpeg', q);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('img')); };
    img.src = url;
  });
}
const blobToDataURL = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
const dataURLToBlob = u => fetch(u).then(r => r.blob());
let urls = [];
function fillThumbs() {
  urls.forEach(u => URL.revokeObjectURL(u)); urls = [];
  document.querySelectorAll('img[data-mid]').forEach(im => {
    const m = C.meals.find(x => x.id === im.dataset.mid);
    if (m && m.photo) { const u = URL.createObjectURL(m.photo); urls.push(u); im.src = u; im.onclick = () => lightbox(u); }
  });
}
function lightbox(u) {
  const l = $('lightbox'); l.innerHTML = '<img src="' + u + '">'; l.classList.add('on');
  l.onclick = () => { l.classList.remove('on'); l.innerHTML = ''; };
}

/* ---------- hedef ve istatistik ---------- */
function targetAt(s, T) {
  const f = Math.min(1, Math.max(0, dayDiff(START.date, s) / dayDiff(START.date, END)));
  return START.w - (START.w - T) * f;
}
const allWeights = () => Object.values(C.days).filter(l => l.w).sort((a, b) => a.date < b.date ? -1 : 1).map(l => [l.date, l.w]);
function rangeStats(a, b) {
  const inR = d => d >= a && d <= b;
  const days = Object.values(C.days).filter(l => inR(l.date)).sort((x, y) => x.date < y.date ? -1 : 1);
  let eng = 0, posts = 0, desk = 0, walk = 0; const ws = [], en = [];
  days.forEach(l => {
    eng += l.eng || 0; posts += l.posts || 0;
    if ((l.desk || 0) >= 4) desk++;
    if ((l.walk || 0) >= 30) walk++;
    if (l.w) ws.push(l.w);
    if (l.energy) en.push(l.energy);
  });
  const exp = C.exp.filter(e => inR(e.date));
  const byCat = {}; let spent = 0;
  exp.forEach(e => { byCat[e.cat] = (byCat[e.cat] || 0) + e.amount; spent += e.amount; });
  const meals = C.meals.filter(m => inR(m.date));
  return { days, eng, posts, desk, walk, ws, en, exp, byCat, spent, meals, photos: meals.filter(m => m.photo).length };
}
const avg = a => a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : '-';
const goalBar = (label, v, g, unit) => {
  const p = Math.min(100, Math.round(v / g * 100));
  return `<div class="gl"><span>${label}</span><span>${v}/${g} ${unit}</span></div><div class="bar"><i style="width:${p}%"></i></div>`;
};
function weekGoalsHTML(s) {
  const m = monday(s), st = rangeStats(m, addDays(m, 6));
  return goalBar('İngilizce', st.eng, GOAL.eng, 'dk') + goalBar('İçerik', st.posts, GOAL.posts, 'adet') +
    goalBar('Masada çalışılan gün (4 saat+)', st.desk, GOAL.desk, 'gün') + goalBar('Yürüyüş günü (30 dk+)', st.walk, GOAL.walk, 'gün') +
    goalBar('Tartılma', st.ws.length, GOAL.weigh, 'kez');
}
function catBars(byCat, spent) {
  const rows = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return '<div class="mut">Henüz harcama yok.</div>';
  const mx = rows[0][1];
  return rows.map(([c, v]) => `<div class="gl"><span>${esc(c)}</span><span>${fmt(v)} ฿ · %${Math.round(v / spent * 100)}</span></div><div class="bar"><i style="width:${Math.round(v / mx * 100)}%"></i></div>`).join('');
}

/* ---------- görünümler ---------- */
const ui = { tab: 'today', date: today(), expMonth: today().slice(0, 7), expCat: null, mealDate: today(), rep: 'week', repAnchor: today() };

function backupBanner() {
  const lb = C.meta.lastBackup;
  if (lb && dayDiff(lb, today()) <= 7) return '';
  return `<div class="banner">${lb ? 'Son yedeğin ' + dayDiff(lb, today()) + ' gün önce.' : 'Henüz hiç yedek almadın.'} Telefon verileri silerse geri dönüşü olmaz. <button class="s" id="bnr" style="margin-top:6px">Şimdi yedek al</button></div>`;
}
function bindBanner() { const b = $('bnr'); if (b) b.onclick = exportData; }

function viewToday() {
  const d = ui.date, l = C.days[d] || {};
  const w = allWeights(), last = w.length ? w[w.length - 1][1] : START.w;
  const tgt = targetAt(today(), T1), ahead = tgt - last;
  const wk = Math.max(1, Math.floor(dayDiff(START.date, monday(today())) / 7) + 1);
  $('view').innerHTML = `${backupBanner()}
  <div class="g3">
    <div class="card"><div class="mut">Kilo</div><div class="big">${last.toFixed(1)}</div><div class="mut">${last <= START.w ? (START.w - last).toFixed(1) + ' kg verdin' : (last - START.w).toFixed(1) + ' kg fazla'}</div></div>
    <div class="card"><div class="mut">140'a kalan</div><div class="big">${Math.max(0, last - T1).toFixed(1)}</div><div class="mut">${ahead >= 0 ? ahead.toFixed(1) + ' kg önde' : Math.abs(ahead).toFixed(1) + ' kg geride'}</div></div>
    <div class="card"><div class="mut">Hafta</div><div class="big">${wk}</div><div class="mut">/ 55</div></div>
  </div>
  <div class="card"><h2>Günlük giriş</h2>
    <label>Tarih</label><input type="date" id="f_date" value="${d}">
    <div class="row"><div><label>Kilo (kg)</label><input id="f_w" inputmode="decimal" value="${l.w ?? ''}" placeholder="192.9"></div>
    <div><label>İngilizce (dk)</label><input id="f_eng" inputmode="numeric" value="${l.eng ?? ''}" placeholder="30"></div></div>
    <div class="row"><div><label>Masada çalışma (saat)</label><input id="f_desk" inputmode="decimal" value="${l.desk ?? ''}" placeholder="4"></div>
    <div><label>Yürüyüş (dk)</label><input id="f_walk" inputmode="numeric" value="${l.walk ?? ''}" placeholder="30"></div></div>
    <div class="row"><div><label>Paylaşılan içerik</label><input id="f_posts" inputmode="numeric" value="${l.posts ?? ''}" placeholder="0"></div>
    <div><label>Enerji (1-5)</label><select id="f_energy"><option value="">-</option>${[1, 2, 3, 4, 5].map(n => `<option ${l.energy === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div></div>
    <label>Not</label><textarea id="f_note" placeholder="Bugün nasıldı?">${esc(l.note || '')}</textarea>
    <div class="btns"><button class="b" id="save">Kaydet</button></div>
  </div>
  <div class="card"><h2>Bu haftanın hedefleri</h2>${weekGoalsHTML(d)}</div>`;
  bindBanner();
  $('f_date').onchange = e => { ui.date = e.target.value || today(); render(); };
  $('save').onclick = async () => {
    const rec = { date: ui.date, w: num($('f_w').value), eng: num($('f_eng').value), desk: num($('f_desk').value), walk: num($('f_walk').value), posts: num($('f_posts').value), energy: num($('f_energy').value), note: $('f_note').value };
    await dbPut('days', rec); await loadAll(); toast('Kaydedildi ✓'); render();
  };
}

function viewExp() {
  const m = ui.expMonth, a = m + '-01', b = m + '-31';
  const st = rangeStats(a, b);
  const cs = cats(); if (!ui.expCat || !cs.includes(ui.expCat)) ui.expCat = cs[0];
  const budget = C.meta.budget;
  const items = st.exp.slice().sort((x, y) => x.date < y.date ? 1 : x.date > y.date ? -1 : (y.ts || 0) - (x.ts || 0));
  const [yy, mm] = m.split('-').map(Number);
  $('view').innerHTML = `
  <div class="card"><h2>Harcama ekle</h2>
    <div class="row"><div><label>Tutar (฿)</label><input id="e_amt" inputmode="decimal" placeholder="150"></div>
    <div><label>Tarih</label><input type="date" id="e_date" value="${today()}"></div></div>
    <label>Etiket</label>
    <div class="chips">${cs.map(c => `<button class="chip ${c === ui.expCat ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <label>Not (isteğe bağlı)</label><input id="e_note" placeholder="7-Eleven, su ve atıştırmalık">
    <div class="btns"><button class="b" id="e_save">Ekle</button></div>
  </div>
  <div class="nav"><button id="mp">‹</button><b>${MONTHS[mm - 1]} ${yy}</b><button id="mn">›</button></div>
  <div class="card"><div class="mut">Toplam</div><div class="big">${fmt(st.spent)} ฿</div>
    ${budget ? `<div class="bar ${st.spent > budget ? 'w' : ''}" style="margin-top:8px"><i style="width:${Math.min(100, Math.round(st.spent / budget * 100))}%"></i></div><div class="mut">Aylık bütçe ${fmt(budget)} ฿ · ${st.spent > budget ? fmt(st.spent - budget) + ' ฿ aştın' : fmt(budget - st.spent) + ' ฿ kaldı'}</div>` : '<div class="mut" style="margin-top:6px">Bütçe belirlemek için Plan sekmesine bak.</div>'}
  </div>
  <div class="card"><h2>Etiketlere göre</h2>${catBars(st.byCat, st.spent)}</div>
  <div class="card"><h2>Kayıtlar (${items.length})</h2>
    ${items.length ? items.map(e => `<div class="li"><div class="t"><b>${esc(e.cat)}</b><div class="mut">${shortDate(e.date)}${e.note ? ' · ' + esc(e.note) : ''}</div></div><div class="a">${fmt(e.amount)} ฿</div><button class="x" data-del="${e.id}" aria-label="Sil">×</button></div>`).join('') : '<div class="mut">Bu ay kayıt yok.</div>'}
  </div>`;
  document.querySelectorAll('.chip').forEach(c => c.onclick = () => { ui.expCat = c.dataset.c; document.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === c)); });
  $('mp').onclick = () => { ui.expMonth = shiftMonth(m, -1); render(); };
  $('mn').onclick = () => { ui.expMonth = shiftMonth(m, 1); render(); };
  $('e_save').onclick = async () => {
    const amount = num($('e_amt').value);
    if (!amount || amount <= 0) { toast('Tutarı gir'); return; }
    const date = $('e_date').value || today();
    await dbPut('expenses', { id: uid(), ts: Date.now(), date, amount, cat: ui.expCat, note: $('e_note').value.trim() });
    ui.expMonth = date.slice(0, 7);
    await loadAll(); toast('Eklendi ✓'); render();
  };
  document.querySelectorAll('[data-del]').forEach(x => x.onclick = async () => {
    if (!confirm('Bu harcama silinsin mi?')) return;
    await dbDel('expenses', x.dataset.del); await loadAll(); render();
  });
}
function shiftMonth(m, n) { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + n, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); }

let pendingPhoto = null;
function viewFood() {
  pendingPhoto = null;
  const from = addDays(today(), -13);
  const ms = C.meals.filter(m => m.date >= from).sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : (b.ts || 0) - (a.ts || 0));
  const groups = {}; ms.forEach(m => (groups[m.date] = groups[m.date] || []).push(m));
  $('view').innerHTML = `
  <div class="card"><h2>Yemek ekle</h2>
    <div class="row"><div><label>Tarih</label><input type="date" id="m_date" value="${ui.mealDate}"></div>
    <div><label>Öğün</label><select id="m_type">${MEALS.map(x => `<option>${x}</option>`).join('')}</select></div></div>
    <label>Ne yedin?</label><textarea id="m_text" placeholder="300 g makarna, 200 g tavuk..."></textarea>
    <div class="row"><div><label>Kalori (isteğe bağlı)</label><input id="m_kcal" inputmode="numeric" placeholder="800"></div>
    <div><label>Fotoğraf</label><input type="file" id="m_photo" accept="image/*"></div></div>
    <img id="m_prev" class="pv" style="display:none">
    <div class="btns"><button class="b" id="m_save">Ekle</button></div>
  </div>
  <div class="card"><h2>Son 14 gün</h2>
    ${Object.keys(groups).length ? Object.keys(groups).map(d => `<div class="mut" style="margin-top:8px"><b>${shortDate(d)}</b></div>` + groups[d].map(m => `<div class="li">${m.photo ? `<img class="th" data-mid="${m.id}">` : ''}<div class="t"><b>${esc(m.type)}</b>${m.kcal ? ' · ' + m.kcal + ' kcal' : ''}<div class="mut">${esc(m.text || '')}</div></div><button class="x" data-del="${m.id}" aria-label="Sil">×</button></div>`).join('')).join('') : '<div class="mut">Henüz yemek kaydı yok.</div>'}
  </div>`;
  fillThumbs();
  $('m_date').onchange = e => { ui.mealDate = e.target.value || today(); };
  $('m_photo').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { pendingPhoto = await compress(f); const pv = $('m_prev'); pv.src = URL.createObjectURL(pendingPhoto); pv.style.display = 'block'; }
    catch (x) { toast('Fotoğraf okunamadı'); }
  };
  $('m_save').onclick = async () => {
    const text = $('m_text').value.trim();
    if (!text && !pendingPhoto) { toast('Yemeği yaz ya da fotoğraf ekle'); return; }
    await dbPut('meals', { id: uid(), ts: Date.now(), date: $('m_date').value || today(), type: $('m_type').value, text, kcal: num($('m_kcal').value), photo: pendingPhoto || null });
    await loadAll(); toast('Eklendi ✓'); render();
  };
  document.querySelectorAll('[data-del]').forEach(x => x.onclick = async () => {
    if (!confirm('Bu yemek kaydı silinsin mi?')) return;
    await dbDel('meals', x.dataset.del); await loadAll(); render();
  });
}

function repRange() {
  if (ui.rep === 'week') { const a = monday(ui.repAnchor); return [a, addDays(a, 6), shortDate(a) + ' – ' + shortDate(addDays(a, 6))]; }
  const m = ui.repAnchor.slice(0, 7), [y, mo] = m.split('-').map(Number);
  return [m + '-01', m + '-31', MONTHS[mo - 1] + ' ' + y];
}
function reportText() {
  const [a, b, label] = repRange(), st = rangeStats(a, b);
  const ws = st.ws.length ? st.ws[0] + ' → ' + st.ws[st.ws.length - 1] + ' kg (' + st.ws.length + ' tartılma)' : 'ölçüm yok';
  const cat = Object.entries(st.byCat).sort((x, y) => y[1] - x[1]).map(([c, v]) => '  ' + c + ': ' + fmt(v) + ' ฿').join('\n') || '  -';
  const food = st.meals.sort((x, y) => x.date < y.date ? -1 : 1).map(m => '  ' + m.date.slice(5) + ' ' + m.type + ': ' + (m.text || '(fotoğraf)') + (m.kcal ? ' (' + m.kcal + ' kcal)' : '')).join('\n') || '  -';
  const notes = st.days.filter(l => l.note).map(l => '  ' + l.date.slice(5) + ': ' + l.note).join('\n') || '  -';
  return `${ui.rep === 'week' ? 'HAFTALIK' : 'AYLIK'} ÖZET (${label})
Kilo: ${ws}
İngilizce: ${st.eng} dk${ui.rep === 'week' ? ' (hedef ' + GOAL.eng + ')' : ''}
İçerik: ${st.posts}${ui.rep === 'week' ? ' (hedef ' + GOAL.posts + ')' : ''}
Masada çalışılan gün: ${st.desk} · Yürüyüş günü: ${st.walk}
Ortalama enerji: ${avg(st.en)}/5
Harcama: ${fmt(st.spent)} ฿
${cat}
Yemekler (${st.meals.length} kayıt, ${st.photos} fotoğraf):
${food}
Notlar:
${notes}`;
}
function viewRep() {
  const [a, b, label] = repRange(), st = rangeStats(a, b);
  const ws = st.ws;
  $('view').innerHTML = `
  <div class="seg"><button data-r="week" class="${ui.rep === 'week' ? 'on' : ''}">Haftalık</button><button data-r="month" class="${ui.rep === 'month' ? 'on' : ''}">Aylık</button></div>
  <div class="nav"><button id="rp">‹</button><b>${label}</b><button id="rn">›</button></div>
  <div class="card"><h2>Gelişim</h2>
    <div class="li"><span>Kilo</span><b>${ws.length ? ws[0].toFixed(1) + ' → ' + ws[ws.length - 1].toFixed(1) + ' kg (' + (ws[ws.length - 1] - ws[0] > 0 ? '+' : '') + (ws[ws.length - 1] - ws[0]).toFixed(1) + ')' : 'ölçüm yok'}</b></div>
    <div class="li"><span>İngilizce</span><b>${st.eng} dk</b></div>
    <div class="li"><span>İçerik</span><b>${st.posts}</b></div>
    <div class="li"><span>Masada çalışılan gün</span><b>${st.desk}</b></div>
    <div class="li"><span>Yürüyüş günü</span><b>${st.walk}</b></div>
    <div class="li"><span>Ortalama enerji</span><b>${avg(st.en)}/5</b></div>
  </div>
  ${ui.rep === 'week' ? `<div class="card"><h2>Haftalık hedefler</h2>${weekGoalsHTML(a)}</div>` : ''}
  <div class="card"><h2>Harcama: ${fmt(st.spent)} ฿</h2>${catBars(st.byCat, st.spent)}</div>
  <div class="card"><h2>Yemek (${st.meals.length} kayıt)</h2>
    ${st.meals.length ? st.meals.sort((x, y) => x.date < y.date ? -1 : 1).map(m => `<div class="li">${m.photo ? `<img class="th" data-mid="${m.id}">` : ''}<div class="t"><b>${shortDate(m.date)} · ${esc(m.type)}</b>${m.kcal ? ' · ' + m.kcal + ' kcal' : ''}<div class="mut">${esc(m.text || '')}</div></div></div>`).join('') : '<div class="mut">Kayıt yok.</div>'}
  </div>
  <div class="btns"><button class="b" id="copy">Özeti kopyala (bana yapıştır)</button></div>`;
  fillThumbs();
  document.querySelectorAll('[data-r]').forEach(x => x.onclick = () => { ui.rep = x.dataset.r; render(); });
  const step = n => { ui.repAnchor = ui.rep === 'week' ? addDays(ui.repAnchor, 7 * n) : shiftMonth(ui.repAnchor.slice(0, 7), n) + '-01'; render(); };
  $('rp').onclick = () => step(-1); $('rn').onclick = () => step(1);
  $('copy').onclick = () => { const t = reportText(); navigator.clipboard.writeText(t).then(() => toast('Kopyalandı, bana yapıştır'), () => prompt('Kopyala:', t)); };
}

function chartSVG() {
  const W = 900, H = 260, m = { l: 40, r: 10, t: 10, b: 24 }, y0 = 125, y1 = 200;
  const X = s => m.l + (dayDiff(START.date, s) / dayDiff(START.date, END)) * (W - m.l - m.r);
  const Y = v => m.t + (1 - (v - y0) / (y1 - y0)) * (H - m.t - m.b);
  let g = '';
  for (let v = 130; v <= 200; v += 10) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="4" y="${Y(v) + 4}">${v}</text>`;
  for (let i = 0; i < 12; i += 2) g += `<text x="${X('2027-' + pad(i + 1) + '-01')}" y="${H - 6}">${MONTHS[i].slice(0, 3)}</text>`;
  g += `<line x1="${X(START.date)}" y1="${Y(START.w)}" x2="${X(END)}" y2="${Y(T1)}" stroke="var(--acc)" stroke-width="2"/>`;
  g += `<line x1="${X(START.date)}" y1="${Y(START.w)}" x2="${X(END)}" y2="${Y(T2)}" stroke="var(--acc2)" stroke-width="2" stroke-dasharray="5 4"/>`;
  const aw = allWeights().filter(p => p[0] >= START.date);
  const pts = aw.length && aw[0][0] === START.date ? aw : [[START.date, START.w], ...aw];
  if (pts.length > 1) g += `<polyline fill="none" stroke="var(--ink)" stroke-width="2" points="${pts.map(p => X(p[0]) + ',' + Y(p[1])).join(' ')}"/>`;
  pts.forEach(p => g += `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="4" fill="var(--ink)"/>`);
  return `<svg viewBox="0 0 ${W} ${H}" width="100%">${g}</svg>`;
}
function roadHTML() {
  const eng = ['A1+', 'A2 başlangıç', 'A2', 'A2+', 'B1 başlangıç', 'B1 (hedef)', 'B1', 'B1', 'B1+', 'B1+', 'B2 başlangıç', 'B2 (hedef)'];
  const biz = ['Portfolyoyu İngilizceye çevir', 'Global profil aç (LinkedIn, Upwork)', 'İlk 10 İngilizce teklif', 'İlk test projesi', 'Düzenli teklif ritmi', 'İlk global müşteri', 'Müşteri sayısını artır', 'İngilizce toplantı pratiği', 'İkinci müşteri', 'Gelirin yarısı global', 'Aile desteğini azalt', 'Aile desteği gereksiz (hedef)'];
  const nowM = new Date().getFullYear() === 2027 ? new Date().getMonth() : -1;
  let h = '<table><tr><th>Ay</th><th>Kilo</th><th>İngilizce</th><th>İş / gelir</th></tr>';
  for (let i = 0; i < 12; i++) h += `<tr class="${i === nowM ? 'now' : ''}"><td>${MONTHS[i]}</td><td>${targetAt(ds(new Date(2027, i + 1, 0)), T1).toFixed(0)} kg</td><td>${eng[i]}</td><td>${biz[i]}</td></tr>`;
  return h + '</table><div class="mut" style="margin-top:6px">Bu tablo öneridir, birlikte güncelleriz.</div>';
}

function viewPlan() {
  const cs = cats(), lb = C.meta.lastBackup;
  $('view').innerHTML = `${backupBanner()}
  <div class="card"><h2>Kilo yolu</h2>${chartSVG()}<div class="mut">Düz çizgi: 140 kg hedef yolu. Kesikli: 130 kg zorlayıcı hedef. Nokta: ölçümlerin.</div></div>
  <div class="card"><h2>Bu haftanın hedefleri</h2>${weekGoalsHTML(today())}</div>
  <div class="card"><h2>Günlük 30 dk İngilizce (ücretsiz)</h2><ul>
    <li><b>10 dk kelime:</b> Duolingo ya da Anki. Her gün aynı saatte.</li>
    <li><b>10 dk dinleme:</b> BBC Learning English "6 Minute English" (yazısıyla). Bir bölümü iki kez dinle.</li>
    <li><b>10 dk konuşma:</b> Bana İngilizce yaz, sesli oku, ben düzelteyim. Banka açma, müşteriyle tanışma gibi gerçek senaryolar.</li></ul>
    <div class="mut">Hafta sonu 20 dk gerçek pratik: kafede sipariş, markette soru.</div></div>
  <div class="card"><h2>İçerik fikri (taslak)</h2><ul>
    <li><b>Ana seri:</b> "Bangkok'ta 193 kg'dan yeniden başlıyorum."</li>
    <li><b>Haftada 3:</b> 1 uzun video (YouTube), 2 kısa (TikTok ve Instagram, aynı çekim).</li>
    <li><b>Sonra:</b> İngilizce altyazı, uluslararası izleyici.</li></ul></div>
  <div class="card"><h2>2027 yol haritası</h2>${roadHTML()}</div>
  <div class="card"><h2>Ayarlar</h2>
    <label>Aylık harcama bütçesi (฿)</label><input id="s_budget" inputmode="numeric" value="${C.meta.budget ?? ''}" placeholder="örn. 12000">
    <label>Harcama etiketleri</label>
    <div class="chips">${cs.map(c => `<button class="chip" data-rm="${esc(c)}">${esc(c)} ×</button>`).join('')}</div>
    <div class="row"><input id="s_cat" placeholder="Yeni etiket"><button class="s" id="s_add">Etiket ekle</button></div>
    <div class="mut" style="margin-top:6px">Bir etiketi silmek eski kayıtları silmez.</div>
  </div>
  <div class="card"><h2>Yedek</h2>
    <div class="mut">Veriler bu telefonda durur. Son yedek: ${lb ? lb + ' (' + dayDiff(lb, today()) + ' gün önce)' : 'yok'}. Haftada bir yedek al ve dosyayı Dosyalar'a ya da iCloud'a kaydet.</div>
    <div class="btns"><button class="b" id="exp">Yedek al</button><button class="s" id="imp">Yedeği yükle</button></div>
    <input type="file" id="impf" accept=".json,application/json" style="display:none">
  </div>`;
  bindBanner();
  $('s_budget').onchange = async e => { await setMeta('budget', num(e.target.value)); toast('Bütçe kaydedildi'); };
  $('s_add').onclick = async () => {
    const v = $('s_cat').value.trim(); if (!v) return;
    if (!cs.includes(v)) await setMeta('cats', [...cs, v]); render();
  };
  document.querySelectorAll('[data-rm]').forEach(x => x.onclick = async () => {
    if (cs.length <= 1) return;
    await setMeta('cats', cs.filter(c => c !== x.dataset.rm)); render();
  });
  $('exp').onclick = exportData;
  $('imp').onclick = () => $('impf').click();
  $('impf').onchange = e => { const f = e.target.files[0]; if (f) importData(f); };
}

/* ---------- yedek ---------- */
async function exportData() {
  const meals = await Promise.all(C.meals.map(async m => ({ ...m, photo: m.photo ? await blobToDataURL(m.photo) : null })));
  const data = { v: 1, exportedAt: new Date().toISOString(), days: Object.values(C.days), expenses: C.exp, meals, meta: Object.entries(C.meta).map(([k, v]) => ({ k, v })) };
  const file = new File([JSON.stringify(data)], 'fuat-pano-yedek-' + today() + '.json', { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) { return; }
  } else {
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  }
  await setMeta('lastBackup', today()); toast('Yedek alındı ✓'); render();
}
async function importData(f) {
  try {
    const d = JSON.parse(await f.text());
    if (!d.days || !d.expenses || !d.meals) throw new Error('format');
    if (!confirm('Mevcut tüm veriler yedekle değiştirilecek. Devam edilsin mi?')) return;
    await Promise.all(['days', 'expenses', 'meals', 'meta'].map(dbClear));
    for (const x of d.days) await dbPut('days', x);
    for (const x of d.expenses) await dbPut('expenses', x);
    for (const x of d.meals) await dbPut('meals', { ...x, photo: x.photo ? await dataURLToBlob(x.photo) : null });
    for (const x of (d.meta || [])) await dbPut('meta', x);
    await loadAll(); toast('Yedek yüklendi ✓'); render();
  } catch (e) { toast('Dosya okunamadı'); }
}

/* ---------- çerçeve ---------- */
const TITLES = { today: 'Bugün', exp: 'Harcama', food: 'Yemek', rep: 'Rapor', plan: 'Plan' };
function render() {
  const d = new Date();
  $('hd').innerHTML = `<h1>${TITLES[ui.tab]}</h1><div class="d">${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}</div>`;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === ui.tab));
  ({ today: viewToday, exp: viewExp, food: viewFood, rep: viewRep, plan: viewPlan })[ui.tab]();
}
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => { ui.tab = b.dataset.t; render(); window.scrollTo(0, 0); });

(async function init() {
  try {
    await openDB(); await loadAll();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
    render();
  } catch (e) {
    $('view').innerHTML = '<div class="card"><h2>Veritabanı açılamadı</h2><div class="mut">Gizli sekmede değilsin, değil mi? Safari\'de normal sekmede aç.</div></div>';
  }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('./sw.js').catch(() => { });
})();
