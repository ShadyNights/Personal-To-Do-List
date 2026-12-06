import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_NAME,
  createTask,
  updateTask,
  toggleTask,
  isValidDateISO,
  getTaskStats,
  filterAndSortTasks,
  parseBackup
} from '../src/domain.js';

const NOW = '2026-12-06T08:00:00.000Z';

function task(overrides = {}) {
  return createTask({ title: 'Write tests' }, NOW, 'task-1') && {
    id: 'task-1',
    title: 'Write tests',
    note: '',
    dueDate: '',
    priority: 'normal',
    category: '',
    completed: false,
    createdAt: NOW,
    updatedAt: NOW,
    completedAt: null,
    ...overrides
  };
}

test('validates calendar dates rather than only their string shape', () => {
  assert.equal(isValidDateISO('2024-02-29'), true);
  assert.equal(isValidDateISO('2025-02-29'), false);
  assert.equal(isValidDateISO('2026-13-01'), false);
  assert.equal(isValidDateISO('2026-04-31'), false);
  assert.equal(isValidDateISO('06-12-2026'), false);
});

test('creates trimmed task records with safe defaults and limits', () => {
  const created = createTask({ title: '  Ship it  ', priority: 'unknown', note: ' context ' }, NOW, 'created');
  assert.equal(created.title, 'Ship it');
  assert.equal(created.note, 'context');
  assert.equal(created.priority, 'normal');
  assert.equal(created.completed, false);
  assert.equal(created.id, 'created');
  assert.throws(() => createTask({ title: '   ' }, NOW), /task name/i);
  assert.throws(() => createTask({ title: 'task', dueDate: '2026-02-30' }, NOW), /valid due date/i);
});

test('updates preserve creation and completion state', () => {
  const original = task({ completed: true, completedAt: '2026-12-05T08:00:00.000Z' });
  const updated = updateTask(original, { title: 'Updated title', priority: 'high' }, NOW);
  assert.equal(updated.id, original.id);
  assert.equal(updated.createdAt, original.createdAt);
  assert.equal(updated.completed, true);
  assert.equal(updated.completedAt, original.completedAt);
  assert.equal(updated.title, 'Updated title');
  assert.equal(updated.priority, 'high');
});

test('completion toggle stamps and clears completion time', () => {
  const original = task();
  const completed = toggleTask(original, NOW);
  assert.equal(completed.completed, true);
  assert.equal(completed.completedAt, NOW);
  const reopened = toggleTask(completed, '2026-12-06T09:00:00.000Z');
  assert.equal(reopened.completed, false);
  assert.equal(reopened.completedAt, null);
});

test('statistics are correct for empty and populated task lists', () => {
  assert.deepEqual(getTaskStats([]), { total: 0, completed: 0, remaining: 0, percent: 0 });
  assert.deepEqual(getTaskStats([task(), task({ id: '2', completed: true })]), {
    total: 2, completed: 1, remaining: 1, percent: 50
  });
});

test('today includes overdue and due-today tasks but excludes completed tasks', () => {
  const records = [
    task({ id: 'overdue', dueDate: '2026-12-05' }),
    task({ id: 'today', dueDate: '2026-12-06' }),
    task({ id: 'future', dueDate: '2026-12-07' }),
    task({ id: 'done', dueDate: '2026-12-06', completed: true })
  ];
  assert.deepEqual(filterAndSortTasks(records, 'today', '', '2026-12-06').map((item) => item.id), ['overdue', 'today']);
  assert.deepEqual(filterAndSortTasks(records, 'upcoming', '', '2026-12-06').map((item) => item.id), ['future']);
  assert.deepEqual(filterAndSortTasks(records, 'done', '', '2026-12-06').map((item) => item.id), ['done']);
});

test('search matches title, note and category without changing stored data', () => {
  const records = [task({ note: 'Review schema', category: 'Backend' }), task({ id: '2', title: 'Buy groceries' })];
  assert.deepEqual(filterAndSortTasks(records, 'all', 'BACKEND', '2026-12-06').map((item) => item.id), ['task-1']);
  assert.deepEqual(filterAndSortTasks(records, 'all', 'schema', '2026-12-06').map((item) => item.id), ['task-1']);
});

test('backup parser supports legacy v1 and current v2 backups', () => {
  const legacy = parseBackup({ app: APP_NAME, schemaVersion: 1, tasks: [{ title: 'Legacy task' }] }, NOW);
  assert.equal(legacy.tasks.length, 1);
  assert.equal(legacy.tasks[0].title, 'Legacy task');
  const current = parseBackup({ app: APP_NAME, schemaVersion: 2, tasks: [{ title: 'Current task' }] }, NOW);
  assert.equal(current.tasks.length, 1);
});

test('backup parser skips invalid entries and repairs duplicate IDs', () => {
  const parsed = parseBackup({
    app: APP_NAME,
    schemaVersion: 2,
    tasks: [
      { id: 'same', title: 'First' },
      { id: 'same', title: 'Second' },
      { id: 'invalid', title: '   ' },
      null
    ]
  }, NOW);
  assert.equal(parsed.tasks.length, 2);
  assert.equal(parsed.skipped, 2);
  assert.notEqual(parsed.tasks[0].id, parsed.tasks[1].id);
});

test('backup parser rejects unknown apps and unsupported future schemas', () => {
  assert.throws(() => parseBackup({ app: 'OtherApp', tasks: [] }), /different application/i);
  assert.throws(() => parseBackup({ app: APP_NAME, schemaVersion: 99, tasks: [] }), /not supported/i);
  assert.throws(() => parseBackup({ app: APP_NAME, tasks: 'not-an-array' }), /task list/i);
});
