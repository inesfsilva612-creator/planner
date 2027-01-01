// Saúde, Finanças e Vida Pessoal. Reutiliza os componentes de app.js e academic.js.
const EXPENSE_CATEGORIES = ['Alimentação', 'Casa', 'Transportes', 'Estudos', 'Saúde', 'Lazer', 'Roupa', 'Subscrições', 'Outros'];
const EVERY = { weekly: 'Semanal', biweekly: 'Quinzenal', monthly: 'Mensal', quarterly: 'Trimestral', yearly: 'Anual' };

/* ---------- Dinheiro: guardado em cêntimos inteiros, sem erros de arredondamento ---------- */
const euro = cents => new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR' }).format(cents / 100);
function parseMoney(text) {
  let s = String(text).replace(/[\s€]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return /^\d+(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : NaN;
}
const moneyValue = cents => cents ? (cents / 100).toFixed(2).replace('.', ',') : '';
const moneyField = (label, name, cents, required = true) => field(label, name, moneyValue(cents), 'text', `inputmode="decimal" ${required ? 'required' : ''}`);
const sum = list => list.reduce((n, x) => n + x.amount, 0);
const monthName = m => new Intl.DateTimeFormat('pt-PT', { month: 'long', year: 'numeric' }).format(toDate(m + '-01'));

/* ---------- Saldo: o que já tinha + receitas - despesas (até hoje) ---------- */
async function money() {
  const [wallet, incomes, expenses, goals] = await Promise.all([DB.get('wallet'), DB.byType('income'), DB.byType('expense'), DB.byType('goal')]);
  const initial = wallet?.initial ?? wallet?.base ?? 0; // «base»: formato anterior
  const earned = sum(incomes.filter(x => x.date <= today)), spent = sum(expenses.filter(x => x.date <= today));
  const balance = initial + earned - spent;
  const separated = goals.reduce((n, g) => n + sum(g.entries), 0);
  return { wallet, goals, initial, earned, spent, balance, separated, free: balance - separated };
}
function walletForm(initial) {
  openForm('Dinheiro que já tinha', moneyField('Valor (€)', 'amount', initial > 0 ? initial : 0, false) +
    '<p class="empty">Escreve o dinheiro que tinhas antes das receitas que registas na aplicação. As receitas somam-se a este valor e as despesas subtraem-se.</p>',
    async data => {
      const text = data.get('amount').trim(), value = text ? parseMoney(text) : 0;
      if (!needs(Number.isInteger(value), 'Esse valor não é válido.')) return false;
      await DB.put({ id: 'wallet', type: 'wallet', initial: value });
    });
}

/* ---------- Pagamentos recorrentes: cada ocorrência gera UMA despesa ---------- */
function dueDate(r, n) {
  if (r.every === 'weekly') return addDays(r.from, 7 * n);
  if (r.every === 'biweekly') return addDays(r.from, 14 * n);
  const [y, m, d] = r.from.split('-').map(Number);
  const first = new Date(y, m - 1 + n * { monthly: 1, quarterly: 3, yearly: 12 }[r.every], 1);
  first.setDate(Math.min(d, new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()));
  return iso(first);
}
async function materialize() {
  for (const r of await DB.byType('recurring')) {
    const limit = r.to && r.to < today ? r.to : today;
    if (r.until && r.until >= limit) continue;
    for (let n = 0, date = r.from; date <= limit; date = dueDate(r, ++n)) {
      const id = `rec:${r.id}:${date}`; // id fixo: nunca duplica
      if ((!r.until || date > r.until) && !await DB.get(id))
        await DB.put({ id, type: 'expense', date, amount: r.amount, category: r.category, description: r.name, recurringId: r.id });
    }
    await DB.put({ ...r, until: limit });
  }
}

/* ---------- Aniversários e datas especiais na agenda ---------- */
function anniversary(date, year) {
  const [, m, d] = date.split('-').map(Number);
  return iso(new Date(year, m - 1, Math.min(d, new Date(year, m, 0).getDate())));
}
async function lifeAgenda(from, to, add) {
  const [people, specials, workouts] = await Promise.all(['person', 'special', 'workout'].map(t => DB.byType(t)));
  const yearly = (date, title, label, open) => {
    for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
      const day = anniversary(date, y);
      if (day >= date) add(day, '', title, 'pessoal', label, open);
    }
  };
  people.filter(p => p.birthday).forEach(p => yearly(p.birthday, `Aniversário: ${p.name}`, 'Aniversário', () => personForm(p)));
  specials.forEach(s => {
    const name = people.find(p => p.id === s.personId)?.name || '';
    const title = `${s.title} · ${name}`;
    if (s.repeat === 'no') add(s.date, '', title, 'pessoal', 'Data especial', () => specialForm(s));
    else yearly(s.date, title, 'Data especial', () => specialForm(s));
  });
  workouts.forEach(w => add(w.date, w.time, (w.done ? '✓ ' : '') + w.sport, 'saude', `Treino · ${w.duration} min`, () => workoutForm(w)));
}

/* ---------- Formulários ---------- */
function workoutForm(w = {}) {
  recordForm('workout', w, 'treino',
    field('Modalidade', 'sport', w.sport, 'text', 'required') + field('Data', 'date', w.date || today, 'date', 'required') +
    field('Hora (opcional)', 'time', w.time, 'time') + field('Duração em minutos', 'duration', w.duration || 45, 'number', 'required min="1" max="1440"') +
    select('Estado', 'state', [['planned', 'Planeado'], ['done', 'Realizado']], w.done ? 'done' : 'planned'),
    { prepare: n => { n.done = n.state === 'done'; delete n.state; return needs(n.sport, 'Escreve a modalidade.'); } });
}
const sleepMinutes = s => { const min = t => t.split(':').reduce((h, m) => h * 60 + Number(m), 0); return (min(s.wake) - min(s.bed) + 1440) % 1440; };
const hours = min => `${Math.floor(min / 60)} h ${pad(Math.round(min % 60))}`;
function sleepForm(s = {}) {
  recordForm('sleep', s, 'registo de sono',
    field('Data em que acordaste', 'date', s.date || today, 'date', 'required') +
    field('Hora de deitar', 'bed', s.bed, 'time', 'required') + field('Hora de acordar', 'wake', s.wake, 'time', 'required'),
    { prepare: n => needs(n.bed !== n.wake, 'As duas horas não podem ser iguais.') });
}
const categoryField = (value, used) => field('Categoria', 'category', value, 'text', 'required list="categories" maxlength="40"') +
  `<datalist id="categories">${[...new Set([...EXPENSE_CATEGORIES, ...used])].map(c => `<option value="${esc(c)}">`).join('')}</datalist>`;
const withAmount = (next, key = 'amount') => { next[key] = parseMoney(next[key]); return needs(next[key] > 0, 'Escreve um valor válido, por exemplo 12,50.'); };
async function expenseForm(x = {}) {
  const used = (await DB.byType('expense')).map(e => e.category);
  recordForm('expense', x, 'despesa', moneyField('Valor (€)', 'amount', x.amount) + field('Data', 'date', x.date || today, 'date', 'required') +
    categoryField(x.category, used) + field('Descrição', 'description', x.description), { prepare: n => withAmount(n) });
}
function incomeForm(x = {}) {
  recordForm('income', x, 'receita', moneyField('Valor (€)', 'amount', x.amount) + field('Data', 'date', x.date || today, 'date', 'required') +
    field('Origem', 'source', x.source, 'text', 'required'), { prepare: n => withAmount(n) && needs(n.source, 'Indica a origem.') });
}
async function recurringForm(r = {}) {
  const used = (await DB.byType('expense')).map(e => e.category);
  recordForm('recurring', r, 'pagamento recorrente', field('Nome', 'name', r.name, 'text', 'required') + moneyField('Valor (€)', 'amount', r.amount) +
    categoryField(r.category, used) + select('Frequência', 'every', Object.entries(EVERY), r.every || 'monthly') +
    field('Data de início', 'from', r.from || today, 'date', 'required') + field('Data de fim (opcional)', 'to', r.to, 'date'),
    { prepare: n => withAmount(n) && needs(!n.to || n.to >= n.from, 'A data de fim é anterior ao início.'),
      confirmText: 'Eliminar este pagamento recorrente? As despesas já registadas mantêm-se no histórico.' });
}
async function budgetForm(month, budget, categories) {
  openForm(`Orçamento de ${monthName(month)}`, moneyField('Orçamento total (€)', 'total', budget.total, false) +
    '<p>Limites por categoria (deixa vazio para não limitar)</p>' +
    categories.map((c, i) => moneyField(esc(c), 'limit' + i, budget.limits[c], false)).join(''),
    async data => {
      const read = key => { const v = String(data.get(key)).trim(); return v ? parseMoney(v) : 0; };
      const limits = {};
      for (let i = 0; i < categories.length; i++) {
        const value = read('limit' + i);
        if (Number.isNaN(value)) return needs(false, 'Há um valor inválido.');
        if (value) limits[categories[i]] = value;
      }
      const total = read('total');
      if (Number.isNaN(total)) return needs(false, 'Há um valor inválido.');
      await DB.put({ id: 'budget:' + month, type: 'budget', month, total, limits });
    });
}
function goalForm(g = {}) {
  recordForm('goal', g, 'propósito', field('Para que é o dinheiro?', 'name', g.name, 'text', 'required') +
    moneyField('Meta a atingir (€, opcional)', 'target', g.target, false) + field('Data da meta (opcional)', 'date', g.date, 'date'),
    { prepare: n => {
        n.entries ||= [];
        n.target = n.target ? parseMoney(n.target) : 0;
        return needs(Number.isInteger(n.target), 'Esse valor não é válido.') && needs(n.name, 'Escreve o propósito.');
      }, confirmText: 'Eliminar este propósito? O dinheiro separado volta a ficar livre.' });
}
function savingForm(goal, entry = {}) {
  openForm(`${esc(goal.name)}`, select('O que queres fazer?', 'action', [['add', 'Separar dinheiro'], ['take', 'Retirar (volta a ficar livre)']], entry.amount < 0 ? 'take' : 'add') +
    moneyField('Valor (€)', 'amount', Math.abs(entry.amount || 0)) + field('Data', 'date', entry.date || today, 'date', 'required'),
    async data => {
      const value = parseMoney(data.get('amount')), take = data.get('action') === 'take';
      if (!needs(value > 0, 'Escreve um valor válido.')) return false;
      const others = goal.entries.filter(e => e.id !== entry.id);
      if (take && !needs(value <= sum(others), `Só tens ${euro(sum(others))} separados aqui.`)) return false;
      const next = { id: entry.id || DB.newId(), amount: take ? -value : value, date: data.get('date') };
      await DB.put({ ...goal, entries: [...others, next] });
    },
    entry.id && (async () => {
      if (!confirm('Eliminar este movimento?')) return false;
      await DB.put({ ...goal, entries: goal.entries.filter(e => e.id !== entry.id) });
    }));
}
function personForm(p = {}) {
  recordForm('person', p, 'pessoa', field('Nome', 'name', p.name, 'text', 'required') + field('Aniversário (opcional)', 'birthday', p.birthday, 'date') +
    area('Notas', 'notes', p.notes), { prepare: n => needs(n.name, 'Escreve um nome.'),
    confirmText: 'Eliminar esta pessoa e as suas datas especiais?',
    onDelete: async () => DB.remove(p.id, ...(await DB.byType('special')).filter(s => s.personId === p.id).map(s => s.id)) });
}
function specialForm(s) {
  recordForm('special', s, 'data especial', field('Descrição', 'title', s.title, 'text', 'required') + field('Data', 'date', s.date, 'date', 'required') +
    select('Repetição', 'repeat', [['yes', 'Todos os anos'], ['no', 'Só uma vez']], s.repeat), { prepare: n => needs(n.title, 'Escreve uma descrição.') });
}
function listForm(l = {}) {
  recordForm('list', l, 'lista', field('Nome da lista', 'name', l.name, 'text', 'required'), {
    prepare: n => needs(n.name, 'Escreve um nome.'), confirmText: 'Eliminar a lista e todos os seus itens?',
    onDelete: async () => DB.remove(l.id, ...(await DB.byType('listItem')).filter(i => i.listId === l.id).map(i => i.id)) });
}
function itemForm(i) {
  recordForm('listItem', i, 'item', field('Nome', 'title', i.title, 'text', 'required') + field('Categoria (opcional)', 'category', i.category),
    { prepare: n => needs(n.title, 'Escreve um nome.') });
}
// Reduz a capa antes de guardar, para não encher o armazenamento.
async function shrink(file) {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 500 / Math.max(image.width, image.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', .82);
}
function bookForm(b = {}) {
  recordForm('book', b, 'livro', field('Título', 'title', b.title, 'text', 'required') + field('Autora ou autor', 'author', b.author, 'text', 'required') +
    `<label>Capa${b.cover ? ' (já tem; escolhe para substituir)' : ''}<input type="file" accept="image/*" data-cover></label>` +
    field('Género literário', 'genre', b.genre) + field('Data de conclusão', 'finished', b.finished, 'date') +
    select('Avaliação', 'rating', [[0, 'Sem avaliação'], ...[1, 2, 3, 4, 5].map(n => [n, '★'.repeat(n)])], b.rating || 0),
    { prepare: async n => {
        n.rating = Number(n.rating);
        const file = $('[data-cover]', dialog).files[0];
        if (file) try { n.cover = await shrink(file); } catch { return needs(false, 'Não consegui ler essa imagem.'); }
        return needs(n.title && n.author, 'Preenche o título e a autoria.');
      } });
}

/* ---------- Páginas ---------- */
const view_ = { saude: 'exercicio', financas: 'dinheiro', pessoal: 'eventos', week: null, month: null, category: '', sort: 'author', search: '' };
const chart = rows => `<div class="chart">${rows.map(([label, value, max, text, cls = '']) =>
  `<span>${esc(label)}</span><div class="bar ${cls}"><i style="width:${max ? Math.min(100, value / max * 100) : 0}%"></i></div><small>${esc(text)}</small>`).join('')}</div>`;
const simple = (r, title, details, extra = '') => `<li class="item"><button class="main event" data-edit="${esc(r.id)}">${esc(title)}<small>${esc(details)}</small></button>${extra}</li>`;
const list = (items, message) => items.length ? `<ul>${items.join('')}</ul>` : empty(message);
const monthPicker = month => `<label>Mês<input type="month" data-month value="${month}"></label>`;

const PILLAR_PAGES = {
  saude: { tabs: { exercicio: 'Exercício físico', sono: 'Sono' }, panels: {
    async exercicio(panel) {
      const all = await DB.byType('workout');
      const start = view_.week || monday(today), end = addDays(start, 6);
      const days = LONG_DAYS.map((name, i) => [name, addDays(start, i)]);
      const history = all.filter(w => w.date < start).sort((a, b) => b.date.localeCompare(a.date));
      panel.innerHTML = `<section class="card">${head('Plano semanal', newButton('Treino'))}
          <div class="nav"><button data-week="-7" aria-label="Semana anterior">‹</button><b>${pt(start)} a ${pt(end)}</b><button data-week="7" aria-label="Semana seguinte">›</button></div>
          <p class="center">${all.filter(w => w.done && w.date >= start && w.date <= end).length} de ${all.filter(w => w.date >= start && w.date <= end).length} treinos realizados</p>
          <div class="row"><button data-copy>Copiar o plano da semana anterior</button></div>
          ${days.map(([name, date]) => `<h3>${name} ${pt(date).slice(0, 5)} <button data-day="${date}" aria-label="Adicionar treino">+</button></h3>
            <ul>${all.filter(w => w.date === date).map(w => row(w, w.sport, `${w.time} ${w.duration} min`, '#923E3E')).join('')}</ul>`).join('')}</section>
        <section class="card">${head('Histórico')}${list(history.map(w => row(w, w.sport, `${pt(w.date)} · ${w.duration} min · ${w.done ? 'Realizado' : 'Não realizado'}`, '#923E3E')), 'Ainda sem treinos anteriores.')}</section>`;
      actions(panel, all, { create: () => workoutForm(), edit: workoutForm, extra: async b => {
        if (b.dataset.week) { view_.week = addDays(start, Number(b.dataset.week)); await render(); }
        if (b.dataset.day) workoutForm({ date: b.dataset.day });
        if ('copy' in b.dataset) {
          let added = 0;
          for (const w of all.filter(w => w.date >= addDays(start, -7) && w.date < start)) {
            const date = addDays(w.date, 7);
            if (all.some(x => x.date === date && x.sport === w.sport && x.time === w.time)) continue;
            await DB.put({ ...w, id: DB.newId(), date, done: false }); added++;
          }
          await render(); toast(added ? `${added} treinos copiados.` : 'Não havia treinos novos para copiar.');
        }
      } });
    },
    async sono(panel) {
      const all = (await DB.byType('sleep')).sort((a, b) => b.date.localeCompare(a.date));
      const daily = date => all.filter(s => s.date === date).reduce((n, s) => n + sleepMinutes(s), 0);
      const lastDays = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13));
      const weeks = [...new Set(all.map(s => monday(s.date)))];
      panel.innerHTML = `<section class="card">${head('Sono', newButton('Noite'))}
          <h3>Últimos 14 dias</h3>${chart(lastDays.map(d => [pt(d).slice(0, 5), daily(d), 720, daily(d) ? hours(daily(d)) : '—']))}</section>
        <section class="card">${head('Médias semanais')}${list(weeks.map(w => {
          const dates = [...new Set(all.filter(s => monday(s.date) === w).map(s => s.date))];
          return `<li>${pt(w)} a ${pt(addDays(w, 6))}: <b>${hours(dates.reduce((n, d) => n + daily(d), 0) / dates.length)}</b> (${dates.length} dias)</li>`;
        }), 'Sem registos.')}</section>
        <section class="card">${head('Histórico diário')}${list(all.map(s => simple(s, `${pt(s.date)} · ${hours(sleepMinutes(s))}`, `Deitar ${s.bed} · Acordar ${s.wake}`)), 'Sem registos.')}</section>`;
      actions(panel, all, { create: () => sleepForm(), edit: sleepForm });
    }
  } },

  financas: { tabs: { dinheiro: 'O meu dinheiro', despesas: 'Despesas', receitas: 'Receitas', orcamento: 'Orçamento', recorrentes: 'Recorrentes', resumo: 'Resumo' }, panels: {
    async dinheiro(panel) {
      const { wallet, goals, initial, earned, spent, balance, separated, free } = await money();
      goals.sort(byName);
      panel.innerHTML = `<section class="card">${head('O meu dinheiro', `<button class="soft" data-wallet>${wallet ? 'Alterar o que já tinha' : 'Indicar o que já tinha'}</button>`)}
          ${wallet ? '' : empty('Começa por indicar quanto dinheiro já tens.')}
          <p>Já tinha: ${euro(initial)}<br>+ Receitas: ${euro(earned)}<br>− Despesas: ${euro(spent)}<br>Tenho: <b>${euro(balance)}</b></p>
          <p>Separado: <b>${euro(separated)}</b><br>Livre para gastar: <b>${euro(free)}</b></p>
          ${free < 0 ? '<p><b>Atenção: tens mais dinheiro separado do que o saldo.</b></p>' : ''}</section>
        <section class="card">${head('Dinheiro separado', newButton('Propósito'))}
          <p class="empty">Separar não é gastar: o dinheiro continua a ser teu. Quando o gastares, regista a despesa e retira o valor aqui.</p></section>` +
        goals.map(g => `<section class="card">${head(esc(g.name), `<button data-edit="${esc(g.id)}">✎ Editar</button>`)}
          <p>Separado: <b>${euro(sum(g.entries))}</b>${g.target ? ` de ${euro(g.target)}` : ''}${g.date ? ' · até ' + pt(g.date) : ''}</p>
          ${g.target ? chart([['Meta', Math.max(0, sum(g.entries)), g.target, Math.round(sum(g.entries) / g.target * 100) + '%']]) : ''}
          <ul>${[...g.entries].sort((a, b) => b.date.localeCompare(a.date)).map(e => `<li class="item"><button class="main" data-entry="${esc(e.id)}" data-goal="${esc(g.id)}">${e.amount > 0 ? '+' : ''}${euro(e.amount)}<small>${pt(e.date)}</small></button></li>`).join('')}</ul>
          <div class="row"><button class="soft" data-save="${esc(g.id)}">Separar ou retirar</button></div></section>`).join('');
      actions(panel, goals, { create: () => goalForm(), edit: goalForm, extra: b => {
        if ('wallet' in b.dataset) return walletForm(initial);
        const goal = goals.find(g => g.id === (b.dataset.save || b.dataset.goal));
        if (goal) savingForm(goal, goal.entries.find(e => e.id === b.dataset.entry));
      } });
    },
    async despesas(panel) {
      const all = (await DB.byType('expense')).sort((a, b) => b.date.localeCompare(a.date));
      const month = view_.month || today.slice(0, 7);
      const shown = all.filter(e => e.date.startsWith(month) && (!view_.category || e.category === view_.category));
      panel.innerHTML = `<section class="card">${head('Despesas', newButton('Despesa'))}${monthPicker(month)}
        ${select('Categoria', 'category', [['', 'Todas'], ...[...new Set(all.map(e => e.category))].map(c => [c, c])], view_.category)}
        <p>Total: <b>${euro(sum(shown))}</b></p>
        ${list(shown.map(e => simple(e, `${euro(e.amount)} · ${e.description || e.category}`, `${pt(e.date)} · ${e.category}${e.recurringId ? ' · Recorrente' : ''}`)), 'Sem despesas neste mês.')}</section>`;
      actions(panel, all, { create: () => expenseForm(), edit: expenseForm });
    },
    async receitas(panel) {
      const all = (await DB.byType('income')).sort((a, b) => b.date.localeCompare(a.date));
      panel.innerHTML = `<section class="card">${head('Receitas', newButton('Receita'))}<p>Total registado: <b>${euro(sum(all))}</b></p>
        ${list(all.map(x => simple(x, `${euro(x.amount)} · ${x.source}`, pt(x.date))), 'Sem receitas.')}</section>`;
      actions(panel, all, { create: () => incomeForm(), edit: incomeForm });
    },
    async orcamento(panel) {
      const month = view_.month || today.slice(0, 7);
      const [all, budgets] = await Promise.all([DB.byType('expense'), DB.byType('budget')]);
      const budget = budgets.find(b => b.month === month) || { total: 0, limits: {} };
      const spent = all.filter(e => e.date.startsWith(month));
      const by = c => sum(spent.filter(e => e.category === c));
      const categories = [...new Set([...EXPENSE_CATEGORIES, ...all.map(e => e.category), ...Object.keys(budget.limits)])];
      const left = (limit, used) => limit >= used ? `Disponível ${euro(limit - used)}` : `Excedido em ${euro(used - limit)}`;
      const previous = budgets.filter(b => b.month < month).sort((a, b) => b.month.localeCompare(a.month))[0];
      panel.innerHTML = `<section class="card">${head('Orçamento mensal', '<button class="soft" data-define>Definir</button>')}${monthPicker(month)}
        <h3>Total</h3>${budget.total ? chart([['Gasto', sum(spent), budget.total, `${euro(sum(spent))} de ${euro(budget.total)}`]]) + `<p><b>${left(budget.total, sum(spent))}</b></p>` : empty(`Sem orçamento total. Gasto: ${euro(sum(spent))}`)}
        <h3>Por categoria</h3>${Object.keys(budget.limits).length ? chart(Object.entries(budget.limits).map(([c, v]) => [c, by(c), v, `${euro(by(c))} de ${euro(v)} · ${left(v, by(c))}`, by(c) > v ? 'over' : ''])) : empty('Sem limites definidos.')}
        ${!budgets.some(b => b.month === month) && previous ? `<div class="row"><button data-repeat-budget>Copiar de ${esc(monthName(previous.month))}</button></div>` : ''}</section>`;
      actions(panel, [], { extra: async b => {
        if ('define' in b.dataset) budgetForm(month, budget, categories);
        if ('repeatBudget' in b.dataset) { await DB.put({ ...previous, id: 'budget:' + month, month }); await render(); }
      } });
    },
    async recorrentes(panel) {
      const all = await DB.byType('recurring');
      const next = r => { let n = 0, d = r.from; while (d <= today) d = dueDate(r, ++n); return r.to && d > r.to ? 'Terminado' : 'Próximo: ' + pt(d); };
      panel.innerHTML = `<section class="card">${head('Despesas recorrentes', newButton('Pagamento'))}
        <p>Na data de cada pagamento, a despesa é registada sozinha, uma única vez. Não a lances também à mão.</p>
        ${list(all.map(r => simple(r, `${r.name} · ${euro(r.amount)}`, `${EVERY[r.every]} · ${r.category} · ${next(r)}`)), 'Sem pagamentos recorrentes.')}</section>`;
      actions(panel, all, { create: () => recurringForm(), edit: recurringForm });
    },
    async resumo(panel) {
      const month = view_.month || today.slice(0, 7);
      const [expenses, incomes] = await Promise.all([DB.byType('expense'), DB.byType('income')]);
      const of = (items, m) => items.filter(x => x.date.startsWith(m));
      const spent = of(expenses, month), earned = of(incomes, month);
      const categories = [...new Set(spent.map(e => e.category))].map(c => [c, sum(spent.filter(e => e.category === c))]).sort((a, b) => b[1] - a[1]);
      const months = Array.from({ length: 6 }, (_, i) => { const d = toDate(month + '-01'); d.setMonth(d.getMonth() - 5 + i); return iso(d).slice(0, 7); });
      const top = Math.max(1, ...months.flatMap(m => [sum(of(expenses, m)), sum(of(incomes, m))]));
      panel.innerHTML = `<section class="card">${head('Resumo financeiro')}${monthPicker(month)}
          <p>Receitas: <b>${euro(sum(earned))}</b><br>Despesas: <b>${euro(sum(spent))}</b><br>Saldo: <b>${euro(sum(earned) - sum(spent))}</b></p></section>
        <section class="card">${head('Despesas por categoria')}${categories.length ? chart(categories.map(([c, v]) => [c, v, sum(spent), `${euro(v)} · ${Math.round(v / sum(spent) * 100)}%`])) : empty('Sem despesas neste mês.')}</section>
        <section class="card">${head('Evolução mensal')}${months.map(m => `<h3>${esc(monthName(m))}</h3>` +
          chart([['Receitas', sum(of(incomes, m)), top, euro(sum(of(incomes, m))), 'income'], ['Despesas', sum(of(expenses, m)), top, euro(sum(of(expenses, m)))]])).join('')}</section>`;
      panel.onclick = null;
    }
  } },

  pessoal: { tabs: { eventos: 'Eventos e planos', pessoas: 'Pessoas', listas: 'Listas', biblioteca: 'A Minha Biblioteca' }, panels: {
    async eventos(panel) {
      const all = (await DB.byType('event')).filter(e => e.category === 'pessoal').sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
      const show = items => items.map(e => simple(e, e.title, [pt(e.date), e.time, e.place, e.notes].filter(Boolean).join(' · ')));
      const past = all.filter(e => e.date < today).reverse();
      panel.innerHTML = `<section class="card">${head('Eventos e planos', newButton('Evento'))}${list(show(all.filter(e => e.date >= today)), 'Sem planos por vir.')}
        ${past.length ? `<details><summary>Anteriores (${past.length})</summary>${list(show(past), '')}</details>` : ''}</section>`;
      actions(panel, all, { create: () => eventForm({ date: today, category: 'pessoal' }), edit: eventForm });
    },
    async pessoas(panel) {
      const [people, specials] = await Promise.all([DB.byType('person'), DB.byType('special')]);
      people.sort(byName);
      panel.innerHTML = `<section class="card">${head('Pessoas importantes', newButton('Pessoa'))}${people.length ? '' : empty('Ainda não adicionaste ninguém.')}</section>` +
        people.map(p => `<section class="card">${head(esc(p.name), `<button data-edit="${esc(p.id)}">✎ Editar</button>`)}
          <p>${p.birthday ? '🎂 ' + pt(p.birthday) : 'Sem aniversário registado'}</p><p class="pre">${esc(p.notes)}</p>
          <ul>${specials.filter(s => s.personId === p.id).map(s => simple(s, s.title, `${pt(s.date)} · ${s.repeat === 'no' ? 'Uma vez' : 'Todos os anos'}`)).join('')}</ul>
          <div class="row"><button class="soft" data-special="${esc(p.id)}">+ Data especial</button></div></section>`).join('');
      actions(panel, [...people, ...specials], { create: () => personForm(), edit: r => r.type === 'special' ? specialForm(r) : personForm(r),
        extra: b => b.dataset.special && specialForm({ personId: b.dataset.special }) });
    },
    async listas(panel) {
      const [lists, items] = await Promise.all([DB.byType('list'), DB.byType('listItem')]);
      lists.sort(byName);
      const missing = ['Filmes', 'Séries', 'Restaurantes'].filter(n => !lists.some(l => l.name === n));
      panel.innerHTML = `<section class="card">${head('Listas', newButton('Lista'))}<div class="row">${missing.map(n => `<button data-quick="${n}">+ ${n}</button>`).join('')}</div></section>` +
        lists.map(l => {
          const mine = items.filter(i => i.listId === l.id);
          const groups = [...new Set(mine.map(i => i.category || ''))].sort((a, b) => a.localeCompare(b, 'pt'));
          return `<section class="card">${head(esc(l.name), `<button data-edit="${esc(l.id)}">✎ Editar</button>`)}
            ${groups.map(g => `${g ? `<h3>${esc(g)}</h3>` : ''}<ul>${mine.filter(i => (i.category || '') === g).map(i => row(i, i.title, '', '#C57676')).join('')}</ul>`).join('')}
            <div class="row"><button class="soft" data-item="${esc(l.id)}">+ Item</button></div></section>`;
        }).join('');
      actions(panel, [...lists, ...items], { create: () => listForm(), edit: r => r.type === 'list' ? listForm(r) : itemForm(r), extra: async b => {
        if (b.dataset.item) itemForm({ listId: b.dataset.item });
        if (b.dataset.quick) { await DB.put({ id: DB.newId(), type: 'list', name: b.dataset.quick }); await render(); }
      } });
    },
    async biblioteca(panel) {
      const books = await DB.byType('book');
      const sorters = {
        author: (a, b) => a.author.localeCompare(b.author, 'pt') || a.title.localeCompare(b.title, 'pt'),
        rating: (a, b) => b.rating - a.rating || a.title.localeCompare(b.title, 'pt'),
        finished: (a, b) => (b.finished || '').localeCompare(a.finished || '')
      };
      const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
      panel.innerHTML = `<section class="card">${head('A Minha Biblioteca', newButton('Livro'))}
        <label>Pesquisar por título ou autoria<input type="search" data-search value="${esc(view_.search)}"></label>
        ${select('Ordenar por', 'sort', [['author', 'Autora ou autor (A–Z)'], ['rating', 'Avaliação'], ['finished', 'Data de leitura']], view_.sort)}
        <div class="shelf"></div></section>`;
      const paint = () => {
        const found = books.filter(b => plain(b.title + ' ' + b.author).includes(plain(view_.search))).sort(sorters[view_.sort]);
        $('.shelf', panel).innerHTML = found.map(b => `<button class="book" data-edit="${esc(b.id)}">
          ${b.cover ? `<img src="${esc(b.cover)}" alt="">` : '<span class="nocover">✿</span>'}<b>${esc(b.title)}</b><small>${esc(b.author)}</small>
          <small class="stars">${b.rating ? '★'.repeat(b.rating) + '☆'.repeat(5 - b.rating) : ''}</small><small>${esc([b.genre, b.finished && pt(b.finished)].filter(Boolean).join(' · '))}</small></button>`).join('') ||
          empty(books.length ? 'Nenhum livro encontrado.' : 'A estante está vazia.');
      };
      paint();
      panel.oninput = e => { if ('search' in e.target.dataset) { view_.search = e.target.value; paint(); } };
      actions(panel, books, { create: () => bookForm(), edit: bookForm });
    }
  } }
};

async function renderPillar(key) {
  await flushAll();
  const page = PILLAR_PAGES[key], current = view_[key];
  view.innerHTML = `<div class="tabs" role="tablist">${Object.entries(page.tabs).map(([k, v]) =>
    `<button role="tab" data-tab="${k}" aria-selected="${k === current}">${v}</button>`).join('')}</div>${exportButton(key, current)}<div id="panel"></div>`;
  $('.tabs').onclick = e => {
    const b = e.target.closest('[data-tab]');
    if (b) { view_[key] = b.dataset.tab; render().catch(fail); }
  };
  const panel = $('#panel');
  panel.addEventListener('change', e => {
    if ('month' in e.target.dataset && e.target.value) view_.month = e.target.value;
    else if (e.target.name === 'category' || e.target.name === 'sort') view_[e.target.name] = e.target.value;
    else return;
    render().catch(fail);
  });
  await page.panels[current](panel);
}
