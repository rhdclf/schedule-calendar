// 한 줄 입력 해석. "금요일 3시 민수랑 저녁" → 날짜, 시간, 사람, 카테고리, 제목
// 알아낸 부분을 문장에서 하나씩 떼어 내고, 남은 글자를 제목으로 쓴다.
const TIME = String.raw`(?:(오전|오후|아침|새벽|낮|점심|저녁|밤)\s?)?(?<!\d)(\d{1,2})(?:시(?!간)(?:\s?(\d{1,2})분|\s?(반)(?=에|까지|부터|\s|$|~|-))?|:(\d{2}))`;
const AFTER = String.raw`(?:\s?(?:까지|부터|에|은|는)(?=\s|$))?`; // 날짜와 시간 뒤에 붙는 말
const DAY_NOTE = String.raw`(?:\s?\([일월화수목금토](?:요일)?\)|\s[일월화수목금토]요일)?`; // 12월 30일(수)

const ORDINALS = { 첫: 1, 두: 2, 둘: 2, 세: 3, 셋: 3, 네: 4, 넷: 4, 다섯: 5 };
const NTH_DAY = String.raw`(?:(첫|두|둘|세|셋|네|넷|다섯|[1-5])\s?(?:번\s?)?째|마지막)\s?(?:주\s?)?([월화수목금토일])(?:요일|욜)`;

function parseQuick(input, today) {
  let text = input.normalize('NFC').replace(/\s+/g, ' ').trim();
  const whole = text;
  const result = { title: '', date: '', endDate: '', start: '', end: '', place: '', people: '', repeat: '', category: '', note: '' };
  // "1시부터 3시까지"의 '까지'는 마감이 아니다.
  result.category = guessCategory(whole.replace(/(부터|~|-)(.{1,14}?)까지/, '$1$2'));

  // 패턴을 찾아 값이 올바르면 문장에서 떼어 낸다.
  const take = (pattern, use) => {
    const m = text.match(new RegExp(pattern));
    if (!m || !use(m)) return false;
    text = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`;
    return true;
  };
  const setDate = (key) => (result.date = key);

  take('(?<![가-힣])(매주|매월|매달|매년|해마다)', (m) => {
    result.repeat = { 매주: 'weekly', 매월: 'monthly', 매달: 'monthly' }[m[1]] ?? 'yearly';
    return true;
  });

  const nth = result.repeat && text.match(new RegExp(NTH_DAY));
  if (nth && result.repeat === 'monthly') {
    result.repeat = nth[1] ? 'monthly-nth' : 'monthly-last';
    if (/째\s?(?:주\s?)?(?:,|와|·|\/)/.test(text)) result.note = '"몇째 요일"은 한 번에 하나만 넣을 수 있어요. 나머지는 따로 추가해 주세요.';
  } else if (nth) {
    // "매년 5월 둘째 일요일"은 지원하지 않는다. 날짜가 어긋난 반복 대신 한 번만 넣는다.
    result.repeat = '';
    result.note = '"몇째 요일" 반복은 매월만 돼서 이번에는 한 번만 넣었어요.';
  }

  const [year, month] = today.split('-').map(Number);
  const mondayOf = (key) => addDays(key, -((toDate(key).getDay() + 6) % 7));
  // 해를 적지 않으면 다가오는 날짜로 본다. 단, 이번 달을 적었다면 며칠 지났어도 올해다.
  const pickYear = (word, m, keyIn) => {
    if (word) return keyIn(word === '내년' ? year + 1 : year);
    const key = keyIn(year);
    return key && (key >= today || (m === month && !result.repeat)) ? key : keyIn(year + 1);
  };
  const thisOrNextYear = (m, d, word) => pickYear(word, m, (y) => makeKey(y, m, d));
  // 이번 달 날짜가 지났거나 없으면 그 날짜가 있는 다음 달
  const nextDayOfMonth = (d) => {
    for (let i = 0; i < 3; i++) {
      const key = makeKey(year, month + i, d) || (month + i > 12 ? makeKey(year + 1, month + i - 12, d) : '');
      if (key >= today && key) return key;
    }
    return '';
  };
  const datePatterns = [
    [String.raw`(?<!\d)(\d{4})(?:년\s?|[-./]\s?)(\d{1,2})(?:월\s?|[-./]\s?)(\d{1,2})(?:일|\.(?!\d))?(?!\d)${DAY_NOTE}`, (m) => makeKey(+m[1], +m[2], +m[3])],
    [String.raw`(?:(올해|내년)\s?)?(?<!\d)(\d{1,2})월\s?(\d{1,2})일${DAY_NOTE}`, (m) => thisOrNextYear(+m[2], +m[3], m[1])],
    [String.raw`(?:(올해|내년)\s?)?(?<!\d)(\d{1,2})월\s?${NTH_DAY}`, (m) => pickYear(m[1], +m[2], (y) => nthWeekday(y, +m[2], ORDINALS[m[3]] ?? +(m[3] ?? 0), WEEKDAYS.indexOf(m[4])))],
    [String.raw`(?:(이번|다음)\s?달\s?)?(?<![가-힣]|월\s)${NTH_DAY}`, (m) => {
      const inMonth = (n) => {
        const first = addMonths(`${today.slice(0, 7)}-01`, n);
        return nthWeekday(+first.slice(0, 4), +first.slice(5, 7), ORDINALS[m[2]] ?? +(m[2] ?? 0), WEEKDAYS.indexOf(m[3]));
      };
      if (m[1]) return inMonth(m[1] === '다음' ? 1 : 0);
      return [0, 1, 2, 3].map(inMonth).find((key) => key >= today) ?? '';
    }],
    [String.raw`(?<![\d/])(\d{1,2})/(\d{1,2})(?![\d/])${DAY_NOTE}`, (m) => thisOrNextYear(+m[1], +m[2])],
    [String.raw`(?<!\d)(\d{1,3})일\s?(?:뒤|후)`, (m) => addDays(today, +m[1])],
    [String.raw`(?:(?<!\d)(\d{1,2})주|일주일)\s?(?:뒤|후)`, (m) => addDays(today, 7 * (m[1] ?? 1))],
    [String.raw`(이번|다음)\s?달\s?(\d{1,2})일${DAY_NOTE}`, (m) => {
      const first = addMonths(`${today.slice(0, 7)}-01`, m[1] === '다음' ? 1 : 0);
      return makeKey(+first.slice(0, 4), +first.slice(5, 7), +m[2]);
    }],
    [String.raw`(이번|다다음|다음|담)\s?주\s?([월화수목금토일])(?:요일|욜)`, (m) => {
      const weeks = { 이번: 0, 다음: 1, 담: 1, 다다음: 2 }[m[1]];
      return addDays(mondayOf(today), weeks * 7 + '월화수목금토일'.indexOf(m[2]));
    }],
    [String.raw`(?<![가-힣])(내일모레|오늘|내일|모레|글피)(?=\s|까지|부터|에|은|,|\d|$)`, (m) => addDays(today, { 오늘: 0, 내일: 1, 모레: 2, 내일모레: 2, 글피: 3 }[m[1]])],
    [String.raw`(?<![가-힣]|째\s|째\s?주\s)([월화수목금토일])(?:요일|욜)`, (m) => addDays(today, (WEEKDAYS.indexOf(m[1]) - toDate(today).getDay() + 7) % 7)],
    [String.raw`(?<!\d|월\s?|박\s?)(\d{1,2})일(?!\s?동안)(?=\s|까지|부터|에|,|\(|$)${DAY_NOTE}`, (m) => nextDayOfMonth(+m[1])],
  ];
  // "6월 3일~10일", "2027.6.3~2027.6.10", "금요일부터 일요일까지"
  const monthDot = [String.raw`(\d{1,2})\.\s?(\d{1,2})\.?`, (m) => thisOrNextYear(+m[1], +m[2])];
  const exactDate = (word, patterns) => {
    for (const [pattern, toKeyFrom] of patterns) {
      const m = word.match(new RegExp(`^(?:${pattern})$`));
      if (m) return toKeyFrom(m);
    }
    return '';
  };
  // 뒤쪽 날짜는 앞쪽 날짜 다음에 처음 오는 날로 본다.
  const endPatterns = (from) => {
    const [y, mo] = from.split('-').map(Number);
    const after = (...keys) => keys.find((key) => key > from) ?? '';
    const nextMonth = addMonths(`${from.slice(0, 7)}-01`, 1);
    const monthDay = (m) => after(makeKey(y, +m[1], +m[2]), makeKey(y + 1, +m[1], +m[2]));
    return [
      [String.raw`(\d{1,2})월\s?(\d{1,2})일${DAY_NOTE}`, monthDay],
      [String.raw`(\d{1,2})[./]\s?(\d{1,2})\.?${DAY_NOTE}`, monthDay],
      [String.raw`(\d{1,2})일${DAY_NOTE}`, (m) => after(makeKey(y, mo, +m[1]), makeKey(+nextMonth.slice(0, 4), +nextMonth.slice(5, 7), +m[1]))],
      ['([월화수목금토일])(?:요일|욜)', (m) => addDays(from, ((WEEKDAYS.indexOf(m[1]) - toDate(from).getDay() + 6) % 7) + 1)],
      ...datePatterns,
    ];
  };
  const takeRange = () => {
    for (const link of text.matchAll(/\s?(?:~|–|—|-|부터)\s?/g)) {
      const left = text.slice(0, link.index);
      const right = text.slice(link.index + link[0].length);
      let from = '';
      let begin = Math.max(0, left.length - 20);
      for (; begin < left.length && !from; begin++) {
        if (begin === 0 || /[\s,]/.test(left[begin - 1])) from = exactDate(left.slice(begin), [...datePatterns, monthDot]);
      }
      if (!from) continue;
      for (let size = Math.min(right.length, 20); size > 0; size--) {
        const rest = right.slice(size);
        if (!/^(?:\s|,|까지|에|$)/.test(rest)) continue;
        const to = exactDate(right.slice(0, size), endPatterns(from));
        if (!to || to <= from) continue;
        result.date = from;
        result.endDate = to;
        text = `${left.slice(0, begin - 1)} ${rest.replace(/^\s?(?:까지|에)(?=\s|$)/, '')}`;
        return true;
      }
    }
    return false;
  };
  takeRange() || datePatterns.some(([pattern, toKeyFrom]) => take(pattern + AFTER, (m) => setDate(toKeyFrom(m))));

  // "3박 4일", "8일간", "8일 동안"은 시작일을 알 때 마지막 날을 정한다. 글자는 제목에 남겨 둔다.
  const stay = text.match(/(\d{1,2})박(?:\s?\d{1,2}일)?|(\d{1,3})일\s?(?:간|동안)/);
  if (stay && result.date && !result.endDate) {
    const days = stay[1] ? +stay[1] : +stay[2] - 1;
    if (days > 0) result.endDate = addDays(result.date, days);
  }
  if (result.endDate && result.repeat) {
    result.repeat = '';
    result.note = '기간 일정은 반복할 수 없어서 한 번만 넣었어요.';
  }

  const clock = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  // 오전·오후가 없으면 1~6시는 오후로 본다. 저녁 약속이면 7~11시도 오후로 본다.
  const toMinutes = ([marker, hour, min, half, colonMin]) => {
    let h = +hour;
    const m = half ? 30 : +(min ?? colonMin ?? 0);
    if (h > 23 || m > 59) return -1;
    if (/오전|새벽|아침/.test(marker)) h %= 12;
    else if (/오후|저녁/.test(marker)) h = h < 12 ? h + 12 : h;
    else if (/낮|점심/.test(marker)) h = h < 7 ? h + 12 : h;
    else if (marker === '밤') h = h === 12 ? 0 : h >= 6 && h < 12 ? h + 12 : h;
    else if (!hour.startsWith('0') && (h < 7 || (h < 12 && /저녁|회식|술/.test(whole)))) h += 12;
    return h * 60 + m;
  };
  let marker = '';
  const useStart = (m) => {
    const start = toMinutes(m.slice(1, 6));
    if (start < 0) return false;
    marker = m[1] ?? '';
    result.start = clock(start);
    return true;
  };
  const useRange = (m) => {
    const start = toMinutes(m.slice(1, 6));
    if (!useStart(m)) return false;
    const parts = m.slice(6, 11);
    let end = toMinutes(parts);
    if (end >= 0 && !parts[0]) {
      // "11시~1시"처럼 오전·오후가 없으면 시작 시간 다음에 오는 시각으로 본다.
      end = (+parts[1]) * 60 + (end % 60);
      while (end <= start) end += 720;
    }
    if (end > start && end < 1440) result.end = clock(end);
    return true;
  };
  take(`${TIME}\\s?(?:~|-|부터|에서)\\s?${TIME}${AFTER}`, useRange)
    || take(TIME + AFTER, useStart)
    || take(`(?<![가-힣])정오${AFTER}`, () => (result.start = '12:00'));

  take(String.raw`(?:^|\s)(\S+)에서(?=\s|$)`, (m) => (result.place = m[1]));

  // 사람은 제목에도 남겨 둔다. "과"는 치과·내과와 헷갈려 "님과"만 인정한다.
  const who = text.match(/(?:^|\s)((?:[가-힣]{2,4}\s?,\s?)*[가-힣]{2,5}?)(?:이랑|랑|와|(?<=님)과)(?=\s|$)/);
  if (who) result.people = who[1].replace(/\s?,\s?/g, ', ');

  result.title = text.replace(/\s+/g, ' ').replace(/^[\s,.~-]+|[\s,~-]+$/g, '')
    .replace(/(?:이야|이에요|예요|입니다|\s있어요?)[.!]*$/, ''); // 말하듯 적은 끝말
  // "저녁 7시 민수랑"에서 시간과 함께 떼어 낸 "저녁"이 유일한 단서였다면 제목에 되돌린다.
  if (/저녁|점심|아침/.test(marker) && guessCategory(result.title) === 'etc') {
    result.title = `${result.title} ${marker}`.trim();
  }
  return result;
}

// 한 문장에 일정이 여러 개면 나눈다. 하나면 항목이 하나인 목록을 돌려준다.
// "시약 주문, 매월 10일 대금 결제" → [시약 주문(날짜 없음), 대금 결제(매월 10일)]
function splitQuick(input, today) {
  const text = input.normalize('NFC').replace(/[ \t]+/g, ' ').trim();
  const whole = [parseQuick(text, today)];
  const pieces = text.split(/\s*[,，;\n]\s*|\s그리고\s/).filter(Boolean)
    .flatMap((piece) => splitAtSecondDate(piece, today));

  const texts = [];
  for (const piece of pieces) {
    const { title, date, start, repeat } = parseQuick(piece, today);
    const before = texts.at(-1);
    // 날짜나 시간이 없는 조각은 새 일정이 아니라 앞 내용의 일부다. (예: "내일 회의, 노트북 챙기기")
    const isNew = (date || start || repeat) && (title || date);
    // "민수, 지영이랑 내일 저녁"의 쉼표는 사람을 잇는 것이다.
    const isNames = before && /^[가-힣]{2,4}$/.test(before) && /^[가-힣]{2,5}?(?:이랑|랑|와|님과)\s/.test(piece);
    if (!before || (isNew && !isNames)) texts.push(piece);
    else texts[texts.length - 1] = `${before}, ${piece}`;
  }

  // "10일, 20일 대금 결제"처럼 제목이 뒤에만 있으면 함께 쓴다.
  const plans = texts.map((t) => parseQuick(t, today));
  for (let i = plans.length - 2; i >= 0; i--) {
    const [plan, next] = [plans[i], plans[i + 1]];
    if (plan.title) continue;
    if (!plan.date || !next.date) return whole; // "1월 2일, 3시 회의"는 일정 하나다
    next.repeat ||= plan.repeat;
    plans[i] = { ...next, date: plan.date, endDate: plan.endDate, start: plan.start || next.start, end: plan.start ? plan.end : next.end };
  }
  const odd = plans.some((p) => !p.title || /^(?:첫|둘|셋|넷|다섯)\s?째(?:\s?주)?$/.test(p.title));
  return plans.length > 1 && !odd ? plans : whole;
}

// 쉼표 없이 "내일 회의 모레 치과"라고 적었을 때 두 번째 날짜 앞에서 나눈다.
function splitAtSecondDate(piece, today) {
  const words = piece.split(' ');
  if (parseQuick(piece, today).endDate) return [piece]; // "6월 3일부터 6월 10일까지 여행"은 하나다
  const startsWithDate = (from) => [1, 2, 3, 4].some((n) => {
    const p = parseQuick(words.slice(from, from + n).join(' '), today);
    return p.date && !p.title;
  });
  for (let k = 2; k < words.length; k++) {
    if (!startsWithDate(k)) continue;
    const [left, right] = [words.slice(0, k).join(' '), words.slice(k).join(' ')];
    const [a, b] = [parseQuick(left, today), parseQuick(right, today)];
    if (a.date && a.title && b.title) return [left, ...splitAtSecondDate(right, today)];
  }
  return [piece];
}
