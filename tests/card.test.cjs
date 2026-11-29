const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('home-maintenance-manager-card.js', 'utf8');
const context = {
  HTMLElement: class HTMLElement {},
  customElements: { define() {} },
  window: {
    customCards: [],
    scrollX: 0,
    scrollY: 0,
    scrollTo(x, y) { this.scrollX = x; this.scrollY = y; },
  },
  Date, Map, Set, String, Number, Math, Array, Object,
};
vm.createContext(context);
vm.runInContext(source + '\nglobalThis.CardUnderTest = HomeMaintenanceManagerCard;', context);
const card = new context.CardUnderTest();

test('parses date-only values as local calendar dates', () => {
  const date = card._parseDate('2026-11-12');
  assert.ok(date instanceof Date);
  assert.equal(card._calendarKey(date), '2026-11-12');
});

test('rejects impossible date-only values', () => {
  assert.equal(card._parseDate('2026-02-30'), null);
  assert.equal(card._parseDate('not-a-date'), null);
});

test('formats date-only values without shifting the calendar day', () => {
  const formatted = card._date('2026-11-12');
  assert.match(formatted, /2026/);
  assert.match(formatted, /12/);
});

test('uses integration instance as part of task navigation key', () => {
  assert.equal(card._taskKey({ integration_instance: 'basement', task_id: 'filter' }), 'basement:filter');
  assert.equal(card._taskKey({ integration_instance: 'upstairs', task_id: 'filter' }), 'upstairs:filter');
  assert.notEqual(
    card._taskKey({ integration_instance: 'basement', task_id: 'filter' }),
    card._taskKey({ integration_instance: 'upstairs', task_id: 'filter' })
  );
});

test('calendar and agenda use the shared date-only parser', () => {
  assert.match(source, /const due = this\._parseDate\(value\);/);
  assert.match(source, /const date = this\._parseDate\(value\);/);
});

test('equipment task navigation keys include the integration instance', () => {
  assert.match(source, /data-open-equipment-task-key=/);
  assert.doesNotMatch(source, /data-open-equipment-task-id=/);
  assert.match(source, /this\._taskKey\(attrs, state\.entity_id\) !== this\._equipmentTask/);
  assert.match(source, /state\.attributes\?\.integration_instance \|\| "default"\) === instance/);
});
test('renders equipment with linked tasks without referencing attributes before initialization', () => {
  const equipmentCard = new context.CardUnderTest();
  const taskState = {
    entity_id: 'sensor.filter_status',
    state: 'due_soon',
    attributes: {
      task_id: 'filter',
      integration_instance: 'basement',
      friendly_name: 'Basement filter',
      category: 'HVAC',
    },
  };
  equipmentCard.config = { title: 'Test', show_equipment: true, show_history: false };
  equipmentCard._hass = { states: {}, callService: async () => {} };
  equipmentCard._view = 'equipment';
  equipmentCard._discover = () => ({
    tasks: [{ state: taskState }],
    summaries: new Map(),
    historyTasks: [],
    equipment: [{
      state: 'Basement furnace',
      attributes: {
        equipment_id: 'furnace',
        integration_instance: 'basement',
        task_ids: ['filter'],
        friendly_name: 'Basement furnace',
        manufacturer: 'Example',
      },
    }],
    insights: {},
  });
  equipmentCard._renderCalendar = () => '';
  equipmentCard._renderHistory = () => '';
  equipmentCard._renderEquipmentView = () => '<section>Equipment view</section>';
  equipmentCard._renderTask = () => '<div>Basement filter task</div>';
  let equipmentViewArgs;
  equipmentCard._renderEquipmentView = (equipment, tasks) => {
    equipmentViewArgs = { equipment, tasks };
    return '<section>Equipment view</section>';
  };
  equipmentCard.querySelectorAll = () => [];

  assert.doesNotThrow(() => equipmentCard.render());
  assert.equal(equipmentViewArgs.equipment.length, 1);
  assert.equal(equipmentViewArgs.tasks.length, 1);
  assert.equal(equipmentViewArgs.equipment[0].attributes.equipment_id, 'furnace');
  assert.equal(equipmentViewArgs.tasks[0].state, taskState);
});


test('completion history deduplication is scoped to each integration instance', () => {
  const historyCard = new context.CardUnderTest();
  historyCard._historySearch = '';
  historyCard._historyFrom = '';
  historyCard._historyTo = '';
  historyCard._escape = (value) => String(value ?? '');
  historyCard._date = (value) => String(value ?? '');
  const completedAt = '2026-11-12T12:00:00+00:00';
  const sharedRecord = {
    history_id: 'clean_gutters:2026-11-12T12:00:00+00:00',
    completed_at: completedAt,
    notes: '',
  };
  const tasks = ['property-one', 'property-two'].map((instance) => ({
    state: {
      entity_id: `sensor.${instance}_gutters_status`,
      attributes: {
        task_id: 'clean_gutters',
        integration_instance: instance,
        friendly_name: 'Clean gutters Status',
        completion_history: [{ ...sharedRecord }],
      },
    },
  }));

  const html = historyCard._renderHistory(tasks, []);
  assert.match(html, /Showing 2 of 2 recent completion records/);
});

test('schedule history deduplication is scoped to each integration instance', () => {
  const historyCard = new context.CardUnderTest();
  historyCard._historySearch = '';
  historyCard._historyFrom = '';
  historyCard._historyTo = '';
  historyCard._escape = (value) => String(value ?? '');
  historyCard._date = (value) => String(value ?? '');
  const adjustedAt = '2026-11-12T12:00:00+00:00';
  const tasks = ['property-one', 'property-two'].map((instance) => ({
    state: {
      entity_id: `sensor.${instance}_gutters_status`,
      attributes: {
        task_id: 'clean_gutters',
        integration_instance: instance,
        friendly_name: 'Clean gutters Status',
        schedule_history: [{
          adjusted_at: adjustedAt,
          previous_due: '2026-11-01',
          next_due: '2026-12-01',
          reason: 'Moved date',
        }],
      },
    },
  }));

  const html = historyCard._renderScheduleHistory(tasks);
  assert.match(html, /Showing 2 of 2 schedule changes/);
});


test('completion history visibly identifies the originating property instance', () => {
  const historyCard = new context.CardUnderTest();
  historyCard._historySearch = '';
  historyCard._historyFrom = '';
  historyCard._historyTo = '';
  historyCard._escape = (value) => String(value ?? '');
  historyCard._date = (value) => String(value ?? '');
  const tasks = ['property-one', 'property-two'].map((instance) => ({
    state: { entity_id: `sensor.${instance}_gutters_status`, attributes: {
      task_id: 'clean_gutters', integration_instance: instance,
      friendly_name: 'Clean gutters Status',
      completion_history: [{ history_id: 'same-history-id', completed_at: '2026-11-12T12:00:00+00:00' }],
    } },
  }));
  const html = historyCard._renderHistory(tasks, []);
  assert.match(html, /Property · property-one/);
  assert.match(html, /Property · property-two/);
});

test('schedule history visibly identifies the originating property instance', () => {
  const historyCard = new context.CardUnderTest();
  historyCard._historySearch = '';
  historyCard._historyFrom = '';
  historyCard._historyTo = '';
  historyCard._escape = (value) => String(value ?? '');
  historyCard._date = (value) => String(value ?? '');
  const tasks = ['property-one', 'property-two'].map((instance) => ({
    state: { entity_id: `sensor.${instance}_gutters_status`, attributes: {
      task_id: 'clean_gutters', integration_instance: instance,
      friendly_name: 'Clean gutters Status',
      schedule_history: [{ history_id: 'same-schedule-id', adjusted_at: '2026-11-12T12:00:00+00:00', previous_due: '2026-11-01', next_due: '2026-12-01', reason: 'Moved date' }],
    } },
  }));
  const html = historyCard._renderScheduleHistory(tasks);
  assert.match(html, /Property · property-one/);
  assert.match(html, /Property · property-two/);
});

test('completion service request includes the exact property instance', () => {
  const first = card._buildTaskActionRequest({
    dataset: { action: 'complete', taskId: 'clean_gutters', instance: 'property-one' },
    querySelector: () => ({ value: 'Finished' }),
  });
  const second = card._buildTaskActionRequest({
    dataset: { action: 'complete', taskId: 'clean_gutters', instance: 'property-two' },
    querySelector: () => ({ value: 'Finished' }),
  });
  assert.equal(first.service, 'complete_task');
  assert.deepEqual(JSON.parse(JSON.stringify(first.payload)), { task_id: 'clean_gutters', integration_instance: 'property-one', notes: 'Finished' });
  assert.equal(second.payload.integration_instance, 'property-two');
});

test('reschedule service request includes property instance and validated due date', () => {
  const request = card._buildTaskActionRequest({
    dataset: { action: 'reschedule', taskId: 'clean_gutters', instance: 'property-two' },
    querySelector: (selector) => ({ value: selector.includes('due_date') ? '2026-12-01' : 'Weather delay' }),
  });
  assert.equal(request.service, 'reschedule_task');
  assert.deepEqual(JSON.parse(JSON.stringify(request.payload)), { task_id: 'clean_gutters', integration_instance: 'property-two', due_date: '2026-12-01', reason: 'Weather delay' });
});

test('reschedule request rejects invalid dates before calling Home Assistant', () => {
  const request = card._buildTaskActionRequest({
    dataset: { action: 'reschedule', taskId: 'clean_gutters', instance: 'property-two' },
    querySelector: () => ({ value: '2026-02-30' }),
  });
  assert.equal(request, null);
});


test('completion and schedule history search prompts mention property names', () => {
  const historyCard = new context.CardUnderTest();
  historyCard._historySearch = '';
  historyCard._historyFrom = '';
  historyCard._historyTo = '';
  const completionHtml = historyCard._renderHistory([], []);
  const scheduleHtml = historyCard._renderScheduleHistory([]);
  assert.match(completionHtml, /placeholder="Search property, task, equipment, or notes"/);
  assert.match(scheduleHtml, /placeholder="Search property, task, or change reason"/);
});

test('completion history displays friendly property name and retains instance identity', () => {
  const historyCard = new context.CardUnderTest();
  historyCard._historySearch = '';
  historyCard._historyFrom = '';
  historyCard._historyTo = '';
  const html = historyCard._renderHistory([{
    state: {
      entity_id: 'sensor.gutters_status',
      attributes: {
        task_id: 'clean_gutters',
        friendly_name: 'Clean gutters Status',
        integration_instance: 'property-two',
        property_name: 'Primary Residence',
        completion_history: [{
          history_id: 'completion-1',
          task_id: 'clean_gutters',
          completed_at: '2026-11-12T12:00:00Z',
        }],
      },
    },
  }], []);
  assert.match(html, /Property · Primary Residence/);
  assert.match(html, /Instance: property-two/);
});

test('schedule history displays friendly property name and retains instance identity', () => {
  const historyCard = new context.CardUnderTest();
  historyCard._historySearch = '';
  historyCard._historyFrom = '';
  historyCard._historyTo = '';
  const html = historyCard._renderScheduleHistory([{
    state: {
      entity_id: 'sensor.gutters_status',
      attributes: {
        task_id: 'clean_gutters',
        friendly_name: 'Clean gutters Status',
        integration_instance: 'property-two',
        property_name: 'Primary Residence',
        schedule_history: [{
          history_id: 'schedule-1',
          adjusted_at: '2026-11-12T12:00:00Z',
          previous_due: '2026-11-15',
          next_due: '2026-11-20',
          reason: 'Weather',
        }],
      },
    },
  }]);
  assert.match(html, /Property · Primary Residence/);
  assert.match(html, /Instance: property-two/);
});


test('preserves a scrolling dashboard ancestor when the card rerenders', () => {
  const cardUnderTest = new context.CardUnderTest();
  const scroller = {
    scrollTop: 520,
    scrollHeight: 2400,
    clientHeight: 700,
    parentElement: null,
  };
  cardUnderTest.parentElement = scroller;

  const saved = cardUnderTest._captureScrollState();
  scroller.scrollTop = 0;
  cardUnderTest._restoreScrollState(saved);

  assert.equal(scroller.scrollTop, 520);
});

test('preserves document viewport position when the dashboard uses window scrolling', () => {
  const cardUnderTest = new context.CardUnderTest();
  context.window.scrollX = 0;
  context.window.scrollY = 380;

  const saved = cardUnderTest._captureScrollState();
  context.window.scrollY = 0;
  cardUnderTest._restoreScrollState(saved);

  assert.equal(context.window.scrollY, 380);
  context.window.scrollY = 0;
});

test('wraps full card replacement with scroll capture and restoration', () => {
  const capture = source.indexOf('const scrollState = this._captureScrollState();');
  const replacement = source.indexOf('this.innerHTML = `', capture);
  const restore = source.indexOf('this._restoreScrollState(scrollState);', replacement);

  assert.ok(capture >= 0, 'render captures the current scroll position');
  assert.ok(replacement > capture, 'capture occurs before replacing card content');
  assert.ok(restore > replacement, 'scroll position is restored after replacing card content');
});


test('walks across a shadow-root boundary to preserve the dashboard scroll host', () => {
  const cardUnderTest = new context.CardUnderTest();
  const shadowHost = {
    scrollTop: 240,
    scrollHeight: 1800,
    clientHeight: 600,
    parentElement: null,
  };
  const shadowScroller = {
    scrollTop: 125,
    scrollHeight: 1200,
    clientHeight: 500,
    parentElement: null,
    getRootNode: () => ({ host: shadowHost }),
  };
  cardUnderTest.parentElement = shadowScroller;

  const saved = cardUnderTest._captureScrollState();
  shadowScroller.scrollTop = 0;
  shadowHost.scrollTop = 0;
  cardUnderTest._restoreScrollState(saved);

  assert.equal(shadowScroller.scrollTop, 125);
  assert.equal(shadowHost.scrollTop, 240);
});


test('captures the focused task search field and text selection', () => {
  const cardUnderTest = new context.CardUnderTest();
  const active = {
    dataset: { taskSearch: '' },
    selectionStart: 3,
    selectionEnd: 7,
    selectionDirection: 'forward',
  };
  cardUnderTest.querySelector = (selector) => selector === ':focus' ? active : null;

  const saved = cardUnderTest._captureFocusedControl();

  assert.deepEqual(JSON.parse(JSON.stringify(saved)), {
    selector: '[data-task-search]',
    start: 3,
    end: 7,
    direction: 'forward',
  });
});

test('restores search focus and caret after a Home Assistant state update', () => {
  const cardUnderTest = new context.CardUnderTest();
  let focusOptions;
  let selection;
  const replacement = {
    focus(options) { focusOptions = options; },
    setSelectionRange(start, end, direction) { selection = { start, end, direction }; },
  };
  cardUnderTest.querySelector = (selector) =>
    selector === '[data-task-search]' ? replacement : null;

  cardUnderTest._restoreFocusedControl({
    selector: '[data-task-search]',
    start: 4,
    end: 4,
    direction: 'none',
  });

  assert.deepEqual(JSON.parse(JSON.stringify(focusOptions)), { preventScroll: true });
  assert.deepEqual(selection, { start: 4, end: 4, direction: 'none' });
});
