const PILLARS = [
  ['dashboard', '🌷', 'Dashboard'], ['academico', '📚', 'Académico', 2], ['saude', '🩷', 'Saúde', 3],
  ['financas', '💰', 'Finanças', 3], ['pessoal', '💌', 'Vida Pessoal', 3], ['habitos', '🌱', 'Hábitos', 4],
  ['organizacao', '🗓️', 'Organização', 4], ['viagens', '✈️', 'Viagens', 4]
];
const CATEGORIES = { geral: 'Geral', pessoal: 'Pessoal', academico: 'Académico', saude: 'Saúde', viagem: 'Viagem' };
const COLORS = { geral: '#C57676', pessoal: '#FFB7BF', academico: '#7FA3B3', saude: '#923E3E', viagem: '#C3DCE0' };
const WEEKDAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

const $ = (sel, root = document) => root.querySelector(sel);
const view = $('#view'), dialog = $('#dialog');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
// Datas guardadas como AAAA-MM-DD em hora local (nunca em UTC).
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const pt = s => s.split('-').reverse().join('/');
const weekday = d => (d.getDay() + 6) % 7; // 0 = segunda-feira
let shownMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let today = iso(new Date());

function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 3000);
}
const fail = error => { console.error(error); toast('Erro: não foi possível guardar ou ler os dados.'); };
window.addEventListener('unhandledrejection', e => fail(e.reason));

/* ---------- Menu e navegação ---------- */
$('#menu').innerHTML = '<button id="closeMenu">✕ Fechar menu</button>' +
  PILLARS.map(([id, icon, name]) => `<a href="#${id}"><span aria-hidden="true">${icon}</span>${name}</a>`).join('');

function setMenu(open) {
  document.body.classList.toggle('open', open);
  $('#menuBtn').setAttribute('aria-expanded', open);
}
$('#menuBtn').onclick = () => setMenu(!document.body.classList.contains('open'));
$('#closeMenu').onclick = $('#backdrop').onclick = () => setMenu(false);
$('#menu').addEventListener('click', e => { if (e.target.closest('a') && innerWidth < 900) setMenu(false); });

async function render() {
  const route = PILLARS.find(p => p[0] === location.hash.slice(1)) || PILLARS[0];
  document.querySelectorAll('#menu a').forEach(a =>
    a.setAttribute('aria-current', a.hash === '#' + route[0] ? 'page' : 'false'));
  await materialize();
  if (route[0] === 'academico') return renderAcademic();
  if (PILLAR_PAGES[route[0]]) return renderPillar(route[0]);
  if (route[0] !== 'dashboard') {
    view.innerHTML = `<section class="card soon"><div class="flower">✿</div><h2>${route[2]}</h2>
      <p>Este pilar ainda não está construído. Chega na Fase ${route[3]}.</p></section>`;
    return;
  }
  await renderDashboard();
}

/* ---------- Dashboard ---------- */
async function renderDashboard() {
  view.innerHTML = `
    <h2 class="date" id="date"></h2>
    ${exportButton('dashboard', 'home')}
    <div class="grid">
      <div class="col">
        <section class="card calendar" id="calendar"></section>
        <section class="card" id="upcoming"></section>
      </div>
      <div class="col">
        <section class="card" id="habits"></section>
        <section class="card notepad" id="notes"></section>
      </div>
    </div>`;
  renderDate();
  renderCalendar();
  await Promise.all([renderUpcoming(), renderHabits(), renderNotes()]);
}

function renderDate() {
  const text = new Intl.DateTimeFormat('pt-PT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  $('#date').textContent = text[0].toUpperCase() + text.slice(1);
}

function renderCalendar() {
  const box = $('#calendar'), y = shownMonth.getFullYear(), m = shownMonth.getMonth();
  const title = new Intl.DateTimeFormat('pt-PT', { month: 'long', year: 'numeric' }).format(shownMonth);
  let cells = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map(l => `<b>${l}</b>`).join('');
  cells += '<span></span>'.repeat(weekday(shownMonth));
  for (let d = 1; d <= new Date(y, m + 1, 0).getDate(); d++) {
    const date = iso(new Date(y, m, d));
    cells += `<button data-date="${date}" class="${date === today ? 'today' : ''}" aria-label="Novo compromisso em ${pt(date)}">${d}</button>`;
  }
  box.innerHTML = `<div class="card-head">
      <button class="icon-btn" data-step="-1" aria-label="Mês anterior">‹</button>
      <h2>${title}</h2>
      <button class="icon-btn" data-step="1" aria-label="Mês seguinte">›</button>
    </div><div class="days">${cells}</div>`;
  box.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.step) { shownMonth = new Date(y, m + Number(b.dataset.step), 1); renderCalendar(); }
    else openDay(b.dataset.date).catch(fail);
  };
}

// Tocar num dia: lista os compromissos desse dia (sem texto dentro do calendário).
const agendaRow = (e, i) => `<li class="item"><button class="main event" data-open="${i}" style="border-left-color:${COLORS[e.category] || COLORS.geral}">
  ${esc(e.title)}<small>${pt(e.date)}${e.time ? ' · ' + esc(e.time) : ''} · ${esc(e.label)}</small></button></li>`;

async function openDay(date) {
  const list = await agenda(date, date);
  if (!list.length) return eventForm({ date });
  dialog.innerHTML = `<h2>${pt(date)}</h2><ul>${list.map(agendaRow).join('')}</ul>
    <div class="row"><button class="primary" data-new>+ Novo</button><button data-close>Fechar</button></div>`;
  dialog.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    dialog.onclick = null;
    dialog.close();
    if (b.dataset.open) list[b.dataset.open].open();
    else if ('new' in b.dataset) eventForm({ date });
  };
  dialog.showModal();
}

async function renderUpcoming() {
  const list = await agenda(today, addDays(today, 6));
  const box = $('#upcoming');
  if (!box) return;
  box.innerHTML = `<div class="card-head"><h2>Próximos 7 dias</h2><button class="soft" data-new>+ Novo</button></div>` +
    (list.length ? `<ul>${list.map(agendaRow).join('')}</ul>` : '<p class="empty">Sem compromissos para os próximos sete dias.</p>');
  box.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.open) list[b.dataset.open].open();
    else eventForm({ date: today });
  };
}

/* ---------- Hábitos ---------- */
function isDue(habit, date) {
  if (habit.frequency === 'weekdays') return habit.days.includes(weekday(date));
  if (habit.frequency === 'monthdays') return habit.days.includes(date.getDate());
  return true;
}

async function renderHabits() {
  const [habits, logs] = await Promise.all([DB.byType('habit'), DB.byType('habitLog')]);
  const box = $('#habits');
  if (!box) return;
  const done = new Set(logs.filter(l => l.date === today).map(l => l.habitId));
  const due = habits.filter(h => isDue(h, new Date())).sort((a, b) => a.name.localeCompare(b.name, 'pt'));
  const others = habits.filter(h => !due.includes(h));
  const row = (h, isToday) => `<li class="item">
    ${isToday ? `<button class="check" style="--c:${esc(h.color)}" data-toggle="${esc(h.id)}" aria-pressed="${done.has(h.id)}" aria-label="Concluir ${esc(h.name)}">${done.has(h.id) ? '✓' : ''}</button>` : ''}
    <span class="main">${esc(h.name)}${h.category ? `<small>${esc(h.category)}</small>` : ''}</span>
    <button class="icon-btn" data-edit="${esc(h.id)}" aria-label="Editar ${esc(h.name)}">✎</button></li>`;
  box.innerHTML = `<div class="card-head"><h2>Hábitos de hoje</h2><button class="soft" data-new>+ Novo</button></div>` +
    (due.length ? `<ul>${due.map(h => row(h, true)).join('')}</ul>` : '<p class="empty">Sem hábitos programados para hoje.</p>') +
    (others.length ? `<details><summary style="min-height:48px;padding-top:12px">Hábitos de outros dias (${others.length})</summary><ul>${others.map(h => row(h, false)).join('')}</ul></details>` : '');
  box.onclick = async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('new' in b.dataset) return habitForm();
    if (b.dataset.toggle) {
      b.disabled = true;
      const id = `log:${b.dataset.toggle}:${today}`; // id único: nunca há duplicados
      if (await DB.get(id)) await DB.remove(id);
      else await DB.put({ id, type: 'habitLog', habitId: b.dataset.toggle, date: today });
      await renderHabits();
    } else habitForm(habits.find(h => h.id === b.dataset.edit));
  };
}

/* ---------- Notas rápidas (gravação automática) ---------- */
const pending = new Map();
async function flush(id) {
  const job = pending.get(id);
  if (!job) return;
  clearTimeout(job.timer);
  pending.delete(id);
  await DB.put(job.note);
  const status = document.querySelector(`[data-status="${CSS.escape(id)}"]`);
  if (status) status.textContent = 'Guardado ✓';
}
const flushAll = () => Promise.all([...pending.keys()].map(flush));
document.addEventListener('visibilitychange', () => { if (document.hidden) flushAll(); });
window.addEventListener('pagehide', flushAll);

async function renderNotes() {
  await flushAll();
  const notes = (await DB.byType('note')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const box = $('#notes');
  if (!box) return;
  box.innerHTML = `<div class="card-head"><h2>Notas rápidas</h2><button class="soft" data-new>+ Nova</button></div>` +
    (notes.length ? `<ul>${notes.map(n => `<li class="note" data-id="${esc(n.id)}">
      ${n.title ? `<b>${esc(n.title)}</b>` : ''}<textarea aria-label="Nota" placeholder="Escreve aqui…">${esc(n.text)}</textarea>
      <div class="row"><small>${pt(iso(new Date(n.createdAt)))} · <span data-status="${esc(n.id)}">Guardado ✓</span></small>
      <button class="danger" data-delete>Eliminar</button></div></li>`).join('')}</ul>`
      : '<p class="empty">O teu bloco de notas está em branco.</p>');
  box.oninput = e => {
    const id = e.target.closest('.note').dataset.id;
    const note = { ...notes.find(n => n.id === id), text: e.target.value };
    clearTimeout(pending.get(id)?.timer);
    pending.set(id, { note, timer: setTimeout(() => flush(id).catch(fail), 400) });
    notes[notes.findIndex(n => n.id === id)] = note;
    $(`[data-status="${CSS.escape(id)}"]`, box).textContent = 'A guardar…';
  };
  box.onclick = async e => {
    if (e.target.closest('[data-new]')) {
      const note = { id: DB.newId(), type: 'note', text: '', createdAt: new Date().toISOString() };
      await DB.put(note);
      await renderNotes();
      $(`.note[data-id="${note.id}"] textarea`)?.focus();
    } else if (e.target.closest('[data-delete]')) {
      const id = e.target.closest('.note').dataset.id;
      if (!confirm('Eliminar esta nota?')) return;
      await flush(id);
      await DB.remove(id);
      await renderNotes();
      toast('Nota eliminada.');
    }
  };
}

/* ---------- Formulários ---------- */
function openForm(title, fields, onSave, onDelete) {
  dialog.innerHTML = `<form><h2>${title}</h2>${fields}<div class="row">
    <button class="primary">Guardar</button><button type="button" data-cancel>Cancelar</button>
    ${onDelete ? '<button type="button" class="danger" data-delete>Eliminar</button>' : ''}</div></form>`;
  const form = $('form', dialog);
  form.onsubmit = async e => {
    e.preventDefault();
    try {
      if (await onSave(new FormData(form)) === false) return;
      dialog.close(); await render(); toast('Guardado.');
    } catch (error) { fail(error); }
  };
  $('[data-cancel]', form).onclick = () => dialog.close();
  if (onDelete) $('[data-delete]', form).onclick = async () => {
    if (await onDelete() === false) return;
    dialog.close(); await render(); toast('Eliminado.');
  };
  dialog.showModal();
}

function eventForm(ev) {
  openForm(ev.id ? 'Editar compromisso' : 'Novo compromisso', `
    <label>Nome<input name="title" required maxlength="120" value="${esc(ev.title)}"></label>
    <label>Data<input type="date" name="date" required value="${esc(ev.date)}"></label>
    <label>Hora (opcional)<input type="time" name="time" value="${esc(ev.time)}"></label>
    <label>Categoria<select name="category">${Object.entries(CATEGORIES).map(([k, v]) =>
      `<option value="${k}" ${k === ev.category ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <label>Local (opcional)<input name="place" maxlength="120" value="${esc(ev.place)}"></label>
    <label>Observações<textarea class="field" name="notes" rows="3">${esc(ev.notes)}</textarea></label>`,
    async data => {
      const title = data.get('title').trim();
      if (!title) { toast('Escreve um nome.'); return false; }
      await DB.put({ ...ev, id: ev.id || DB.newId(), type: 'event', title, date: data.get('date'), time: data.get('time'), category: data.get('category'), place: data.get('place').trim(), notes: data.get('notes').trim() });
    },
    ev.id && (async () => {
      if (!confirm('Eliminar este compromisso?')) return false;
      await DB.remove(ev.id);
    }));
}

function habitForm(habit = {}) {
  const freq = habit.frequency || 'daily';
  openForm(habit.id ? 'Editar hábito' : 'Novo hábito', `
    <label>Nome<input name="name" required maxlength="80" value="${esc(habit.name)}"></label>
    <label>Categoria (opcional)<input name="category" maxlength="40" value="${esc(habit.category)}"></label>
    <label>Cor<input type="color" name="color" value="${esc(habit.color || '#923E3E')}"></label>
    <label>Frequência<select name="frequency">
      <option value="daily">Todos os dias</option><option value="weekdays">Dias da semana</option><option value="monthdays">Dias do mês</option></select></label>
    <div class="row weekdays" data-for="weekdays">${WEEKDAYS.map((d, i) =>
      `<label><input type="checkbox" name="weekday" value="${i}" ${freq === 'weekdays' && habit.days.includes(i) ? 'checked' : ''}>${d}</label>`).join('')}</div>
    <label data-for="monthdays">Dias do mês, separados por vírgulas<input name="monthdays" inputmode="decimal" placeholder="1, 15, 28" value="${freq === 'monthdays' ? esc(habit.days.join(', ')) : ''}"></label>`,
    async data => {
      const name = data.get('name').trim(), frequency = data.get('frequency');
      let days = [];
      if (frequency === 'weekdays') days = data.getAll('weekday').map(Number);
      if (frequency === 'monthdays') days = [...new Set(data.get('monthdays').split(/[^0-9]+/).map(Number).filter(n => n >= 1 && n <= 31))];
      if (!name) { toast('Escreve um nome.'); return false; }
      if (frequency !== 'daily' && !days.length) { toast('Escolhe pelo menos um dia.'); return false; }
      await DB.put({ ...habit, id: habit.id || DB.newId(), type: 'habit', name, category: data.get('category').trim(), color: data.get('color'), frequency, days });
    },
    habit.id && (async () => {
      if (!confirm('Eliminar este hábito e todo o seu histórico?')) return false;
      const logs = (await DB.byType('habitLog')).filter(l => l.habitId === habit.id);
      await DB.remove(habit.id, ...logs.map(l => l.id));
    }));
  const select = $('[name=frequency]', dialog);
  const sync = () => dialog.querySelectorAll('[data-for]').forEach(el => el.hidden = el.dataset.for !== select.value);
  select.value = freq; select.onchange = sync; sync();
}

/* ---------- Cópias de segurança ---------- */
const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isText = s => typeof s === 'string';
const VALID = {
  event: r => isText(r.title) && isDate(r.date),
  habit: r => isText(r.name) && /^#[0-9a-f]{6}$/i.test(r.color) && Array.isArray(r.days),
  habitLog: r => isText(r.habitId) && isDate(r.date),
  note: r => isText(r.text) && isText(r.createdAt) && !isNaN(Date.parse(r.createdAt)),
  course: r => isText(r.name) && isText(r.year) && /^#[0-9a-f]{6}$/i.test(r.color),
  assessment: r => isText(r.title) && isText(r.kind) && isDate(r.date),
  study: r => isDate(r.date),
  topic: r => isText(r.title) && isText(r.courseId),
  pomodoro: r => isDate(r.date) && Number.isFinite(r.minutes),
  project: r => isText(r.title),
  task: r => isText(r.title),
  planner: r => isDate(r.date) && Array.isArray(r.priorities),
  class: r => isText(r.name) && isDate(r.from) && isDate(r.to) && r.day >= 0 && r.day <= 6 && isText(r.start) && isText(r.end) && ['once', 'weekly', 'biweekly'].includes(r.freq),
  attendance: r => isDate(r.date) && isText(r.name) && ['pending', 'present', 'absent'].includes(r.status),
  workout: r => isText(r.sport) && isDate(r.date),
  sleep: r => isDate(r.date) && isText(r.bed) && isText(r.wake),
  expense: r => isDate(r.date) && Number.isInteger(r.amount) && isText(r.category),
  income: r => isDate(r.date) && Number.isInteger(r.amount) && isText(r.source),
  recurring: r => isText(r.name) && isDate(r.from) && Number.isInteger(r.amount) && Object.hasOwn(EVERY, r.every),
  budget: r => isText(r.month) && r.limits !== null && typeof r.limits === 'object',
  goal: r => isText(r.name) && Number.isInteger(r.target) && Array.isArray(r.entries) && r.entries.every(e => isDate(e.date) && Number.isInteger(e.amount)),
  person: r => isText(r.name),
  special: r => isText(r.title) && isDate(r.date),
  list: r => isText(r.name),
  listItem: r => isText(r.title) && isText(r.listId),
  book: r => isText(r.title) && isText(r.author) && [0, 1, 2, 3, 4, 5].includes(r.rating),
  trip: r => true,
  activity: r => isText(r.tripId),
  booking: r => isText(r.tripId) && isText(r.kind),
  spot: r => isText(r.tripId),
  packItem: r => isText(r.tripId),
  wallet: r => Number.isInteger(r.initial ?? r.base),
  meta: () => true
};

function parseBackup(text) {
  const data = JSON.parse(text);
  if (data?.app !== 'my-life-planner' || !Array.isArray(data.records)) throw new Error('formato');
  // Tipos desconhecidos (de fases futuras) são preservados.
  const ok = data.records.every(r => r && isText(r.id) && isText(r.type) && (!Object.hasOwn(VALID, r.type) || VALID[r.type](r)));
  if (!ok) throw new Error('registos');
  return data;
}

async function exportBackup() {
  await flushAll();
  const records = (await DB.all()).filter(r => r.type !== 'meta');
  const blob = new Blob([JSON.stringify({ app: 'my-life-planner', version: 1, exportedAt: new Date().toISOString(), records }, null, 2)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `my-life-planner-${today}.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  toast('Cópia criada. Confirma que está nas Transferências.');
}

const LABELS = { event: 'Compromissos', habit: 'Hábitos', habitLog: 'Dias de hábitos concluídos', note: 'Notas', course: 'Cadeiras',
  assessment: 'Avaliações', study: 'Sessões de estudo', topic: 'Matérias', pomodoro: 'Sessões Pomodoro', project: 'Trabalhos',
  task: 'Tarefas', planner: 'Daily Planners', class: 'Atividades do horário', attendance: 'Presenças e faltas',
  workout: 'Treinos', sleep: 'Registos de sono', expense: 'Despesas', income: 'Receitas', recurring: 'Pagamentos recorrentes', budget: 'Orçamentos',
  goal: 'Propósitos de dinheiro', wallet: 'Saldo', person: 'Pessoas', special: 'Datas especiais', list: 'Listas', listItem: 'Itens de listas', book: 'Livros',
  trip: 'Viagens', activity: 'Atividades de viagem', booking: 'Reservas', spot: 'Locais', packItem: 'Itens de checklist de viagem' };
const counts = records => Object.entries(LABELS).map(([type, label]) => `${label}: ${records.filter(r => r.type === type).length}`).join('<br>');

$('#settingsBtn').onclick = async () => {
  await flushAll();
  const meta = await DB.get('meta');
  const saved = meta ? new Date(meta.savedAt).toLocaleString('pt-PT', { hourCycle: 'h23' }) : 'ainda sem alterações';
  const persisted = await navigator.storage?.persisted?.();
  dialog.innerHTML = `<h2>Definições</h2>
    <p>Última alteração guardada: <b>${saved}</b><br>Armazenamento protegido pelo navegador: <b>${persisted ? 'sim' : 'não garantido'}</b></p>
    <p>Os dados ficam só neste navegador. Apagar os dados do Chrome apaga o planner: exporta cópias com regularidade.</p>
    <div class="row"><button class="primary" data-export>Exportar dados</button><button data-import>Importar dados</button><button data-close>Fechar</button></div>
    <input type="file" accept=".json,application/json" hidden><div id="preview"></div>`;
  const file = $('input[type=file]', dialog);
  $('[data-export]', dialog).onclick = () => exportBackup().catch(fail);
  $('[data-import]', dialog).onclick = () => file.click();
  $('[data-close]', dialog).onclick = () => dialog.close();
  file.onchange = async () => {
    const preview = $('#preview', dialog);
    try {
      const data = parseBackup(await file.files[0].text());
      preview.innerHTML = `<h3>Conteúdo da cópia</h3><p>Criada em ${esc(new Date(data.exportedAt).toLocaleString('pt-PT'))}<br>${counts(data.records)}</p>
        <button class="primary" data-restore>Substituir os dados atuais</button>`;
      $('[data-restore]', preview).onclick = async () => {
        if (!confirm('Substituir TODOS os dados atuais por esta cópia?')) return;
        try {
          await DB.replaceAll(data.records.filter(r => r.type !== 'meta'));
          dialog.close(); await render(); toast('Dados restaurados.');
        } catch (error) { fail(error); }
      };
    } catch { preview.innerHTML = '<p><b>Este ficheiro não é uma cópia válida. Nada foi alterado.</b></p>'; }
    file.value = '';
  };
  dialog.showModal();
};

/* ---------- Arranque ---------- */
// A data muda sozinha à meia-noite ou quando se regressa à aplicação.
function checkDay() {
  const now = iso(new Date());
  if (now === today) return;
  today = now;
  shownMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  render();
}
setInterval(checkDay, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDay(); });
window.addEventListener('hashchange', async () => { await flushAll(); await render(); });

if (innerWidth >= 900 && innerWidth > innerHeight) setMenu(true);
render().catch(fail);
navigator.storage?.persist?.();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(console.warn);
// Ao rodar o tablet para a vertical, o menu fecha para não tapar o conteúdo.
matchMedia('(min-width: 900px)').addEventListener('change', e => { if (!e.matches) setMenu(false); });
