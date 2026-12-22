'use strict';

function mountWorkSchedule(root, request, admin) {
  const formatMoney = new Intl.NumberFormat('ru-RU', {
    style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 2
  });
  const monthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const money = kopecks => formatMoney.format(kopecks / 100);
  const duration = seconds => Math.floor(seconds / 3600) + ' ч ' + Math.floor(seconds % 3600 / 60) + ' мин';
  let generation = 0;

  function element(tag, text = '', className = '') {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  const shell = element('section', '', 'ra-shell ra-work');
  const label = element('label', 'Месяц');
  const monthInput = element('select');
  monthInput.disabled = true;
  label.append(monthInput);
  const notice = element('p', '', 'ra-work-notice');
  notice.setAttribute('role', 'status');
  const list = element('div', '', 'ra-work-list');
  shell.append(element('h1', 'Рабочий график'), label, notice, list);
  root.replaceChildren(shell);

  function status(shift) {
    if (shift.status === 'future') return 'Запланирована';
    if (shift.status === 'pending') return 'Данные загружаются';
    if (shift.status === 'inProgress') return 'Смена ещё не закрыта';
    return shift.percent + '% · ' + money(shift.earnedKopecks);
  }

  function managerCard(person, month) {
    const card = element('section', '', 'ra-work-card');
    const heading = element('button', person.name, 'ra-work-title');
    heading.type = 'button';
    heading.setAttribute('aria-expanded', String(!admin));
    const metrics = element('p', '', 'ra-work-metrics');
    const detail = element('div');
    detail.hidden = admin;
    const shifts = new Map(person.shifts.map(shift => [shift.day, shift]));
    const selected = new Set(shifts.keys());
    const rate = element('input');
    rate.type = 'number';
    rate.min = '0';
    rate.max = '9999999';
    rate.step = '1';
    rate.value = String(person.rate);
    rate.required = true;
    const form = element('form', '', 'ra-work-edit');
    const rateLabel = element('label', 'Ставка за смену, ₽');
    rateLabel.append(rate);
    const save = element('button', 'Сохранить график', 'ra-button');
    save.type = 'submit';
    form.append(rateLabel, save);
    const message = element('p');
    message.setAttribute('role', 'status');
    const calendar = element('div', '', 'ra-work-calendar');
    calendar.setAttribute('aria-label', 'Календарь на ' + month);
    const rows = element('div', '', 'ra-work-days');
    const dates = new Map();
    const [year, monthNumber] = month.split('-').map(Number);
    const offset = (new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay() + 6) % 7;
    const last = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    for (const weekday of ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']) calendar.append(element('span', weekday));
    for (let index = 0; index < offset; index++) calendar.append(element('span'));
    for (let value = 1; value <= last; value++) {
      const day = month + '-' + String(value).padStart(2, '0');
      const cell = element(admin ? 'button' : 'span', String(value), 'ra-work-date');
      if (admin) {
        cell.type = 'button';
        cell.addEventListener('click', () => {
          if (selected.has(day)) selected.delete(day);
          else selected.add(day);
          draw();
        });
      }
      dates.set(day, cell);
      calendar.append(cell);
    }
    const legend = element('p', '100% — зелёный · 80% — оранжевый · 50% — жёлтый · 0% — красный', 'ra-work-legend');
    if (admin) detail.append(form);
    else detail.append(element('p', 'Ставка за смену ' + money(person.rate * 100)));
    detail.append(calendar, legend, message, rows);
    card.append(heading, metrics, detail);
    heading.addEventListener('click', () => {
      detail.hidden = !detail.hidden;
      heading.setAttribute('aria-expanded', String(!detail.hidden));
    });
    rate.addEventListener('input', draw);

    function draw() {
      const ordered = [...selected].sort();
      const tracked = [...shifts.values()];
      const sum = key => tracked.reduce((total, shift) => total + (shift[key] ?? 0), 0);
      metrics.textContent = [
        'Смены ' + ordered.length + ' · закрыто ' + tracked.filter(shift => shift.status === 'complete').length,
        'Плановый оклад ' + (rate.validity.valid ? money(ordered.length * Number(rate.value) * 100) : '—'),
        'Фактически ' + money(sum('earnedKopecks')),
        'Активность ' + duration(sum('activeSeconds')),
        'Паузы ' + duration(sum('pauseSeconds'))
      ].join('   |   ');
      for (const [day, cell] of dates) {
        const shift = shifts.get(day);
        const scheduled = selected.has(day);
        const description = day + (scheduled ? ', рабочий день' + (shift ? ', ' + status(shift) : '') : '');
        cell.classList.toggle('is-scheduled', scheduled);
        cell.dataset.score = scheduled ? (shift?.percent ?? '') : '';
        cell.title = description;
        cell.setAttribute('aria-label', description);
        if (admin) cell.setAttribute('aria-pressed', String(scheduled));
      }
      rows.replaceChildren();
      if (!tracked.length) rows.append(element('p', 'Смены ещё не назначены.'));
      for (const shift of tracked) {
        const timestamp = shift.day.split('-').slice(1).reverse().join('.');
        const result = status(shift) + (shift.activeSeconds !== undefined
          ? ' · активность ' + duration(shift.activeSeconds) + ' · паузы ' + duration(shift.pauseSeconds) : '');
        rows.append(element('div', timestamp + ' · ' + result));
      }
    }

    form.addEventListener('submit', async event => {
      event.preventDefault();
      save.disabled = true;
      message.textContent = 'Сохраняем график…';
      try {
        await request('schedule', { month }, {
          method: 'PUT',
          body: JSON.stringify({ id: person.id, rate: Number(rate.value), days: [...selected], revision: person.revision })
        });
        if (monthInput.value === month && root.contains(card)) await load(person.id);
      } catch (error) {
        message.textContent = error.message;
      } finally {
        save.disabled = false;
      }
    });

    draw();
    return {
      card,
      expand() {
        detail.hidden = false;
        heading.setAttribute('aria-expanded', 'true');
      },
      update(shift) {
        shifts.set(shift.day, shift);
        draw();
      }
    };
  }

  async function load(expandId) {
    const run = ++generation;
    const month = monthInput.value;
    const current = () => run === generation;
    list.replaceChildren();
    notice.textContent = 'Загружаем график…';
    try {
      const data = await request('schedule', month ? { month } : {});
      if (!current()) return;
      if (data.pending) {
        notice.textContent = 'Данные ещё загружаются. Выберите месяц заново.';
        return;
      }
      if (data.months) {
        const thisMonth = data.today.slice(0, 7);
        monthInput.replaceChildren(...data.months.map(value => {
          const suffix = value === thisMonth ? ' · текущий' : value > thisMonth ? ' · следующий' : '';
          const option = element('option', monthFormat.format(new Date(value + '-01T00:00:00Z')) + suffix);
          option.value = value;
          return option;
        }));
        monthInput.value = data.month;
        monthInput.disabled = false;
      }
      const selectedMonth = data.month;
      const cards = new Map();
      for (const person of data.employees) {
        const manager = managerCard(person, selectedMonth);
        cards.set(person.id, manager);
        list.append(manager.card);
        if (person.id === expandId) manager.expand();
      }
      notice.textContent = 'Смена 10:00–19:00 МСК';
      const days = [...new Set(data.employees.flatMap(person => person.shifts)
        .filter(shift => shift.status === 'pending').map(shift => shift.day))].sort().reverse();
      for (const day of days) {
        if (!current()) return;
        try {
          let result;
          for (let attempt = 0; attempt < 3 && current(); attempt++) {
            result = await request('schedule', { month: selectedMonth, day });
            if (!result.pending) break;
          }
          if (!current()) return;
          for (const { id, shift } of result?.employees ?? []) cards.get(id)?.update(shift);
        } catch {
          if (!current()) return;
          notice.textContent = 'Часть смен пока не рассчитана. Откройте месяц повторно.';
        }
      }
    } catch (error) {
      if (current()) notice.textContent = error.message;
    }
  }

  monthInput.addEventListener('change', () => load());
  load();
  return () => { generation++; };
}
