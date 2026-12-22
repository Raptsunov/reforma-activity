function mountDashboard(root, request, demo = false, personal = false, todayOnly = false) {
  const russianClock = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  const russianDate = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow', day: 'numeric', month: 'long', year: 'numeric'
  });
  const dateInputFormat = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit'
  });
  const categories = {
    call: 'Звонки', message: 'Сообщения', task: 'Задачи',
    card: 'Карточки', note: 'Примечания', other: 'Прочее',
    passive: 'Входящие и системные', gap: 'Пауза > 20 мин'
  };
  const time = stamp => russianClock.format(stamp * 1000);
  const duration = (seconds, precise = false) => {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds % 3600 / 60);
    const rest = seconds % 60;
    if (hours) return hours + ' ч' + (minutes ? ' ' + minutes + ' мин' : '') +
      (precise && rest ? ' ' + rest + ' с' : '');
    if (minutes) return minutes + ' мин' + (precise && rest ? ' ' + rest + ' с' : '');
    return rest ? rest + ' с' : '0 мин';
  };

  function node(tag, className = '', value = '') {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value !== '') element.textContent = value;
    return element;
  }

  const today = dateInputFormat.format(new Date());
  root.classList.add('reforma-activity');
  root.innerHTML = `
    <main class="ra-shell">
      <header class="ra-header">
        <div>
          <div class="ra-brand"><span class="ra-brand-icon" aria-hidden="true">▥</span> ReformaLab</div>
          <h1>${personal ? 'Моя активность' : 'Активность сотрудников'}</h1>
          <p>Действия и паузы с 10:00 до 19:00 МСК</p>
        </div>
        <div class="ra-status" aria-live="polite"></div>
      </header>
      <section class="ra-toolbar" aria-label="Фильтры отчёта">
        <label>Дата отчёта<input class="ra-date" type="date" min="2009-01-01"></label>
        <label class="ra-search">Сотрудник<input class="ra-query" type="search" placeholder="Поиск по имени"></label>
        <span class="ra-zone">Московское время · МСК</span>
      </section>
      <div class="ra-content" aria-live="polite"></div>
      <footer class="ra-footer">Активность включает длительность звонков и интервалы до 20 минут между действиями. Входящие сообщения и известные системные события сами по себе не прерывают паузу.</footer>
    </main>`;
  const dateField = root.querySelector('.ra-date');
  dateField.max = today;
  dateField.value = today;
  if (todayOnly) dateField.closest('label').remove();
  const query = root.querySelector('.ra-query');
  if (personal) query.closest('label').remove();
  const content = root.querySelector('.ra-content');
  const status = root.querySelector('.ra-status');
  let report;
  let selected = null;
  let expanded = 30;
  let version = 0;
  let timer;

  function flag(message, state) {
    status.dataset.state = state;
    status.textContent = message;
  }

  function showMessage(message, retry = false) {
    const box = node('div', 'ra-notice', message);
    if (retry) {
      const button = node('button', 'ra-button', 'Повторить');
      button.type = 'button';
      button.onclick = () => load(false);
      box.append(button);
    }
    content.replaceChildren(box);
  }

  function metric(label, number, color = '') {
    const card = node('div', 'ra-metric ' + color);
    card.append(node('span', 'ra-metric-label', label), node('strong', '', number));
    return card;
  }

  function initials(name) {
    return name.trim().split(/\s+/).slice(0, 2).map(part => [...part][0]).join('').toUpperCase();
  }

  function timeline(employee, from, to) {
    const track = node('div', 'ra-track');
    const position = stamp => (stamp - from) / (to - from) * 100;
    if (report.through < to) {
      const unsynced = node('span', 'ra-unsynced');
      unsynced.style.left = Math.max(0, position(report.through)) + '%';
      unsynced.title = 'Ожидает синхронизации';
      track.append(unsynced);
    }
    for (const gap of employee.gaps) {
      const bar = node('span', 'ra-gap' + (gap.ongoing ? ' ra-ongoing' : ''));
      bar.style.left = position(gap.from) + '%';
      bar.style.width = (position(gap.to) - position(gap.from)) + '%';
      bar.title = time(gap.from) + '–' + time(gap.to) + ' · ' + duration(gap.to - gap.from, true) +
        (gap.ongoing ? ' · продолжается на момент выгрузки' : '');
      track.append(bar);
    }
    const marks = new Map();
    for (const event of employee.events) {
      if (event.until !== undefined) {
        const bar = node('span', 'ra-event ra-call ra-call-interval');
        bar.style.left = position(event.at) + '%';
        bar.style.width = (position(event.until) - position(event.at)) + '%';
        bar.title = time(event.at) + '–' + time(event.until) + ' · ' + event.label +
          ' · ' + duration(event.seconds, true);
        track.append(bar);
        continue;
      }
      const bucket = Math.floor((event.at - from) / 120);
      const key = bucket + ':' + event.category;
      const mark = marks.get(key);
      if (mark) {
        mark.count++;
        continue;
      }
      marks.set(key, { event, count: 1 });
    }
    for (const { event, count } of marks.values()) {
      const mark = node('span', 'ra-event ra-' + event.category);
      mark.style.left = position(event.at) + '%';
      mark.title = time(event.at) + ' · ' + event.label + (count > 1 ? ' (+' + (count - 1) + ')' : '');
      track.append(mark);
    }
    return track;
  }

  function renderDetails(box, employee) {
    const panel = node('section', 'ra-details');
    const header = node('div', 'ra-detail-title');
    header.append(node('h3', '', employee.name));
    header.append(node('span', '', employee.firstAt === null ? 'Действий за день нет' :
      time(employee.firstAt) + '–' + time(employee.lastAt) + ' · первое и последнее действие'));
    panel.id = 'ra-details-' + employee.id;
    panel.append(header);
    if (employee.gaps.length) {
      const pauses = node('ul', 'ra-pauses');
      for (const gap of employee.gaps) {
        pauses.append(node('li', '', time(gap.from) + '–' + time(gap.to) + ' · пауза ' +
          duration(gap.to - gap.from, true) + (gap.ongoing ? ' · продолжается' : '')));
      }
      panel.append(pauses);
    }
    const list = node('ul', 'ra-event-list');
    for (const event of employee.events.slice(0, expanded)) {
      const item = node('li');
      item.append(node('time', '', time(event.at)), node('span', 'ra-dot ra-' + event.category),
        node('span', '', event.label + (event.seconds ? ' · ' + duration(event.seconds, true) : '')));
      list.append(item);
    }
    panel.append(list);
    if (employee.events.length > expanded) {
      const more = node('button', 'ra-button', 'Ещё события');
      more.type = 'button';
      more.onclick = () => {
        expanded += 30;
        panel.remove();
        renderDetails(box, employee);
        box.querySelector('.ra-detail-title').scrollIntoView({ block: 'nearest' });
      };
      panel.append(more);
    }
    box.append(panel);
  }

  function render() {
    if (!report) return;
    const search = query.value.toLocaleLowerCase('ru').trim();
    const employees = report.employees.filter(person => person.name.toLocaleLowerCase('ru').includes(search));
    const metrics = node('section', 'ra-metrics');
    metrics.setAttribute('aria-label', 'Сводка по выбранным сотрудникам');
    if (!personal) {
      metrics.append(metric('Сотрудники с действиями',
        employees.filter(person => person.actionCount).length + ' из ' + employees.length));
    }
    metrics.append(
      metric('Всего действий', String(employees.reduce((sum, person) => sum + person.actionCount, 0))),
      metric('Активность по событиям', duration(employees.reduce((sum, person) => sum + person.activeSeconds, 0))),
      metric('Пауз больше 20 мин', String(employees.reduce((sum, person) => sum + person.gaps.length, 0)), 'ra-metric-warn')
    );
    const section = node('section', 'ra-chart');
    const heading = node('header', 'ra-chart-header');
    heading.append(node('h2', '', 'Шкала активности'), node('time', '', russianDate.format((report.start + 3600) * 1000)));
    section.append(heading);
    const legend = node('ul', 'ra-legend');
    for (const [type, label] of Object.entries(categories)) {
      const item = node('li');
      item.append(node('span', 'ra-dot ra-' + type), node('span', '', label));
      legend.append(item);
    }
    section.append(legend);
    if (!employees.length) {
      section.append(node('p', 'ra-empty', 'Сотрудники не найдены'));
      content.replaceChildren(metrics, section);
      return;
    }

    const { workStart: from, workEnd: to } = report;
    const scroll = node('div', 'ra-table-scroll');
    const table = node('table', 'ra-table');
    const head = node('thead');
    const header = node('tr');
    const axisHeader = node('th', 'ra-axis-cell');
    const axis = node('div', 'ra-axis');
    for (let stamp = from; stamp <= to; stamp += 3600) {
      const tick = node('span', '', time(stamp));
      tick.style.left = (stamp - from) / (to - from) * 100 + '%';
      axis.append(tick);
    }
    axisHeader.setAttribute('aria-label', 'Временная шкала');
    axisHeader.append(axis);
    header.append(node('th', '', 'Сотрудник'), axisHeader, node('th', '', 'Активность'), node('th', '', 'Паузы'));
    head.append(header);
    table.append(head);
    const body = node('tbody');
    for (const employee of employees) {
      const row = node('tr', employee.id === selected ? 'ra-row-selected' : '');
      const nameCell = node('th', 'ra-employee');
      nameCell.scope = 'row';
      const button = node('button', 'ra-person');
      button.type = 'button';
      const open = selected === employee.id;
      button.setAttribute('aria-expanded', String(open));
      if (open) button.setAttribute('aria-controls', 'ra-details-' + employee.id);
      const avatar = node('span', 'ra-avatar', initials(employee.name));
      avatar.dataset.tint = employee.id % 4;
      avatar.setAttribute('aria-hidden', 'true');
      const info = node('span', 'ra-person-info');
      info.append(node('strong', '', employee.name), node('small', '',
        employee.actionCount ? 'Действия · ' + employee.actionCount :
          employee.events.length ? 'Только входящие и системные' : 'Без событий'));
      button.append(avatar, info);
      button.onclick = () => {
        selected = open ? null : employee.id;
        expanded = 30;
        render();
        content.querySelector('[data-user="' + employee.id + '"]')?.focus({ preventScroll: true });
      };
      button.dataset.user = employee.id;
      nameCell.append(button);
      const trackCell = node('td', 'ra-track-cell');
      trackCell.append(timeline(employee, from, to));
      const active = node('td', 'ra-number ra-active-value', employee.actionCount ? duration(employee.activeSeconds) : '—');
      const totalPause = node('td', employee.gaps.length ? 'ra-number ra-pause-value ra-pause-count' : 'ra-number ra-pause-value ra-muted',
        employee.gaps.length ? duration(employee.pauseSeconds, true) : '—');
      row.append(nameCell, trackCell, active, totalPause);
      body.append(row);
      if (open) {
        const detailRow = node('tr', 'ra-detail-row');
        const detailCell = node('td');
        detailCell.colSpan = 4;
        renderDetails(detailCell, employee);
        detailRow.append(detailCell);
        body.append(detailRow);
      }
    }
    table.append(body);
    const left = content.querySelector('.ra-table-scroll')?.scrollLeft ?? 0;
    scroll.append(table);
    section.append(scroll);
    content.replaceChildren(metrics, section);
    scroll.scrollLeft = left;
  }

  function retryLater(callback, delay) {
    clearTimeout(timer);
    timer = setTimeout(callback, delay);
  }

  async function load(automatic, attempt = 0) {
    clearTimeout(timer);
    const run = ++version;
    if (!automatic && attempt === 0) {
      report = null;
      selected = null;
      flag(demo ? 'Демонстрационные данные' : 'Обновление отчёта', 'loading');
      showMessage('Загружаем события за выбранную дату…');
    }
    try {
      const data = await request(dateField.value || today);
      if (run !== version) return;
      if (data.pending) {
        if (attempt >= 45) throw new Error('Выгрузка ещё идёт. Повторите через минуту.');
        retryLater(() => load(automatic, attempt + 1), 2000);
        return;
      }
      report = data;
      if (demo) flag('Демонстрационные данные', 'demo');
      else if (data.currentDay && (data.syncFailed || (data.syncAt && Date.now() / 1000 - data.syncAt > 4500))) {
        flag('Сбор задерживается · данные до ' + time(data.through), 'warning');
      } else if (data.currentDay) flag('Данные до ' + time(data.through), 'ok');
      else flag('Данные за весь день', 'ok');
      render();
      if (data.currentDay && !demo) retryLater(() => load(true), 60000);
    } catch (error) {
      if (run !== version) return;
      flag('Ошибка загрузки', 'warning');
      if (report) retryLater(() => load(true), 60000);
      else showMessage(error.message || 'Отчёт временно недоступен', true);
    }
  }

  dateField.addEventListener('change', () => load(false));
  query.addEventListener('input', render);
  load(false);

  return () => {
    version++;
    clearTimeout(timer);
  };
}
