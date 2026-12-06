const DB_NAME = 'nightlist-local';
const DB_VERSION = 2;
const STORE_NAME = 'tasks';

export class TaskRepository {
  #database = null;

  async open() {
    if (!('indexedDB' in globalThis)) {
      throw new Error('This browser does not support IndexedDB, which Nightlist needs for local task storage.');
    }
    if (this.#database) return this;

    this.#database = await new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        const store = database.objectStoreNames.contains(STORE_NAME)
          ? request.transaction.objectStore(STORE_NAME)
          : database.createObjectStore(STORE_NAME, { keyPath: 'id' });
        if (!store.indexNames.contains('createdAt')) store.createIndex('createdAt', 'createdAt', { unique: false });
        if (!store.indexNames.contains('dueDate')) store.createIndex('dueDate', 'dueDate', { unique: false });
        if (!store.indexNames.contains('completed')) store.createIndex('completed', 'completed', { unique: false });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Could not open local task storage.'));
      request.onblocked = () => reject(new Error('Task storage is busy in another Nightlist tab. Close older tabs and reopen the app.'));
    });

    this.#database.onversionchange = () => {
      this.#database?.close();
      this.#database = null;
    };
    return this;
  }

  #run(mode, operation) {
    if (!this.#database) return Promise.reject(new Error('Local task storage is not ready.'));
    return new Promise((resolve, reject) => {
      let result;
      let transaction;
      try {
        transaction = this.#database.transaction(STORE_NAME, mode);
        const store = transaction.objectStore(STORE_NAME);
        result = operation(store, transaction);
      } catch (error) {
        reject(error);
        return;
      }
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error || new Error('The local database operation failed.'));
      transaction.onabort = () => reject(transaction.error || new Error('The local database operation was cancelled.'));
    });
  }

  async getAll() {
    let records = [];
    await this.#run('readonly', (store) => {
      const request = store.getAll();
      request.onsuccess = () => { records = request.result || []; };
    });
    return records;
  }

  put(task) {
    return this.#run('readwrite', (store) => store.put(task));
  }

  putMany(tasks) {
    if (!tasks.length) return Promise.resolve();
    return this.#run('readwrite', (store) => {
      for (const task of tasks) store.put(task);
    });
  }

  delete(id) {
    return this.#run('readwrite', (store) => store.delete(id));
  }

  async deleteMany(ids) {
    if (!ids.length) return;
    return this.#run('readwrite', (store) => {
      for (const id of ids) store.delete(id);
    });
  }

  clear() {
    return this.#run('readwrite', (store) => store.clear());
  }

  /** Atomically replace the full task list; a failed import leaves old data intact. */
  replaceAll(tasks) {
    return this.#run('readwrite', (store) => {
      store.clear();
      for (const task of tasks) store.put(task);
    });
  }

  close() {
    this.#database?.close();
    this.#database = null;
  }
}

export async function requestPersistentStorage() {
  if (!navigator.storage?.persist) return { supported: false, persisted: false };
  try {
    const persisted = await navigator.storage.persist();
    return { supported: true, persisted };
  } catch {
    return { supported: true, persisted: false };
  }
}
