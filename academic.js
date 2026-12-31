// Pilar Académico. Usa DB (db.js) e os utilitários de app.js.
const TABS = { cadeiras: 'Cadeiras', avaliacoes: 'Avaliações e trabalhos', materias: 'Matérias', pomodoro: 'Pomodoro',
  progresso: 'Progresso', planner: 'Daily Planner', horario: 'Horário' };
const KINDS = ['Frequência', 'Exame', 'Exame laboratorial', 'Trabalho', 'Entrega'];
const PRIORITIES = ['Alta', 'Média', 'Baixa'];
const CLASS_KINDS = ['Teórica', 'Teórico-prática', 'Prática', 'Laboratorial', 'Seminário', 'Outra'];
const FREQUENCIES = { once: 'Pontual', weekly: 'Semanal', biweekly: 'Quinzenal' };
const STATUS = { pending: 'Por confirmar', present: 'Presente', absent: 'Ausente' };
const LONG_DAYS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];

/* ---------- Datas e recorrência ---------- */
const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
const dayNumber = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const monday = s => addDays(s, -weekday(toDate(s)));
function occurs(c, date) {
  if (c.freq === 'once') return date === c.from;
  if (date < c.from || date > c.to || weekday(toDate(date)) !== c.day) return false;
  if (c.freq === 'weekly') return true;
  let ref = c.ref || c.from;
  ref = addDays(ref, (c.day - weekday(toDate(ref)) + 7) % 7);
  return (dayNumber(date) - dayNumber(ref)) % 14 === 0;
}

/* ---------- Agenda comum: derivada dos registos, sem cópias ---------- */
async function agenda(from, to, withTasks) {
  const [events, assessments, studies, projects, classes, courses, topics] = await Promise.all(
    ['event', 'assessment', 'study', 'project', 'class', 'course', 'topic'].map(t => DB.byType(t)));
  const courseName = id => courses.find(c => c.id === id)?.name;
  const items = [];
  const add = (date, time, title, category, label, open) => {
    if (date && date >= from && date <= to) items.push({ date, time: time || '', title, category, label, open });
  };
  events.forEach(e => add(e.date, e.time, e.title, e.category, CATEGORIES[e.category] || 'Geral', () => eventForm(e)));
  assessments.forEach(a => add(a.date, a.time, (a.done ? '✓ ' : '') + a.kind, 'academico',
    [assessmentName(a), courseName(a.courseId)].filter(Boolean).join(' · ') || 'Académico', () => assessmentForm(a)));
  studies.forEach(s => add(s.date, s.time, (s.done ? '✓ ' : '') + 'Estudo: ' + studyTitle(s, topics), 'academico',
    `Sessão de estudo · ${s.duration} min`, () => studyForm(s)));
  projects.forEach(p => add(p.date, '', (p.done ? '✓ ' : '') + p.title, 'academico', 'Prazo de trabalho', () => projectForm(p)));
  for (let date = from; date <= to; date = addDays(date, 1)) {
    classes.filter(c => occurs(c, date)).forEach(c => add(date, c.start, c.name, 'academico',
      [c.kind, c.room].filter(Boolean).join(' · '), () => attendanceDialog(c, date)));
  }
  await lifeAgenda(from, to, add);
  await planAgenda(from, to, add, withTasks);
  return items.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}

/* ---------- Formulários genéricos ---------- */
const field = (label, name, value, type = 'text', extra = '') =>
  `<label>${label}<input type="${type}" name="${name}" value="${esc(value)}" ${extra}></label>`;
const area = (label, name, value) => `<label>${label}<textarea class="field" name="${name}" rows="3">${esc(value)}</textarea></label>`;
const select = (label, name, options, value) => `<label>${label}<select name="${name}">${options.map(([k, v]) =>
  `<option value="${esc(k)}" ${String(k) === String(value ?? '') ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`;
const same = list => list.map(x => [x, x]);
const byName = (a, b) => a.name.localeCompare(b.name, 'pt');
async function courseSelect(value) {
  const courses = (await DB.byType('course')).sort(byName);
  return select('Cadeira', 'courseId', [['', 'Sem cadeira'], ...courses.map(c => [c.id, c.name])], value);
}
// Cria ou edita um registo a partir dos campos do formulário.
function recordForm(type, record, title, fields, { prepare, onDelete, confirmText } = {}) {
  openForm(record.id ? `Editar ${title}` : `Criar ${title}`, fields, async data => {
    const next = { ...record, id: record.id || DB.newId(), type };
    for (const [key, value] of data) next[key] = String(value).trim();
    if (prepare && await prepare(next, data) === false) return false;
    await DB.put(next);
  }, record.id && (async () => {
    if (!confirm(confirmText || 'Eliminar este registo?')) return false;
    if (onDelete) await onDelete(); else await DB.remove(record.id);
  }));
}
const needs = (ok, message) => ok ? true : (toast(message), false);

function courseForm(c = {}) {
  const y = new Date().getFullYear(), start = new Date().getMonth() >= 8 ? y : y - 1;
  recordForm('course', c, 'cadeira',
    field('Nome', 'name', c.name, 'text', 'required') +
    field('Ano letivo', 'year', c.year || `${start}/${start + 1}`, 'text', 'required') +
    select('Semestre', 'semester', [['1', '1.º semestre'], ['2', '2.º semestre'], ['A', 'Anual']], c.semester || '1') +
    field('Cor', 'color', c.color || '#7FA3B3', 'color'),
    { prepare: n => needs(n.name, 'Escreve um nome.'),
      confirmText: 'Eliminar esta cadeira e a respetiva lista de matérias? Avaliações, aulas e outros registos mantêm-se, sem cadeira.',
      onDelete: async () => DB.remove(c.id, ...(await DB.byType('topic')).filter(t => t.courseId === c.id).map(t => t.id)) });
}
// O nome só aparece se disser algo além do tipo.
const assessmentName = a => a.title && a.title !== a.kind ? a.title : '';
async function assessmentForm(a = {}) {
  recordForm('assessment', a, 'avaliação',
    select('Tipo', 'kind', same(KINDS.filter(k => k !== 'Trabalho' || a.kind === k)), a.kind) + await courseSelect(a.courseId) +
    field('Nome (opcional)', 'title', a.title) + field('Data', 'date', a.date, 'date', 'required') +
    field('Hora (opcional)', 'time', a.time, 'time'));
}
async function studyForm(s = {}) {
  const [courses, topics] = await Promise.all([DB.byType('course'), DB.byType('topic')]);
  const chosen = new Set(s.topicIds || []);
  const option = (t, sub) => `<label class="${sub ? 'sub' : ''}"><input type="checkbox" name="topic" value="${esc(t.id)}" ${chosen.has(t.id) ? 'checked' : ''}>${esc(t.title)}</label>`;
  const groups = courses.sort(byName).map(c => {
    const mine = topics.filter(t => t.courseId === c.id);
    return mine.length ? `<details ${mine.some(t => chosen.has(t.id)) || c.id === s.courseId ? 'open' : ''}><summary>${esc(c.name)}</summary>
      <div class="choices">${mine.filter(t => !t.parentId).map(t => option(t) + mine.filter(x => x.parentId === t.id).map(x => option(x, true)).join('')).join('')}</div></details>` : '';
  }).join('');
  recordForm('study', s, 'sessão de estudo',
    `<p><b>Conteúdo a estudar</b></p>${groups || '<p class="empty">Os tópicos que criares em «Matérias» aparecem aqui para escolher.</p>'}` +
    area('Outro conteúdo (escrever)', 'contents', s.contents) + await courseSelect(s.courseId) +
    field('Data', 'date', s.date || today, 'date', 'required') + field('Hora (opcional)', 'time', s.time, 'time') +
    field('Duração em minutos', 'duration', s.duration || 60, 'number', 'required min="1" max="1440"') +
    area('Objetivos da sessão', 'goals', s.goals),
    { prepare: (n, data) => {
        n.topicIds = data.getAll('topic'); delete n.topic;
        // Sem cadeira escolhida: usa a dos tópicos, se forem todos da mesma.
        const from = [...new Set(n.topicIds.map(id => topics.find(t => t.id === id)?.courseId))];
        if (!n.courseId && from.length === 1) n.courseId = from[0];
      } });
}
async function topicForm(t) {
  recordForm('topic', t, t.parentId ? 'subtópico' : 'tópico', field('Nome', 'title', t.title, 'text', 'required'), {
    prepare: n => needs(n.title, 'Escreve um nome.'),
    onDelete: async () => DB.remove(t.id, ...(await DB.byType('topic')).filter(x => x.parentId === t.id).map(x => x.id))
  });
}
async function projectForm(p = {}) {
  recordForm('project', p, 'trabalho',
    field('Nome', 'title', p.title, 'text', 'required') + await courseSelect(p.courseId) +
    select('Modalidade', 'mode', same(['Individual', 'Grupo']), p.mode) +
    field('Elementos do grupo (opcional)', 'members', p.members) + field('Prazo (opcional)', 'date', p.date, 'date'),
    { prepare: n => needs(n.title, 'Escreve um nome.'),
      confirmText: 'Eliminar este trabalho e as suas tarefas?',
      onDelete: async () => DB.remove(p.id, ...(await DB.byType('task')).filter(x => x.projectId === p.id).map(x => x.id)) });
}
async function taskForm(t = {}) {
  recordForm('task', t, 'tarefa',
    field('Tarefa', 'title', t.title, 'text', 'required') + await courseSelect(t.courseId) +
    field('Data (opcional)', 'date', t.date, 'date') + field('Hora (opcional)', 'time', t.time, 'time') +
    field('Categoria (opcional)', 'category', t.category),
    { prepare: n => needs(n.title, 'Escreve a tarefa.') });
}
function classForm(c = {}) {
  courseSelect(c.courseId).then(courses => {
    recordForm('class', c, 'atividade',
      field('Nome', 'name', c.name, 'text', 'required') + courses +
      select('Tipo de aula', 'kind', same(CLASS_KINDS), c.kind) +
      select('Frequência', 'freq', Object.entries(FREQUENCIES), c.freq || 'weekly') +
      `<div data-repeat>${select('Dia da semana', 'day', LONG_DAYS.map((d, i) => [i, d]), c.day ?? 0)}</div>` +
      field('Hora de início', 'start', c.start, 'time', 'required') + field('Hora de fim', 'end', c.end, 'time', 'required') +
      field('Sala ou local', 'room', c.room) +
      `<label><span data-from-label>Data de início</span><input type="date" name="from" required value="${esc(c.from || today)}"></label>` +
      `<div data-repeat>${field('Data de fim', 'to', c.to, 'date')}</div>` +
      `<div data-biweekly>${field('Data de referência (uma semana com aula; vazio = data de início)', 'ref', c.ref, 'date')}</div>` +
      select('Presença', 'mandatory', [['yes', 'Obrigatória'], ['no', 'Não obrigatória']], c.mandatory || 'yes'),
      { prepare: n => {
          n.day = n.freq === 'once' ? weekday(toDate(n.from)) : Number(n.day);
          if (n.freq === 'once') n.to = n.from;
          return needs(n.name, 'Escreve um nome.') && needs(n.end > n.start, 'A hora de fim tem de ser depois do início.') &&
            needs(n.to && n.to >= n.from, 'Indica uma data de fim igual ou posterior ao início.');
        },
        confirmText: 'Eliminar esta atividade do horário? As presenças já registadas ficam no histórico.' });
    const freq = $('[name=freq]', dialog);
    const sync = () => {
      dialog.querySelectorAll('[data-repeat]').forEach(el => el.hidden = freq.value === 'once');
      $('[data-biweekly]', dialog).hidden = freq.value !== 'biweekly';
      $('[data-from-label]', dialog).textContent = freq.value === 'once' ? 'Data' : 'Data de início';
    };
    freq.onchange = sync; sync();
  });
}

/* ---------- Presenças (uma por ocorrência) ---------- */
const attendanceId = (classId, date) => `att:${classId}:${date}`;
async function attendanceDialog(c, date) {
  const id = c.classId || c.id;
  const [saved, course] = await Promise.all([DB.get(attendanceId(id, date)), c.courseId ? DB.get(c.courseId) : null]);
  // Guarda uma fotografia da aula, para o histórico sobreviver a alterações no horário.
  let record = saved || { id: attendanceId(id, date), type: 'attendance', classId: id, date, status: 'pending', reason: '',
    name: c.name, kind: c.kind, start: c.start, courseId: c.courseId || '', courseName: course?.name || '', mandatory: c.mandatory };
  dialog.innerHTML = `<h2>${esc(record.name)}</h2><p>${LONG_DAYS[weekday(toDate(date))]}, ${pt(date)} · ${esc(record.start)}</p>
    <div class="row">${Object.entries(STATUS).map(([k, v]) => `<button data-status-value="${k}" aria-pressed="${record.status === k}">${v}</button>`).join('')}</div>
    <label data-reason ${record.status === 'absent' ? '' : 'hidden'}>Motivo da ausência<textarea class="field" rows="3">${esc(record.reason)}</textarea></label>
    <div class="row">${c.id && c.freq ? '<button data-edit>Editar atividade</button>' : ''}<button class="primary" data-done>Concluir</button></div>`;
  const reason = $('textarea', dialog);
  const save = async () => { await DB.put(record); };
  dialog.querySelectorAll('[data-status-value]').forEach(b => b.onclick = async () => {
    record = { ...record, status: b.dataset.statusValue };
    dialog.querySelectorAll('[data-status-value]').forEach(x => x.setAttribute('aria-pressed', x === b));
    $('[data-reason]', dialog).hidden = record.status !== 'absent';
    if (record.status === 'absent') reason.focus();
    await save();
  });
  reason.oninput = () => { record = { ...record, reason: reason.value }; queueSave(record); };
  $('[data-done]', dialog).onclick = () => dialog.close();
  const edit = $('[data-edit]', dialog);
  if (edit) edit.onclick = () => { dialog.close(); classForm(c); };
  dialog.onclose = async () => { dialog.onclose = null; await flushAll(); if (!dialog.open) await render(); };
  dialog.showModal();
}
function queueSave(record) {
  clearTimeout(pending.get(record.id)?.timer);
  pending.set(record.id, { note: record, timer: setTimeout(() => flush(record.id).catch(fail), 400) });
}

/* ---------- Página ---------- */
let tab = sessionStorage.getItem('tab') in TABS ? sessionStorage.getItem('tab') : 'cadeiras';
let plannerDate = null, weekStart = null;
const filters = { history: '', status: '' };

async function renderAcademic() {
  await flushAll();
  view.innerHTML = `<div class="tabs" role="tablist">${Object.entries(TABS).map(([k, v]) =>
    `<button role="tab" data-tab="${k}" aria-selected="${k === tab}">${v}</button>`).join('')}</div>${exportButton('academico', tab)}<div id="panel"></div>`;
  $('.tabs').onclick = e => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    tab = b.dataset.tab; sessionStorage.setItem('tab', tab); renderAcademic().catch(fail);
  };
  const panel = $('#panel');
  const courses = (await DB.byType('course')).sort(byName);
  await PANELS[tab](panel, courses);
  $(`[data-tab="${tab}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

const head = (title, button = '') => `<div class="card-head"><h2>${title}</h2>${button}</div>`;
const newButton = label => `<button class="soft" data-new>+ ${label}</button>`;
const empty = text => `<p class="empty">${text}</p>`;
const bar = (done, total) => `<div class="bar" role="progressbar" aria-valuenow="${total ? Math.round(done / total * 100) : 0}" aria-valuemin="0" aria-valuemax="100"><i style="width:${total ? done / total * 100 : 0}%"></i></div><small>${done} de ${total}${total ? ` · ${Math.round(done / total * 100)}%` : ''}</small>`;
const courseOf = (courses, id) => courses.find(c => c.id === id);
// Tarefas antigas com prioridade «Alta» começam com estrela.
const isStar = r => r.important ?? r.priority === 'Alta';
const starButton = r => r.type === 'task' || r.type === 'study'
  ? `<button class="star" data-star="${esc(r.id)}" aria-pressed="${isStar(r)}" aria-label="Importante">${isStar(r) ? '★' : '☆'}</button>` : '';
const studyTitle = (s, topics) => [...(s.topicIds || []).map(id => topics.find(t => t.id === id)?.title), s.contents]
  .filter(Boolean).join(', ') || 'Sessão de estudo';
const row = (r, title, details, color, check = true) => `<li class="item">
  ${check ? `<button class="check" style="--c:${esc(color || '#923E3E')}" data-check="${esc(r.id)}" aria-pressed="${!!r.done}" aria-label="Concluir">${r.done ? '✓' : ''}</button>` : ''}
  <button class="main event ${r.done ? 'done' : ''}" style="border-left-color:${esc(color || '#C57676')}" data-edit="${esc(r.id)}">${esc(title)}<small>${esc(details)}</small></button>${starButton(r)}</li>`;
function actions(el, records, { create, edit, extra }) {
  el.onclick = async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('new' in b.dataset) return create();
    if (b.dataset.check) {
      b.disabled = true;
      const r = records.find(x => x.id === b.dataset.check);
      await DB.put({ ...r, done: !r.done });
      return render();
    }
    if (b.dataset.star) {
      b.disabled = true;
      const r = records.find(x => x.id === b.dataset.star);
      await DB.put({ ...r, important: !isStar(r) });
      return render();
    }
    if (b.dataset.edit) return edit(records.find(x => x.id === b.dataset.edit));
    if (extra) await extra(b);
  };
}

const PANELS = {
  async cadeiras(panel, courses) {
    const [assessments, tasks, topics] = await Promise.all(['assessment', 'task', 'topic'].map(t => DB.byType(t)));
    const groups = {};
    courses.forEach(c => (groups[`${c.year} · ${c.semester === 'A' ? 'Anual' : c.semester + '.º semestre'}`] ||= []).push(c));
    const count = (list, id) => list.filter(x => x.courseId === id).length;
    panel.innerHTML = `<section class="card">${head('Cadeiras', newButton('Cadeira'))}
      ${Object.keys(groups).sort().reverse().map(g => `<h3>${esc(g)}</h3><ul>${groups[g].map(c => row(c, c.name,
        `${count(assessments, c.id)} avaliações · ${count(tasks, c.id)} tarefas · ${count(topics, c.id)} conteúdos`, c.color, false)).join('')}</ul>`).join('') || empty('Ainda não criaste cadeiras. Começa por aqui.')}</section>`;
    actions(panel, courses, { create: () => courseForm(), edit: courseForm });
  },

  async avaliacoes(panel, courses) {
    panel.innerHTML = '<div class="stack"></div><div class="stack"></div>';
    await PANELS.listaAvaliacoes(panel.children[0], courses);
    await PANELS.trabalhos(panel.children[1], courses);
  },

  async listaAvaliacoes(panel, courses) {
    const list = (await DB.byType('assessment')).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    const show = items => items.map(a => row(a, a.kind,
      [assessmentName(a), courseOf(courses, a.courseId)?.name || 'Sem cadeira', `${pt(a.date)} ${a.time}`].filter(Boolean).join(' · '),
      courseOf(courses, a.courseId)?.color)).join('');
    const next = list.filter(a => a.date >= today), past = list.filter(a => a.date < today).reverse();
    panel.innerHTML = `<section class="card">${head('Avaliações e prazos', newButton('Avaliação'))}
      ${next.length ? `<ul>${show(next)}</ul>` : empty('Sem avaliações por vir.')}
      ${past.length ? `<details><summary>Anteriores (${past.length})</summary><ul>${show(past)}</ul></details>` : ''}</section>`;
    actions(panel, list, { create: () => assessmentForm(), edit: assessmentForm });
  },

  async materias(panel, courses) {
    if (!courses.length) { panel.innerHTML = `<section class="card">${empty('Cria primeiro uma cadeira no separador Cadeiras.')}</section>`; return; }
    const topics = await DB.byType('topic');
    const line = (t, color, sub) => `<li class="item ${sub ? 'sub' : ''}">
      <button class="check" style="--c:${esc(color)}" data-check="${esc(t.id)}" aria-pressed="${!!t.done}" aria-label="Estudado">${t.done ? '✓' : ''}</button>
      <button class="main ${t.done ? 'done' : ''}" data-edit="${esc(t.id)}">${esc(t.title)}</button>
      ${sub ? '' : `<button data-sub="${esc(t.id)}" aria-label="Adicionar subtópico">+ sub</button>`}</li>`;
    panel.innerHTML = courses.map(c => {
      const mine = topics.filter(t => t.courseId === c.id);
      return `<section class="card">${head(esc(c.name), `<button class="soft" data-add="${esc(c.id)}">+ Tópico</button>`)}
        ${bar(mine.filter(t => t.done).length, mine.length)}
        <ul>${mine.filter(t => !t.parentId).map(t => line(t, c.color) + mine.filter(s => s.parentId === t.id).map(s => line(s, c.color, true)).join('')).join('')}</ul></section>`;
    }).join('');
    panel.onclick = async e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.add) return topicForm({ courseId: b.dataset.add });
      if (b.dataset.sub) return topicForm({ courseId: topics.find(t => t.id === b.dataset.sub).courseId, parentId: b.dataset.sub });
      if (b.dataset.edit) return topicForm(topics.find(t => t.id === b.dataset.edit));
      if (b.dataset.check) {
        b.disabled = true;
        const t = topics.find(x => x.id === b.dataset.check), done = !t.done;
        t.done = done;
        const changed = [t, ...topics.filter(x => x.parentId === t.id)];
        changed.forEach(x => x.done = done);
        const parent = topics.find(x => x.id === t.parentId);
        if (parent) { parent.done = topics.filter(x => x.parentId === parent.id).every(x => x.done); changed.push(parent); }
        for (const x of changed) await DB.put(x);
        await renderAcademic();
      }
    };
  },

  async pomodoro(panel, courses) {
    const sessions = await DB.byType('pomodoro');
    const todays = sessions.filter(s => s.date === today);
    panel.innerHTML = `<section class="card timer">${head('Temporizador Pomodoro')}
      <p id="phase"></p><p id="clock"></p>
      <div class="row"><button class="primary" data-start>Iniciar</button><button data-pause>Pausar</button><button data-reset>Reiniciar</button></div>
      <label>Estudo (minutos)<input type="number" min="1" max="240" data-setting="work" value="${timer.work}"></label>
      <label>Pausa (minutos)<input type="number" min="1" max="120" data-setting="rest" value="${timer.rest}"></label>
      ${select('Cadeira', 'courseId', [['', 'Sem cadeira'], ...courses.map(c => [c.id, c.name])], timer.courseId)}
      <p>Hoje: ${todays.length} sessões · ${todays.reduce((n, s) => n + s.minutes, 0)} min</p>
      <p class="empty">Mantém a aplicação aberta para ouvires o aviso. Se o ecrã desligar, a contagem continua certa, mas o som pode atrasar.</p></section>`;
    paintTimer();
    panel.onclick = e => {
      if (e.target.closest('[data-start]')) startTimer();
      if (e.target.closest('[data-pause]')) pauseTimer();
      if (e.target.closest('[data-reset]')) resetTimer();
    };
    panel.onchange = e => {
      const key = e.target.dataset.setting;
      if (key) {
        timer[key] = Math.min(Number(e.target.max), Math.max(1, Math.round(Number(e.target.value)) || 1));
        e.target.value = timer[key];
        if (!timer.endsAt) timer.left = null;
      }
      if (e.target.name === 'courseId') timer.courseId = e.target.value;
      saveTimer(); paintTimer();
    };
  },

  async trabalhos(panel, courses) {
    const [projects, tasks] = await Promise.all([DB.byType('project'), DB.byType('task')]);
    projects.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
    panel.innerHTML = `<section class="card">${head('Trabalhos académicos', newButton('Trabalho'))}${projects.length ? '' : empty('Sem trabalhos registados.')}</section>` +
      projects.map(p => {
        const mine = tasks.filter(t => t.projectId === p.id), c = courseOf(courses, p.courseId);
        return `<section class="card">${head(esc(p.title), `<button data-edit="${esc(p.id)}">✎ Editar</button>`)}
          <p>${esc([p.mode, c?.name, p.date && 'Prazo ' + pt(p.date), p.members].filter(Boolean).join(' · '))}</p>
          ${bar(mine.filter(t => t.done).length, mine.length)}
          <ul>${mine.map(t => row(t, t.title, t.date ? pt(t.date) + ' ' + t.time : '', c?.color)).join('')}</ul>
          <div class="row"><button class="soft" data-task="${esc(p.id)}">+ Tarefa</button></div></section>`;
      }).join('');
    actions(panel, [...projects, ...tasks], {
      create: () => projectForm(),
      edit: r => r.type === 'task' ? taskForm(r) : projectForm(r),
      extra: b => b.dataset.task && taskForm({ projectId: b.dataset.task, courseId: projects.find(p => p.id === b.dataset.task).courseId })
    });
  },

  async progresso(panel, courses) {
    const [studies, topics, pomodoros] = await Promise.all(['study', 'topic', 'pomodoro'].map(t => DB.byType(t)));
    const block = (title, mine, color) => {
      const s = mine(studies), t = mine(topics), p = mine(pomodoros);
      return `<section class="card" style="border-top:8px solid ${esc(color)}">${head(esc(title))}
        <h3>Matérias estudadas</h3>${bar(t.filter(x => x.done).length, t.length)}
        <h3>Sessões de estudo concluídas</h3>${bar(s.filter(x => x.done).length, s.length)}
        <p>Pomodoro: ${p.length} sessões · ${p.reduce((n, x) => n + x.minutes, 0)} min</p></section>`;
    };
    panel.innerHTML = block('Total', list => list, '#923E3E') +
      courses.map(c => block(`${c.name} (${c.year})`, list => list.filter(x => x.courseId === c.id), c.color)).join('');
    panel.onclick = null;
  },

  async planner(panel, courses) {
    const date = plannerDate || addDays(today, 1);
    const [saved, tasks, all, agendaItems, studies] = await Promise.all([DB.get('planner:' + date), DB.byType('task'), DB.byType('planner'), agenda(date, date), DB.byType('study')]);
    const topics = await DB.byType('topic');
    const items = agendaItems.filter(x => !x.label.startsWith('Sessão de estudo'));
    studies.sort((a, b) => b.date.localeCompare(a.date) || isStar(b) - isStar(a) || a.time.localeCompare(b.time));
    const studyRow = (s, withDate) => row(s, studyTitle(s, topics),
      [courseOf(courses, s.courseId)?.name, withDate && pt(s.date), s.time, `${s.duration} min`, s.goals && 'Objetivos: ' + s.goals].filter(Boolean).join(' · '), courseOf(courses, s.courseId)?.color);
    let plan = saved || { id: 'planner:' + date, type: 'planner', date, priorities: [], notes: '' };
    const mine = tasks.filter(t => t.date === date).sort((a, b) => isStar(b) - isStar(a) || (a.time || '99').localeCompare(b.time || '99'));
    const others = [...new Set([...all.map(p => p.date), ...tasks.map(t => t.date).filter(Boolean)])].filter(d => d !== date).sort().reverse();
    panel.innerHTML = `<section class="card">${head('Daily Planner')}
        <div class="nav"><button data-move="-1" aria-label="Dia anterior">‹</button><input type="date" value="${date}" aria-label="Data"><button data-move="1" aria-label="Dia seguinte">›</button></div>
        <p class="center">${LONG_DAYS[weekday(toDate(date))]}, ${pt(date)}</p>
        ${others.length ? `<details><summary>Outros planeamentos (${others.length})</summary><div class="row">${others.map(d => `<button data-day="${d}">${pt(d)}</button>`).join('')}</div></details>` : ''}</section>
      <section class="card">${head('Compromissos, aulas e avaliações')}${items.length ? `<ul>${items.map((x, i) =>
        `<li class="item"><button class="main event" data-open="${i}">${esc(x.time)} ${esc(x.title)}<small>${esc(x.label)}</small></button></li>`).join('')}</ul>` : empty('Nada marcado para este dia.')}</section>
      <section class="card">${head('Estudo', '<button class="soft" data-study>+ Sessão</button>')}
        ${studies.some(s => s.date === date) ? `<ul>${studies.filter(s => s.date === date).map(s => studyRow(s)).join('')}</ul>` : empty('Sem estudo planeado para este dia.')}
        ${studies.length ? `<details><summary>Todas as sessões (${studies.length})</summary><ul>${studies.map(s => studyRow(s, true)).join('')}</ul></details>` : ''}</section>
      <section class="card">${head('Tarefas', newButton('Tarefa'))}${mine.length ? `<ul>${mine.map(t => row(t, (t.time ? t.time + ' ' : '') + t.title,
        courseOf(courses, t.courseId)?.name || '', courseOf(courses, t.courseId)?.color)).join('')}</ul>` : empty('Sem tarefas para este dia.')}</section>
      <section class="card notepad">${head('Observações')}<textarea class="field" rows="5" data-notes aria-label="Observações">${esc(plan.notes)}</textarea></section>`;
    const go = d => { plannerDate = d; renderAcademic().catch(fail); };
    panel.oninput = e => {
      if ('notes' in e.target.dataset) plan = { ...plan, notes: e.target.value };
      else return;
      queueSave(plan);
    };
    panel.onchange = e => { if (e.target.type === 'date' && e.target.value) go(e.target.value); };
    actions(panel, [...mine, ...studies], {
      create: () => taskForm({ date }), edit: r => r.type === 'study' ? studyForm(r) : taskForm(r),
      extra: async b => {
        if ('study' in b.dataset) studyForm({ date });
        if (b.dataset.move) go(addDays(date, Number(b.dataset.move)));
        if (b.dataset.day) go(b.dataset.day);
        if (b.dataset.open) items[b.dataset.open].open();
      }
    });
  },

  async horario(panel, courses) {
    const start = weekStart || monday(today), end = addDays(start, 6);
    const [classes, records] = await Promise.all([DB.byType('class'), DB.byType('attendance')]);
    const days = LONG_DAYS.map((name, i) => {
      const date = addDays(start, i);
      return { name, date, list: classes.filter(c => occurs(c, date)).sort((a, b) => a.start.localeCompare(b.start)) };
    });
    const status = (c, date) => records.find(r => r.id === attendanceId(c.id, date))?.status || 'pending';
    // Histórico: registos guardados + aulas passadas ainda por confirmar.
    const history = [...records];
    const seen = new Set(records.map(r => r.id));
    classes.forEach(c => {
      for (let d = c.from; d <= c.to && d <= today; d = addDays(d, 1)) {
        if (occurs(c, d) && !seen.has(attendanceId(c.id, d))) history.push({ classId: c.id, date: d, status: 'pending', reason: '',
          name: c.name, start: c.start, courseId: c.courseId, courseName: courseOf(courses, c.courseId)?.name || '', mandatory: c.mandatory });
      }
    });
    const names = new Map(history.filter(r => r.courseId).map(r => [r.courseId, courseOf(courses, r.courseId)?.name || r.courseName]));
    const byCourse = history.filter(r => !filters.history || r.courseId === filters.history).sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start));
    const shown = byCourse.filter(r => !filters.status || r.status === filters.status);
    const total = k => byCourse.filter(r => r.status === k).length;
    panel.innerHTML = `<section class="card">${head('Horário semanal', newButton('Atividade'))}
        <div class="nav"><button data-week="-7" aria-label="Semana anterior">‹</button><b>${pt(start)} a ${pt(end)}</b><button data-week="7" aria-label="Semana seguinte">›</button></div>
        <div class="row"><button data-week="0">Esta semana</button></div>
        <div class="week">${days.map(d => `<div class="day ${d.date === today ? 'now' : ''}"><h3>${d.name}<small>${pt(d.date).slice(0, 5)}</small></h3>
          ${d.list.map(c => `<button class="lesson ${status(c, d.date)}" style="border-left-color:${esc(courseOf(courses, c.courseId)?.color || '#C57676')}" data-lesson="${esc(c.id)}" data-date="${d.date}">
            <b>${esc(c.start)}–${esc(c.end)}</b> ${esc(c.name)}<small>${esc([c.kind, c.room].filter(Boolean).join(' · '))}<br>${c.mandatory === 'yes' ? 'Obrigatória' : 'Não obrigatória'} · ${STATUS[status(c, d.date)]}</small></button>`).join('') || empty('Livre')}</div>`).join('')}</div></section>
      <section class="card">${head('Atividades do horário')}${classes.length ? `<ul>${[...classes].sort((a, b) => a.day - b.day || a.start.localeCompare(b.start)).map(c =>
        row(c, c.name, `${FREQUENCIES[c.freq]} · ${LONG_DAYS[c.day]} ${c.start} · ${pt(c.from)}${c.freq === 'once' ? '' : ' a ' + pt(c.to)}`, courseOf(courses, c.courseId)?.color, false)).join('')}</ul>` : empty('Ainda não há atividades.')}</section>
      <section class="card">${head('Presenças e faltas')}
        ${select('Cadeira', 'history', [['', 'Todas'], ...names], filters.history)}
        ${select('Estado', 'status', [['', 'Todos'], ...Object.entries(STATUS)], filters.status)}
        <p>Presenças: <b>${total('present')}</b> · Faltas: <b>${total('absent')}</b> · Por confirmar: <b>${total('pending')}</b></p>
        ${shown.length ? `<ul>${shown.map(r => `<li class="item"><button class="main event" data-history="${esc(r.classId)}" data-date="${r.date}">
          ${pt(r.date)} · ${esc(r.name)}<small>${esc([r.courseName, STATUS[r.status], r.mandatory === 'yes' ? 'Obrigatória' : 'Não obrigatória'].filter(Boolean).join(' · '))}${r.status === 'absent' && r.reason ? '<br>Motivo: ' + esc(r.reason) : ''}</small></button></li>`).join('')}</ul>` : empty('Sem registos.')}</section>`;
    panel.onchange = e => { if (e.target.name in filters) { filters[e.target.name] = e.target.value; renderAcademic().catch(fail); } };
    actions(panel, classes, {
      create: () => classForm(), edit: classForm,
      extra: async b => {
        if (b.dataset.week) { weekStart = b.dataset.week === '0' ? null : addDays(start, Number(b.dataset.week)); await renderAcademic(); }
        if (b.dataset.lesson) await attendanceDialog(classes.find(c => c.id === b.dataset.lesson), b.dataset.date);
        if (b.dataset.history) {
          const r = history.find(x => x.classId === b.dataset.history && x.date === b.dataset.date);
          await attendanceDialog({ ...r, id: undefined }, r.date);
        }
      }
    });
  }
};

/* ---------- Temporizador (usa a hora do relógio, não conta "tiques") ---------- */
const timer = { work: 25, rest: 5, courseId: '', phase: 'work', endsAt: null, left: null };
try { Object.assign(timer, JSON.parse(localStorage.getItem('pomodoro'))); } catch {}
const saveTimer = () => { try { localStorage.setItem('pomodoro', JSON.stringify(timer)); } catch {} };
const remaining = () => timer.endsAt ? Math.max(0, timer.endsAt - Date.now()) : timer.left ?? timer[timer.phase] * 60000;
let audio;
function startTimer() {
  if (timer.endsAt) return;
  try { audio ||= new AudioContext(); audio.resume(); } catch {}
  timer.length ||= timer[timer.phase];
  timer.endsAt = Date.now() + remaining(); timer.left = null; saveTimer(); paintTimer();
}
function pauseTimer() { if (!timer.endsAt) return; timer.left = remaining(); timer.endsAt = null; saveTimer(); paintTimer(); }
function resetTimer() { Object.assign(timer, { phase: 'work', endsAt: null, left: null, length: null }); saveTimer(); paintTimer(); }
function beep() {
  navigator.vibrate?.([300, 150, 300]);
  if (!audio) return;
  const tone = audio.createOscillator();
  tone.connect(audio.destination); tone.frequency.value = 660; tone.start(); tone.stop(audio.currentTime + .6);
}
async function tickTimer() {
  if (timer.endsAt && Date.now() >= timer.endsAt) {
    const finished = timer.phase, end = timer.endsAt, minutes = timer.length || timer[finished];
    Object.assign(timer, { phase: finished === 'work' ? 'rest' : 'work', endsAt: null, left: null, length: null });
    saveTimer(); beep();
    if (finished === 'work') await DB.put({ id: 'pomodoro:' + end, type: 'pomodoro', courseId: timer.courseId, date: iso(new Date(end)), minutes });
    toast(finished === 'work' ? 'Sessão concluída. Hora da pausa.' : 'Pausa terminada.');
    if ($('#clock')) await renderAcademic();
  }
  paintTimer();
}
function paintTimer() {
  const clock = $('#clock');
  if (!clock) return;
  const s = Math.ceil(remaining() / 1000);
  clock.textContent = `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
  $('#phase').textContent = (timer.phase === 'work' ? 'Estudo' : 'Pausa') + (timer.endsAt ? ' em curso' : '');
}
setInterval(() => tickTimer().catch(fail), 500);
