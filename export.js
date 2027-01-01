// Exportação para PDF: escolher conteúdo e período, pré-visualizar e guardar pela impressão do Chrome.
const REPORT_GROUPS = {
  'Dashboard': { overview: 'Resumo do dia' },
  'Académico': { daily: 'Daily Planner', timetable: 'Horário', assessments: 'Avaliações e trabalhos', checklists: 'Checklists de matérias', study: 'Planeamento de estudo',
    courses: 'Cadeiras', pomodoro: 'Sessões Pomodoro', projects: 'Trabalhos académicos', progress: 'Progresso académico' },
  'Saúde': { exercise: 'Exercício físico', sleep: 'Sono' },
  'Vida Pessoal': { events: 'Eventos e planos', people: 'Pessoas importantes', lists: 'Listas', library: 'A Minha Biblioteca' },
  'Organização': { calendar: 'Calendário mensal', week: 'Planeamento semanal', tasks: 'Tarefas', notes: 'Notas selecionadas' },
  'Viagens': { trips: 'As minhas viagens', itinerary: 'Itinerário', tripBudget: 'Orçamento da viagem', tripChecklist: 'Checklist da viagem', bookings: 'Reservas', spots: 'Locais a visitar' },
  'Hábitos': { tracker: 'Habit Tracker mensal', habitHistory: 'Histórico de hábitos', habits: 'Lista de hábitos' },
  'Finanças': { summary: 'Resumo financeiro', expenses: 'Despesas', incomes: 'Receitas',
    budget: 'Orçamento mensal', savings: 'O meu dinheiro', recurring: 'Despesas recorrentes' }
};
const REPORT_NAMES = Object.assign({}, ...Object.values(REPORT_GROUPS));
// Separador da aplicação -> relatório proposto.
const TAB_REPORT = {
  dashboard: { home: 'overview' },
  academico: { cadeiras: 'courses', avaliacoes: 'assessments', materias: 'checklists', pomodoro: 'pomodoro', 
    progresso: 'progress', planner: 'daily', horario: 'timetable' },
  saude: { exercicio: 'exercise', sono: 'sleep' },
  financas: { dinheiro: 'savings', despesas: 'expenses', receitas: 'incomes', orcamento: 'budget', recorrentes: 'recurring', resumo: 'summary' },
  pessoal: { eventos: 'events', pessoas: 'people', listas: 'lists', biblioteca: 'library' },
  habitos: { tracker: 'tracker', lista: 'habits', estatisticas: 'habitHistory' },
  organizacao: { agenda: 'calendar', tarefas: 'tasks', semana: 'week', notas: 'notes' },
  viagens: { viagens: 'trips', itinerario: 'itinerary', orcamento: 'tripBudget', checklist: 'tripChecklist', reservas: 'bookings', locais: 'spots' }
};
function exportButton(pillar, current) {
  const report = TAB_REPORT[pillar]?.[current];
  return report ? `<div class="export-bar"><button data-report="${report}">📄 Exportar PDF</button></div>` : '';
}

/* ---------- Peças do documento ---------- */
const cell = v => esc(v ?? '').replace(/\n/g, '<br>');
const table = (headers, rows) => rows.length ? `<table><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead>
  <tbody>${rows.map(r => `<tr>${r.map(v => `<td>${cell(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p>Sem registos.</p>';
const section = (title, html) => `<h2>${esc(title)}</h2>${html}`;
const inPeriod = (date, o) => !!date && date >= o.from && date <= o.to;
const byWhen = (a, b) => ((a.date || '9999') + (a.time || '')).localeCompare((b.date || '9999') + (b.time || ''));
const mark = done => done ? '☑' : '☐';

/* ---------- Opções de cada relatório ---------- */
const monthStart = () => today.slice(0, 7) + '-01';
const monthEnd = () => addDays(shiftMonth(today.slice(0, 7), 1) + '-01', -1);
const PERIOD = { timetable: () => [weekStart || monday(today), addDays(weekStart || monday(today), 6)], assessments: () => [today, addDays(today, 180)],
  study: () => [monthStart(), monthEnd()], tasks: () => [monthStart(), monthEnd()], summary: () => [monthStart(), monthEnd()],
  expenses: () => [monthStart(), monthEnd()], pomodoro: () => [monthStart(), monthEnd()],
  exercise: () => [monthStart(), monthEnd()], sleep: () => [monthStart(), monthEnd()], incomes: () => [monthStart(), monthEnd()], habitHistory: () => [shiftMonth(today.slice(0, 7), -2) + '-01', today] };
const TRIP_REPORTS = ['itinerary', 'tripBudget', 'tripChecklist', 'bookings', 'spots'];

async function reportOptions(key) {
  if (PERIOD[key]) {
    const [from, to] = PERIOD[key]();
    return field('De', 'from', from, 'date') + field('Até', 'to', to, 'date');
  }
  if (key === 'budget') return field('Mês', 'month', view_.month || today.slice(0, 7), 'month');
  if (key === 'daily') return field('Dia', 'date', plannerDate || addDays(today, 1), 'date');
  if (key === 'week') return field('Um dia da semana pretendida', 'date', view_.planWeek || today, 'date');
  if (key === 'calendar') return field('Mês', 'month', (view_.day || today).slice(0, 7), 'month');
  if (key === 'tracker') return field('Mês', 'month', view_.habitMonth || today.slice(0, 7), 'month');
  if (key === 'checklists') return select('Cadeira', 'courseId', [['', 'Todas'], ...(await DB.byType('course')).sort(byName).map(c => [c.id, c.name])], '');
  if (key === 'notes') {
    const notes = (await DB.byType('note')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return notes.length ? '<p>Escolhe as notas:</p><div class="choices">' + notes.map(n =>
      `<label><input type="checkbox" name="note" value="${esc(n.id)}" checked> ${esc(n.title || n.text.slice(0, 50) || 'Nota vazia')}</label>`).join('') + '</div>' : empty('Ainda não há notas.');
  }
  if (TRIP_REPORTS.includes(key)) {
    const trips = await DB.byType('trip');
    if (!trips.length) return empty('Ainda não há viagens.');
    return select('Viagem', 'trip', trips.map(t => [t.id, tripName(t)]), view_.tripId) +
      (key === 'itinerary' ? '<label>Só este dia (vazio = itinerário completo)<input type="date" name="day"></label>' : '');
  }
  return '';
}

/* ---------- Relatórios das restantes abas ---------- */
const EXTRA_REPORTS = {
  async overview() {
    const [items, habits, logs, notes] = await Promise.all([agenda(today, addDays(today, 6)), DB.byType('habit'), DB.byType('habitLog'), DB.byType('note')]);
    const done = new Set(logs.filter(l => l.date === today).map(l => l.habitId));
    return section('Próximos 7 dias', table(['Data', 'Hora', 'Nome', 'Tipo'], items.map(x => [pt(x.date), x.time, x.title, x.label]))) +
      section('Hábitos de hoje', table(['', 'Hábito'], habits.filter(h => isDue(h, toDate(today))).sort(byName).map(h => [mark(done.has(h.id)), h.name]))) +
      section('Notas rápidas', table(['Nota'], notes.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(n => [[n.title, n.text].filter(Boolean).join('\n')])));
  },
  async courses() {
    const list = (await DB.byType('course')).sort((a, b) => b.year.localeCompare(a.year) || a.semester.localeCompare(b.semester) || byName(a, b));
    return table(['Ano letivo', 'Semestre', 'Cadeira'], list.map(c => [c.year, c.semester === 'A' ? 'Anual' : c.semester + '.º', c.name]));
  },
  async pomodoro(o) {
    const [all, courses] = await Promise.all([DB.byType('pomodoro'), DB.byType('course')]);
    const list = all.filter(p => inPeriod(p.date, o)).sort(byWhen);
    return table(['Data', 'Cadeira', 'Minutos'], list.map(p => [pt(p.date), courses.find(c => c.id === p.courseId)?.name, p.minutes])) +
      `<p><b>${list.length} sessões · ${list.reduce((n, p) => n + p.minutes, 0)} min</b></p>`;
  },
  async projects() {
    const [projects, tasks, courses] = await Promise.all(['project', 'task', 'course'].map(t => DB.byType(t)));
    return projects.sort(byWhen).map(p => section(p.title, `<p>${cell([p.mode, courses.find(c => c.id === p.courseId)?.name, p.date && 'Prazo ' + pt(p.date), p.members].filter(Boolean).join(' · '))}</p>` +
      table(['', 'Tarefa', 'Data'], tasks.filter(t => t.projectId === p.id).map(t => [mark(t.done), t.title, t.date ? pt(t.date) : ''])))).join('') || '<p>Sem trabalhos.</p>';
  },
  async progress() {
    const [courses, topics, studies, pomodoros] = await Promise.all(['course', 'topic', 'study', 'pomodoro'].map(t => DB.byType(t)));
    const line = (name, mine) => {
      const t = mine(topics), s = mine(studies), p = mine(pomodoros);
      return [name, `${t.filter(x => x.done).length} de ${t.length}`, `${s.filter(x => x.done).length} de ${s.length}`, `${p.length} (${p.reduce((n, x) => n + x.minutes, 0)} min)`];
    };
    return table(['Cadeira', 'Matérias estudadas', 'Sessões concluídas', 'Pomodoro'],
      [line('Total', l => l), ...courses.sort(byName).map(c => line(`${c.name} (${c.year})`, l => l.filter(x => x.courseId === c.id)))]);
  },
  async exercise(o) {
    const list = (await DB.byType('workout')).filter(w => inPeriod(w.date, o)).sort(byWhen);
    return table(['Data', 'Hora', 'Modalidade', 'Minutos', 'Realizado'], list.map(w => [pt(w.date), w.time, w.sport, w.duration, mark(w.done)]));
  },
  async sleep(o) {
    const list = (await DB.byType('sleep')).filter(s => inPeriod(s.date, o)).sort(byWhen);
    return table(['Data', 'Deitar', 'Acordar', 'Duração'], list.map(s => [pt(s.date), s.bed, s.wake, hours(sleepMinutes(s))]));
  },
  async budget(o) {
    const [budget, expenses] = await Promise.all([DB.get('budget:' + o.month), DB.byType('expense')]);
    const spent = expenses.filter(e => e.date.startsWith(o.month)), limits = budget?.limits || {};
    const categories = [...new Set([...Object.keys(limits), ...spent.map(e => e.category)])];
    return `<p><b>${esc(monthName(o.month))}</b><br>Gasto: ${euro(sum(spent))}${budget?.total ? `<br>Orçamento: ${euro(budget.total)}<br>Disponível: ${euro(budget.total - sum(spent))}` : ''}</p>` +
      table(['Categoria', 'Limite', 'Gasto', 'Disponível'], categories.map(c => {
        const used = sum(spent.filter(e => e.category === c));
        return [c, limits[c] ? euro(limits[c]) : '—', euro(used), limits[c] ? euro(limits[c] - used) : '—'];
      }));
  },
  async savings() {
    const { goals, initial, earned, spent, balance, separated, free } = await money();
    return table(['Já tinha', 'Receitas', 'Despesas', 'Tenho'], [[euro(initial), euro(earned), euro(spent), euro(balance)]]) +
      table(['Separado', 'Livre'], [[euro(separated), euro(free)]]) +
      goals.sort(byName).map(g => section(g.name, `<p>Separado: <b>${euro(sum(g.entries))}</b>${g.target ? ' de ' + euro(g.target) : ''}${g.date ? ' · até ' + pt(g.date) : ''}</p>` +
        table(['Data', 'Valor'], [...g.entries].sort(byWhen).map(e => [pt(e.date), euro(e.amount)])))).join('');
  },
  async recurring() {
    return table(['Nome', 'Valor', 'Categoria', 'Frequência', 'Início', 'Fim'], (await DB.byType('recurring')).sort(byName)
      .map(r => [r.name, euro(r.amount), r.category, EVERY[r.every], pt(r.from), r.to ? pt(r.to) : '']));
  },
  async events() {
    return table(['Data', 'Hora', 'Evento', 'Local', 'Observações'], (await DB.byType('event')).filter(e => e.category === 'pessoal').sort(byWhen)
      .map(e => [pt(e.date), e.time, e.title, e.place, e.notes]));
  },
  async people() {
    const [people, specials] = await Promise.all([DB.byType('person'), DB.byType('special')]);
    return table(['Nome', 'Aniversário', 'Datas especiais', 'Notas'], people.sort(byName).map(p => [p.name, p.birthday ? pt(p.birthday) : '',
      specials.filter(s => s.personId === p.id).map(s => `${s.title}: ${pt(s.date)}`).join('\n'), p.notes]));
  },
  async lists() {
    const [lists, items] = await Promise.all([DB.byType('list'), DB.byType('listItem')]);
    return lists.sort(byName).map(l => section(l.name, table(['', 'Item', 'Categoria'], items.filter(i => i.listId === l.id).map(i => [mark(i.done), i.title, i.category])))).join('') || '<p>Sem listas.</p>';
  },
  async library() {
    return table(['Título', 'Autoria', 'Género', 'Concluído', 'Avaliação'], (await DB.byType('book')).sort((a, b) => a.author.localeCompare(b.author, 'pt'))
      .map(b => [b.title, b.author, b.genre, b.finished ? pt(b.finished) : '', '★'.repeat(b.rating)]));
  },
  async habits() {
    return table(['Hábito', 'Categoria', 'Frequência'], (await DB.byType('habit')).sort(byName).map(h => [h.name, h.category, frequencyText(h)]));
  },
  async trips() {
    return table(['Viagem', 'Destino', 'Partida', 'Regresso'], (await DB.byType('trip')).sort((a, b) => (a.from || '9999').localeCompare(b.from || '9999'))
      .map(t => [tripName(t), t.destination, t.from ? pt(t.from) : '', t.to ? pt(t.to) : '']));
  }
};

/* ---------- Conteúdo ---------- */
async function buildReport(key, o) {
  if ('from' in o && (!o.from || !o.to || o.to < o.from || o.to > addDays(o.from, 1100))) throw new Error('Escolhe um período válido (até 3 anos).');
  if (('date' in o && !o.date) || ('month' in o && !o.month)) throw new Error('Escolhe a data.');
  const courses = await DB.byType('course');
  const course = id => courses.find(c => c.id === id)?.name || '';
  const period = o.from ? `${pt(o.from)} a ${pt(o.to)}` : '';
  let subtitle = period, html = '';

  if (EXTRA_REPORTS[key]) {
    html = await EXTRA_REPORTS[key](o);
  } else if (key === 'daily') {
    const [plan, tasks, items] = await Promise.all([DB.get('planner:' + o.date), DB.byType('task'), agenda(o.date, o.date)]);
    subtitle = `${LONG_DAYS[weekday(toDate(o.date))]}, ${pt(o.date)}`;
    const [studies, topics] = await Promise.all([DB.byType('study'), DB.byType('topic')]);
    html = section('Compromissos, aulas e avaliações', table(['Hora', 'Nome', 'Tipo'], items.filter(x => !x.label.startsWith('Sessão de estudo')).map(x => [x.time, x.title, x.label]))) +
      section('Estudo', table(['', '★', 'Hora', 'Conteúdo', 'Cadeira', 'Min.'], studies.filter(s => s.date === o.date).sort(byWhen)
        .map(s => [mark(s.done), isStar(s) ? '★' : '', s.time, studyTitle(s, topics), course(s.courseId), s.duration]))) +
      section('Tarefas', table(['', '★', 'Hora', 'Tarefa', 'Cadeira'], tasks.filter(t => t.date === o.date).sort(byWhen).map(t => [mark(t.done), isStar(t) ? '★' : '', t.time, t.title, course(t.courseId)]))) +
      section('Observações', `<p>${cell(plan?.notes) || '—'}</p>`);
  } else if (key === 'timetable') {
    const [classes, records] = await Promise.all([DB.byType('class'), DB.byType('attendance')]);
    const rows = datesBetween(o.from, o.to).flatMap(d => classes.filter(c => occurs(c, d)).sort((a, b) => a.start.localeCompare(b.start)).map(c => {
      const a = records.find(r => r.id === attendanceId(c.id, d));
      return [`${LONG_DAYS[weekday(toDate(d))]} ${pt(d)}`, `${c.start}–${c.end}`, [c.name, course(c.courseId), c.kind].filter(Boolean).join('\n'), c.room,
        STATUS[a?.status || 'pending'] + (a?.status === 'absent' && a.reason ? ': ' + a.reason : '')];
    }));
    html = table(['Dia', 'Hora', 'Aula', 'Sala', 'Presença'], rows);
  } else if (key === 'assessments') {
    const list = (await DB.byType('assessment')).filter(a => inPeriod(a.date, o)).sort(byWhen);
    html = table(['Data', 'Hora', 'Tipo', 'Nome', 'Cadeira'], list.map(a => [pt(a.date), a.time, a.kind, assessmentName(a), course(a.courseId)])) +
      section('Trabalhos', table(['Prazo', 'Trabalho', 'Cadeira', 'Modalidade'], (await DB.byType('project')).filter(p => !p.date || inPeriod(p.date, o)).sort(byWhen)
        .map(p => [p.date ? pt(p.date) : '', p.title, course(p.courseId), p.mode])));
  } else if (key === 'study') {
    const topics = await DB.byType('topic');
    const list = (await DB.byType('study')).filter(s => inPeriod(s.date, o)).sort(byWhen);
    html = table(['', 'Data', 'Cadeira', 'Min.', 'Conteúdos e objetivos'], list.map(s => [mark(s.done) + (isStar(s) ? ' ★' : ''), `${pt(s.date)} ${s.time}`, course(s.courseId), s.duration,
      [studyTitle(s, topics), s.goals && 'Objetivos: ' + s.goals].filter(Boolean).join('\n')]));
  } else if (key === 'checklists') {
    const topics = await DB.byType('topic');
    html = courses.filter(c => !o.courseId || c.id === o.courseId).sort(byName).map(c => {
      const mine = topics.filter(t => t.courseId === c.id);
      const rows = mine.filter(t => !t.parentId).flatMap(t => [[mark(t.done), t.title], ...mine.filter(s => s.parentId === t.id).map(s => [mark(s.done), '— ' + s.title])]);
      return section(`${c.name} (${mine.filter(t => t.done).length} de ${mine.length})`, table(['', 'Matéria'], rows));
    }).join('') || '<p>Sem cadeiras.</p>';
  } else if (key === 'calendar') {
    const from = o.month + '-01', to = addDays(shiftMonth(o.month, 1) + '-01', -1);
    const items = await agenda(from, to);
    const cells = [...Array(weekday(toDate(from))).fill(''), ...datesBetween(from, to)];
    while (cells.length % 7) cells.push('');
    subtitle = monthName(o.month);
    html = `<table class="grid-month"><thead><tr>${WEEKDAYS.map(d => `<th>${d}</th>`).join('')}</tr></thead><tbody>${Array.from({ length: cells.length / 7 }, (_, w) =>
      `<tr>${cells.slice(w * 7, w * 7 + 7).map(d => `<td>${d ? `<b>${Number(d.slice(8))}</b>${items.filter(x => x.date === d).map(x => `<div>${esc(`${x.time} ${x.title}`)}</div>`).join('')}` : ''}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  } else if (key === 'week') {
    const from = monday(o.date), to = addDays(from, 6);
    const items = await agenda(from, to, true);
    subtitle = `${pt(from)} a ${pt(to)}`;
    html = datesBetween(from, to).map(d => section(`${LONG_DAYS[weekday(toDate(d))]} ${pt(d)}`,
      table(['Hora', 'Atividade', 'Tipo'], items.filter(x => x.date === d).map(x => [x.time, x.title, x.label])))).join('');
  } else if (key === 'tasks') {
    const list = (await DB.byType('task')).filter(t => !t.date || inPeriod(t.date, o)).sort(byWhen);
    subtitle += ' (inclui tarefas sem data)';
    html = table(['', 'Data', 'Tarefa', '★', 'Categoria'], list.map(t => [mark(t.done), t.date ? `${pt(t.date)} ${t.time}` : '', t.title, isStar(t) ? '★' : '', t.category || course(t.courseId)]));
  } else if (key === 'notes') {
    const chosen = (await DB.byType('note')).filter(n => o.notes.includes(n.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    html = chosen.map(n => section(n.title || 'Nota de ' + pt(iso(new Date(n.createdAt))), `<p>${cell(n.text)}</p>${n.remind ? `<p>Lembrete: ${pt(n.remind)} ${esc(n.remindTime)}</p>` : ''}`)).join('') || '<p>Nenhuma nota escolhida.</p>';
  } else if (TRIP_REPORTS.includes(key)) {
    const trip = o.trip && await DB.get(o.trip);
    if (!trip) throw new Error('Cria primeiro uma viagem.');
    subtitle = [tripName(trip), trip.destination, trip.from && pt(trip.from), trip.to && pt(trip.to)].filter(Boolean).join(' · ');
    const mine = async type => (await DB.byType(type)).filter(r => r.tripId === trip.id);
    if (key === 'itinerary') {
      const all = (await mine('activity')).filter(a => !o.day || a.date === o.day);
      html = [...new Set(all.map(a => a.date || ''))].sort().map(d => section(d ? `${LONG_DAYS[weekday(toDate(d))]} ${pt(d)}` : 'Sem dia definido',
        table(['', 'Hora', 'Atividade', 'Local', 'Observações'], all.filter(a => (a.date || '') === d)
          .sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || (a.time || '99').localeCompare(b.time || '99'))
          .map(a => [mark(a.done), a.time, a.title, a.place, a.notes])))).join('') || '<p>Sem atividades.</p>';
    } else if (key === 'tripBudget') {
      const list = (await mine('expense')).sort(byWhen), spent = sum(list);
      html = `<p>Gasto: <b>${euro(spent)}</b>${trip.budget ? `<br>Orçamento: ${euro(trip.budget)}<br>${trip.budget >= spent ? 'Restante' : 'Excedido em'}: ${euro(Math.abs(trip.budget - spent))}` : ''}</p>` +
        table(['Data', 'Categoria', 'Descrição', 'Valor'], list.map(e => [pt(e.date), e.category, e.description, euro(e.amount)]));
    } else if (key === 'tripChecklist') {
      const list = (await mine('packItem')).sort((a, b) => (a.category || '').localeCompare(b.category || '', 'pt'));
      html = table(['', 'Lista', 'Item'], list.map(i => [mark(i.done), i.category, i.title]));
    } else if (key === 'bookings') {
      html = table(['Tipo e nome', 'Data e hora', 'Local', 'Referência', 'Observações'], (await mine('booking')).sort(byWhen)
        .map(b => [`${b.kind}\n${b.name}`, `${b.date ? pt(b.date) : ''} ${b.time}`, b.place, b.reference, b.notes]));
    } else {
      html = table(['', 'Cidade', 'Local', 'Morada', 'Link'], (await mine('spot')).sort((a, b) => (a.city || '').localeCompare(b.city || '', 'pt'))
        .map(s => [mark(s.done), s.city, `${s.name}\n${s.kind}`, s.address, s.link]));
    }
  } else if (key === 'tracker' || key === 'habitHistory') {
    const [habits, logs] = await Promise.all([DB.byType('habit'), DB.byType('habitLog')]);
    habits.sort(byName);
    if (key === 'tracker') {
      const days = datesBetween(o.month + '-01', addDays(shiftMonth(o.month, 1) + '-01', -1));
      const done = new Set(logs.map(l => l.habitId + l.date));
      subtitle = monthName(o.month);
      html = habits.length ? `<table class="grid-habits"><thead><tr><th>Hábito</th>${days.map(d => `<th>${Number(d.slice(8))}</th>`).join('')}</tr></thead>
        <tbody>${habits.map(h => `<tr><td>${esc(h.name)}</td>${days.map(d => `<td>${done.has(h.id + d) ? '●' : isDue(h, toDate(d)) ? '○' : ''}</td>`).join('')}</tr>`).join('')}</tbody></table>
        <p>● realizado · ○ programado · vazio: não programado</p>` : '<p>Sem hábitos.</p>';
    } else {
      const months = [];
      for (let m = o.from.slice(0, 7); m <= o.to.slice(0, 7); m = shiftMonth(m, 1)) months.push(m);
      subtitle = `${monthName(months[0])} a ${monthName(months.at(-1))} (meses completos)`;
      html = months.map(m => section(monthName(m), table(['Hábito', 'Dias realizados', 'Cumprimento'], habits.map(h => {
        const s = habitStats(h, logs, m);
        return [h.name, s.total, s.planned ? Math.round(s.kept / s.planned * 100) + '%' : '—'];
      })))).join('');
    }
  } else {
    const [expenses, incomes] = await Promise.all([DB.byType('expense'), DB.byType('income')]);
    const spent = expenses.filter(e => inPeriod(e.date, o)).sort(byWhen), earned = incomes.filter(e => inPeriod(e.date, o)).sort(byWhen);
    if (key === 'expenses') html = table(['Data', 'Categoria', 'Descrição', 'Valor'], spent.map(e => [pt(e.date), e.category, e.description, euro(e.amount)])) + `<p><b>Total: ${euro(sum(spent))}</b></p>`;
    else if (key === 'incomes') html = table(['Data', 'Origem', 'Valor'], earned.map(e => [pt(e.date), e.source, euro(e.amount)])) + `<p><b>Total: ${euro(sum(earned))}</b></p>`;
    else {
      const categories = [...new Set(spent.map(e => e.category))].map(c => [c, sum(spent.filter(e => e.category === c))]).sort((a, b) => b[1] - a[1]);
      const months = [...new Set([...spent, ...earned].map(x => x.date.slice(0, 7)))].sort();
      html = table(['Receitas', 'Despesas', 'Saldo'], [[euro(sum(earned)), euro(sum(spent)), euro(sum(earned) - sum(spent))]]) +
        section('Despesas por categoria', table(['Categoria', 'Valor', 'Peso'], categories.map(([c, v]) => [c, euro(v), Math.round(v / (sum(spent) || 1) * 100) + '%']))) +
        section('Evolução mensal', table(['Mês', 'Receitas', 'Despesas', 'Saldo'], months.map(m => {
          const i = sum(earned.filter(x => x.date.startsWith(m))), e = sum(spent.filter(x => x.date.startsWith(m)));
          return [monthName(m), euro(i), euro(e), euro(i - e)];
        })));
    }
  }
  return `<header><h1>✿ ${esc(REPORT_NAMES[key])} ✿</h1><p>${esc(subtitle)}</p></header>${html}<footer>🌷 My Life Planner · ${pt(today)} 🌷</footer>`;
}

/* ---------- Janela de exportação ---------- */
async function openExport(key) {
  await flushAll();
  dialog.classList.add('wide');
  dialog.innerHTML = `<h2>Exportar PDF</h2>
    <label>Conteúdo<select data-content>${Object.entries(REPORT_GROUPS).map(([group, items]) => `<optgroup label="${group}">${Object.entries(items).map(([k, v]) =>
      `<option value="${k}" ${k === key ? 'selected' : ''}>${v}</option>`).join('')}</optgroup>`).join('')}</select></label>
    <form id="options"></form>
    <p>No passo seguinte abre a impressão do Chrome: escolhe <b>«Guardar como PDF»</b>, papel <b>A4</b>, e toca no botão de descarregar.</p>
    <div class="row"><button class="primary" data-save>Guardar como PDF / Imprimir</button><button data-close>Fechar</button></div>
    <h3>Pré-visualização</h3><div class="report preview"></div>`;
  const options = $('#options', dialog), preview = $('.preview', dialog), button = $('[data-save]', dialog);
  let turn = 0;
  const update = async () => {
    const mine = ++turn, form = new FormData(options), o = Object.fromEntries(form);
    o.notes = form.getAll('note');
    button.disabled = true;
    try {
      const html = await buildReport(key, o);
      if (mine !== turn) return;
      preview.innerHTML = html; button.disabled = false;
    } catch (error) { if (mine === turn) preview.innerHTML = `<p>${esc(error.message)}</p>`; }
  };
  const choose = async () => { options.innerHTML = await reportOptions(key); await update(); };
  $('[data-content]', dialog).onchange = e => { key = e.target.value; choose().catch(fail); };
  options.onchange = update;
  options.onsubmit = e => e.preventDefault();
  $('[data-close]', dialog).onclick = () => dialog.close();
  button.onclick = () => {
    let box = $('#print');
    if (!box) document.body.append(box = Object.assign(document.createElement('div'), { id: 'print', className: 'report' }));
    box.innerHTML = preview.innerHTML;
    const title = document.title;
    document.title = `${REPORT_NAMES[key]} ${today}`; // nome sugerido para o ficheiro
    window.addEventListener('afterprint', () => document.title = title, { once: true });
    window.print();
  };
  dialog.addEventListener('close', () => dialog.classList.remove('wide'), { once: true });
  if (!dialog.open) dialog.showModal();
  await choose();
}
document.addEventListener('click', e => {
  const button = e.target.closest('[data-report]');
  if (button) openExport(button.dataset.report).catch(fail);
});
