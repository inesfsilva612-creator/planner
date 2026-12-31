// Hábitos, Organização e Viagens.
Object.assign(view_, { habitos: 'tracker', organizacao: 'agenda', viagens: 'viagens', habitMonth: null, mode: 'month', day: null,
  filter: '', taskState: 'open', planWeek: null, noteSearch: '', tripId: '' });

const shiftMonth = (month, n) => { const d = toDate(month + '-01'); d.setMonth(d.getMonth() + n); return iso(d).slice(0, 7); };
const datesBetween = (from, to) => { const list = []; for (let d = from; d <= to; d = addDays(d, 1)) list.push(d); return list; };
const nav = (label, step = '') => `<div class="nav"><button data-step="-1" aria-label="Anterior">‹</button><b ${step}>${esc(label)}</b><button data-step="1" aria-label="Seguinte">›</button></div>`;
const tripName = t => t?.name || t?.destination || 'Viagem sem nome';

/* ---------- Acrescentos à agenda comum ---------- */
async function planAgenda(from, to, add, withTasks) {
  const [notes, trips, activities, bookings, tasks] = await Promise.all(['note', 'trip', 'activity', 'booking', 'task'].map(t => DB.byType(t)));
  notes.filter(n => n.remind).forEach(n => add(n.remind, n.remindTime, 'Lembrete: ' + (n.title || n.text.slice(0, 40) || 'nota'), 'geral', 'Lembrete', () => noteForm(n)));
  trips.filter(t => t.from).forEach(t => {
    const end = t.to && t.to >= t.from ? t.to : t.from;
    datesBetween(t.from > from ? t.from : from, end < to ? end : to).forEach(d => add(d, '', tripName(t), 'viagem', 'Viagem', () => tripForm(t)));
  });
  activities.forEach(a => add(a.date, a.time, (a.done ? '✓ ' : '') + (a.title || 'Atividade'), 'viagem', 'Itinerário', () => activityForm(a)));
  bookings.forEach(b => add(b.date, b.time, b.name || b.kind, 'viagem', 'Reserva · ' + b.kind, () => bookingForm(b)));
  if (withTasks) tasks.forEach(t => add(t.date, t.time, (t.done ? '✓ ' : '') + t.title, 'tarefa', 'Tarefa', () => taskForm(t)));
}

/* ---------- Hábitos ---------- */
// Data de criação: os identificadores começam pela hora em que foram gerados.
function habitStart(habit, logs) {
  const created = iso(new Date(parseInt(habit.id.slice(0, 8), 36)));
  return logs.filter(l => l.habitId === habit.id).reduce((min, l) => l.date < min ? l.date : min, created);
}
function habitStats(habit, logs, month) {
  const days = datesBetween(month + '-01', addDays(shiftMonth(month, 1) + '-01', -1));
  const done = new Set(logs.filter(l => l.habitId === habit.id && l.date.startsWith(month)).map(l => l.date));
  const start = habitStart(habit, logs);
  const planned = days.filter(d => d >= start && d <= today && isDue(habit, toDate(d)));
  return { days, done, total: done.size, planned: planned.length, kept: planned.filter(d => done.has(d)).length };
}
const frequencyText = h => h.frequency === 'weekdays' ? h.days.map(d => WEEKDAYS[d]).join(', ') : h.frequency === 'monthdays' ? 'Dias ' + h.days.join(', ') : 'Todos os dias';

async function habitPanel(panel, kind) {
  const [habits, logs] = await Promise.all([DB.byType('habit'), DB.byType('habitLog')]);
  habits.sort(byName);
  const month = view_.habitMonth || today.slice(0, 7);
  const none = empty('Ainda não criaste hábitos. Começa no separador «Os meus hábitos».');
  if (kind === 'lista') {
    panel.innerHTML = `<section class="card">${head('Os meus hábitos', newButton('Hábito'))}
      ${list(habits.map(h => row(h, h.name, [h.category, frequencyText(h)].filter(Boolean).join(' · '), h.color, false)), 'Ainda não criaste hábitos.')}</section>`;
    actions(panel, habits, { create: () => habitForm(), edit: habitForm });
    return;
  }
  const picker = `<section class="card">${nav(monthName(month))}</section>`;
  panel.innerHTML = picker + (habits.length ? habits.map(h => {
    const s = habitStats(h, logs, month), percent = s.planned ? Math.round(s.kept / s.planned * 100) : 0;
    if (kind === 'estatisticas') return `<section class="card">${head(esc(h.name))}
      <p>Cumprimento: <b>${s.planned ? percent + '%' : '—'}</b><br>Dias realizados: <b>${s.total}</b></p>
      <h3>Progresso do mês</h3>${bar(s.kept, s.planned)}</section>`;
    return `<section class="card">${head(esc(h.name))}<div class="tracker">${WEEKDAYS.map(d => `<b>${d}</b>`).join('')}
      ${'<span></span>'.repeat(weekday(toDate(month + '-01')))}
      ${s.days.map(d => `<button class="dot ${isDue(h, toDate(d)) ? '' : 'off'}" style="--c:${esc(h.color)}" data-log="${esc(h.id)}" data-date="${d}"
        aria-pressed="${s.done.has(d)}" aria-label="${pt(d)}" ${d > today ? 'disabled' : ''}>${Number(d.slice(8))}</button>`).join('')}</div></section>`;
  }).join('') : `<section class="card">${none}</section>`);
  actions(panel, [], { extra: async b => {
    if (b.dataset.step) view_.habitMonth = shiftMonth(month, Number(b.dataset.step));
    else if (b.dataset.log) {
      b.disabled = true;
      const id = `log:${b.dataset.log}:${b.dataset.date}`; // o mesmo registo do Dashboard
      if (await DB.get(id)) await DB.remove(id);
      else await DB.put({ id, type: 'habitLog', habitId: b.dataset.log, date: b.dataset.date });
    } else return;
    await render();
  } });
}

/* ---------- Organização ---------- */

function noteForm(n = {}) {
  recordForm('note', n, 'nota', field('Título (opcional)', 'title', n.title) + field('Categoria (opcional)', 'category', n.category) +
    area('Texto', 'text', n.text) + field('Lembrar no dia (opcional)', 'remind', n.remind, 'date') + field('Hora do lembrete', 'remindTime', n.remindTime, 'time') +
    '<p class="empty">Os lembretes aparecem na agenda e no Dashboard. Não enviam notificações.</p>',
    { prepare: next => { next.createdAt ||= new Date().toISOString(); return needs(next.title || next.text, 'Escreve um título ou um texto.'); },
      confirmText: 'Eliminar esta nota?' });
}
const taskDetails = (t, courses) => [t.date && pt(t.date), t.time, t.priority && 'Prioridade ' + t.priority.toLowerCase(), t.category,
  courses.find(c => c.id === t.courseId)?.name].filter(Boolean).join(' · ');

const organizationPanels = {
  async agenda(panel) {
    const AGENDA_CATEGORIES = { ...CATEGORIES, tarefa: 'Tarefas' };
    COLORS.tarefa = '#6b8f71';
    const day = view_.day || today, month = day.slice(0, 7), mode = view_.mode;
    const from = mode === 'month' ? month + '-01' : mode === 'week' ? monday(day) : day;
    const to = mode === 'month' ? addDays(shiftMonth(month, 1) + '-01', -1) : mode === 'week' ? addDays(from, 6) : day;
    const items = (await agenda(from, to, true)).filter(x => !view_.filter || x.category === view_.filter);
    const entry = (x, i) => `<li class="item"><button class="main event" data-open="${i}" style="border-left-color:${COLORS[x.category] || COLORS.geral}">
      ${esc(x.title)}<small>${esc([x.time, x.label, AGENDA_CATEGORIES[x.category]].filter(Boolean).join(' · '))}</small></button></li>`;
    const dayList = date => list(items.map((x, i) => x.date === date ? entry(x, i) : '').filter(Boolean), 'Nada marcado.');
    let body;
    if (mode === 'month') body = `<div class="month">${WEEKDAYS.map(d => `<b>${d}</b>`).join('')}${'<span></span>'.repeat(weekday(toDate(from)))}
      ${datesBetween(from, to).map(d => `<button data-day="${d}" class="${d === today ? 'now' : ''}" aria-label="${pt(d)}">${Number(d.slice(8))}<span>${[...new Set(items.filter(x => x.date === d).map(x => x.category))]
        .map(c => `<i style="background:${COLORS[c] || COLORS.geral}"></i>`).join('')}</span></button>`).join('')}</div>
      <p class="empty">Toca num dia para ver os acontecimentos.</p>`;
    else body = datesBetween(from, to).map(d => `<h3>${LONG_DAYS[weekday(toDate(d))]} ${pt(d)}</h3>${dayList(d)}`).join('');
    const title = mode === 'month' ? monthName(month) : mode === 'week' ? `${pt(from)} a ${pt(to)}` : pt(day);
    panel.innerHTML = `<section class="card">${head('Agenda geral', newButton('Evento'))}
      <div class="row">${[['month', 'Mês'], ['week', 'Semana'], ['day', 'Dia']].map(([k, v]) => `<button data-mode="${k}" aria-pressed="${mode === k}">${v}</button>`).join('')}<button data-today>Hoje</button></div>
      ${select('Categoria', 'filter', [['', 'Todas'], ...Object.entries(AGENDA_CATEGORIES)], view_.filter)}
      ${nav(title)}${body}</section>`;
    panel.onchange = e => { if (e.target.name === 'filter') { view_.filter = e.target.value; render().catch(fail); } };
    actions(panel, [], { create: () => eventForm({ date: day }), extra: async b => {
      if (b.dataset.open) return items[b.dataset.open].open();
      if (b.dataset.mode) view_.mode = b.dataset.mode;
      else if (b.dataset.day) { view_.day = b.dataset.day; view_.mode = 'day'; }
      else if ('today' in b.dataset) view_.day = today;
      else if (b.dataset.step) view_.day = mode === 'month' ? shiftMonth(month, Number(b.dataset.step)) + '-01' : addDays(day, Number(b.dataset.step) * (mode === 'week' ? 7 : 1));
      else return;
      await render();
    } });
  },

  async tarefas(panel) {
    const [tasks, courses] = await Promise.all([DB.byType('task'), DB.byType('course')]);
    const rank = t => ({ Alta: 0, 'Média': 1, Baixa: 2 }[t.priority] ?? 3);
    const shown = tasks.filter(t => (view_.taskState === 'all' || !!t.done === (view_.taskState === 'done')) && (!view_.filter || t.category === view_.filter))
      .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || rank(a) - rank(b));
    const categories = [...new Set(tasks.map(t => t.category).filter(Boolean))];
    if (!categories.includes(view_.filter) && view_.filter) { view_.filter = ''; return render(); }
    panel.innerHTML = `<section class="card">${head('Tarefas', newButton('Tarefa'))}
      ${select('Mostrar', 'state', [['open', 'Pendentes'], ['done', 'Concluídas'], ['all', 'Todas']], view_.taskState)}
      ${select('Categoria', 'filter', [['', 'Todas'], ...categories.map(c => [c, c])], view_.filter)}
      ${list(shown.map(t => row(t, t.title, taskDetails(t, courses), courses.find(c => c.id === t.courseId)?.color)), 'Sem tarefas aqui.')}</section>`;
    panel.onchange = e => {
      if (e.target.name === 'state') view_.taskState = e.target.value;
      else if (e.target.name === 'filter') view_.filter = e.target.value;
      else return;
      render().catch(fail);
    };
    actions(panel, tasks, { create: () => taskForm(), edit: taskForm });
  },

  async semana(panel) {
    const start = view_.planWeek || monday(today), end = addDays(start, 6);
    const [tasks, items] = await Promise.all([DB.byType('task'), agenda(start, end)]);
    const undated = tasks.filter(t => !t.date && !t.done);
    const card = t => `<div class="chip"><button class="check" style="--c:#923E3E" data-check="${esc(t.id)}" aria-pressed="${!!t.done}" aria-label="Concluir">${t.done ? '✓' : ''}</button>
      <button class="main ${t.done ? 'done' : ''}" data-edit="${esc(t.id)}">${esc(t.title)}</button>
      ${t.date ? `<span><button data-shift="-1" data-id="${esc(t.id)}" aria-label="Passar para o dia anterior">‹</button><button data-shift="1" data-id="${esc(t.id)}" aria-label="Passar para o dia seguinte">›</button></span>` : ''}</div>`;
    panel.innerHTML = `<section class="card">${head('Planeamento semanal', newButton('Tarefa'))}${nav(`${pt(start)} a ${pt(end)}`)}
      <div class="week">${datesBetween(start, end).map(d => `<div class="day ${d === today ? 'now' : ''}"><h3>${LONG_DAYS[weekday(toDate(d))]}<small>${pt(d).slice(0, 5)}</small></h3>
        ${items.map((x, i) => x.date === d ? `<button class="lesson" data-open="${i}" style="border-left-color:${COLORS[x.category] || COLORS.geral}">${esc(x.time)} ${esc(x.title)}</button>` : '').join('')}
        ${tasks.filter(t => t.date === d).map(card).join('')}<button data-add="${d}" aria-label="Nova tarefa em ${pt(d)}">+</button></div>`).join('')}</div></section>
      ${undated.length ? `<section class="card">${head('Sem data')}<p class="empty">Toca numa tarefa para lhe dares um dia.</p>${undated.map(card).join('')}</section>` : ''}`;
    actions(panel, tasks, { create: () => taskForm({ date: start }), edit: taskForm, extra: async b => {
      if (b.dataset.open) return items[b.dataset.open].open();
      if (b.dataset.add) return taskForm({ date: b.dataset.add });
      if (b.dataset.shift) {
        b.disabled = true;
        const t = tasks.find(x => x.id === b.dataset.id);
        await DB.put({ ...t, date: addDays(t.date, Number(b.dataset.shift)) });
      } else if (b.dataset.step) view_.planWeek = addDays(start, 7 * Number(b.dataset.step));
      else return;
      await render();
    } });
  },

  async notas(panel) {
    const notes = (await DB.byType('note')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    panel.innerHTML = `<section class="card notepad">${head('Notas e lembretes', newButton('Nota'))}
      <label>Pesquisar<input type="search" data-search value="${esc(view_.noteSearch)}"></label><div data-results></div></section>`;
    const paint = () => {
      const q = view_.noteSearch.toLowerCase();
      const found = notes.filter(n => [n.title, n.text, n.category].join(' ').toLowerCase().includes(q));
      const groups = [...new Set(found.map(n => n.category || ''))].sort((a, b) => a.localeCompare(b, 'pt'));
      $('[data-results]', panel).innerHTML = groups.map(g => `<h3>${esc(g || 'Sem categoria')}</h3>${list(found.filter(n => (n.category || '') === g)
        .map(n => simple(n, n.title || n.text.slice(0, 60) || 'Nota vazia', [n.title && n.text.slice(0, 80), n.remind && `🔔 ${pt(n.remind)} ${n.remindTime || ''}`].filter(Boolean).join(' · '))), '')}`).join('') || empty('Sem notas.');
    };
    paint();
    panel.oninput = e => { if ('search' in e.target.dataset) { view_.noteSearch = e.target.value; paint(); } };
    actions(panel, notes, { create: () => noteForm(), edit: noteForm });
  }
};

/* ---------- Viagens (todos os campos são opcionais) ---------- */
function tripForm(t = {}) {
  recordForm('trip', t, 'viagem', field('Nome', 'name', t.name) + field('Destino', 'destination', t.destination) +
    field('Partida', 'from', t.from, 'date') + field('Regresso', 'to', t.to, 'date') +
    `<label>Fotografia de capa${t.cover ? ' (já tem; escolhe para substituir)' : ''}<input type="file" accept="image/*" data-cover></label>`,
    { prepare: async n => {
        const file = $('[data-cover]', dialog).files[0];
        if (file) try { n.cover = await shrink(file); } catch { return needs(false, 'Não consegui ler essa imagem.'); }
        if (!t.id) view_.tripId = n.id;
        return needs(!n.from || !n.to || n.to >= n.from, 'O regresso é anterior à partida.');
      },
      confirmText: 'Eliminar esta viagem, o itinerário, a checklist, as reservas e os locais? As despesas ficam em Finanças.',
      onDelete: async () => {
        const all = await DB.all();
        await DB.remove(t.id, ...all.filter(r => r.tripId === t.id && r.type !== 'expense').map(r => r.id));
      } });
}
function activityForm(a) {
  recordForm('activity', a, 'atividade', field('Atividade', 'title', a.title) + field('Dia', 'date', a.date, 'date') +
    field('Hora', 'time', a.time, 'time') + field('Local', 'place', a.place) + area('Observações', 'notes', a.notes));
}
const BOOKINGS = ['Voo', 'Comboio', 'Autocarro', 'Alojamento', 'Outro transporte'];
function bookingForm(b) {
  recordForm('booking', b, 'reserva', select('Tipo', 'kind', same(BOOKINGS), b.kind) + field('Nome', 'name', b.name) + field('Data', 'date', b.date, 'date') +
    field('Horário', 'time', b.time, 'time') + field('Local', 'place', b.place) + field('Referência', 'reference', b.reference) + area('Observações', 'notes', b.notes));
}
function spotForm(s) {
  recordForm('spot', s, 'local', select('Tipo', 'kind', same(['Atração', 'Restaurante', 'Outro local']), s.kind) + field('Nome', 'name', s.name) +
    field('Cidade', 'city', s.city) + field('Morada', 'address', s.address) + field('Link', 'link', s.link));
}
function packForm(i) {
  recordForm('packItem', i, 'item', field('Item', 'title', i.title) + field('Lista ou categoria', 'category', i.category));
}
// Despesa de viagem = uma despesa normal de Finanças com tripId (nunca há cópia).
function tripExpenseForm(x) {
  recordForm('expense', x, 'despesa', moneyField('Valor (€)', 'amount', x.amount, false) + field('Data', 'date', x.date, 'date') +
    categoryField(x.category, []).replace('required ', '') + field('Descrição', 'description', x.description),
    { prepare: n => {
        n.amount = n.amount ? parseMoney(n.amount) : 0;
        n.date ||= today; n.category ||= 'Outros';
        return needs(Number.isInteger(n.amount), 'Esse valor não é válido.');
      } });
}
const webLink = link => !link ? '' : /^https?:\/\//i.test(link) ? link : /^[a-z][a-z0-9+.-]*:/i.test(link) ? '' : 'https://' + link;

// Escolhe a viagem ativa e desenha um separador dependente dela.
function forTrip(draw) {
  return async panel => {
    const trips = (await DB.byType('trip')).sort((a, b) => (a.from || '9999').localeCompare(b.from || '9999'));
    if (!trips.length) { panel.innerHTML = `<section class="card">${empty('Cria primeiro uma viagem no separador «As minhas viagens».')}</section>`; return; }
    const trip = trips.find(t => t.id === view_.tripId) || trips[0];
    view_.tripId = trip.id;
    panel.innerHTML = `<section class="card">${select('Viagem', 'trip', trips.map(t => [t.id, tripName(t)]), trip.id)}</section><div class="stack"></div>`;
    panel.onchange = e => { if (e.target.name === 'trip') { view_.tripId = e.target.value; render().catch(fail); } };
    await draw($('.stack', panel), trip, trips);
  };
}
const ofTrip = async (type, trip) => (await DB.byType(type)).filter(r => r.tripId === trip.id);

const travelPanels = {
  async viagens(panel) {
    const trips = (await DB.byType('trip')).sort((a, b) => (a.from || '9999').localeCompare(b.from || '9999'));
    panel.innerHTML = `<section class="card">${head('As minhas viagens', newButton('Viagem'))}
      <div class="shelf">${trips.map(t => `<div class="trip">
        <button class="book" data-go="${esc(t.id)}">${t.cover ? `<img src="${esc(t.cover)}" alt="">` : '<span class="nocover">✈</span>'}<b>${esc(tripName(t))}</b>
        <small>${esc(t.destination)}</small><small>${esc([t.from && pt(t.from), t.to && pt(t.to)].filter(Boolean).join(' – '))}</small></button>
        <button data-edit="${esc(t.id)}">✎ Editar</button></div>`).join('') || empty('Ainda sem viagens.')}</div></section>`;
    actions(panel, trips, { create: () => tripForm(), edit: tripForm, extra: async b => {
      if (b.dataset.go) { view_.tripId = b.dataset.go; view_.viagens = 'itinerario'; await render(); }
    } });
  },

  itinerario: forTrip(async (box, trip) => {
    const all = await ofTrip('activity', trip);
    const planned = trip.from ? datesBetween(trip.from, trip.to && trip.to < addDays(trip.from, 60) ? trip.to : trip.from) : [];
    const days = [...new Set([...planned, ...all.map(a => a.date || '')])].sort();
    if (!days.length) days.push('');
    const sorted = d => all.filter(a => (a.date || '') === d).sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || (a.time || '99').localeCompare(b.time || '99'));
    box.innerHTML = days.map(d => `<section class="card">${head(d ? `${LONG_DAYS[weekday(toDate(d))]} ${pt(d)}` : 'Sem dia definido', `<button class="soft" data-add="${d}">+ Atividade</button>`)}
      ${list(sorted(d).map((a, i, arr) => `<li class="item"><button class="check" style="--c:#7FA3B3" data-check="${esc(a.id)}" aria-pressed="${!!a.done}" aria-label="Realizada">${a.done ? '✓' : ''}</button>
        <button class="main event ${a.done ? 'done' : ''}" data-edit="${esc(a.id)}">${esc(a.time)} ${esc(a.title || 'Atividade')}<small>${esc([a.place, a.notes].filter(Boolean).join(' · '))}</small></button>
        <span class="order"><button data-move="-1" data-id="${esc(a.id)}" aria-label="Subir" ${i ? '' : 'disabled'}>↑</button><button data-move="1" data-id="${esc(a.id)}" aria-label="Descer" ${i < arr.length - 1 ? '' : 'disabled'}>↓</button></span></li>`), 'Sem atividades.')}</section>`).join('');
    actions(box, all, { edit: activityForm, extra: async b => {
      if ('add' in b.dataset) return activityForm({ tripId: trip.id, date: b.dataset.add });
      if (b.dataset.move) {
        b.disabled = true;
        const current = all.find(a => a.id === b.dataset.id), order = sorted(current.date || '');
        const i = order.indexOf(current), j = i + Number(b.dataset.move);
        [order[i], order[j]] = [order[j], order[i]];
        for (const [n, a] of order.entries()) await DB.put({ ...a, order: n });
        await render();
      }
    } });
  }),

  orcamento: forTrip(async (box, trip) => {
    const all = (await ofTrip('expense', trip)).sort((a, b) => b.date.localeCompare(a.date));
    const spent = sum(all), budget = trip.budget || 0;
    const categories = [...new Set(all.map(e => e.category))].map(c => [c, sum(all.filter(e => e.category === c))]);
    box.innerHTML = `<section class="card">${head('Orçamento', '<button class="soft" data-define>Definir</button>')}
        <p>Gasto: <b>${euro(spent)}</b>${budget ? `<br>Orçamento: <b>${euro(budget)}</b><br>${budget >= spent ? 'Restante' : 'Excedido em'}: <b>${euro(Math.abs(budget - spent))}</b>` : '<br>Sem orçamento definido.'}</p>
        ${categories.length ? chart(categories.map(([c, v]) => [c, v, spent, euro(v)])) : ''}</section>
      <section class="card">${head('Despesas da viagem', newButton('Despesa'))}<p class="empty">Aparecem também em Finanças. Regista-as só uma vez.</p>
        ${list(all.map(e => simple(e, `${euro(e.amount)} · ${e.description || e.category}`, `${pt(e.date)} · ${e.category}`)), 'Sem despesas.')}</section>`;
    actions(box, all, { create: () => tripExpenseForm({ tripId: trip.id }), edit: tripExpenseForm, extra: b => {
      if ('define' in b.dataset) openForm('Orçamento da viagem', moneyField('Total (€)', 'budget', trip.budget, false), async data => {
        const text = data.get('budget').trim(), value = text ? parseMoney(text) : 0;
        if (!needs(Number.isInteger(value), 'Esse valor não é válido.')) return false;
        await DB.put({ ...trip, budget: value });
      });
    } });
  }),

  checklist: forTrip(async (box, trip, trips) => {
    const all = await DB.byType('packItem'), mine = all.filter(i => i.tripId === trip.id);
    const others = trips.filter(t => t.id !== trip.id && all.some(i => i.tripId === t.id));
    const groups = [...new Set(mine.map(i => i.category || ''))].sort((a, b) => a.localeCompare(b, 'pt'));
    box.innerHTML = `<section class="card">${head('Checklist', newButton('Item'))}${bar(mine.filter(i => i.done).length, mine.length)}
      ${groups.map(g => `<h3>${esc(g || 'Geral')}</h3>${list(mine.filter(i => (i.category || '') === g).map(i => row(i, i.title || 'Item', '', '#C57676')), '')}`).join('')}
      ${others.length ? `${select('Reutilizar a lista de outra viagem', 'source', others.map(t => [t.id, tripName(t)]))}<div class="row"><button data-reuse>Copiar itens</button></div>` : ''}</section>`;
    actions(box, mine, { create: () => packForm({ tripId: trip.id }), edit: packForm, extra: async b => {
      if (!('reuse' in b.dataset)) return;
      b.disabled = true;
      const source = $('[name=source]', box).value;
      const key = i => `${i.category || ''}|${i.title}`, have = new Set(mine.map(key));
      for (const i of all.filter(i => i.tripId === source && !have.has(key(i)))) await DB.put({ ...i, id: DB.newId(), tripId: trip.id, done: false });
      await render(); toast('Lista copiada.');
    } });
  }),

  reservas: forTrip(async (box, trip) => {
    const all = (await ofTrip('booking', trip)).sort((a, b) => ((a.date || '9999') + a.time).localeCompare((b.date || '9999') + b.time));
    box.innerHTML = `<section class="card">${head('Reservas e transportes', newButton('Reserva'))}
      ${list(all.map(b => simple(b, `${b.kind} · ${b.name}`, [b.date && pt(b.date), b.time, b.place, b.reference && 'Ref. ' + b.reference, b.notes].filter(Boolean).join(' · '))), 'Sem reservas.')}</section>`;
    actions(box, all, { create: () => bookingForm({ tripId: trip.id }), edit: bookingForm });
  }),

  locais: forTrip(async (box, trip) => {
    const all = await ofTrip('spot', trip);
    const cities = [...new Set(all.map(s => s.city || ''))].sort((a, b) => a.localeCompare(b, 'pt'));
    box.innerHTML = `<section class="card">${head('Locais a visitar', newButton('Local'))}${all.length ? '' : empty('Ainda sem locais.')}
      ${cities.map(c => `<h3>${esc(c || 'Sem cidade')}</h3>${list(all.filter(s => (s.city || '') === c).map(s => `<li class="item">
        <button class="check" style="--c:#7FA3B3" data-check="${esc(s.id)}" aria-pressed="${!!s.done}" aria-label="Visitado">${s.done ? '✓' : ''}</button>
        <button class="main event ${s.done ? 'done' : ''}" data-edit="${esc(s.id)}">${esc(s.name || 'Local')}<small>${esc([s.kind, s.address].filter(Boolean).join(' · '))}</small></button>
        ${webLink(s.link) ? `<a class="link" href="${esc(webLink(s.link))}" target="_blank" rel="noopener noreferrer">Abrir link</a>` : ''}</li>`), '')}`).join('')}</section>`;
    actions(box, all, { create: () => spotForm({ tripId: trip.id }), edit: spotForm });
  })
};

Object.assign(PILLAR_PAGES, {
  habitos: { tabs: { tracker: 'Tracker mensal', lista: 'Os meus hábitos', estatisticas: 'Estatísticas' }, panels: {
    tracker: p => habitPanel(p, 'tracker'), lista: p => habitPanel(p, 'lista'), estatisticas: p => habitPanel(p, 'estatisticas') } },
  organizacao: { tabs: { agenda: 'Agenda geral', tarefas: 'Tarefas', semana: 'Semana', notas: 'Notas e lembretes' }, panels: organizationPanels },
  viagens: { tabs: { viagens: 'As minhas viagens', itinerario: 'Itinerário', orcamento: 'Orçamento', checklist: 'Checklist', reservas: 'Reservas', locais: 'Locais' }, panels: travelPanels }
});
