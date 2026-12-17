import { say, preferences } from './experience.js';
import { sheet, control, el } from './tools.js';
const $ = (id) => document.getElementById(id);

export function dateAt(offset = 0, from = new Date()) {
  const date = new Date(from);
  date.setDate(date.getDate() + offset);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
}

const plusDays = (date, days) => dateAt(days, new Date(date + 'T12:00:00'));
const dateLabel = (date) => {
  const weekday = new Date(date + 'T12:00:00').getDay();
  const short = (locale === 'en' ? ['Su', 'M', 'Tu', 'W', 'Th', 'F', 'Sa'] : '日一二三四五六')[weekday];
  return date + '（' + short + '）';
};
const inRange = (date, first, last) => date >= first && date <= last;
const beyondEnd = (task, day, entry) => task.end && !entry.done && (entry.date ?? day) > task.end;
const minutesLabel = (minutes) => minutes < 60 ? minutes + tr(' 分鐘') :
  Math.floor(minutes / 60) + tr(' 小時') + (minutes % 60 ? ' ' + minutes % 60 + tr(' 分鐘') : '');

export function taskOccurrences(task, from, to) {
  if (task.type === 'once') return [{ key: 'once', date: task.date, done: Boolean(task.done), order: task.order ?? 0 }];
  const first = task.start > from ? task.start : from;
  const last = task.end && task.end < to ? task.end : to;
  const results = new Map();
  for (let day = first; day <= last; day = plusDays(day, 1)) {
    const entry = task.days?.[day] ?? {};
    const date = entry.date ?? day;
    if (!entry.deleted && !beyondEnd(task, day, entry) && inRange(date, from, to)) results.set(day, { key: day, date, done: Boolean(entry.done), order: entry.order ?? 0 });
  }
  for (const [key, entry] of Object.entries(task.days ?? {})) {
    const date = entry.date ?? key;
    if (!entry.deleted && (entry.date || entry.done) && !beyondEnd(task, key, entry) && inRange(date, from, to)) {
      results.set(key, { key, date, done: Boolean(entry.done), order: entry.order ?? 0 });
    }
  }
  return [...results.values()];
}

export function planTaskSchedule(tasks, budgets, today) {
  const movable = (task) => task.type === 'once' && !task.done &&
    Number.isInteger(task.minutes) && task.minutes >= 0 && task.date >= today;
  const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);
  const queue = tasks.filter(movable).sort((a, b) => a.date.localeCompare(b.date) || byOrder(a, b));
  const dates = Object.keys(budgets).filter((date) => date >= today &&
    Number.isInteger(budgets[date]) && budgets[date] >= 0).sort();
  const placements = new Map();
  let index = 0;
  for (const date of dates) {
    if (index === queue.length) break;
    let remaining = budgets[date];
    for (const task of tasks) {
      if (movable(task) || !Number.isInteger(task.minutes)) continue;
      for (const entry of taskOccurrences(task, date, date)) {
        if (entry.date === date) remaining -= task.minutes;
      }
    }
    while (index < queue.length && queue[index].minutes <= remaining) {
      if (!placements.has(date)) placements.set(date, []);
      const task = queue[index++];
      placements.get(date).push(task);
      remaining -= task.minutes;
    }
  }
  if (index < queue.length) return { blocked: queue[index] };

  const changes = [];
  for (const [date, assigned] of placements) {
    const original = tasks.flatMap((task) => taskOccurrences(task, date, date)
      .filter((entry) => entry.date === date).map((entry) => ({ task, entry })))
      .sort((a, b) => a.entry.order - b.entry.order);
    const nextAnchor = [];
    let order = Infinity;
    for (let slot = original.length - 1; slot >= 0; slot--) {
      const item = original[slot];
      if (!movable(item.task)) order = item.entry.order;
      nextAnchor[slot] = order;
    }
    let assignedIndex = 0;
    let previous = -Infinity;
    for (const [slot, item] of original.entries()) {
      if (!movable(item.task)) {
        previous = item.entry.order;
        continue;
      }
      if (assignedIndex === assigned.length) break;
      const task = assigned[assignedIndex++];
      const upper = nextAnchor[slot];
      const rank = Number.isFinite(previous) && Number.isFinite(upper) ?
        previous + (upper - previous) / 2 :
        Number.isFinite(previous) ? previous + 1 : Number.isFinite(upper) ? upper - 1 : item.entry.order;
      changes.push({ task, date, order: rank });
      previous = rank;
    }
    for (const task of assigned.slice(assignedIndex)) {
      previous = Number.isFinite(previous) ? previous + 1 : 0;
      changes.push({ task, date, order: previous });
    }
  }
  return { changes };
}

export function mountTasks({ getState, save, button, mobile = false }) {
  const panel = $('task-panel');
  let anchor = dateAt(), mode = $('task-mode').value, dragged, dropTarget, selectedDate, history = false, renderedDay;
  let draggedLane;
  let historyDate;
  const view = $('task-view'), query = $('task-search');
  let compact=preferences.getItem('task-hide-empty')==='1';
  const hideEmpty=control('task-hide-empty','',()=>{
    compact=!compact;
    preferences.setItem('task-hide-empty',compact?'1':'0');
    labelVisibility();render();
  });
  function labelVisibility(){
    hideEmpty.textContent=compact?say('顯示空白日期','显示空白日期','Show empty dates'):say('隱藏空白日期','隐藏空白日期','Hide empty dates');
  }
  labelVisibility();
  const manage=control('task-triage',say('整理逾期任務','整理逾期任务','Review overdue tasks'),()=>{
    const d=sheet('overdue-manager',manage.textContent);
    const today=dateAt();
    const pending=activeTasks().filter(t=>t.type==='once'&&!t.done&&t.date&&t.date<today&&!t.categoryId)
      .sort((a,b)=>a.date.localeCompare(b.date));
    if(!pending.length)d.append(el('p',say('沒有逾期任務。','没有逾期任务。','No overdue tasks.')));
    const list=el('div','','overdue-list');
    const selected=new Set();
    const date=el('input');
    date.type='date';date.min=today;date.value=today;date.required=true;
    const move=control('overdue-move',say('重新排程','重新排期','Reschedule'),()=>apply(date.value));
    const tomorrow=control('overdue-next',say('延至明天','延至明天','Move to tomorrow'),()=>apply(dateAt(1)));
    const cancel=control('overdue-cancel',say('取消所選任務','取消所选任务','Cancel selected tasks'),()=>{
      if(window.confirm(say('刪除選取的逾期任務？歷史紀錄會保留。','删除所选逾期任务？历史记录会保留。','Remove selected overdue tasks? Their history will be kept.')))apply(null);
    });
    function enable(){for(const b of [move,tomorrow,cancel])b.disabled=!selected.size}
    function apply(day){
      if(day!==null&&day!==dateAt(1)&&!date.reportValidity())return;
      captureOverdue(today);
      for(const task of selected){
        const tasks=activeTasks();
        if(!tasks.includes(task)||task.done||task.date>=dateAt()||!task.date)continue;
        if(day===null)tasks.splice(tasks.indexOf(task),1);
        else {
          task.originalDate??=task.date;
          (task.dateChanges??=[]).push(task.date);
          task.order=nextTaskOrder(task,day);
          task.date=day;
        }
      }
      d.close();save();render(day||undefined);
    }
    for(const task of pending){
      const line=el('label'),box=el('input');
      box.type='checkbox';box.onchange=()=>{if(box.checked)selected.add(task);else selected.delete(task);enable()};
      line.append(box,el('span',task.title),el('small',task.date));
      list.append(line);
    }
    enable();
    if(pending.length) {
      const actions=el('div','','dialog-actions');
      const dateRow=el('label',say('新日期','新日期','New date'));
      dateRow.append(date);
      actions.append(dateRow,move,tomorrow,cancel);
      d.append(list,actions);
    }
    d.showModal();
  });
  panel.append(hideEmpty,manage);
  const quickDrafts = new Map();
  function inlineTask(day) {
    const input = document.createElement('input');
    input.className = 'quick-task';
    input.placeholder = tr('＋ 快速新增任務');
    input.setAttribute('aria-label', day + ' · ' + input.placeholder);
    input.enterKeyHint = 'done';
    input.maxLength = $('task-name').maxLength > 0 ? $('task-name').maxLength : 500;
    input.value = quickDrafts.get(day) || '';
    input.oninput = () => quickDrafts.set(day,input.value);
    input.onkeydown = event => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') { input.value=''; quickDrafts.delete(day); input.blur(); return; }
      if (event.key !== 'Enter') return;
      event.preventDefault();
      const title = input.value.trim();
      if (!title || event.repeat) return;
      const task = {id:crypto.randomUUID(), title, type:'once', days:{}, date:day, description:''};
      captureOverdue(dateAt());
      task.order = nextTaskOrder(task,day);
      activeTasks().push(task);
      quickDrafts.delete(day);
      save();
      render(day);
      view.querySelector('[data-date="'+day+'"] .quick-task')?.focus({preventScroll:true});
    };
    return input;
  }
  const cardEntries = new WeakMap();
  let futureDays = 10;
  let repeatWindow = 30;
  function boardColumns(style) {
    const gap = parseFloat(style.columnGap);
    const width = view.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return Math.max(1, Math.floor((width + gap) / (230 + gap)));
  }
  function adaptiveDays() {
    const style = getComputedStyle(view);
    const columns = boardColumns(style);
    const height = view.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    const gap = parseFloat(style.rowGap);
    const minimumRowHeight = 240;
    const rows = Math.max(1, Math.floor((height + gap) / (minimumRowHeight + gap)));
    return Math.max(10, columns * rows - lanes().length);
  }
  const updateAdaptive = () => {
    if (!panel.hidden && mode === 'ten' && !dragged && futureDays !== adaptiveDays()) render();
  };
  function fitColumns() {
    if (panel.hidden || dragged) return;
    const count = boardColumns(getComputedStyle(view));
    const sections = [...view.querySelectorAll('.task-board-column')].map(section => {
      const list = section.querySelector('.task-card-list');
      const cards = list.childElementCount;
      const span = Math.min(count, 4, Math.max(1, Math.ceil(cards / 8)));
      section.style.setProperty('--task-span', span);
      section.style.setProperty('--task-rows', Math.max(1, Math.ceil(cards / span)));
      return { section, list, cards, span };
    });
    const rowCapacity = new Map();
    for (const { section, list, cards, span } of sections) {
      if (span !== 1 || !cards) continue;
      const top = section.offsetTop;
      const height = list.offsetHeight;
      if (height > (rowCapacity.get(top)?.height ?? 0)) rowCapacity.set(top, { height, cards });
    }
    const fitted = sections.filter(item => item.span > 1).map(item =>
      [item.section, Math.max(Math.ceil(item.cards / item.span), rowCapacity.get(item.section.offsetTop)?.cards ?? 8)]);
    for (const [section, rows] of fitted) {
      section.style.setProperty('--task-rows', rows);
    }
  }
  new ResizeObserver(() => { updateAdaptive(); fitColumns(); }).observe(view);
  function activeTasks() { return getState().tasks ??= []; }
  function categories() { return getState().taskCategories ?? []; }
  function lanes() {
    const state = getState();
    const builtIn = [
      { id: 'immediate', name: tr('立辦') }, { id: 'backlog', name: tr('待辦') },
      { id: 'overdue', name: tr('逾期'), fixed: true }, { id: 'routine', name: tr('日課'), fixed: true }
    ].filter(lane => lane.fixed || !state.hiddenTaskLanes?.includes(lane.id));
    const all = [...builtIn, ...categories().map(category => ({
      id: 'category:' + category.id, name: category.name, categoryId: category.id
    }))];
    const order = new Map((state.taskLaneOrder ?? []).map((id, index) => [id, index]));
    return all.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
  }
  function taskLane(task) {
    return task.categoryId ? 'category:' + task.categoryId : task.lane ?? 'immediate';
  }
  function assignLane(task, lane) {
    if (lane.categoryId) task.categoryId = lane.categoryId;
    else delete task.categoryId;
    if (lane.categoryId) delete task.lane;
    else task.lane = lane.id;
  }
  function removeLane(lane) {
    const dialog = $('task-lane-delete-dialog');
    const target = $('task-lane-target');
    const members = activeTasks().filter(task => task.type === 'once' && !task.date && taskLane(task) === lane.id);
    const destinations = lanes().filter(item => !item.fixed && item.id !== lane.id);
    $('task-lane-delete-details').textContent = lane.name + ' · ' + members.length + tr(' 項任務') +
      (members.length && !destinations.length ? ' · ' + tr('請先新增其他欄位或移走任務。') : '');
    $('task-lane-target-label').hidden = !members.length || !destinations.length;
    $('task-lane-delete').disabled = Boolean(members.length && !destinations.length);
    target.replaceChildren(...destinations.map(item => new Option(item.name, item.id)));
    $('task-lane-cancel').onclick = () => dialog.close();
    dialog.querySelector('form').onsubmit = (event) => {
      event.preventDefault();
      const destination = destinations.find(item => item.id === target.value);
      if (members.length && !destination) return;
      if (destination) {
        let order = activeTasks().reduce((max, task) => !task.date && taskLane(task) === destination.id ?
          Math.max(max, task.order ?? 0) : max, -1);
        for (const task of members.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
          assignLane(task, destination);
          task.order = ++order;
        }
      }
      const state = getState();
      if (lane.categoryId) state.taskCategories = categories().filter(item => item.id !== lane.categoryId);
      else (state.hiddenTaskLanes ??= []).push(lane.id);
      state.taskLaneOrder = (state.taskLaneOrder ?? []).filter(id => id !== lane.id);
      dialog.close();
      save();
      render();
    };
    dialog.showModal();
  }
  function prepareLane(section, lane) {
    const heading = section.querySelector('h3');
    heading.draggable = true;
    heading.classList.add('task-lane-handle');
    heading.title = tr('拖曳調整欄位順序');
    section.dataset.boardLane = lane.id;
    if (!lane.fixed) {
      const remove=button('刪除欄位', () => removeLane(lane));
      remove.className='lane-remove';
      section.querySelector('.task-column-actions').append(remove);
    }
    heading.ondragstart = (event) => {
      draggedLane = lane.id;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', lane.id);
    };
    heading.ondragend = () => {
      draggedLane = null;
      view.querySelectorAll('.task-lane-target').forEach(item => item.classList.remove('task-lane-target'));
    };
    section.addEventListener('dragover', event => {
      if (!draggedLane || draggedLane === lane.id) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      section.classList.add('task-lane-target');
    });
    section.addEventListener('dragleave', event => {
      if (!section.contains(event.relatedTarget)) section.classList.remove('task-lane-target');
    });
    section.addEventListener('drop', event => {
      if (!draggedLane || draggedLane === lane.id) return;
      event.preventDefault();
      const order = lanes().map(item => item.id).filter(id => id !== draggedLane);
      const rect = section.getBoundingClientRect();
      const after = event.clientX >= rect.left + rect.width / 2;
      order.splice(order.indexOf(lane.id) + Number(after), 0, draggedLane);
      draggedLane = null;
      getState().taskLaneOrder = order;
      save();
      render();
    });
    arrangeActions(section);
    return section;
  }
  function renderRemaining(today) {
    let total = 0, ongoing = 0;
    for (const task of activeTasks()) {
      if (task.type === 'routine') continue;
      if (task.type !== 'once' && !task.end) ongoing++;
      const last = task.end ?? today;
      const pending = taskOccurrences(task, task.start ?? today, last).filter(entry => !entry.done).length;
      if (Number.isInteger(task.minutes)) total += pending * task.minutes;
    }
    $('task-remaining').textContent = tr('剩餘任務總時長') + ' · ' + minutesLabel(total) +
      (ongoing ? ' · ' + ongoing + tr(' 項無結束日的重複任務僅計至今天') : '');
  }
  function historyRecord(task, entry, date, status) {
    const records = getState().taskHistory ??= {};
    const day = records[date] ??= {};
    const key = JSON.stringify([task.id, entry.key, entry.date, status]);
    if (Object.hasOwn(day, key)) return false;
    day[key] = { title: task.title, scheduledDate: entry.date, status };
    return true;
  }
  function captureOverdue(today) {
    let changed = false;
    for (const task of activeTasks()) {
      if (task.type !== 'once' || !task.date || task.date >= today ||
          (task.done && (!task.completedDay || task.completedDay <= task.date))) continue;
      changed = historyRecord(task, { key: 'once', date: task.date }, task.date, 'overdue') || changed;
    }
    if (changed) save();
  }
  function open() {
    panel.hidden = false;
    render();
  }
  function close() { panel.hidden = true; history = false; }
  function update(task, entry, patch) {
    if (task.type === 'once') Object.assign(task, patch);
    else {
      task.days ??= {};
      task.days[entry.key] = { ...task.days[entry.key], ...patch };
    }
    save();
    render();
  }
  function range() {
    if (mode === 'ten') return [dateAt(), dateAt(futureDays - 1)];
    if (mode === 'day') return [anchor, anchor];
    const date = new Date(anchor + 'T12:00:00');
    if (mode === 'week') {
      const first = dateAt(-((date.getDay() + 6) % 7), date);
      return [first, plusDays(first, 6)];
    }
    if (mode === 'month') {
      const first = new Date(date.getFullYear(), date.getMonth(), 1, 12);
      const last = new Date(date.getFullYear(), date.getMonth() + 1, 0, 12);
      return [dateAt(0, first), dateAt(0, last)];
    }
    return [anchor, plusDays(anchor, 89)];
  }
  function arrange(task, entry, date, before, lane = 'immediate') {
    captureOverdue(dateAt());
    if (!date && task.type !== 'once') task = detachOccurrence(task, entry);
    delete task.categoryId;
    const onDate = activeTasks().flatMap((item) => taskOccurrences(item, date || anchor, date || anchor)
      .filter((other) => !item.categoryId && other.date === date && (date || (item.lane ?? 'immediate') === lane) &&
        (item !== task || other.key !== entry.key))
      .map((other) => ({ task: item, entry: other }))).sort((a, b) => a.entry.order - b.entry.order);
    const position = before ? onDate.findIndex((item) => item.task === before.task && item.entry.key === before.entry.key) : -1;
    onDate.splice(position < 0 ? onDate.length : position, 0, { task, entry });
    for (const [index, item] of onDate.entries()) {
      if (item.task.type === 'once') {
        if (item.task === task && item.task.date && item.task.date !== date) {
          item.task.originalDate ??= item.task.date;
          (item.task.dateChanges ??= []).push(item.task.date);
        }
        Object.assign(item.task, { date, order: index });
        if (!date) item.task.lane = lane;
        else delete item.task.lane;
      } else {
        item.task.days ??= {};
        item.task.days[item.entry.key] = { ...item.task.days[item.entry.key], date, order: index };
      }
    }
    save();
    render(date);
  }
  function nextTaskOrder(task, day) {
    let last = -1;
    for (const other of activeTasks()) {
      if (other === task) continue;
      if (task.type === 'routine') {
        if (other.type === 'routine') last = Math.max(last, other.routineOrder ?? 0);
      } else if (day) {
        if (other.type === 'routine' || other.categoryId) continue;
        for (const entry of taskOccurrences(other, day, day)) {
          if (entry.date === day) last = Math.max(last, entry.order);
        }
      } else if (other.type === 'once' && !other.date && taskLane(other) === taskLane(task)) {
        last = Math.max(last, other.order ?? 0);
      }
    }
    return last + 1;
  }
  function detachOccurrence(task, entry) {
    task.days ??= {};
    task.days[entry.key] = { ...task.days[entry.key], deleted: true };
    const copy = { id: crypto.randomUUID(), type: 'once', title: task.title,
      description: task.description, minutes: task.minutes,
      date: entry.date, done: entry.done, order: entry.order,
      completedDay: task.days[entry.key].completedDay ?? (entry.done ? dateAt() : undefined) };
    activeTasks().push(copy);
    return copy;
  }
  function deleteTask(task, entry, label) {
    const action = tr(task.type === 'once' ? '刪除任務' : '刪除這一天的任務');
    if (!window.confirm(action + '?\n' + task.title + (label ? '\n' + label : ''))) return false;
    captureOverdue(dateAt());
    if (task.type === 'once') {
      const items = activeTasks();
      const index = items.indexOf(task);
      if (index >= 0) items.splice(index, 1);
      save();
      render();
    } else {
      update(task, entry, { deleted: true });
    }
    return true;
  }
  function clearDropTarget() {
    if (!dropTarget) return;
    dropTarget.section.classList.remove('task-drop-target');
    dropTarget.marker?.classList.remove('task-drop-before', 'task-drop-after');
    dropTarget = null;
  }
  function multiColumnDrop(cards, event) {
    const columns = [];
    for (const [index, card] of cards.entries()) {
      const rect = card.getBoundingClientRect();
      const item = { index, rect };
      const column = columns.at(-1);
      if (column && Math.abs(column[0].rect.left - rect.left) < 1) column.push(item);
      else columns.push([item]);
    }
    const { clientX: x, clientY: y } = event;
    if (!columns.length || y < columns[0][0].rect.top) return { index: 0, after: false };
    const column = columns.find((items, index) => {
      const next = columns[index + 1];
      return !next || x <= (items[0].rect.right + next[0].rect.left) / 2;
    });
    const item = column.find(({ rect }) => y < rect.bottom);
    if (!item) return { index: column.at(-1).index, after: true };
    return { index: item.index, after: y >= item.rect.top + item.rect.height / 2 };
  }
  function trackDrop(section, event) {
    const cards = [...section.querySelectorAll(':scope > .task-card-list > .task-card')];
    const multiColumn = Number(section.style.getPropertyValue('--task-span')) > 1;
    const singleIndex = () => cards.findIndex(row => {
      const rect = row.getBoundingClientRect();
      return event.clientY < rect.top + rect.height / 2;
    });
    const first = multiColumn ? null : singleIndex();
    const { index, after } = multiColumn ? multiColumnDrop(cards, event) :
      { index: first < 0 ? cards.length - 1 : first, after: first < 0 };
    const marker = cards[index];
    const before = cards.slice(Math.max(0, index + Number(after))).find(row => row !== dragged.row);
    const side = after ? 'task-drop-after' : 'task-drop-before';
    if (dropTarget?.section !== section || dropTarget.marker !== marker || dropTarget.side !== side) {
      clearDropTarget();
      section.classList.add('task-drop-target');
      marker?.classList.add(side);
      dropTarget = { section, marker, side };
    }
    return before && cardEntries.get(before);
  }
  function endDrag() {
    clearDropTarget();
    dragged?.row.classList.remove('task-dragging');
    dragged = null;
    updateAdaptive();
    fitColumns();
  }
  function card(task, entry, label) {
    const row = document.createElement('div');
    row.className = 'task-card';
    cardEntries.set(row, { task, entry });
    row.draggable = true;
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = entry.done;
    check.setAttribute('aria-label', tr('完成 ') + task.title + (entry.date ? ' ' + entry.date : ''));
    check.onchange = () => {
      const today = dateAt();
      captureOverdue(today);
      if (task.type !== 'routine') {
        const status = entry.date ? 'completed' : 'undated';
        if (check.checked && entry.date < today) historyRecord(task, entry, entry.date, 'overdue');
        if (check.checked) historyRecord(task, { ...entry, date: entry.date ?? null }, today, status);
        else {
          const records = getState().taskHistory;
          const completedDay = task.type === 'once' ? task.completedDay : task.days?.[entry.key]?.completedDay;
          if (completedDay === today && records?.[today]) {
            delete records[today][JSON.stringify([task.id, entry.key, entry.date ?? null, status])];
          }
        }
      }
      if (task.type === 'once') {
        if (check.checked) {
          task.completedAt = new Date().toISOString();
          task.completedDay = dateAt();
        } else {
          delete task.completedAt;
          delete task.completedDay;
        }
      }
      update(task, entry, task.type === 'once' ? { done: check.checked } :
        { done: check.checked, completedDay: check.checked ? today : null });
    };
    row.append(check, button(task.title, () => showTask(task, entry), task.title, true));
    const estimated = Number.isInteger(task.minutes);
    const duration = document.createElement('span');
    duration.className = 'task-duration is-estimated';
    duration.textContent = estimated ? minutesLabel(task.minutes) : '';
    if (estimated) row.append(duration);
    const quick = button('⋯', () => menu.togglePopover(), '任務快速操作');
    quick.className = 'task-quick-trigger';
    const menu = document.createElement('div');
    menu.popover = 'auto';
    menu.className = 'format-popover task-quick';
    const minutes = document.createElement('input');
    minutes.type = 'number';
    minutes.min = '0';
    minutes.max = '100000';
    minutes.value = task.minutes ?? '';
    minutes.setAttribute('aria-label', tr('預期時長（分鐘）'));
    const date = document.createElement('input');
    date.type = 'date';
    date.value = entry.date ?? '';
    date.setAttribute('aria-label', tr('排定日期'));
    menu.append(minutes, button('儲存時長', () => {
      if (!minutes.reportValidity()) return;
      if (minutes.value === '') delete task.minutes;
      else task.minutes = minutes.valueAsNumber;
      save();
      render();
    }));
    if (task.type !== 'routine') menu.append(date, button('改日期', () => {
      if (date.value) arrange(task, entry, date.value);
    }));
    if (task.type === 'once') {
      for (const [lane, label] of [['immediate', '移到立辦'], ['backlog', '移到待辦']]) {
        if (lanes().some(item => item.id === lane)) menu.append(button(label, () => arrange(task, entry, null, undefined, lane)));
      }
    }
    const presets = document.createElement('div');
    presets.className = 'task-quick-presets';
    for (const value of [15, 30, 60, 120]) {
      presets.append(button(value + ' 分鐘', () => { minutes.value = value; }));
    }
    menu.prepend(presets);
    const remove = button(task.type === 'once' ? '刪除任務' : '刪除這一天的任務',
      () => deleteTask(task, entry, tr(label)));
    remove.className = 'task-quick-delete';
    menu.append(remove);
    menu.addEventListener('beforetoggle', (event) => {
      if (event.newState !== 'open') return;
      const rect = quick.getBoundingClientRect();
      requestAnimationFrame(() => {
        if (!menu.matches(':popover-open')) return;
        menu.style.left = Math.max(8, Math.min(rect.left, innerWidth - menu.offsetWidth - 8)) + 'px';
        menu.style.top = Math.max(8, Math.min(rect.bottom, innerHeight - menu.offsetHeight - 8)) + 'px';
      });
    });
    quick.draggable = false;
    row.append(quick, menu);
    row.ondragstart = (event) => {
      dragged = { task, entry, row };
      event.dataTransfer.setData('text/plain', task.id);
      event.dataTransfer.effectAllowed = 'move';
      requestAnimationFrame(() => { if (dragged?.row === row) row.classList.add('task-dragging'); });
    };
    row.ondragend = endDrag;
    return row;
  }
  function arrangeActions(section) {
    if (document.documentElement.dataset.layout==='classic') return;
    const heading=section.querySelector('h3');
    const group=section.querySelector('.task-column-actions');
    const primary=section.querySelector('.column-add');
    const secondary=group ? [...group.children].filter(b=>b!==primary) :
      [...section.querySelectorAll(':scope > button:not(.column-add)')];
    if (!primary || !secondary.length) return;
    const more=el('button','⋯');
    more.type='button';
    more.title=say('欄位選項','栏目选项','Column options');
    more.className='column-options';
    more.setAttribute('aria-label',more.title+' · '+heading.textContent);
    const options=el('div','','column-actions-menu');
    options.popover='auto';
    options.setAttribute('role','group');
    options.setAttribute('aria-label',more.getAttribute('aria-label'));
    more.popoverTargetElement=options;
    options.append(...secondary);
    options.addEventListener('click',e=>{
      if (e.target.closest('button') && options.matches(':popover-open')) options.hidePopover();
    },true);
    const position=()=>{
      if (!options.matches(':popover-open'))return;
      const rect=more.getBoundingClientRect();
      const width=options.offsetWidth,height=options.offsetHeight;
      options.style.left=Math.max(6,Math.min(innerWidth-width-6,rect.right-width))+'px';
      options.style.top=Math.max(6,rect.bottom+height+8<=innerHeight?rect.bottom+4:rect.top-height-4)+'px';
    };
    options.addEventListener('toggle',()=>{
      more.setAttribute('aria-expanded',String(options.matches(':popover-open')));
      position();
    });
    const top=el('div','','column-heading');
    heading.before(top);
    top.append(heading,more,options);
    const quick=section.querySelector('.quick-task');
    if (quick) {
      const row=el('div','','column-inputs');
      primary.before(row);
      row.append(primary,quick);
    }
  }
  const dismissOptions=()=>view.querySelector('.column-actions-menu:popover-open')?.hidePopover();
  view.addEventListener('scroll',dismissOptions,{passive:true});
  window.addEventListener('resize',dismissOptions);
  function column(label, date, entries, allowDrop = true, lane = 'immediate', categoryId, visibleEntries = entries) {
    const section = document.createElement('section');
    section.className = 'task-day';
    if (date) section.dataset.date = date;
    else if (allowDrop) section.dataset.lane = lane;
    const heading = document.createElement('h3');
    heading.textContent = categoryId ? label : tr(label);
    section.append(heading);
    const summary = document.createElement('p');
    summary.className = 'task-time-summary';
    if (!entries.length && !Number.isInteger(getState().taskBudgets?.[date])) summary.classList.add('empty-count');
    const total = entries.reduce((sum, { task }) => sum + (task.minutes ?? 0), 0);
    const budget = date ? getState().taskBudgets?.[date] : undefined;
    const count = locale === 'en' && entries.length === 1 ? '1 task' : tr('計數：任務', { n:entries.length });
    const estimate = entries.some(({task}) => Number.isInteger(task.minutes)) ? ' · ' + tr('任務合計') + ' ' + minutesLabel(total) : '';
    summary.textContent = count + estimate + (Number.isInteger(budget) ? tr(' · 可用 ') + minutesLabel(budget) + ' · ' +
      tr(total > budget ? '超出 ' : '剩余 ') + minutesLabel(Math.abs(budget - total)) : '');
    if (Number.isInteger(budget) && budget > 0) {
      const bar = document.createElement('progress');
      bar.max = budget;
      bar.value = Math.min(total, budget);
      bar.className = 'load-bar' + (total > budget ? ' over' : '');
      bar.setAttribute('aria-label',summary.textContent);
      bar.title = summary.textContent;
      summary.append(bar);
    }
    section.append(summary);
    if (date) section.append(button('可用時長', () => {
      const input = $('task-budget-minutes');
      const dialog = $('task-budget-dialog');
      input.value = budget ?? '';
      $('task-budget-date').textContent = date;
      $('task-budget-save').onclick = (event) => {
        if (!input.reportValidity()) { event.preventDefault(); return; }
        const budgets = getState().taskBudgets ??= {};
        if (input.value === '') delete budgets[date];
        else budgets[date] = input.valueAsNumber;
        save();
        render();
      };
      dialog.showModal();
    }));
    if (date || allowDrop || lane === 'routine') {
      const add = button('添加任務', () => {
        selectedDate = lane === 'routine' ? dateAt() : date;
        showTask(undefined, undefined, date ? {} : { lane, categoryId, type: lane === 'routine' ? 'routine' : 'once' });
      });
      add.className='column-add';
      if (date) section.append(add);
      else {
        const actions = document.createElement('div');
        actions.className = 'task-column-actions';
        actions.append(add);
        if (categoryId) actions.append(button('重新命名', () => openCategory(categoryId)));
        section.append(actions);
      }
    }
    const sorted = visibleEntries.sort((a, b) => lane === 'routine' ?
      (a.task.routineOrder ?? 0) - (b.task.routineOrder ?? 0) : a.entry.order - b.entry.order);
    const cards = document.createElement('div');
    cards.className = 'task-card-list';
    section.classList.add('task-board-column');
    for (const { task, entry } of sorted) cards.append(card(task, entry, label));
    section.append(cards);
    if (allowDrop && date && !history) section.append(inlineTask(date));
    if (date) arrangeActions(section);
    if (allowDrop) {
      const acceptsDrop = () => dragged && (lane === 'routine' ?
        dragged.task.type === 'routine' && section.contains(dragged.row) : dragged.task.type !== 'routine');
      section.ondragover = (event) => {
        if (!acceptsDrop()) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        trackDrop(section, event);
      };
      section.ondragleave = (event) => {
        if (dropTarget?.section === section && !section.contains(event.relatedTarget)) clearDropTarget();
      };
      section.ondrop = (event) => {
        if (!acceptsDrop()) return;
        event.preventDefault();
        const before = trackDrop(section, event);
        let { task, entry } = dragged;
        clearDropTarget();
        dragged.row.classList.remove('task-dragging');
        dragged = null;
        if (lane === 'routine') {
          const ordered = activeTasks().filter(item => item !== task && item.type === 'routine')
            .sort((a, b) => (a.routineOrder ?? 0) - (b.routineOrder ?? 0));
          const index = ordered.indexOf(before?.task);
          ordered.splice(index < 0 ? ordered.length : index, 0, task);
          ordered.forEach((item, position) => { item.routineOrder = position; });
          save();
          render();
        } else if (categoryId) {
          captureOverdue(dateAt());
          if (task.type !== 'once') task = detachOccurrence(task, entry);
          if (task.date) {
            task.originalDate ??= task.date;
            (task.dateChanges ??= []).push(task.date);
          }
          task.date = null;
          task.categoryId = categoryId;
          const ordered = activeTasks().filter(item => item !== task && item.categoryId === categoryId)
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
          const index = ordered.indexOf(before?.task);
          ordered.splice(index < 0 ? ordered.length : index, 0, task);
          ordered.forEach((item, position) => { item.order = position; });
          save();
          render();
        } else arrange(task, entry, date, before, lane);
      };
    }
    return section;
  }
  function recordDailyTasks(day = dateAt()) {
    const state = getState();
    if (!state) return;
    const entries = [];
    for (const task of activeTasks()) {
      if (task.type === 'routine') continue;
      for (const entry of taskOccurrences(task, day, day)) {
        const completedToday = task.completedDay === day;
        if (entry.date && entry.date !== day && !(entry.date < day && (!entry.done || completedToday))) continue;
        if (!entry.date && entry.done && !completedToday) continue;
        entries.push({ title: task.title, minutes: task.minutes ?? null, done: entry.done, order: entry.order });
      }
    }
    const list = entries.sort((a, b) => a.order - b.order).map(({ order, ...entry }) => entry);
    const snapshots = state.taskDailySnapshots ??= {};
    if (JSON.stringify(snapshots[day]) === JSON.stringify(list)) return;
    snapshots[day] = list;
    save();
  }

  function renderDatedHistory(today, needle) {
    const controls = document.createElement('section');
    controls.className = 'task-day task-history-date';
    const date = document.createElement('input');
    date.type = 'date';
    date.value = historyDate ?? today;
    date.max = today;
    date.setAttribute('aria-label', tr('記錄日期'));
    date.onchange = () => {
      if (date.value && date.validity.valid) historyDate = date.value;
      render();
    };
    controls.append(date);
    const end = date.value;
    const snapshots = getState().taskDailySnapshots ?? {};
    const legacy = getState().taskHistory ?? {};
    const days = [];
    for (let offset = -6; offset <= 0; offset++) {
      const day = plusDays(end, offset);
      const section = document.createElement('section');
      section.className = 'task-day task-history-day';
      section.dataset.historyDate = day;
      const heading = document.createElement('h3');
      heading.textContent = dateLabel(day) + (day === today ? ' · ' + tr('今天（即時）') : '');
      section.append(heading);
      let records = snapshots[day];
      if (!records) {
        const old = Object.values(legacy[day] ?? {}).filter(record => ['completed', 'overdue', 'undated'].includes(record.status));
        if (old.length) {
          records = old.map(record => ({ title: record.title, done: record.status !== 'overdue' }));
          const notice = document.createElement('p');
          notice.className = 'task-time-summary';
          notice.textContent = tr('部分舊紀錄');
          section.append(notice);
        }
      }
      const matches = records?.filter(record => record.title.toLocaleLowerCase().includes(needle)) ?? [];
      for (const record of matches) {
        const row = document.createElement('div');
        row.className = 'task-card task-history-card';
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.checked = record.done;
        check.disabled = true;
        check.setAttribute('aria-label', record.title);
        const title = document.createElement('span');
        title.className = 'task-history-title';
        title.textContent = record.title;
        row.append(check, title);
        if (Number.isInteger(record.minutes)) {
          const duration = document.createElement('span');
          duration.className = 'task-duration is-estimated';
          duration.textContent = minutesLabel(record.minutes);
          row.append(duration);
        }
        section.append(row);
      }
      if (!matches.length) section.append(tr(records ? '沒有匹配的記錄。' : '沒有當日快照。'));
      days.push(section);
    }
    view.replaceChildren(controls, ...days);
  }
  function render(targetDate) {
    const findDate = () => typeof targetDate === 'string' &&
      [...view.querySelectorAll('[data-date]')].find(section => section.dataset.date === targetDate);
    const previous = findDate();
    const previousBounds = previous?.getBoundingClientRect?.();
    const viewport = view.getBoundingClientRect();
    const visible = previousBounds && previousBounds.bottom > viewport.top && previousBounds.top < viewport.bottom;
    const offset = visible ? previousBounds.top - viewport.top : 0;
    const scrollTop = view.scrollTop;
    renderBoard();
    const target = findDate();
    if (target) {
      const bounds = target.getBoundingClientRect();
      if (visible || bounds.top < viewport.top || bounds.bottom > viewport.bottom) {
        view.scrollTop += bounds.top - viewport.top - offset;
      }
    } else {
      view.scrollTop = scrollTop;
    }
  }
  function renderBoard() {
    if (mode === 'ten' && !panel.hidden) futureDays = adaptiveDays();
    const today = dateAt();
    renderedDay = today;
    renderRemaining(today);
    captureOverdue(today);
    recordDailyTasks(today);
    let migrated = false;
    for (const task of activeTasks()) {
      if (task.categoryId && task.type !== 'once') {
        delete task.categoryId;
        migrated = true;
      } else if (task.categoryId && task.date) {
        task.originalDate ??= task.date;
        (task.dateChanges ??= []).push(task.date);
        task.date = null;
        migrated = true;
      }
    }
    if (migrated) save();
    const [from, to] = range();
    $('task-date').value = mode === 'ten' ? today : anchor;
    for (const id of ['task-prev', 'task-next', 'task-date']) $(id).disabled = mode === 'ten' || mode === 'scheduled';
    for (const [id, key, label] of [
      ['task-dated-history', 'dated', '任務歷史'],
      ['task-routine-archive', 'routines', '日課歸檔']
    ]) {
      $(id).textContent = tr(history === key ? '返回待辦視圖' : label);
      $(id).setAttribute('aria-pressed', String(history === key));
    }
    const needle = query.value.trim().toLocaleLowerCase();
    const pool = activeTasks().filter((task) => !needle || (task.title + ' ' + (task.description ?? '')).toLocaleLowerCase().includes(needle));
    const rows = (first, last) => pool.flatMap((task) => taskOccurrences(task, first, last).map((entry) => ({ task, entry })));
    const archived = (task) => task.type === 'once' && !task.date && task.done && (!task.completedDay || task.completedDay < today);
    if (history === 'routines') {
      const section = column('日課歸檔', null, [], false);
      section.querySelector('.task-time-summary').remove();
      for (const task of pool.filter(task => task.type === 'routine' && task.end && task.end < today)) {
        section.append(button(task.title + ' · ' + task.start + ' — ' + task.end, () => showTask(task)));
      }
      if (section.children.length === 1) section.append(tr('沒有匹配的記錄。'));
      view.replaceChildren(section);
      return;
    }
    if (history === 'dated') {
      renderDatedHistory(today, needle);
      return;
    }
    if (needle || $('task-from').value || $('task-to').value || $('task-status-filter').value) {
      const first = $('task-from').value || pool.reduce((earliest, task) => (task.start || task.date || today) < earliest ? (task.start || task.date) : earliest, today);
      const last = $('task-to').value || pool.reduce((latest, task) => (task.end || task.date || today) > latest ? (task.end || task.date) : latest, today);
      const status = $('task-status-filter').value;
      const results = rows(first, last).filter(({ entry }) => (!entry.date || inRange(entry.date, first, last)) &&
        (!status || entry.done === (status === 'done')));
      const groups = new Map();
      for (const item of results) {
        const key = item.entry.date || '';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(item);
      }
      view.replaceChildren(...[...groups].sort(([a], [b]) => b.localeCompare(a)).map(([date, entries]) =>
        column(date ? dateLabel(date) : '無日期搜尋結果', date || null, entries, Boolean(date))));
      if (!groups.size) view.textContent = tr('沒有匹配的任務。');
      fitColumns();
      return;
    }
    const entries = mode === 'scheduled' ? pool.flatMap((task) => {
      if (task.type === 'routine') return [];
      const first = task.start > today ? task.start : today;
      const last = task.end || plusDays(first, repeatWindow - 1);
      const occurrences = taskOccurrences(task, first, last);
      const included = new Set(occurrences.map((entry) => entry.key));
      for (const date of Object.values(task.days ?? {}).map((entry) => entry.date).filter((date) => date >= today && date > last)) {
        for (const entry of taskOccurrences(task, date, date)) {
          if (!included.has(entry.key) && task.days[entry.key]?.date === date) {
            occurrences.push(entry);
            included.add(entry.key);
          }
        }
      }
      return occurrences.map((entry) => ({ task, entry }));
    }) : rows(from, to);
    const unscheduled = entries.filter(({ task, entry }) => !task.categoryId &&
      task.type === 'once' && !entry.date && !archived(task));
    const overdue = entries.filter(({ task, entry }) => task.type === 'once' && entry.date && entry.date < today && !entry.done);
    const routines = rows(today, today).filter(({ task, entry }) => task.type === 'routine' &&
      entry.date === today && (!task.end || task.end >= today));
    const overdueMembers = overdue.filter(({ task }) => !task.categoryId);
    view.replaceChildren(...lanes().flatMap(lane => {
      if (lane.id === 'routine') {
        if (!routines.length) return [];
        const section = column('日課', null, routines, true, 'routine');
        section.dataset.routine = '';
        return prepareLane(section, lane);
      }
      if (lane.id === 'overdue') return overdueMembers.length ? prepareLane(column('逾期', null, overdueMembers, false), lane) : [];
      const members = lane.categoryId ? rows(today, today).filter(({ task }) =>
        task.categoryId === lane.categoryId && !archived(task)) :
        unscheduled.filter(({ task }) => taskLane(task) === lane.id);
      const section = column(lane.name, null, members, true, lane.categoryId ? 'immediate' : lane.id, lane.categoryId);
      if (lane.categoryId) section.dataset.category = lane.categoryId;
      return prepareLane(section, lane);
    }));
    const byDate = new Map();
    for (const item of entries) {
      const day = item.entry.date;
      if (!day || overdue.includes(item) || (mode === 'scheduled' && day < today)) continue;
      if (!byDate.has(day)) byDate.set(day, []);
      byDate.get(day).push(item);
    }
    const dates = mode === 'scheduled' ? [...byDate.keys()].sort() : [];
    if (mode !== 'scheduled') for (let day = from; day <= to; day = plusDays(day, 1)) dates.push(day);
    for (const day of dates) {
      const dayEntries = byDate.get(day) ?? [];
      if (mode === 'scheduled') {
        for (const task of pool) {
          if (task.type !== 'routine') continue;
          dayEntries.push(...taskOccurrences(task, day, day).map(entry => ({ task, entry })));
        }
      }
      if(compact && mode!=='day' && !quickDrafts.has(day) && !dayEntries.some(({task})=>!task.categoryId && task.type!=='routine'))continue;
      const section = column(dateLabel(day) + (day === today ? ' · ' + tr('今天') : ''), day, dayEntries,
        true, 'immediate', undefined, dayEntries.filter(({ task }) => !task.categoryId && task.type !== 'routine'));
      if(day===today)section.classList.add('today-column');
      view.append(section);
    }
    if (mode === 'scheduled' && pool.some((task) => task.type !== 'once' && task.type !== 'routine' && !task.end)) {
      view.append(button('載入更多重複任務日期', () => { repeatWindow += 30; render(); }));
    }
    fitColumns();
  }
  function showTask(task, entry, defaults = {}) {
    const dialog = $('task-dialog');
    $('task-name').value = task?.title ?? '';
    $('task-description').value = task?.description ?? '';
    $('task-minutes').value = task?.minutes ?? '';
    $('task-kind').value = task?.type ?? defaults.type ?? 'once';
    $('task-start').value = task?.type === 'once' ? entry?.date ?? task.date ?? '' : task?.start ?? selectedDate ?? '';
    $('task-end').value = task?.end ?? '';
    const category = $('task-category');
    category.replaceChildren(new Option(tr('無分類'), ''),
      ...categories().map(item => new Option(item.name, item.id)));
    category.value = task?.categoryId ?? defaults.categoryId ?? '';
    function lockTaskFields(type) {
      $('task-kind').disabled = true;
      $('task-start').disabled = type !== 'once';
    }
    $('task-kind').disabled = false;
    $('task-start').disabled = false;
    if (task) lockTaskFields(task.type);
    if (defaults.type) {
      $('task-kind').disabled = true;
      $('task-start').disabled = defaults.type === 'once';
    }
    $('task-end').disabled = false;
    $('task-original-date').textContent = task?.originalDate ? tr('原計劃日期 ') + task.originalDate : '';
    const stop = $('stop-repeat');
    const remove = $('task-delete');
    remove.hidden = !task || (task.type !== 'once' && !entry);
    remove.textContent = tr(task?.type === 'once' ? '刪除任務' : '刪除這一天的任務');
    const deleteCurrent = () => {
      const label = entry?.date ?? task?.date ?? tr(task?.lane === 'backlog' ? '待辦' : '立辦');
      if (task && (task.type === 'once' || entry) && deleteTask(task, entry, label)) dialog.close();
    };
    remove.onclick = deleteCurrent;
    stop.hidden = !task || task.type === 'once' || Boolean(task.end && task.end < dateAt());
    stop.textContent = tr(task?.type === 'routine' ? '停止日課' : '停止之后的重複');
    stop.onclick = () => {
      if (!window.confirm(tr(task.type === 'routine' ? '停止日課並歸檔？' : '停止之后的重複並保留過往記錄？'))) return;
      const today = dateAt();
      task.end = plusDays(today, -1);
      for (const [key, occurrence] of Object.entries(task.days ?? {})) {
        const date = occurrence.date ?? key;
        if (date >= today && !occurrence.done) occurrence.deleted = true;
      }
      dialog.close();
      save();
      render();
    };
    function saveTask(keepOpen) {
      const title = $('task-name').value.trim();
      if (!title) { $('task-name').focus(); return; }
      const duration = $('task-minutes');
      if (!duration.reportValidity()) return;
      const type = $('task-kind').value;
      const first = $('task-start').value || (type === 'once' ? null : dateAt());
      const last = $('task-end').value || null;
      if ((type === 'period' && !last) || ((type === 'period' || type === 'routine') && last && last < first && last !== task?.end)) {
        window.alert(tr('請選擇不早于開始日的結束日期。'));
        return;
      }
      const item = task ?? { id: crypto.randomUUID(), type, days: {} };
      const priorDate = item.date ?? null;
      const priorLane = taskLane(item);
      const undatedLane = type === 'once' && !first && !category.value ?
        (lanes().find(lane => lane.id === (defaults.lane ?? item.lane ?? 'immediate')) ??
          lanes().find(lane => !lane.fixed)) : null;
      if (type === 'once' && !first && !category.value && !undatedLane) {
        window.alert(tr('請先新增其他欄位或排定日期。'));
        return;
      }
      captureOverdue(dateAt());
      Object.assign(item, { title, description: $('task-description').value });
      if (category.value && type === 'once') item.categoryId = category.value;
      else delete item.categoryId;
      if (duration.value === '') delete item.minutes;
      else item.minutes = duration.valueAsNumber;
      if (type === 'once') {
        const date = item.categoryId ? null : first;
        if (undatedLane) assignLane(item, undatedLane);
        if (item.date && item.date !== date) item.originalDate ??= item.date;
        item.date = date;
        if (!task || priorDate !== date || (!date && priorLane !== taskLane(item))) item.order = nextTaskOrder(item, date);
      } else {
        item.start = first;
        if (type === 'routine') item.end = last;
        else if (!task) item.end = type === 'period' ? last : null;
        else if (type === 'period' && last !== task.end) item.end = last < dateAt() ? plusDays(dateAt(), -1) : last;
        if (!task && type === 'routine') item.routineOrder = nextTaskOrder(item);
        else if (!task) item.days[first] = { order: nextTaskOrder(item, first) };
      }
      if (!task) {
        activeTasks().push(item);
        task = item;
        lockTaskFields(type);
        stop.hidden = type === 'once';
        stop.textContent = tr(type === 'routine' ? '停止日課' : '停止之后的重複');
        if (type === 'once') {
          remove.hidden = false;
          remove.textContent = tr('刪除任務');
        }
      }
      selectedDate = null;
      if (!keepOpen) dialog.close();
      save();
      render(type === 'once' ? item.date : type === 'routine' ? null : first);
    }
    $('task-save').onclick = (event) => {
      event.preventDefault();
      saveTask(false);
    };
    dialog.onkeydown = (event) => {
      if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229 ||
        event.target.matches('textarea, select, button:not(#task-save)')) return;
      event.preventDefault();
      if (!event.repeat) saveTask(false);
    };
    $('task-kind').onchange = () => {
      $('task-end-label').hidden = !['period', 'routine'].includes($('task-kind').value);
      category.disabled = $('task-kind').value !== 'once';
    };
    $('task-kind').onchange();
    dialog.showModal();
  }
  $('open-tasks').onclick = () => open();
  $('close-tasks').onclick = close;
  $('new-task').onclick = () => { selectedDate = null; showTask(); };
  $('daily-task').onclick = () => { selectedDate = mode === 'ten' ? dateAt() : anchor; showTask(); $('task-kind').value = 'daily'; $('task-kind').onchange(); };
  $('new-routine').onclick = () => {
    selectedDate = dateAt();
    showTask(undefined, undefined, { type: 'routine' });
  };
  for (const [id, key] of [
    ['task-dated-history', 'dated'], ['task-routine-archive', 'routines']
  ]) {
    $(id).onclick = () => { history = history === key ? false : key; render(); };
  }
  const categoryDialog = $('task-category-dialog');
  const categoryName = $('task-category-name');
  let editingCategoryId;
  function openCategory(id) {
    editingCategoryId = id;
    categoryName.value = categories().find(item => item.id === id)?.name ?? '';
    $('task-category-heading').textContent = tr(id ? '重新命名分類' : '新增分類');
    categoryName.setCustomValidity('');
    categoryDialog.showModal();
    categoryName.select();
  }
  $('new-task-category').onclick = () => openCategory();
  categoryName.oninput = () => categoryName.setCustomValidity('');
  $('task-category-cancel').onclick = () => categoryDialog.close();
  categoryDialog.querySelector('form').onsubmit = (event) => {
    event.preventDefault();
    const name = categoryName.value.trim();
    if (!name) return;
    if (categories().some(item => item.id !== editingCategoryId && item.name === name)) {
      categoryName.setCustomValidity(tr('已有同名分類。'));
      categoryName.reportValidity();
      return;
    }
    if (editingCategoryId) {
      const category = categories().find(item => item.id === editingCategoryId);
      if (!category) return;
      category.name = name;
    } else (getState().taskCategories ??= []).push({ id: crypto.randomUUID(), name });
    history = false;
    categoryDialog.close();
    save();
    render();
  };
  for (const preset of $('task-dialog').querySelectorAll('[data-task-minutes]')) {
    preset.onclick = () => { $('task-minutes').value = preset.dataset.taskMinutes; };
  }
  $('task-mode').onchange = (event) => { mode = event.target.value; history = false; render(); };
  $('task-date').onchange = (event) => { if (event.target.value) anchor = event.target.value; render(); };
  $('task-today').onclick = () => { anchor = dateAt(); render(); };
  if (!mobile) {
    $('task-budget-batch').hidden = false;
    $('task-budget-batch').onclick = () => {
      const dialog = $('task-budget-batch-dialog');
      const calendar = $('task-budget-calendar');
      const minutes = $('task-budget-batch-minutes');
      const selection = new Set();
      const month = new Date((mode === 'ten' ? dateAt() : anchor) + 'T12:00:00');
      month.setDate(1);
      minutes.value = '';
      function drawCalendar() {
        const dates = [];
        const first = dateAt(0, month);
        for (let date = first; date.slice(0, 7) === first.slice(0, 7); date = plusDays(date, 1)) dates.push(date);
        $('task-budget-month').textContent = first.slice(0, 7);
        const offset = (month.getDay() + 6) % 7;
        calendar.replaceChildren();
        for (const [index, title] of (locale === 'en' ? ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] : [...'一二三四五六日']).entries()) {
          const matches = dates.filter((_, position) => (position + offset) % 7 === index);
          const all = matches.every(date => selection.has(date));
          const control = button(title, () => {
            for (const date of matches) {
              if (all) selection.delete(date);
              else selection.add(date);
            }
            drawCalendar();
            calendar.children[index].focus();
          });
          control.setAttribute('aria-pressed', String(all));
          calendar.append(control);
        }
        for (let n = 0; n < offset; n++) calendar.append(document.createElement('span'));
        for (const date of dates) {
          const control = button(String(Number(date.slice(-2))), () => {
            if (selection.has(date)) selection.delete(date);
            else selection.add(date);
            drawCalendar();
            calendar.querySelector('[data-budget-day="' + date + '"]').focus();
          }, date);
          control.dataset.budgetDay = date;
          control.setAttribute('aria-pressed', String(selection.has(date)));
          calendar.append(control);
        }
        $('task-budget-selection').textContent = selection.size + tr(' 個日期已選取');
        $('task-budget-batch-save').disabled = !selection.size;
      }
      for (const [id, direction] of [['task-budget-month-prev', -1], ['task-budget-month-next', 1]]) {
        $(id).onclick = () => { month.setMonth(month.getMonth() + direction); drawCalendar(); };
      }
      $('task-budget-batch-save').onclick = event => {
        if (!selection.size || !minutes.reportValidity()) { event.preventDefault(); return; }
        const budgets = getState().taskBudgets ??= {};
        for (const date of selection) budgets[date] = minutes.valueAsNumber;
        save();
        render();
      };
      drawCalendar();
      dialog.showModal();
    };
  }
  $('task-auto-sort').onclick = () => {
    const { blocked, changes } = planTaskSchedule(activeTasks(), getState().taskBudgets ?? {}, dateAt());
    if (blocked) {
      window.alert(tr('已設定的可用時長無法排完，請增加可用時長再試。首筆排不下的任務：') + blocked.title);
      return;
    }
    const updates = changes.filter(({ task, date, order }) => task.date !== date || (task.order ?? 0) !== order);
    if (!updates.length) {
      window.alert(tr('沒有需要調整的任務。'));
      return;
    }
    if (!window.confirm(tr('依每日可用時長重新排定任務？調整筆數：') + updates.length)) return;
    for (const { task, date, order } of updates) {
      if (task.date !== date) {
        task.originalDate ??= task.date;
        (task.dateChanges ??= []).push(task.date);
      }
      Object.assign(task, { date, order });
    }
    save();
    render();
  };
  for (const [id, direction] of [['task-prev', -1], ['task-next', 1]]) {
    $(id).onclick = () => {
      if (mode === 'month') {
        const date = new Date(anchor + 'T12:00:00');
        anchor = dateAt(0, new Date(date.getFullYear(), date.getMonth() + direction, 1, 12));
      } else anchor = plusDays(anchor, ({ day: 1, week: 7, long: 90 })[mode] * direction);
      render();
    };
  }
  for (const field of [query, $('task-from'), $('task-to'), $('task-status-filter')]) field.oninput = render;
  setInterval(() => {
    const day = dateAt();
    if (!panel.hidden && renderedDay !== day) render();
    else if (getState() && !Object.hasOwn(getState().taskDailySnapshots ?? {}, day)) recordDailyTasks(day);
  }, 30000);
  function inspect(task) {
    if (!activeTasks().includes(task)) return;
    open();
    showTask(task);
  }
  return { open, close, inspect, recordDailyTasks, isOpen: () => !panel.hidden };
}
import { locale, tr } from './i18n.js';

