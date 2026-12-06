import {
  APP_NAME,
  BACKUP_SCHEMA_VERSION,
  MAX_BACKUP_BYTES,
  FILTERS,
  createTask,
  updateTask,
  toggleTask,
  localDateISO,
  getTaskDateState,
  getTaskStats,
  filterAndSortTasks,
  parseBackup,
  normalizeImportedTask
} from './src/domain.js';
import { TaskRepository, requestPersistentStorage } from './src/storage.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const elements = {
  connectionStatus: $('#connectionStatus'),
  connectionLabel: $('#connectionLabel'),
  dateLine: $('#dateLine'),
  remainingCount: $('#remainingCount'),
  completedCount: $('#completedCount'),
  totalCount: $('#totalCount'),
  ringProgress: $('#ringProgress'),
  ringPercent: $('#ringPercent'),
  completionRing: $('#completionRing'),
  listHeading: $('#listHeading'),
  visibleCount: $('#visibleCount'),
  taskList: $('#taskList'),
  clearCompletedButton: $('#clearCompletedButton'),
  quickAddForm: $('#quickAddForm'),
  quickAddInput: $('#quickAddInput'),
  openTaskDialog: $('#openTaskDialog'),
  taskDialog: $('#taskDialog'),
  taskForm: $('#taskForm'),
  dialogTitle: $('#dialogTitle'),
  taskTitle: $('#taskTitle'),
  taskNote: $('#taskNote'),
  taskDate: $('#taskDate'),
  taskPriority: $('#taskPriority'),
  taskCategory: $('#taskCategory'),
  saveTaskButton: $('#saveTaskButton'),
  closeDialogButton: $('#closeDialogButton'),
  cancelDialogButton: $('#cancelDialogButton'),
  searchInput: $('#searchInput'),
  sortSelect: $('#sortSelect'),
  exportButton: $('#exportButton'),
  importButton: $('#importButton'),
  importInput: $('#importInput'),
  installButton: $('#installButton'),
  toast: $('#toast')
};

const TASK_PAGE_SIZE = 100;
const FILTER_TITLES = Object.freeze({ all: 'Everything', today: 'Today', upcoming: 'Upcoming', done: 'Completed' });
const ICONS = Object.freeze({
  check: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8 3.2 3.2L13 4.5"/></svg>',
  edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5 5 5M4 20l4.3-.9L19 8.4a2.1 2.1 0 0 0-3-3L5.3 16.1 4 20Z"/></svg>',
  delete: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M6.5 7l.8 13h9.4l.8-13M9 7V4h6v3"/></svg>',
  date: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.8"/><path d="M8 4.5V8l2.4 1.4"/></svg>',
  empty: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4.4 4.4L19 6.8"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/></svg>'
});

let repository = null;
let tasks = [];
let activeFilter = new URLSearchParams(location.search).get('view') || 'all';
let editingId = null;
let lastDialogTrigger = null;
let deferredInstallPrompt = null;
let toastTimer = null;
let isReady = false;
let taskPageLimit = TASK_PAGE_SIZE;
const instanceId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('nightlist-sync') : null;

if (!FILTERS.includes(activeFilter) && activeFilter !== 'add') activeFilter = 'all';

function validateElements() {
  const missing = Object.entries(elements).filter(([, element]) => !element).map(([name]) => name);
  if (missing.length) throw new Error(`Nightlist could not initialize. Missing interface elements: ${missing.join(', ')}.`);
}

function announce(message, action = null) {
  clearTimeout(toastTimer);
  elements.toast.replaceChildren(document.createTextNode(message));
  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'toast-action';
    button.textContent = action.label || 'Undo';
    button.addEventListener('click', async () => {
      try {
        await action.run();
      } catch (error) {
        announce(error.message || 'That action could not be undone.');
      }
      hideToast();
    }, { once: true });
    elements.toast.append(button);
  }
  elements.toast.classList.add('show');
  toastTimer = window.setTimeout(hideToast, action ? 5200 : 2600);
}

function hideToast() {
  elements.toast.classList.remove('show');
}

function setConnectionState() {
  const offline = !navigator.onLine;
  elements.connectionLabel.textContent = offline ? 'OFFLINE MODE' : 'LOCAL ONLY';
  elements.connectionStatus.classList.toggle('offline', offline);
  elements.connectionStatus.title = offline
    ? 'You are offline. Your saved tasks remain available on this device.'
    : 'Your tasks are stored on this device. Nightlist does not sync to a cloud service.';
}

function setActiveFilter(filter, updateUrl = true) {
  if (!FILTERS.includes(filter)) filter = 'all';
  activeFilter = filter;
  taskPageLimit = TASK_PAGE_SIZE;
  if (updateUrl) {
    const url = new URL(location.href);
    if (filter === 'all') url.searchParams.delete('view');
    else url.searchParams.set('view', filter);
    history.replaceState({}, '', url);
  }
  $$('.filter-tab').forEach((button) => {
    const selected = button.dataset.filter === filter;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  render();
}

function setDateHeading() {
  elements.dateLine.textContent = new Intl.DateTimeFormat('en-IN', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  }).format(new Date());
}

function makeIconButton(action, task, markup, extraClass = '') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `task-action ${extraClass}`.trim();
  button.dataset.action = action;
  button.dataset.id = task.id;
  button.setAttribute('aria-label', `${action === 'edit' ? 'Edit' : 'Delete'} ${task.title}`);
  button.title = `${action === 'edit' ? 'Edit' : 'Delete'} task`;
  button.innerHTML = markup;
  return button;
}

function createDateChip(task) {
  const dateState = getTaskDateState(task);
  if (!dateState.label) return null;
  const chip = document.createElement('span');
  chip.className = `meta-chip date-${dateState.state}`;
  chip.append(document.createTextNode(dateState.label));
  return chip;
}

function renderTask(task, index) {
  const article = document.createElement('article');
  article.className = `task-card${task.completed ? ' completed' : ''}`;
  article.dataset.id = task.id;
  article.style.animationDelay = `${Math.min(index * 28, 168)}ms`;

  const check = document.createElement('button');
  check.type = 'button';
  check.className = `task-check${task.completed ? ' checked' : ''}`;
  check.dataset.action = 'toggle';
  check.dataset.id = task.id;
  check.setAttribute('aria-label', task.completed ? `Mark ${task.title} as not completed` : `Mark ${task.title} as completed`);
  check.setAttribute('aria-pressed', String(task.completed));
  if (task.completed) check.innerHTML = ICONS.check;

  const main = document.createElement('div');
  main.className = 'task-main';
  const title = document.createElement('p');
  title.className = 'task-title';
  title.textContent = task.title;
  main.append(title);

  if (task.note) {
    const note = document.createElement('p');
    note.className = 'task-note';
    note.textContent = task.note;
    main.append(note);
  }

  const meta = document.createElement('div');
  meta.className = 'task-meta';
  const dateChip = createDateChip(task);
  if (dateChip) meta.append(dateChip);
  if (task.priority !== 'normal') {
    const priority = document.createElement('span');
    priority.className = `meta-chip priority-${task.priority}`;
    priority.textContent = task.priority === 'high' ? '↑ High priority' : '↓ Low priority';
    meta.append(priority);
  }
  if (task.category) {
    const category = document.createElement('span');
    category.className = 'meta-chip';
    category.textContent = task.category;
    meta.append(category);
  }
  if (meta.childElementCount) main.append(meta);

  const actions = document.createElement('div');
  actions.className = 'task-actions';
  actions.append(
    makeIconButton('edit', task, ICONS.edit),
    makeIconButton('delete', task, ICONS.delete, 'delete')
  );
  article.append(check, main, actions);
  return article;
}

function renderEmptyState() {
  const wrapper = document.createElement('div');
  wrapper.className = 'empty-state';
  const mark = document.createElement('div');
  mark.className = 'empty-mark';
  mark.innerHTML = elements.searchInput.value.trim() ? ICONS.search : ICONS.empty;
  const heading = document.createElement('h3');
  const paragraph = document.createElement('p');
  const hasSearch = Boolean(elements.searchInput.value.trim());

  if (hasSearch) {
    heading.textContent = 'Nothing matches that search';
    paragraph.textContent = 'Try a different word, label, or note. Your saved tasks are still here.';
  } else if (activeFilter === 'done') {
    heading.textContent = 'Your wins will show up here';
    paragraph.textContent = 'Complete a task and it will move into this list.';
  } else if (activeFilter === 'today') {
    heading.textContent = 'Nothing due today';
    paragraph.textContent = 'No overdue or due-today tasks. Enjoy the breathing room.';
  } else if (activeFilter === 'upcoming') {
    heading.textContent = 'The horizon is clear';
    paragraph.textContent = 'Tasks with a future due date will appear here.';
  } else {
    heading.textContent = 'A clean slate.';
    paragraph.textContent = 'Start with one small action. Your list is saved locally and works offline.';
  }
  wrapper.append(mark, heading, paragraph);

  if (!hasSearch && activeFilter !== 'done') {
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'empty-cta';
    action.textContent = 'Create a task  ↗';
    action.addEventListener('click', () => openDialog());
    wrapper.append(action);
  }
  return wrapper;
}

function getVisibleTasks() {
  return filterAndSortTasks(tasks, activeFilter, elements.searchInput.value, localDateISO(), elements.sortSelect.value);
}

function render() {
  const stats = getTaskStats(tasks);
  elements.remainingCount.textContent = String(stats.remaining);
  elements.completedCount.textContent = String(stats.completed);
  elements.totalCount.textContent = String(stats.total);
  elements.ringPercent.textContent = `${stats.percent}%`;
  const circumference = 2 * Math.PI * 32;
  elements.ringProgress.style.strokeDasharray = String(circumference);
  elements.ringProgress.style.strokeDashoffset = String(circumference * (1 - stats.percent / 100));
  elements.completionRing.setAttribute('aria-label', `${stats.percent}% completed`);

  const title = elements.listHeading.querySelector('.list-title');
  if (title) title.textContent = FILTER_TITLES[activeFilter] || 'Everything';
  const visible = getVisibleTasks();
  elements.visibleCount.textContent = String(visible.length);
  elements.clearCompletedButton.hidden = stats.completed === 0;
  elements.taskList.replaceChildren();

  if (!visible.length) {
    elements.taskList.append(renderEmptyState());
  } else {
    const fragment = document.createDocumentFragment();
    visible.slice(0, taskPageLimit).forEach((task, index) => fragment.append(renderTask(task, index)));
    elements.taskList.append(fragment);

    if (visible.length > taskPageLimit) {
      const remaining = visible.length - taskPageLimit;
      const showMore = document.createElement('button');
      showMore.type = 'button';
      showMore.className = 'load-more';
      showMore.textContent = `Load ${Math.min(TASK_PAGE_SIZE, remaining)} more · ${remaining} remaining`;
      showMore.addEventListener('click', () => {
        taskPageLimit += TASK_PAGE_SIZE;
        render();
      });
      elements.taskList.append(showMore);
    }
  }
  $$('.filter-tab').forEach((button) => {
    const selected = button.dataset.filter === activeFilter;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
}

function publishChange() {
  channel?.postMessage({ type: 'tasks-changed', source: instanceId });
}

async function refreshTasks({ silent = false } = {}) {
  if (!repository) return;
  const stored = await repository.getAll();
  tasks = stored.map((record) => normalizeImportedTask(record)).filter(Boolean);
  if (tasks.length !== stored.length || tasks.some((task, index) => JSON.stringify(task) !== JSON.stringify(stored[index]))) {
    await repository.replaceAll(tasks);
  }
  render();
  if (!silent) publishChange();
}

async function saveTask(task, { silent = false } = {}) {
  await repository.put(task);
  const index = tasks.findIndex((item) => item.id === task.id);
  if (index >= 0) tasks[index] = task;
  else tasks.push(task);
  render();
  publishChange();
  if (!silent) announce('Saved on this device');
}

function openDialog(task = null, trigger = null) {
  if (!isReady) return announce('Task storage is still starting up.');
  editingId = task ? task.id : null;
  lastDialogTrigger = trigger || document.activeElement;
  elements.dialogTitle.textContent = task ? 'Edit task' : 'New task';
  elements.saveTaskButton.innerHTML = task ? 'Save changes <span aria-hidden="true">↗</span>' : 'Save task <span aria-hidden="true">↗</span>';
  elements.taskTitle.value = task?.title || '';
  elements.taskNote.value = task?.note || '';
  elements.taskDate.value = task?.dueDate || '';
  elements.taskPriority.value = task?.priority || 'normal';
  elements.taskCategory.value = task?.category || '';
  if (!elements.taskDialog.open) elements.taskDialog.showModal();
  requestAnimationFrame(() => elements.taskTitle.focus());
}

function closeDialog() {
  if (elements.taskDialog.open) elements.taskDialog.close();
  editingId = null;
  elements.taskForm.reset();
  if (lastDialogTrigger instanceof HTMLElement && lastDialogTrigger.isConnected) {
    requestAnimationFrame(() => lastDialogTrigger.focus());
  }
}

async function addQuickTask(title) {
  const task = createTask({ title, priority: 'normal' });
  await saveTask(task, { silent: true });
  announce('Task added');
}

async function toggleTaskCompletion(task) {
  const updated = toggleTask(task);
  await saveTask(updated, { silent: true });
  announce(updated.completed ? 'Task completed' : 'Task moved back to to-do', {
    label: 'Undo',
    run: async () => saveTask(task, { silent: true })
  });
}

async function deleteTask(task) {
  await repository.delete(task.id);
  tasks = tasks.filter((item) => item.id !== task.id);
  render();
  publishChange();
  announce('Task deleted', {
    label: 'Undo',
    run: async () => {
      await repository.put(task);
      tasks.push(task);
      render();
      publishChange();
    }
  });
}

async function clearCompletedTasks() {
  const completed = tasks.filter((task) => task.completed);
  if (!completed.length) return;
  const message = `Remove ${completed.length} completed task${completed.length === 1 ? '' : 's'}? This cannot be undone after the Undo message disappears.`;
  if (!window.confirm(message)) return;
  await repository.deleteMany(completed.map((task) => task.id));
  const removed = new Set(completed.map((task) => task.id));
  tasks = tasks.filter((task) => !removed.has(task.id));
  render();
  publishChange();
  announce(`${completed.length} completed tasks cleared`, {
    label: 'Undo',
    run: async () => {
      await repository.putMany(completed);
      tasks.push(...completed);
      render();
      publishChange();
    }
  });
}

function exportTasks() {
  const backup = {
    app: APP_NAME,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    taskCount: tasks.length,
    tasks
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = `nightlist-backup-${localDateISO()}.json`;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  announce('Backup exported');
}

async function importTasks(file) {
  if (!file) return;
  try {
    if (file.size > MAX_BACKUP_BYTES) {
      throw new Error(`Backup is too large. The maximum supported file size is ${Math.round(MAX_BACKUP_BYTES / 1024 / 1024)} MB.`);
    }
    const parsed = JSON.parse(await file.text());
    const result = parseBackup(parsed);
    const confirmMessage = `Replace the tasks on this device with ${result.tasks.length} imported task${result.tasks.length === 1 ? '' : 's'}? This replacement is atomic; if saving fails, your current list remains unchanged.`;
    if (!window.confirm(confirmMessage)) return;
    await repository.replaceAll(result.tasks);
    tasks = result.tasks;
    render();
    publishChange();
    const skippedText = result.skipped ? ` · ${result.skipped} invalid entr${result.skipped === 1 ? 'y' : 'ies'} skipped` : '';
    announce(`${result.tasks.length} tasks imported${skippedText}`);
  } catch (error) {
    announce(error.message || 'Could not import that backup.');
  } finally {
    elements.importInput.value = '';
  }
}

function setupInstallExperience() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (standalone) setInstalledState();

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    if (!standalone) elements.installButton.innerHTML = 'Install app <span aria-hidden="true">↗</span>';
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    setInstalledState();
    announce('Nightlist installed');
  });
}

function setInstalledState() {
  elements.installButton.textContent = 'Installed';
  elements.installButton.disabled = true;
  elements.installButton.classList.add('installed');
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    console.warn('Nightlist: this browser does not support service workers; offline launch caching is unavailable.');
    return null;
  }
  try {
    const registration = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
    if (registration.active) return registration;

    const worker = registration.installing || registration.waiting;
    if (!worker) return registration;
    await new Promise((resolve) => {
      const finish = () => {
        if (worker.state === 'activated' || worker.state === 'redundant') {
          worker.removeEventListener('statechange', finish);
          resolve();
        }
      };
      worker.addEventListener('statechange', finish);
      finish();
    });
    return worker.state === 'activated' ? registration : null;
  } catch (error) {
    console.warn('Nightlist could not register its offline worker:', error);
    return null;
  }
}

function showStorageError(error) {
  elements.taskList.replaceChildren();
  const wrapper = document.createElement('div');
  wrapper.className = 'empty-state storage-error';
  const heading = document.createElement('h3');
  heading.textContent = 'Local storage is unavailable';
  const message = document.createElement('p');
  message.textContent = error?.message || 'Nightlist cannot open its local database. Use a current browser in a secure context (HTTPS or localhost), then reopen the app.';
  wrapper.append(heading, message);
  elements.taskList.append(wrapper);
  elements.quickAddInput.disabled = true;
  elements.quickAddForm.querySelector('button').disabled = true;
  elements.openTaskDialog.disabled = true;
  elements.openTaskDialog.setAttribute('aria-disabled', 'true');
  elements.connectionLabel.textContent = 'STORAGE ERROR';
  elements.connectionStatus.classList.add('offline');
}

async function handleQuickAdd(event) {
  event.preventDefault();
  const title = elements.quickAddInput.value.trim();
  if (!title) {
    elements.quickAddInput.focus();
    return;
  }
  const submit = elements.quickAddForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  try {
    await addQuickTask(title);
    elements.quickAddInput.value = '';
    elements.quickAddInput.focus();
  } catch (error) {
    announce(error.message || 'Could not save this task.');
  } finally {
    submit.disabled = false;
  }
}

async function handleTaskForm(event) {
  event.preventDefault();
  const title = elements.taskTitle.value.trim();
  if (!title) {
    elements.taskTitle.focus();
    return;
  }
  elements.saveTaskButton.disabled = true;
  try {
    const fields = {
      title,
      note: elements.taskNote.value,
      dueDate: elements.taskDate.value,
      priority: elements.taskPriority.value,
      category: elements.taskCategory.value
    };
    if (editingId) {
      const original = tasks.find((task) => task.id === editingId);
      if (!original) throw new Error('This task is no longer available. Refresh the list and try again.');
      await saveTask(updateTask(original, fields), { silent: true });
      announce('Changes saved');
    } else {
      await saveTask(createTask(fields), { silent: true });
      announce('Task added');
    }
    closeDialog();
  } catch (error) {
    announce(error.message || 'Could not save this task.');
  } finally {
    elements.saveTaskButton.disabled = false;
  }
}

async function handleTaskAction(event) {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const task = tasks.find((item) => item.id === button.dataset.id);
  if (!task) return;
  const action = button.dataset.action;
  try {
    if (action === 'toggle') {
      await toggleTaskCompletion(task);
    } else if (action === 'edit') {
      openDialog(task, button);
    } else if (action === 'delete') {
      if (!window.confirm(`Delete “${task.title}”? You can undo this for a few seconds.`)) return;
      await deleteTask(task);
    }
  } catch (error) {
    announce(error.message || 'Could not update this task.');
  }
}

function setupEvents() {
  elements.quickAddForm.addEventListener('submit', handleQuickAdd);
  elements.openTaskDialog.addEventListener('click', (event) => openDialog(null, event.currentTarget));
  elements.closeDialogButton.addEventListener('click', closeDialog);
  elements.cancelDialogButton.addEventListener('click', closeDialog);
  elements.taskDialog.addEventListener('click', (event) => {
    if (event.target === elements.taskDialog) closeDialog();
  });
  elements.taskDialog.addEventListener('close', () => {
    editingId = null;
    elements.taskForm.reset();
  });
  elements.taskDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeDialog();
  });
  elements.taskForm.addEventListener('submit', handleTaskForm);
  elements.taskList.addEventListener('click', handleTaskAction);
  elements.clearCompletedButton.addEventListener('click', () => {
    clearCompletedTasks().catch((error) => announce(error.message || 'Could not clear completed tasks.'));
  });
  $$('.filter-tab').forEach((button) => button.addEventListener('click', () => setActiveFilter(button.dataset.filter)));
  elements.searchInput.addEventListener('input', () => {
    taskPageLimit = TASK_PAGE_SIZE;
    render();
  });
  elements.sortSelect.addEventListener('change', () => {
    taskPageLimit = TASK_PAGE_SIZE;
    render();
  });
  elements.exportButton.addEventListener('click', exportTasks);
  elements.importButton.addEventListener('click', () => elements.importInput.click());
  elements.importInput.addEventListener('change', () => importTasks(elements.importInput.files?.[0]));

  elements.installButton.addEventListener('click', async () => {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      try {
        const choice = await deferredInstallPrompt.userChoice;
        if (choice?.outcome === 'accepted') announce('Installing Nightlist…');
      } catch {
        announce('Use your browser menu to install Nightlist.');
      }
      deferredInstallPrompt = null;
      return;
    }
    announce('In Chrome, open ⋮ and choose “Install app” or “Add to Home screen”.');
  });

  window.addEventListener('online', setConnectionState);
  window.addEventListener('offline', setConnectionState);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      setDateHeading();
      render();
    }
  });
  window.addEventListener('popstate', () => {
    const next = new URLSearchParams(location.search).get('view') || 'all';
    setActiveFilter(FILTERS.includes(next) ? next : 'all', false);
  });
  window.addEventListener('keydown', (event) => {
    const target = event.target;
    const typing = target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
    const key = event.key.toLowerCase();
    if (!elements.taskDialog.open && !typing && key === 'n' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      elements.quickAddInput.focus();
    } else if (!elements.taskDialog.open && key === 'k' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      elements.searchInput.focus();
    }
  });

  channel?.addEventListener('message', async (event) => {
    if (event.data?.type !== 'tasks-changed' || event.data.source === instanceId) return;
    try {
      await refreshTasks({ silent: true });
    } catch (error) {
      console.warn('Nightlist could not refresh changes from another tab:', error);
    }
  });
}

async function initialize() {
  validateElements();
  elements.quickAddInput.disabled = true;
  elements.quickAddForm.querySelector('button[type="submit"]').disabled = true;
  elements.openTaskDialog.disabled = true;
  elements.exportButton.disabled = true;
  elements.importButton.disabled = true;
  setDateHeading();
  setConnectionState();
  setupInstallExperience();
  setupEvents();

  // Register early so the shell is cached as soon as possible.
  const serviceWorkerPromise = registerServiceWorker();
  try {
    repository = await new TaskRepository().open();
    const stored = await repository.getAll();
    tasks = stored.map((record) => normalizeImportedTask(record)).filter(Boolean);
    if (tasks.length !== stored.length || tasks.some((task, index) => JSON.stringify(task) !== JSON.stringify(stored[index]))) {
      await repository.replaceAll(tasks);
    }
    render();
    isReady = true;
    elements.quickAddInput.disabled = false;
    elements.quickAddForm.querySelector('button[type="submit"]').disabled = false;
    elements.openTaskDialog.disabled = false;
    elements.exportButton.disabled = false;
    elements.importButton.disabled = false;

    // Ask the browser to protect the local database from routine storage eviction.
    // The browser may decline; the app remains fully usable either way.
    requestPersistentStorage().catch(() => undefined);

    if (activeFilter === 'add') {
      setActiveFilter('all', false);
      openDialog(null, elements.openTaskDialog);
    } else {
      setActiveFilter(activeFilter, false);
    }
    const serviceWorker = await serviceWorkerPromise;
    if (!serviceWorker) {
      announce('Offline app caching is unavailable in this browser/session. Use HTTPS and reload while online.');
    }
  } catch (error) {
    console.error('Nightlist initialization failed:', error);
    showStorageError(error);
  }
}

initialize().catch((error) => {
  console.error('Nightlist could not start:', error);
  const taskList = $('#taskList');
  if (taskList) {
    const message = document.createElement('p');
    message.className = 'empty-state';
    message.textContent = 'Nightlist could not start. Reload the page in a current browser.';
    taskList.replaceChildren(message);
  }
});
