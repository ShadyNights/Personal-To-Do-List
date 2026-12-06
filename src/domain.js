export const APP_NAME = 'Nightlist';
export const BACKUP_SCHEMA_VERSION = 2;
export const MAX_TITLE_LENGTH = 140;
export const MAX_NOTE_LENGTH = 1000;
export const MAX_CATEGORY_LENGTH = 32;
export const MAX_IMPORT_TASKS = 20000;
export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;

export const FILTERS = Object.freeze(['all', 'today', 'upcoming', 'done']);
export const PRIORITIES = Object.freeze(['low', 'normal', 'high']);

export function localDateISO(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isValidDateISO(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

export function parseLocalDate(value) {
  if (!isValidDateISO(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function formatDate(value, options = { day: 'numeric', month: 'short' }, locale = 'en-IN') {
  const date = parseLocalDate(value);
  return date ? new Intl.DateTimeFormat(locale, options).format(date) : '';
}

export function makeId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function safeTimestamp(value, fallback) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : fallback;
}

export function createTask(fields, now = new Date().toISOString(), id = makeId()) {
  const title = String(fields.title ?? '').trim().slice(0, MAX_TITLE_LENGTH);
  if (!title) throw new Error('Enter a task name before saving.');

  const dueDate = fields.dueDate || '';
  if (dueDate && !isValidDateISO(dueDate)) throw new Error('Choose a valid due date.');

  return {
    id,
    title,
    note: String(fields.note ?? '').trim().slice(0, MAX_NOTE_LENGTH),
    dueDate,
    priority: PRIORITIES.includes(fields.priority) ? fields.priority : 'normal',
    category: String(fields.category ?? '').trim().slice(0, MAX_CATEGORY_LENGTH),
    completed: false,
    createdAt: now,
    updatedAt: now,
    completedAt: null
  };
}

export function updateTask(task, fields, now = new Date().toISOString()) {
  const next = createTask({ ...task, ...fields }, now, task.id);
  return {
    ...next,
    completed: Boolean(task.completed),
    createdAt: safeTimestamp(task.createdAt, now),
    completedAt: task.completed ? safeTimestamp(task.completedAt, now) : null
  };
}

export function toggleTask(task, now = new Date().toISOString()) {
  const completed = !task.completed;
  return {
    ...task,
    completed,
    completedAt: completed ? now : null,
    updatedAt: now
  };
}

export function normalizeImportedTask(value, now = new Date().toISOString()) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.title !== 'string') return null;
  const title = value.title.trim().slice(0, MAX_TITLE_LENGTH);
  if (!title) return null;

  const dueDate = isValidDateISO(value.dueDate) ? value.dueDate : '';
  const completed = Boolean(value.completed);
  const createdAt = safeTimestamp(value.createdAt, now);

  return {
    id: typeof value.id === 'string' && value.id.trim() && value.id.length <= 160 ? value.id : makeId(),
    title,
    note: typeof value.note === 'string' ? value.note.trim().slice(0, MAX_NOTE_LENGTH) : '',
    dueDate,
    priority: PRIORITIES.includes(value.priority) ? value.priority : 'normal',
    category: typeof value.category === 'string' ? value.category.trim().slice(0, MAX_CATEGORY_LENGTH) : '',
    completed,
    createdAt,
    updatedAt: safeTimestamp(value.updatedAt, now),
    completedAt: completed ? safeTimestamp(value.completedAt, now) : null
  };
}

export function parseBackup(parsed, now = new Date().toISOString()) {
  if (!parsed || typeof parsed !== 'object') throw new Error('This file is not a valid Nightlist backup.');
  if (!Array.isArray(parsed) && parsed.app && parsed.app !== APP_NAME) {
    throw new Error('This backup belongs to a different application.');
  }
  if (!Array.isArray(parsed) && parsed.schemaVersion != null && ![1, BACKUP_SCHEMA_VERSION].includes(parsed.schemaVersion)) {
    throw new Error(`Backup version ${parsed.schemaVersion} is not supported by this app.`);
  }

  const rawTasks = Array.isArray(parsed) ? parsed : parsed.tasks;
  if (!Array.isArray(rawTasks)) throw new Error('No task list was found in this backup.');
  if (rawTasks.length > MAX_IMPORT_TASKS) throw new Error(`A backup can contain up to ${MAX_IMPORT_TASKS.toLocaleString('en-IN')} tasks.`);

  const usedIds = new Set();
  let skipped = 0;
  const tasks = [];
  for (const raw of rawTasks) {
    const task = normalizeImportedTask(raw, now);
    if (!task) {
      skipped += 1;
      continue;
    }
    if (usedIds.has(task.id)) task.id = makeId();
    usedIds.add(task.id);
    tasks.push(task);
  }
  return { tasks, skipped };
}

export function getTaskStats(tasks) {
  const completed = tasks.reduce((count, task) => count + Number(task.completed), 0);
  const remaining = tasks.length - completed;
  return {
    total: tasks.length,
    completed,
    remaining,
    percent: tasks.length ? Math.round((completed / tasks.length) * 100) : 0
  };
}

export function filterAndSortTasks(tasks, filter = 'all', query = '', today = localDateISO(), sort = 'smart') {
  const search = query.trim().toLocaleLowerCase();
  const visible = tasks.filter((task) => {
    if (filter === 'today' && (task.completed || !task.dueDate || task.dueDate > today)) return false;
    if (filter === 'upcoming' && (task.completed || !task.dueDate || task.dueDate <= today)) return false;
    if (filter === 'done' && !task.completed) return false;
    if (search) {
      const searchable = `${task.title} ${task.note} ${task.category}`.toLocaleLowerCase();
      if (!searchable.includes(search)) return false;
    }
    return true;
  });

  const priorityRank = { high: 0, normal: 1, low: 2 };
  visible.sort((a, b) => {
    if (sort === 'newest') return b.createdAt.localeCompare(a.createdAt);
    if (sort === 'priority') {
      const priorityDiff = priorityRank[a.priority] - priorityRank[b.priority];
      return priorityDiff || (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31');
    }
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    if (a.completed && b.completed) return (b.completedAt || '').localeCompare(a.completedAt || '');
    if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
    if (a.dueDate && !b.dueDate) return -1;
    if (!a.dueDate && b.dueDate) return 1;
    const priorityDiff = priorityRank[a.priority] - priorityRank[b.priority];
    return priorityDiff || b.createdAt.localeCompare(a.createdAt);
  });
  return visible;
}

export function getTaskDateState(task, today = localDateISO()) {
  if (!task.dueDate) return { label: '', state: '' };
  const tomorrowDate = new Date();
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = localDateISO(tomorrowDate);

  if (!task.completed && task.dueDate < today) {
    return { label: `Overdue · ${formatDate(task.dueDate, { day: 'numeric', month: 'short' })}`, state: 'overdue' };
  }
  if (task.dueDate === today) return { label: 'Today', state: 'today' };
  if (task.dueDate === tomorrow) return { label: 'Tomorrow', state: 'normal' };
  return { label: formatDate(task.dueDate, { day: 'numeric', month: 'short', year: 'numeric' }), state: 'normal' };
}
