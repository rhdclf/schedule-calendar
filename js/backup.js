// 백업 파일 만들기와 읽기.
// 구조: 첫 줄 "SCHEDULE-CALENDAR 1 <목록 크기>", 그다음 일정 목록(JSON), 그 뒤에 첨부 파일 내용을 차례로 붙인다.
// 큰 첨부 파일도 메모리에 다 올리지 않고 처리하려고 이렇게 나눴다.
const BACKUP_MARK = 'SCHEDULE-CALENDAR 1';

function makeBackup(events, files) {
  const blobs = new Map(files.map((f) => [f.id, f.blob]));
  const parts = [];
  const list = events.map((e) => ({
    ...e,
    files: (e.files ?? []).filter((f) => blobs.has(f.id)).map((f) => {
      const blob = blobs.get(f.id);
      parts.push(blob);
      return { id: f.id, name: f.name, size: blob.size };
    }),
  }));
  const json = new Blob([JSON.stringify(list)]);
  return new Blob([`${BACKUP_MARK} ${json.size}\n`, json, ...parts]);
}

// 올바른 백업이면 { events, files }, 아니면 오류를 낸다.
async function readBackup(file) {
  const head = (await file.slice(0, 64).text()).split('\n')[0];
  const size = head.startsWith(`${BACKUP_MARK} `) ? Number(head.slice(BACKUP_MARK.length + 1)) : NaN;
  if (!Number.isInteger(size)) throw new Error('백업 파일이 아님');

  let at = head.length + 1;
  const list = JSON.parse(await file.slice(at, at + size).text());
  at += size;
  const files = [];
  const events = list.map((raw) => {
    const event = cleanEvent(raw);
    for (const f of event.files) {
      files.push({ id: f.id, eventId: event.id, blob: file.slice(at, at + f.size) });
      at += f.size;
    }
    return event;
  });
  if (at !== file.size) throw new Error('백업 파일이 잘렸거나 손상됨');
  return { events, files };
}

// 바깥에서 온 파일이므로 아는 항목만, 올바른 형식일 때만 받아들인다.
function cleanEvent(raw) {
  const text = (v) => (typeof v === 'string' ? v : '');
  const match = (v, pattern) => (pattern.test(text(v)) ? v : '');
  const date = (v) => (match(v, /^\d{4}-\d{2}-\d{2}$/) && makeKey(...v.split('-').map(Number)) === v ? v : '');
  const dates = (v) => (Array.isArray(v) ? v.filter(date) : []);
  const id = (v) => match(v, /^[\w-]{1,64}$/);

  const event = {
    id: id(raw.id),
    title: text(raw.title),
    date: date(raw.date),
    endDate: date(raw.endDate),
    start: match(raw.start, /^\d{2}:\d{2}$/),
    end: match(raw.end, /^\d{2}:\d{2}$/),
    place: text(raw.place),
    people: text(raw.people),
    memo: text(raw.memo),
    category: categoryOf(raw.category).id,
    repeat: Object.hasOwn(REPEATS, text(raw.repeat)) ? raw.repeat : '',
    until: date(raw.until),
    done: raw.done === true,
    doneDates: dates(raw.doneDates),
    skipDates: dates(raw.skipDates),
    files: (raw.files ?? []).map((f) => ({ id: id(f.id), name: text(f.name), size: f.size })),
  };
  if (event.endDate <= event.date || event.repeat) event.endDate = '';
  const filesOk = event.files.every((f) => f.id && f.name && Number.isInteger(f.size) && f.size >= 0);
  if (!event.id || !event.title || !event.date || !filesOk) throw new Error('백업의 일정 형식이 잘못됨');
  return event;
}
