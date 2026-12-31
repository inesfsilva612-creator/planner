// Camada de dados: IndexedDB, separada da apresentação.
// Um único armazém "records" com o campo "type": as fases seguintes podem
// acrescentar tipos novos sem migrações e sem tocar nos dados existentes.
const DB = (() => {
  const NAME = 'my-life-planner';
  let handle;

  function open() {
    return handle ||= new Promise((resolve, reject) => {
      const req = indexedDB.open(NAME, 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore('records', { keyPath: 'id' });
        store.createIndex('type', 'type');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { handle = null; reject(req.error); };
    });
  }

  async function tx(mode, work) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction('records', mode);
      const request = work(t.objectStore('records'));
      t.oncomplete = () => resolve(request && request.result);
      t.onerror = t.onabort = () => reject(t.error);
    });
  }

  const stamp = store => store.put({ id: 'meta', type: 'meta', savedAt: new Date().toISOString() });

  return {
    newId: () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9),
    get: id => tx('readonly', s => s.get(id)),
    byType: type => tx('readonly', s => s.index('type').getAll(type)),
    all: () => tx('readonly', s => s.getAll()),
    put: record => tx('readwrite', s => { s.put(record); stamp(s); }),
    remove: (...ids) => tx('readwrite', s => { ids.forEach(id => s.delete(id)); stamp(s); }),
    // Numa só transação: se falhar, os dados antigos ficam intactos.
    replaceAll: records => tx('readwrite', s => { s.clear(); records.forEach(r => s.put(r)); stamp(s); })
  };
})();
