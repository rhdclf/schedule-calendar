// 날짜 계산. 날짜는 항상 기기 현지 기준 'YYYY-MM-DD' 문자열로 다룬다.
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

function toKey(d) {
  const pad = (n, len = 2) => String(n).padStart(len, '0');
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function toDate(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// 없는 날짜(2월 30일 등)면 빈 문자열
function makeKey(y, m, d) {
  const date = new Date(y, m - 1, d);
  return date.getMonth() === m - 1 && date.getDate() === d ? toKey(date) : '';
}

// "2026.12.25"처럼 적은 날짜. 날짜가 아니거나 없는 날짜면 빈 문자열
function readDate(text) {
  const found = text.trim().match(/^([12]\d{3})([.\-/])\s*(\d{1,2})\2\s*(\d{1,2})\.?$/);
  return found ? makeKey(Number(found[1]), Number(found[3]), Number(found[4])) : '';
}

function addDays(key, n) {
  const d = toDate(key);
  d.setDate(d.getDate() + n);
  return toKey(d);
}

// 1월 31일의 다음 달은 2월 28일처럼 그 달의 마지막 날로 맞춘다.
function addMonths(key, n) {
  const d = toDate(key);
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0);
  last.setDate(Math.min(d.getDate(), last.getDate()));
  return toKey(last);
}

const weekStart = (key) => addDays(key, -toDate(key).getDay());

// from에서 to까지 며칠인지. to가 더 이르면 음수
const daysBetween = (from, to) => Math.round((toDate(to) - toDate(from)) / 86400000);

// 그 달의 n번째 요일. n이 없으면 마지막. 다섯 번째가 없는 달이면 빈 문자열
function nthWeekday(y, m, n, weekday) {
  if (!n) {
    const last = new Date(y, m, 0);
    return makeKey(y, m, last.getDate() - ((last.getDay() - weekday + 7) % 7));
  }
  const first = new Date(y, m - 1, 1).getDay();
  return makeKey(y, m, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7);
}

const nthOf = (key) => Math.ceil(Number(key.slice(8)) / 7); // 그 달의 몇 번째 요일인지
const isLastWeekday = (key) => addDays(key, 7).slice(0, 7) !== key.slice(0, 7);
