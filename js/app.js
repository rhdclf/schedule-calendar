const MONTH_CHIPS = 3; // 월간 한 칸에 보여줄 일정 수

const DEADLINE_DAYS = 7; // 마감 며칠 전부터 위에 보여줄지
const DEADLINE_ROWS = 3;
const MAX_FILE_MB = 100;
// 브라우저에서 바로 여는 형식. 나머지는 내려받는다.
// HTML이나 SVG는 안에 든 코드가 실행될 수 있어 일부러 넣지 않았다.
const VIEWABLE = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif',
};

const $ = (id) => document.getElementById(id);
const form = $('form');
const field = form.elements;

let events = [];
let view = 'month';
let cursor = toKey(new Date()); // 현재 선택한 날짜
let shownToday = cursor;
let query = ''; // 검색어. 비어 있으면 달력을 보여준다
let picking = false; // 검색 결과에서 지울 일정을 고르는 중인지
let picked = new Set(); // 고른 일정의 id
let filter = ''; // 골라 보는 카테고리. 비어 있으면 모두
let allDeadlines = false; // 마감 목록을 모두 펼쳤는지
let editing = null; // 수정 중인 일정, 새 일정이면 null
let draftFiles = []; // 입력창에 보이는 첨부 파일. 새로 고른 것만 blob이 있다
let saving = false;
let viewing = null; // 상세 화면에 열린 일정
let splitDeclined = false; // 여러 일정으로 나누지 않겠다고 했는지
let extraEvents = []; // 입력창의 일정과 함께 저장할, 나눠진 나머지 일정
let splitting = null; // 나누기 창에 보이는 내용
let datePicked = false; // 사용자가 날짜나 시간을 직접 골랐는지
let categoryPicked = false; // 사용자가 카테고리를 직접 골랐는지

/* ---------- 날짜 ---------- */
// 오늘부터 며칠 뒤인지. 지난 날짜는 음수
function daysFromToday(key) {
  return daysBetween(toKey(new Date()), key);
}

function distanceLabel(key) {
  const n = daysFromToday(key);
  if (n === 0) return '오늘';
  return n > 0 ? `${n}일 남음` : `${-n}일 지남`;
}

function dayLabel(key) {
  const d = toDate(key);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAYS[d.getDay()]})`;
}

function timeLabel(time) {
  const [h, m] = time.split(':').map(Number);
  return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(m).padStart(2, '0')}`;
}

// 예: '2027년 6월 3일 (목) – 6월 10일 (목), 8일간'
function periodText({ date, endDate }) {
  const full = (key) => `${toDate(key).getFullYear()}년 ${dayLabel(key)}`;
  if (!endDate) return full(date);
  const end = endDate.slice(0, 4) === date.slice(0, 4) ? dayLabel(endDate) : full(endDate);
  return `${full(date)} – ${end}, ${daysBetween(date, endDate) + 1}일간`;
}

// 기간 일정에서 보고 있는 날이 며칠째인지
function dayCount(event) {
  if (!event.endDate) return '';
  const { date, endDate } = event.base;
  return `${daysBetween(date, event.date) + 1}일째 / ${daysBetween(date, endDate) + 1}일`;
}

function timeRange(event) {
  if (event.endDate && event.start) {
    return `첫날 ${timeLabel(event.start)}${event.end ? ` – 마지막 날 ${timeLabel(event.end)}` : ''}`;
  }
  if (!event.start) return '시간 미정';
  return timeLabel(event.start) + (event.end ? ` – ${timeLabel(event.end)}` : '');
}

/* ---------- 화면 만들기 ---------- */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text; // 입력 내용이 HTML로 실행되지 않게 한다
  return node;
}

// 시간이 없는 일정이 먼저, 그다음 시작 시간 순
function allEventsOn(key) {
  return events
    .filter((e) => occursOn(e, key))
    .map((e) => occurrence(e, key))
    .sort((a, b) => Boolean(b.endDate) - Boolean(a.endDate) || a.base.date.localeCompare(b.base.date) * Boolean(a.endDate)
      || a.start.localeCompare(b.start) || a.title.localeCompare(b.title, 'ko'));
}

const eventsOn = (key) => allEventsOn(key).filter((e) => !filter || e.category === filter);

function eventCard(event) {
  const cat = categoryOf(event.category);
  const card = el('div', `card cat-${cat.id}${event.done ? ' done' : ''}`);
  card.dataset.id = event.id;
  card.dataset.date = event.date;

  const check = el('label', 'check');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = Boolean(event.done);
  box.setAttribute('aria-label', `${event.title} 완료`);
  box.onchange = () => toggleDone(event);
  check.append(box);

  const body = el('button', 'card-body');
  body.type = 'button';

  const time = event.endDate ? dayCount(event) : timeRange(event);
  const head = el('span', 'card-head');
  head.append(el('span', 'card-time', time), el('span', 'tag', cat.name));
  body.append(head, el('span', 'card-title', event.title));

  const fileCount = event.files?.length;
  const extra = [repeatLabel(event.repeat, event.date), event.place, event.people, fileCount && `첨부 파일 ${fileCount}개`].filter(Boolean).join(' · ');
  if (extra) body.append(el('span', 'card-extra', extra));

  body.onclick = () => openDetail(event);
  card.append(check, body);
  return card;
}

const cardOf = (event) => document.querySelector(`.card[data-id="${event.id}"][data-date="${event.date}"]`);

async function toggleDone(target) {
  $('notice').hidden = true;
  const before = events.find((e) => e.id === target.id);
  const after = withDoneToggled(before, target.date);
  const show = (event) => {
    events = events.map((e) => (e.id === target.id ? event : e));
    render();
    cardOf(target)?.querySelector('input').focus({ preventScroll: true });
  };
  show(after);
  try {
    await store.save(after);
  } catch (err) {
    console.error(err);
    show(before);
    showNotice('완료 표시를 저장하지 못했어요. 다시 시도해 주세요.');
  }
}

function todayStatus() {
  const items = allEventsOn(toKey(new Date()));
  const done = items.filter((e) => e.done).length;
  if (!items.length) return '오늘 일정은 없습니다.';
  if (done === items.length) return '오늘 일정을 완료했습니다.';
  return `오늘 일정 ${items.length}개 중 ${done}개 완료`;
}

function eventList(key) {
  const list = el('div', 'list');
  const items = eventsOn(key);
  if (items.length) list.append(...items.map(eventCard));
  else list.append(el('p', 'empty', filter ? `${categoryOf(filter).name} 일정이 없습니다.` : '일정이 없습니다.'));
  return list;
}

function dayHeading(key) {
  const heading = el('h2', '', dayLabel(key));
  if (holidayOf(key)) heading.append(el('span', 'holiday', holidayOf(key)));
  return heading;
}

function markDay(node, key) {
  const weekday = toDate(key).getDay();
  if (weekday === 0 || holidayOf(key)) node.classList.add('sun');
  else if (weekday === 6) node.classList.add('sat');
  if (key === toKey(new Date())) {
    node.classList.add('is-today');
    node.setAttribute('aria-current', 'date');
  }
}

function renderMonth() {
  const wrap = el('div', 'month');
  const calendar = el('div', 'calendar');
  const names = el('div', 'grid weekdays');
  names.append(...WEEKDAYS.map((w, i) => el('span', i === 0 ? 'sun' : i === 6 ? 'sat' : '', w)));

  const month = cursor.slice(0, 7);
  const lastDay = addDays(addMonths(`${month}-01`, 1), -1);
  const grid = el('div', 'grid days');

  for (let key = weekStart(`${month}-01`); key <= addDays(weekStart(lastDay), 6); key = addDays(key, 1)) {
    const items = eventsOn(key);
    const cell = el('button', 'cell');
    cell.type = 'button';
    cell.dataset.date = key;
    cell.setAttribute('aria-label', [dayLabel(key), holidayOf(key), `일정 ${items.length}개`].filter(Boolean).join(', '));
    cell.setAttribute('aria-pressed', String(key === cursor));
    if (key.slice(0, 7) !== month) cell.classList.add('outside');
    markDay(cell, key);

    const top = el('span', 'cell-top');
    top.append(el('span', 'num', String(toDate(key).getDate())), el('span', 'holiday', holidayOf(key)));
    cell.append(top);
    for (const e of items.slice(0, MONTH_CHIPS)) {
      const chip = el('span', `chip cat-${categoryOf(e.category).id}${e.done ? ' done' : ''}`, e.title);
      if (e.endDate) {
        // 여러 날에 걸친 막대. 제목은 첫날과 매주 첫 칸에만 적는다.
        const first = key === e.base.date;
        if (!first) chip.classList.add('from-before');
        if (key !== e.endDate) chip.classList.add('to-next');
        if (!first && toDate(key).getDay() !== 0) chip.textContent = '\u00a0';
      }
      cell.append(chip);
    }
    if (items.length > MONTH_CHIPS) cell.append(el('span', 'more', `+${items.length - MONTH_CHIPS}`));

    cell.onclick = () => {
      cursor = key;
      render();
      document.querySelector(`.cell[data-date="${key}"]`)?.focus();
    };
    grid.append(cell);
  }
  calendar.append(names, grid);

  const side = el('section', 'side');
  side.append(dayHeading(cursor), eventList(cursor));
  wrap.append(calendar, side);
  return wrap;
}

function renderWeek() {
  const wrap = el('div', 'week');
  for (let i = 0; i < 7; i++) {
    const key = addDays(weekStart(cursor), i);
    const col = el('section', 'week-day');
    const head = el('button', 'week-head', dayLabel(key));
    head.type = 'button';
    if (holidayOf(key)) head.append(el('span', 'holiday', holidayOf(key)));
    markDay(head, key);
    head.onclick = () => {
      cursor = key;
      view = 'day';
      render();
    };
    col.append(head);
    const items = eventsOn(key);
    if (items.length) col.append(...items.map(eventCard));
    else col.append(el('p', 'empty', '일정 없음'));
    wrap.append(col);
  }
  return wrap;
}

function renderDay() {
  const wrap = el('div', 'day');
  if (holidayOf(cursor)) wrap.append(el('p', 'holiday', holidayOf(cursor)));
  wrap.append(eventList(cursor));
  return wrap;
}

/* ---------- 검색 ---------- */

// 띄어쓰기와 대소문자가 달라도 찾는다. (예: "팀회의" → "팀 회의")
const plain = (text) => text.normalize('NFC').toLowerCase().replace(/[ \t·]/g, '');

// "매월 2일"로도 반복 일정을 찾을 수 있게 한다.
function repeatText(event) {
  if (event.repeat === 'monthly') return `매월 ${Number(event.date.slice(8))}일`;
  return repeatLabel(event.repeat, event.date);
}

function searchEvents() {
  // "매월 2일"이 "매월 12일"까지 찾지 않도록 한 단어로 본다.
  const words = query.replace(/매월\s+/g, '매월').split(/\s+/).map(plain).filter(Boolean);
  if (!words.length) return [];
  const today = toKey(new Date());
  return events.filter((e) => {
    if (filter && e.category !== filter) return false;
    const text = plain([e.title, e.place, e.people, e.memo, categoryOf(e.category).name, repeatText(e), ...(e.files ?? []).map((f) => f.name)].join('\n'));
    return words.every((w) => text.includes(w));
  }).flatMap((e) => {
    // 반복 일정은 다음 날짜 하나만, 끝난 반복은 마지막 날짜를 보여준다.
    const key = nearestDate(e, today, 1) || nearestDate(e, today, -1);
    return key ? [occurrence(e, key)] : [];
  });
}

function resultRow(event) {
  const cat = categoryOf(event.category);
  const row = el(picking ? 'label' : 'button', `result cat-${cat.id}${event.done ? ' done' : ''}`);
  const when = event.endDate ? periodText(event.base)
    : `${periodText(event)}${event.start ? ` ${timeLabel(event.start)}` : ''}`;
  const today = toKey(new Date());
  const ongoing = event.endDate && event.base.date <= today && today <= event.endDate;
  const head = el('span', 'card-head');
  head.append(el('span', 'result-date', when), el('span', 'result-left', ongoing ? '진행 중' : distanceLabel(event.date)));
  const foot = el('span', 'card-extra', [cat.name, repeatText(event.base), event.place, event.people].filter(Boolean).join(' · '));
  const content = [head, el('span', 'card-title', event.title), foot];
  if (picking) {
    const box = el('input');
    box.type = 'checkbox';
    box.checked = picked.has(event.id);
    box.onchange = () => {
      if (box.checked) picked.add(event.id);
      else picked.delete(event.id);
      updatePickBar();
    };
    const body = el('span', 'result-body');
    body.append(...content);
    row.classList.add('picking');
    row.append(box, body);
    return row;
  }
  row.type = 'button';
  row.append(...content);
  row.onclick = () => {
    cursor = event.date;
    clearSearch();
    render();
    const body = cardOf(event)?.querySelector('.card-body');
    body?.focus({ preventScroll: true });
    body?.scrollIntoView({ block: 'center' });
  };
  return row;
}

function pickBar(found) {
  const bar = el('div', 'pick-bar');
  const button = (id, className, text, onclick) => {
    const b = el('button', className, text);
    b.type = 'button';
    b.id = id;
    b.onclick = onclick;
    bar.append(b);
  };
  const setPicking = (on) => {
    picking = on;
    picked.clear();
    render();
    $(on ? 'pick-all' : 'pick-start').focus();
  };
  if (!picking) {
    button('pick-start', 'danger-btn', '골라서 삭제', () => setPicking(true));
    return bar;
  }
  button('pick-all', 'plain-btn', '모두 선택', () => {
    const all = found.every((e) => picked.has(e.id));
    picked = new Set(all ? [] : found.map((e) => e.id));
    render();
    $('pick-all').focus();
  });
  button('pick-delete', 'danger-btn', '', removePicked);
  button('pick-cancel', 'plain-btn', '취소', () => setPicking(false));
  return bar;
}

function updatePickBar() {
  if (!$('pick-delete')) return;
  $('pick-delete').textContent = `${picked.size}개 삭제`;
  $('pick-delete').disabled = !picked.size;
  const boxes = document.querySelectorAll('.picking input');
  $('pick-all').textContent = picked.size === boxes.length ? '모두 해제' : '모두 선택';
}

async function removePicked() {
  const list = events.filter((e) => picked.has(e.id));
  const names = list.slice(0, 5).map((e) => `· ${e.title}${e.repeat ? `, ${repeatText(e)} 반복 전체` : `, ${dayLabel(e.date)}`}`);
  if (list.length > names.length) names.push(`· 그 밖에 ${list.length - names.length}개`);
  const notes = list.some((e) => e.files?.length) ? '\n첨부 파일도 함께 삭제돼요.' : '';
  if (!confirm(`일정 ${list.length}개를 삭제할까요? 되돌릴 수 없어요.\n\n${names.join('\n')}${notes}`)) return;
  try {
    await store.remove(list);
  } catch (err) {
    console.error(err);
    return showNotice('삭제하지 못했어요. 다시 시도해 주세요. 일정은 그대로 있어요.');
  }
  const ids = new Set(list.map((e) => e.id));
  events = events.filter((e) => !ids.has(e.id));
  stopPicking();
  render();
  showNotice(`일정 ${list.length}개를 삭제했어요.`, true);
}

function stopPicking() {
  picking = false;
  picked.clear();
}

function renderResults(found) {
  const wrap = el('div', 'results');
  if (!found.length) {
    const dateLike = /^\d{4}[.\-/]/.test(query); // 날짜를 덜 적었거나 없는 날짜일 때
    wrap.append(el('p', 'empty', dateLike ? '날짜는 2026.12.25처럼 실제로 있는 날짜로 적어 주세요.' : '검색 결과가 없습니다.'));
    return wrap;
  }
  wrap.append(pickBar(found));
  const order = (e) => `${e.date} ${e.start}`;
  const sorted = [...found].sort((a, b) => order(a).localeCompare(order(b)));
  const groups = [
    ['다가오는 일정', sorted.filter((e) => daysFromToday(e.date) >= 0)],
    ['지난 일정', sorted.filter((e) => daysFromToday(e.date) < 0).reverse()], // 최근 것부터
  ];
  for (const [name, items] of groups) {
    if (!items.length) continue;
    const list = el('div', 'list');
    list.append(...items.map(resultRow));
    wrap.append(el('h2', '', name), list);
  }
  return wrap;
}

/* ---------- 다가오는 마감 ---------- */

// 끝내지 않은 서류·마감 일정. 지난 것도 완료할 때까지 남겨 둔다.
function openDeadlines() {
  const today = toKey(new Date());
  const last = addDays(today, DEADLINE_DAYS);
  const found = [];
  for (const e of events.filter((x) => x.category === 'deadline')) {
    if (!e.repeat) {
      const due = lastDay(e); // 기간이면 마지막 날이 마감이다
      if (due <= last) found.push(occurrence(e, due));
      continue;
    }
    // 반복 마감은 가장 최근에 지난 것 하나와 앞으로 다가오는 것
    const past = nearestDate(e, addDays(today, -1), -1);
    if (past) found.push(occurrence(e, past));
    for (let key = today; key <= last; key = addDays(key, 1)) {
      if (occursOn(e, key)) found.push(occurrence(e, key));
    }
  }
  return found.filter((e) => !e.done).sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
}

function renderDeadlines() {
  const items = openDeadlines();
  const box = $('deadlines');
  box.hidden = !items.length || Boolean(query);
  const rows = (allDeadlines ? items : items.slice(0, DEADLINE_ROWS)).map((event) => {
    const left = daysFromToday(event.date);
    const row = el('button', 'deadline');
    row.type = 'button';
    const badge = left > 0 ? `D-${left}` : left === 0 ? 'D-DAY' : `${-left}일 지남`;
    row.append(el('span', `d-day${left <= 0 ? ' urgent' : ''}`, badge), el('span', 'deadline-title', event.title), el('span', 'hint', dayLabel(event.date)));
    row.onclick = () => openDetail(event);
    return row;
  });
  if (items.length > DEADLINE_ROWS) {
    const more = el('button', 'more-btn', allDeadlines ? '접기' : `마감 ${items.length - DEADLINE_ROWS}개 더 보기`);
    more.type = 'button';
    more.onclick = () => {
      allDeadlines = !allDeadlines;
      renderDeadlines();
      box.querySelector('.more-btn')?.focus();
    };
    rows.push(more);
  }
  box.replaceChildren(...rows);
}

function clearSearch() {
  stopPicking();
  query = '';
  $('search').value = '';
}

function periodLabel() {
  const d = toDate(cursor);
  if (view === 'month') return `${d.getFullYear()}년 ${d.getMonth() + 1}월`;
  if (view === 'day') return `${d.getFullYear()}년 ${dayLabel(cursor)}`;
  const a = toDate(weekStart(cursor));
  const b = toDate(addDays(weekStart(cursor), 6));
  const endYear = a.getFullYear() === b.getFullYear() ? '' : `${b.getFullYear()}년 `;
  const endMonth = a.getMonth() === b.getMonth() ? '' : `${b.getMonth() + 1}월 `;
  return `${a.getFullYear()}년 ${a.getMonth() + 1}월 ${a.getDate()}일 – ${endYear}${endMonth}${b.getDate()}일`;
}

function render() {
  $('today-status').textContent = todayStatus();
  renderDeadlines();
  document.querySelector('.nav').hidden = Boolean(query);
  if (query) {
    const found = searchEvents();
    $('period').textContent = `검색 결과 ${found.length}개`;
    document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
    $('main').replaceChildren(renderResults(found));
    updatePickBar();
    return;
  }
  // 날짜로 찾은 뒤 다른 날짜로 옮기면 검색창에 남은 날짜를 지운다.
  const typed = readDate($('search').value);
  if (typed && typed !== cursor) $('search').value = '';
  $('period').textContent = periodLabel();
  document.querySelectorAll('[data-view]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.view === view));
  });
  $('main').replaceChildren({ month: renderMonth, week: renderWeek, day: renderDay }[view]());
}

function move(step) {
  if (view === 'month') cursor = addMonths(cursor, step);
  else cursor = addDays(cursor, view === 'week' ? step * 7 : step);
  render();
}

/* ---------- 첨부 파일 ---------- */

function sizeLabel(bytes) {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

function fileRow(file, action) {
  const row = el('li');
  const name = el('span', 'file-name', file.name);
  name.append(el('span', 'file-size', sizeLabel(file.size)));
  row.append(name, action);
  return row;
}

function renderDraftFiles() {
  $('edit-file-list').replaceChildren(...draftFiles.map((file) => {
    const remove = el('button', 'plain-btn', '빼기');
    remove.type = 'button';
    remove.setAttribute('aria-label', `${file.name} 빼기`);
    remove.onclick = () => {
      draftFiles = draftFiles.filter((f) => f.id !== file.id);
      renderDraftFiles();
      $('pick-files').focus();
    };
    return fileRow(file, remove);
  }));
}

function addDraftFiles(picked) {
  const tooBig = picked.filter((f) => f.size > MAX_FILE_MB * 1024 * 1024);
  const fine = picked.filter((f) => !tooBig.includes(f));
  draftFiles.push(...fine.map((f) => ({ id: newId(), name: f.name, size: f.size, blob: f })));
  renderDraftFiles();
  showError(tooBig.length
    ? `${MAX_FILE_MB}MB가 넘는 파일은 첨부할 수 없어요: ${tooBig.map((f) => f.name).join(', ')}`
    : '');
}

// 바로 열 수 있으면 새 탭으로, 아니면 내려받는 링크를 만든다.
function fileLink(file, blob, urls) {
  const type = VIEWABLE[file.name.split('.').pop().toLowerCase()];
  const link = el('a', 'plain-btn', type ? '열기' : '내려받기');
  link.href = URL.createObjectURL(type ? new Blob([blob], { type }) : blob);
  link.setAttribute('aria-label', `${file.name} ${link.textContent}`);
  if (type) {
    link.target = '_blank';
    link.rel = 'noopener';
  } else {
    link.download = file.name;
  }
  urls.push(link.href);
  return link;
}

/* ---------- 상세 화면 ---------- */

async function openDetail(event) {
  viewing = event;
  $('notice').hidden = true;
  const cat = categoryOf(event.category);
  $('detail-cat').className = `tag cat-${cat.id}`;
  $('detail-cat').textContent = cat.name + (event.done ? ' · 완료' : '');
  $('detail-title').textContent = event.title;

  const info = [
    ['날짜', periodText(event.base)],
    ['시간', timeRange(event)],
    ['반복', event.repeat && repeatLabel(event.repeat, event.date) + (event.until ? ` (${toDate(event.until).getFullYear()}년 ${dayLabel(event.until)}까지)` : '')],
    ['장소', event.place],
    ['함께하는 사람', event.people],
    ['메모', event.memo],
  ].filter(([, value]) => value);
  $('detail-info').replaceChildren(...info.flatMap(([name, value]) => [el('dt', '', name), el('dd', '', value)]));

  $('detail-skip').hidden = !event.repeat;
  $('delete').textContent = event.repeat ? '전체 삭제' : '삭제';

  const files = event.files ?? [];
  $('detail-files').hidden = !files.length;
  $('detail-file-list').replaceChildren(...files.map((f) => fileRow(f, el('span', 'hint', '불러오는 중'))));
  $('detail').showModal();
  $('detail-close').focus();
  if (!files.length) return;

  let blobs = new Map();
  try {
    blobs = new Map((await store.filesOf(event.id)).map((f) => [f.id, f.blob]));
  } catch (err) {
    console.error(err);
  }
  if (viewing !== event) return; // 불러오는 사이에 닫았다
  const urls = [];
  $('detail-file-list').replaceChildren(...files.map((f) => {
    const blob = blobs.get(f.id);
    return fileRow(f, blob ? fileLink(f, blob, urls) : el('span', 'hint', '불러오지 못했어요'));
  }));
  // 닫은 뒤에도 새 탭이나 내려받기가 끝날 시간을 준 다음 메모리를 비운다.
  $('detail').addEventListener('close', () => {
    setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 60000);
  }, { once: true });
}

async function removeViewing() {
  const { base } = viewing;
  const notes = [base.repeat && '반복하는 모든 날짜에서 사라져요.', base.files?.length && '첨부 파일도 함께 삭제돼요.'];
  if (!confirm([`"${base.title}" 일정을 삭제할까요?`, ...notes.filter(Boolean)].join(' '))) return;
  $('detail').close();
  try {
    await store.remove([base]);
  } catch (err) {
    console.error(err);
    return showNotice('삭제하지 못했어요. 다시 시도해 주세요.');
  }
  events = events.filter((e) => e.id !== base.id);
  render();
}

// 반복 일정에서 보고 있는 날짜 하나만 없앤다.
async function skipViewing() {
  const { base, date } = viewing;
  if (!confirm(`${dayLabel(date)}의 "${base.title}" 일정만 뺄까요? 다른 날짜는 그대로 남아요.`)) return;
  const saved = { ...base, skipDates: [...(base.skipDates ?? []), date] };
  $('detail').close();
  try {
    await store.save(saved);
  } catch (err) {
    console.error(err);
    return showNotice('일정을 빼지 못했어요. 다시 시도해 주세요.');
  }
  events = events.map((e) => (e.id === saved.id ? saved : e));
  render();
}

/* ---------- 일정 입력창 ---------- */

function selectCategory(id) {
  form.querySelector(`input[name="category"][value="${id}"]`).checked = true;
}

function updateHint(text = categoryPicked ? '' : '제목을 보고 자동으로 골라요') {
  $('auto-hint').textContent = text;
}

// 알아낸 날짜를 말로 보여줘서 잘못 읽었을 때 바로 알 수 있게 한다.
function showDateHint(found) {
  const key = field.date.value;
  const when = key && periodText({ date: key, endDate: field.endDate.value });
  const text = found.date ? `${when}${field.endDate.value ? '으로' : '로'} 넣었어요.` : '날짜를 찾지 못해 비워 두었어요. 날짜를 골라 주세요.';
  const more = found.title && parseQuick(found.title, toKey(new Date())).date;
  $('date-hint').textContent = [text, found.date && (field.endDate.value || key) < toKey(new Date()) && '이미 지난 날짜예요.', found.note,
    more && '제목에 날짜가 더 남아 있어요. 다른 일정이면 따로 추가해 주세요.'].filter(Boolean).join(' ');
}

const hasManyPlans = () => !editing && !splitDeclined && splitQuick(field.title.value, toKey(new Date())).length > 1;

// "+ 일정 추가"의 제목칸에 날짜까지 적었을 때도 한 줄 입력처럼 채운다.
function readTitle() {
  if (hasManyPlans()) {
    $('date-hint').textContent = '일정이 여러 개로 보여요. 저장을 누르면 나눠서 저장할 수 있어요.';
    return;
  }
  const found = parseQuick(field.title.value, toKey(new Date()));
  if (editing || datePicked) {
    // 제목의 날짜를 쓰지 않을 때는 조용히 넘어가지 않고 알려준다.
    if (found.date && field.title.value !== editing?.title) {
      $('date-hint').textContent = '제목에 적은 날짜 대신 여기 날짜로 저장해요.';
    }
    return;
  }
  if (!found.date && !found.start) return;
  datePicked = true;
  if (found.title) field.title.value = found.title;
  for (const name of ['date', 'endDate', 'start', 'end', 'repeat']) if (found[name]) field[name].value = found[name];
  for (const name of ['place', 'people']) field[name].value ||= found[name];
  if (!categoryPicked) selectCategory(found.category);
  categoryPicked ||= found.category !== 'etc';
  updateRepeat();
  if (found.date) showDateHint(found);
}

function updateRepeat() {
  // 고른 날짜에 맞춰 "매월 첫째 월요일"처럼 보여준다.
  const key = field.date.value;
  if (key) {
    const last = isLastWeekday(key);
    if (field.repeat.value === 'monthly-last' && !last) field.repeat.value = 'monthly-nth';
    for (const option of field.repeat.options) {
      if (option.value) option.textContent = repeatLabel(option.value, key);
      if (option.value === 'monthly-last') option.hidden = option.disabled = !last;
    }
  }
  $('until-box').hidden = $('repeat-hint').hidden = !field.repeat.value;
}

// event: 수정할 일정, quick: 한 줄 입력에서 알아낸 내용
function openEditor(event = null, quick = null) {
  editing = event;
  categoryPicked = Boolean(event);
  form.reset();
  $('notice').hidden = true;
  draftFiles = [...(event?.files ?? [])];
  renderDraftFiles();
  $('form-error').textContent = '';
  $('editor-title').textContent = event ? '일정 수정' : '일정 추가';

  const filled = event ?? quick;
  if (filled) {
    for (const name of ['title', 'date', 'endDate', 'start', 'end', 'place', 'people', 'memo', 'repeat', 'until']) {
      field[name].value = filled[name] ?? '';
    }
  }
  // 한 줄 입력에 날짜가 없으면 마음대로 정하지 않고 비워 둔다.
  if (!field.date.value && !quick) field.date.value = cursor;
  selectCategory(categoryOf(filled?.category ?? (filter || 'etc')).id);
  if (quick) {
    categoryPicked = quick.category !== 'etc';
    updateHint('적은 내용으로 채웠어요. 확인하고 저장하세요');
  } else {
    if (!event && filter) categoryPicked = true;
    updateHint();
  }
  updateRepeat();
  datePicked = Boolean(event || quick?.date);
  splitDeclined = false;
  extraEvents = [];
  $('date-hint').textContent = '';
  if (quick) showDateHint(quick);
  $('editor').showModal();
  $('editor').scrollTop = 0;
  // 한 줄 입력은 확인만 하면 되므로 저장 버튼으로 간다. (휴대폰 자판도 뜨지 않는다)
  if (quick?.title && !quick.date) field.date.focus();
  else if (quick?.title) form.querySelector('[type="submit"]').focus({ preventScroll: true });
  else field.title.focus();
}

function showNotice(message, good = false) {
  $('notice').classList.toggle('good', good);
  $('notice').textContent = message;
  $('notice').hidden = false;
  window.scrollTo(0, 0);
}

function showError(message, input) {
  $('form-error').textContent = message;
  input?.focus();
}

async function submit(e) {
  e.preventDefault();
  if (saving) return;
  if (hasManyPlans()) return openSplit(field.title.value, true);
  readTitle();
  const data = Object.fromEntries(new FormData(form));
  data.title = data.title.trim();
  data.place = data.place.trim();
  data.people = data.people.trim();

  if (!data.title) return showError('제목을 입력해 주세요.', field.title);
  if (!data.date) return showError('날짜를 선택해 주세요.', field.date);
  if (data.end && !data.start) return showError('시작 시간도 입력해 주세요.', field.start);
  if (data.endDate && data.endDate < data.date) return showError('마지막 날은 시작하는 날보다 빠를 수 없어요.', field.endDate);
  if (data.endDate === data.date) data.endDate = '';
  if (data.endDate && data.repeat) return showError('기간 일정은 반복할 수 없어요. 반복을 "안 함"으로 바꾸거나 마지막 날을 비워 주세요.', field.repeat);
  if (!data.endDate && data.end && data.end <= data.start) return showError('종료 시간은 시작 시간보다 늦어야 해요.', field.end);

  if (!data.repeat) data.until = '';
  if (data.until && data.until < data.date) return showError('반복 끝나는 날은 날짜보다 늦어야 해요.', field.until);
  // 반복을 켜거나 끄면 완료 표시를 새 방식으로 옮긴다.
  if (editing && data.repeat && !editing.repeat) data.doneDates = editing.done ? [data.date] : [];
  if (editing?.repeat && !data.repeat) data.done = Boolean(editing.doneDates?.includes(data.date));

  const saved = { ...editing, ...data, id: editing?.id ?? newId() };
  const added = draftFiles.filter((f) => f.blob);
  const removed = (editing?.files ?? []).filter((f) => !draftFiles.includes(f)).map((f) => f.id);
  const listed = (files) => files.map(({ id, name, size }) => ({ id, name, size }));
  let filesFailed = false;

  setSaving(true); // 두 번 눌러 중복 저장되는 것을 막는다
  try {
    saved.files = listed(draftFiles);
    try {
      await store.save(saved, added, removed, extraEvents);
    } catch (err) {
      if (!added.length) throw err;
      // 파일 때문에 실패했다면 일정 내용이라도 남긴다.
      console.error(err);
      saved.files = listed(draftFiles.filter((f) => !f.blob));
      await store.save(saved, [], removed, extraEvents);
      filesFailed = true;
    }
  } catch (err) {
    console.error(err);
    return showError('저장하지 못했어요. 기기의 저장 공간을 확인한 뒤 다시 시도해 주세요.');
  } finally {
    setSaving(false);
  }
  // 저장 공간이 부족해도 브라우저가 마음대로 지우지 않도록 요청한다.
  if (added.length && !filesFailed) navigator.storage?.persist?.().catch(() => {});
  const extra = extraEvents;
  events = events.filter((x) => x.id !== saved.id).concat(saved, extra);
  // 반복 일정을 수정했다면 보고 있던 날짜에 그대로 머문다.
  if (!(editing && (saved.repeat || occursOn(saved, cursor)))) cursor = saved.date;
  if (filter && [saved, ...extra].some((e) => e.category !== filter)) setFilter(''); // 방금 저장한 일정이 안 보이면 안 된다
  $('quick-text').value = '';
  clearSearch();
  $('editor').close();
  render();
  if (extra.length) showSaved([saved, ...extra]);
  if (filesFailed) showNotice('일정은 저장했지만 새 파일은 첨부하지 못했어요. 저장 공간을 확인한 뒤 다시 첨부해 주세요.');
}

function setSaving(on) {
  saving = on;
  for (const b of form.querySelectorAll('.actions button')) b.disabled = on;
  form.querySelector('[type="submit"]').textContent = on ? '저장 중…' : '저장';
}

function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/* ---------- 여러 일정 나누기 ---------- */

function openSplit(text, fromEditor) {
  let date = fromEditor ? field.date.value : ''; // 날짜를 모르면 비워 두고 직접 고르게 한다
  const plans = splitQuick(text, toKey(new Date())).map((plan, i) => {
    const noDate = !plan.date && (i ? '앞 일정과 같은 날로 두었어요' : '입력창에 있는 날짜예요');
    date = plan.date || date; // 날짜가 없으면 앞 일정의 날짜를 따른다
    return { ...plan, date, noDate };
  });
  splitting = { text, fromEditor, plans };
  $('split-title').textContent = `일정이 ${plans.length}개로 보여요`;
  $('split-error').textContent = '';
  $('split-rows').replaceChildren(...plans.map(splitRow));
  $('split').showModal();
  const empty = $('split-rows').children[plans.findIndex((p) => !p.date)]?.querySelector('[type=date]');
  (empty ?? $('split-save')).focus({ preventScroll: true });
}

function splitRow(plan, i) {
  const row = el('div', `split-row cat-${plan.category}`);
  const title = el('input');
  title.value = plan.title;
  title.maxLength = 100;
  title.setAttribute('aria-label', `${i + 1}번째 일정 제목`);
  title.oninput = () => { plan.title = title.value.trim(); };

  const date = el('input');
  date.type = 'date';
  date.value = plan.date;
  date.setAttribute('aria-label', `${i + 1}번째 일정 날짜`);
  const info = el('p');
  const describe = () => {
    if (plan.repeat === 'monthly-last' && plan.date && !isLastWeekday(plan.date)) plan.repeat = 'monthly-nth';
    const repeat = plan.repeat === 'monthly' && plan.date ? `매월 ${Number(plan.date.slice(8))}일` : plan.date && repeatLabel(plan.repeat, plan.date);
    info.textContent = [!plan.date && '날짜를 골라 주세요', plan.date && (plan.endDate ? periodText(plan) : dayLabel(plan.date)), plan.start && timeRange(plan), repeat && `${repeat} 반복`, categoryOf(plan.category).name,
      plan.date && plan.noDate, plan.note].filter(Boolean).join(' · ');
  };
  date.oninput = () => {
    // 기간 일정이면 길이를 유지한 채 함께 옮긴다.
    if (plan.endDate && plan.date && date.value) plan.endDate = addDays(date.value, daysBetween(plan.date, plan.endDate));
    plan.date = date.value;
    plan.noDate = false;
    describe();
  };
  describe();
  row.append(title, date, info);
  return row;
}

function planToEvent({ title, date, endDate, start, end, place, people, category, repeat }) {
  return { id: newId(), title, date, endDate, start, end, place, people, memo: '', category, repeat, until: '', files: [] };
}

function showSaved(saved) {
  showNotice(`일정 ${saved.length}개를 저장했어요: ${saved.map((e) => `${dayLabel(e.date)} ${e.title}`).join(', ')}`, true);
}

async function saveSplit(e) {
  e.preventDefault();
  if (!splitting) return;
  const { plans, fromEditor } = splitting;
  const bad = plans.findIndex((p) => !p.title || !p.date);
  if (bad >= 0) {
    $('split-error').textContent = plans[bad].title ? '날짜를 골라 주세요.' : '제목을 입력해 주세요.';
    $('split-rows').children[bad].querySelector(plans[bad].title ? '[type=date]' : 'input').focus();
    return;
  }
  if (fromEditor) {
    // 입력창에 적어 둔 장소, 메모, 파일은 첫 번째 일정에 그대로 둔다.
    const [first, ...rest] = plans;
    field.title.value = first.title;
    field.date.value = first.date;
    for (const name of ['endDate', 'start', 'end', 'repeat']) if (first[name]) field[name].value = first[name];
    for (const name of ['place', 'people']) field[name].value ||= first[name];
    if (!categoryPicked) selectCategory(first.category);
    updateRepeat();
    datePicked = splitDeclined = true;
    extraEvents = rest.map(planToEvent);
    $('split').close();
    form.requestSubmit();
    return;
  }

  const saved = plans.map(planToEvent);
  const current = splitting;
  splitting = null; // 두 번 눌러 중복 저장되는 것을 막는다
  try {
    await store.restore(saved, [], []);
  } catch (err) {
    console.error(err);
    splitting = current;
    $('split-error').textContent = '저장하지 못했어요. 저장 공간을 확인한 뒤 다시 시도해 주세요.';
    return;
  }
  events = events.concat(saved);
  cursor = saved[0].date;
  if (filter && saved.some((x) => x.category !== filter)) setFilter('');
  $('quick-text').value = '';
  clearSearch();
  $('split').close();
  render();
  showSaved(saved);
}

function keepAsOne() {
  const { text, fromEditor } = splitting;
  $('split').close();
  if (!fromEditor) openEditor(null, parseQuick(text, toKey(new Date())));
  splitDeclined = true;
  if (fromEditor) {
    $('date-hint').textContent = '';
    readTitle();
  }
}

/* ---------- 백업 ---------- */

async function saveBackup() {
  $('notice').hidden = true;
  if (!events.length) return showNotice('백업할 일정이 아직 없어요.');
  try {
    const link = el('a');
    link.href = URL.createObjectURL(makeBackup(events, await store.allFiles()));
    link.download = `일정백업_${toKey(new Date())}.schedule`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  } catch (err) {
    console.error(err);
    showNotice('백업 파일을 만들지 못했어요. 다시 시도해 주세요.');
  }
}

async function loadBackup(file) {
  $('notice').hidden = true;
  let backup;
  try {
    backup = await readBackup(file);
  } catch (err) {
    console.error(err);
    return showNotice('백업 파일을 읽을 수 없어요. "백업 저장"으로 만든 파일인지 확인해 주세요. 지금 일정은 그대로예요.');
  }
  const count = backup.events.length;
  if (!confirm(`일정 ${count}개와 첨부 파일 ${backup.files.length}개를 불러올까요?\n\n백업에 있는 일정은 백업했을 때의 내용으로 돌아가고, 나머지 일정은 그대로 남아요.`)) return;

  // 백업 뒤에 새로 붙인 파일은 일정이 되돌아가면 쓸 곳이 없으므로 함께 지운다.
  const ids = new Set(backup.events.map((e) => e.id));
  const kept = new Set(backup.files.map((f) => f.id));
  const unused = events.filter((e) => ids.has(e.id)).flatMap((e) => e.files ?? []).map((f) => f.id).filter((id) => !kept.has(id));
  try {
    await store.restore(backup.events, backup.files, unused);
    events = await store.all();
  } catch (err) {
    console.error(err);
    return showNotice('불러오지 못했어요. 저장 공간을 확인해 주세요. 지금 일정은 그대로예요.');
  }
  render();
  showNotice(`일정 ${count}개를 불러왔어요.`, true);
}

/* ---------- 시작 ---------- */

// 고르는 화면에서는 자동 분류 순서가 아니라 자주 쓰는 순서로 보여준다.
for (const cat of ['work', 'meet', 'deadline', 'study', 'health', 'anniversary', 'etc'].map(categoryOf)) {
  const label = el('label', `cat-pick cat-${cat.id}`);
  const radio = el('input');
  radio.type = 'radio';
  radio.name = 'category';
  radio.value = cat.id;
  radio.onchange = () => {
    categoryPicked = true;
    updateHint();
  };
  label.append(radio, el('span', '', cat.name));
  $('cats').append(label);

  const option = el('option', '', cat.name);
  option.value = cat.id;
  $('filter').append(option);
}

field.title.oninput = () => {
  if (!categoryPicked) selectCategory(guessCategory(field.title.value));
};
function setFilter(id) {
  filter = id;
  $('filter').value = id;
  $('filter').className = id ? `cat-${id} on` : '';
}

$('filter').onchange = () => {
  setFilter($('filter').value);
  stopPicking();
  render();
};
$('quick').onsubmit = (e) => {
  e.preventDefault();
  const text = $('quick-text').value.trim();
  const today = toKey(new Date());
  if (text && splitQuick(text, today).length > 1) openSplit(text, false);
  else if (text) openEditor(null, parseQuick(text, today));
  else $('quick-text').focus();
};
field.repeat.onchange = updateRepeat;
$('detail-skip').onclick = skipViewing;
$('backup').onclick = saveBackup;
$('restore').onclick = () => $('restore-file').click();
$('restore-file').onchange = async () => {
  const [file] = $('restore-file').files;
  if (file) await loadBackup(file);
  $('restore-file').value = '';
};
$('search').oninput = () => {
  query = $('search').value.trim();
  stopPicking(); // 검색어가 바뀌면 안 보이는 일정이 지워지지 않게 선택을 푼다
  const date = readDate(query);
  if (date) {
    // 날짜를 적으면 검색 결과 대신 달력에서 그 날짜를 보여준다.
    query = '';
    cursor = date;
    if (view === 'week') view = 'month'; // 주간 보기에는 선택한 날짜 표시가 없다
  }
  render();
};
$('split-form').onsubmit = saveSplit;
$('split-one').onclick = keepAsOne;
$('split-cancel').onclick = () => $('split').close();
field.title.onchange = readTitle;
for (const name of ['date', 'endDate', 'start', 'end']) {
  field[name].oninput = () => {
    datePicked = true;
    $('date-hint').textContent = '';
    updateRepeat();
  };
}
form.onsubmit = submit;
$('delete').onclick = removeViewing;
$('cancel').onclick = () => $('editor').close();
$('editor').addEventListener('cancel', (e) => {
  if (saving) e.preventDefault();
});
$('pick-files').onclick = () => $('file-input').click();
$('file-input').onchange = () => {
  addDraftFiles([...$('file-input').files]);
  $('file-input').value = ''; // 같은 파일을 다시 골라도 동작하게 한다
};
$('detail').addEventListener('close', () => { viewing = null; });
$('detail-close').onclick = () => $('detail').close();
$('detail-edit').onclick = () => {
  const event = viewing.base;
  $('detail').close();
  openEditor(event);
};
$('add').onclick = () => openEditor();
$('prev').onclick = () => move(-1);
$('next').onclick = () => move(1);
$('today').onclick = () => {
  cursor = toKey(new Date());
  render();
};
document.querySelectorAll('[data-view]').forEach((b) => {
  b.onclick = () => {
    view = b.dataset.view;
    clearSearch();
    render();
  };
});

// 켜 둔 채로 자정이 지나면 '오늘' 표시를 옮긴다.
function checkDate() {
  const now = toKey(new Date());
  if (now === shownToday) return;
  if (cursor === shownToday) cursor = now;
  shownToday = now;
  render();
}
setInterval(checkDate, 30000);
document.addEventListener('visibilitychange', checkDate);

render();
store.onBlocked = () => showNotice('캘린더가 다른 탭에도 열려 있어요. 그 탭을 닫으면 일정이 나타나요.');
store.all().then(
  (saved) => {
    events = saved;
    $('notice').hidden = true;
    render();
  },
  (err) => {
    console.error(err);
    showNotice('저장된 일정을 불러오지 못했어요. 시크릿 모드라면 일반 창에서 열어 주세요.');
  },
);
