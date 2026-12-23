// 일정과 첨부 파일 저장소. 이 기기의 브라우저(IndexedDB)에만 저장한다.
// events: 일정. 첨부 파일은 이름과 크기만 event.files에 적어 둔다.
// files: 첨부 파일 내용 { id, eventId, blob }. 용량이 크므로 일정을 열 때만 읽는다.
const store = (() => {
  let dbPromise;
  let onBlocked = () => {};

  function open() {
    dbPromise ||= new Promise((resolve, reject) => {
      const req = indexedDB.open('schedule-calendar', 2);
      req.onupgradeneeded = (e) => {
        const db = req.result;
        if (e.oldVersion < 1) db.createObjectStore('events', { keyPath: 'id' });
        if (e.oldVersion < 2) db.createObjectStore('files', { keyPath: 'id' }).createIndex('eventId', 'eventId');
      };
      req.onblocked = () => onBlocked();
      req.onsuccess = () => {
        // 다른 탭에서 새 버전을 열면 자리를 비켜 준다.
        req.result.onversionchange = () => req.result.close();
        resolve(req.result);
      };
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  // action 안의 모든 작업은 함께 저장되거나 함께 취소된다.
  async function run(mode, action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['events', 'files'], mode);
      let req;
      // 요청 성공이 아니라 트랜잭션 완료를 기다려야 실제로 저장된 것이다.
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
      try {
        req = action(tx.objectStore('events'), tx.objectStore('files'));
      } catch (err) {
        reject(err);
        tx.abort();
      }
    });
  }

  return {
    set onBlocked(fn) { onBlocked = fn; },
    all: () => run('readonly', (events) => events.getAll()),
    filesOf: (eventId) => run('readonly', (_, files) => files.index('eventId').getAll(eventId)),
    save: (event, addedFiles = [], removedFileIds = [], others = []) => run('readwrite', (events, files) => {
      for (const f of addedFiles) files.put({ id: f.id, eventId: event.id, blob: f.blob });
      for (const id of removedFileIds) files.delete(id);
      for (const e of others) events.put(e);
      return events.put(event);
    }),
    allFiles: () => run('readonly', (_, files) => files.getAll()),
    restore: (restored, addedFiles, removedFileIds) => run('readwrite', (events, files) => {
      for (const id of removedFileIds) files.delete(id);
      for (const f of addedFiles) files.put(f);
      for (const e of restored) events.put(e);
    }),
    remove: (list) => run('readwrite', (events, files) => {
      for (const event of list) {
        for (const f of event.files ?? []) files.delete(f.id);
        events.delete(event.id);
      }
    }),
  };
})();
