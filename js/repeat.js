// 반복 일정과 기간 일정. 저장은 하나만 하고, 화면에 보일 때 날짜마다 펼친다.
// endDate: 기간 일정의 마지막 날. 하루 일정이면 빈 문자열. 반복과 함께 쓰지 않는다.
// repeat: '' 또는 REPEATS의 이름. 몇째·무슨 요일인지는 시작 날짜로 정한다.
// until: 반복이 끝나는 날(없으면 계속)
// doneDates: 완료한 날짜들, skipDates: 이 날만 뺀 날짜들
const REPEATS = {
  weekly: '매주',
  monthly: '매월',
  'monthly-nth': '매월 몇째 요일',
  'monthly-last': '매월 마지막 요일',
  yearly: '매년',
};
const NTH_NAMES = ['첫째', '둘째', '셋째', '넷째', '다섯째'];
const SEARCH_DAYS = 800; // 다음·지난 반복 날짜를 찾아볼 범위 (매년 반복을 한 번 건너뛰어도 찾도록)

const lastDay = (event) => event.endDate || event.date;

// 예: '매월 첫째 월요일'
function repeatLabel(repeat, key) {
  const weekday = `${WEEKDAYS[toDate(key).getDay()]}요일`;
  if (repeat === 'monthly-nth') return `매월 ${NTH_NAMES[nthOf(key) - 1]} ${weekday}`;
  if (repeat === 'monthly-last') return `매월 마지막 ${weekday}`;
  return REPEATS[repeat] ?? '';
}

function occursOn(event, key) {
  if (!event.repeat) return key >= event.date && key <= lastDay(event);
  if (key < event.date || (event.until && key > event.until)) return false;
  if (event.skipDates?.includes(key)) return false;
  if (event.repeat === 'weekly') return daysBetween(event.date, key) % 7 === 0;

  if (event.repeat === 'monthly-nth' || event.repeat === 'monthly-last') {
    if (toDate(key).getDay() !== toDate(event.date).getDay()) return false;
    // 다섯째가 없는 달은 건너뛴다.
    return event.repeat === 'monthly-last' ? isLastWeekday(key) : nthOf(key) === nthOf(event.date);
  }

  // 31일 반복은 30일까지인 달에 마지막 날로 맞춘다.
  const [y, m, d] = key.split('-').map(Number);
  const [, baseMonth, baseDay] = event.date.split('-').map(Number);
  if (event.repeat === 'yearly' && m !== baseMonth) return false;
  return d === Math.min(baseDay, new Date(y, m, 0).getDate());
}

// 특정 날짜에 보여줄 일정. base는 저장된 원래 일정이다.
function occurrence(event, key) {
  const done = event.repeat ? Boolean(event.doneDates?.includes(key)) : Boolean(event.done);
  return { ...event, date: key, done, base: event };
}

// from부터 앞(step 1) 또는 뒤(step -1)로 가장 가까운 날짜. 없으면 빈 문자열
function nearestDate(event, from, step) {
  if (!event.repeat) {
    if (step > 0) return lastDay(event) < from ? '' : event.date > from ? event.date : from;
    return event.date > from ? '' : lastDay(event) < from ? lastDay(event) : from;
  }
  let key = from;
  if (step > 0 && key < event.date) key = event.date;
  if (step < 0 && event.until && key > event.until) key = event.until;
  for (let i = 0; i < SEARCH_DAYS; i++, key = addDays(key, step)) {
    if (occursOn(event, key)) return key;
  }
  return '';
}

function withDoneToggled(event, key) {
  if (!event.repeat) return { ...event, done: !event.done };
  const dates = event.doneDates ?? [];
  return { ...event, doneDates: dates.includes(key) ? dates.filter((d) => d !== key) : [...dates, key] };
}
