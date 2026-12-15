import { tr } from './i18n.js';
import { dateAt } from './tasks.js';

const dayMs = 86400000;
const dayNumber = date => Date.parse(date + 'T00:00:00Z') / dayMs;
const dateString = day => new Date(day * dayMs).toISOString().slice(0, 10);
const formatAmount = cents => (cents / 100).toFixed(2) + ' ' + tr('元');
const directionName = entry => tr(({ income: '收入', adjustment: '積蓄調整', transfer: '錢包轉帳' })[entry.direction] ?? '支出');
const shortcutPeriodLabels = { day: '當天', week: '當週', month: '當月' };
const shortcutPeriod = item => Object.hasOwn(shortcutPeriodLabels, item.period) ? item.period : 'day';
const signedAmount = entry => entry.direction === 'income' || entry.direction === 'adjustment' ? entry.cents : -entry.cents;
export const ledgerBalance = (entries, wallet) => entries.reduce((balance, entry) => {
  if (entry.direction === 'transfer') return balance + (wallet ? (entry.toWallet === wallet ? entry.cents : 0) - (walletId(entry) === wallet ? entry.cents : 0) : 0);
  return balance + (!wallet || walletId(entry) === wallet ? signedAmount(entry) : 0);
}, 0);
export const walletId = entry => entry.wallet || 'default';
export function ledgerWallets(ledger) {
  return [{ id: 'default', title: ledger.defaultWalletTitle ?? tr('預設錢包'), deleted: ledger.defaultWalletDeleted,
    pinned: ledger.defaultWalletPinned }, ...(ledger.wallets ?? [])];
}

export function ledgerPeriod(period, day, month, end) {
  if (period === 'month') {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return [];
    const first = month + '-01';
    const next = new Date(first + 'T00:00:00Z');
    next.setUTCMonth(next.getUTCMonth() + 1);
    return [first, dateString(next.getTime() / dayMs - 1)];
  }
  if (period === 'week') {
    const number = dayNumber(day);
    if (!Number.isFinite(number)) return [];
    const monday = number - (new Date(number * dayMs).getUTCDay() + 6) % 7;
    return [dateString(monday), dateString(monday + 6)];
  }
  return [day, period === 'range' ? end : day];
}

export function ledgerTotals(entries, from, to, category) {
  const first = dayNumber(from);
  const last = dayNumber(to);
  const matching = [];
  let total = 0, income = 0;
  for (const entry of entries) {
    if (category && entry.category !== category) continue;
    const start = dayNumber(entry.from);
    const end = dayNumber(entry.to);
    const days = Math.min(last, end) - Math.max(first, start) + 1;
    if (!(days > 0)) continue;
    const share = entry.cents * days / (end - start + 1);
    if (entry.direction === 'income') income += share;
    else if (!['adjustment', 'transfer'].includes(entry.direction)) total += share;
    matching.push({ entry, share });
  }
  return { total, income, average: total / (last - first + 1), matching };
}

export function ledgerCsv(entries, categoryName, shares, walletName = id => id) {
  const cell = value => {
    const text = String(value);
    const safe = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  const columns = ['起日', '迄日', '錢包', '收支', '分類', '項目', '金額（元）', '轉入錢包'];
  if (shares) columns.push('篩選日期段分攤金額（元）');
  const rows = [columns.map(cell).join(','),
    ...entries.map(item => [item.from, item.to, walletName(walletId(item)), directionName(item), categoryName(item.category), item.title].map(cell)
      .concat((item.cents / 100).toFixed(2), cell(item.direction === 'transfer' ? walletName(item.toWallet) : ''), shares ? [(shares.get(item.id) / 100).toFixed(2)] : []).join(','))];
  return rows.join('\r\n') + '\r\n';
}

export function mountLedger({ getState, save, exportCsv }) {
  const $ = id => document.getElementById(id);
  const panel = $('ledger-panel');
  const records = $('ledger-records');
  const entryDialog = $('ledger-entry-dialog');
  const balanceDialog = $('ledger-balance-dialog');
  const balanceForm = $('ledger-balance-form');
  const entry = $('ledger-entry');
  const shortcut = $('ledger-shortcut-form');
  const categories = $('ledger-category-form');
  const categoryDialog = $('ledger-categories-dialog');
  let editingCategoryId;
  const transfer = $('ledger-transfer-form');
  for (const form of [entry, balanceForm, transfer]) {
    form.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229 ||
          !event.target.matches('input') || event.defaultPrevented) return;
      event.preventDefault();
      if (!event.repeat) form.requestSubmit(form.querySelector('button[type="submit"]'));
    });
  }
  let editingTransfer;
  const controls = entry.elements;
  const from = $('ledger-from');
  const to = $('ledger-to');
  const filter = $('ledger-filter');
  const search = $('ledger-search');
  const direction = $('ledger-direction');
  const undo = $('ledger-undo');
  const walletFilter = $('ledger-wallet-filter');
  const walletsForm = $('ledger-wallet-form');
  const deleteWalletDialog = $('ledger-wallet-delete-dialog');
  const deleteWalletForm = $('ledger-wallet-delete-form');
  let editingWalletId, deletingWalletId;
  let editing, editingShortcut, deleted, matching = [];
  const data = () => getState().ledger ??= { entries: [], categories: [], shortcuts: [] };
  const activeWallets = () => ledgerWallets(data()).filter(item => !item.deleted);
  const categoryName = id => data().categories.find(item => item.id === id)?.title ?? tr('未分類');
  const walletName = id => {
    const wallet = ledgerWallets(data()).find(item => item.id === id);
    return wallet ? wallet.title + (wallet.deleted ? tr('（已刪除）') : '') : id;
  };
  const setStatus = message => { $('ledger-entry-status').textContent = tr(message); };

  function action(label, callback) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.onclick = callback;
    return button;
  }

  function fitRecordColumns() {
    if (panel.hidden) return;
    const style = getComputedStyle(records);
    const gap = parseFloat(style.columnGap);
    const width = records.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const available = Math.max(1, Math.floor((width + gap) / (230 + gap)));
    for (const section of records.querySelectorAll('.task-board-column')) {
      const count = section.querySelector('.task-card-list').childElementCount;
      const span = Math.min(available, 4, Math.max(1, Math.ceil(count / 6)));
      section.style.setProperty('--task-span', span);
      section.style.setProperty('--task-rows', Math.min(count, Math.max(6, Math.ceil(count / span))));
    }
  }
  new ResizeObserver(fitRecordColumns).observe(records);

  function renderTotals() {
    $('ledger-balance').textContent = formatAmount(ledgerBalance(data().entries));
    const pinned = $('ledger-pinned-balances');
    const balances = activeWallets().filter(item => item.pinned).map(item => {
      const label = document.createElement('span');
      label.textContent = item.title + ' · ' + formatAmount(ledgerBalance(data().entries, item.id));
      return label;
    });
    pinned.replaceChildren(...balances);
    pinned.hidden = !balances.length;
    $('ledger-wallet-balance').textContent = walletFilter.value ? walletName(walletFilter.value) + ' · ' +
      formatAmount(ledgerBalance(data().entries, walletFilter.value)) : '';
    const totals = $('ledger-totals');
    records.replaceChildren();
    matching = [];
    undo.hidden = !deleted || deleted.state !== getState();
    $('ledger-export-filtered').disabled = true;
    if (!from.value || !to.value || from.value > to.value) {
      totals.textContent = tr('請選擇有效的統計日期段。');
      return;
    }
    const needle = search.value.trim().toLocaleLowerCase();
    const filtered = data().entries.filter(item => (!direction.value || (item.direction ?? 'expense') === direction.value) &&
      (!walletFilter.value || walletId(item) === walletFilter.value || (item.direction === 'transfer' && item.toWallet === walletFilter.value)) &&
      item.title.toLocaleLowerCase().includes(needle));
    const totalsData = ledgerTotals(filtered, from.value, to.value, filter.value);
    const { total, income, average } = totalsData;
    matching = totalsData.matching.sort((a, b) => b.entry.from.localeCompare(a.entry.from));
    $('ledger-export-filtered').disabled = !matching.length;
    totals.textContent = [tr('支出加總') + ' ' + formatAmount(total), tr('日平均支出') + ' ' + formatAmount(average),
      tr('收入加總') + ' ' + formatAmount(income), tr('收支淨額') + ' ' + formatAmount(income - total)].join(' · ');
    const columns = new Map();
    for (const { entry: item, share } of matching) {
      const dates = item.from === item.to ? item.from : item.from + ' – ' + item.to;
      if (!columns.has(dates)) {
        const section = document.createElement('section');
        section.className = 'task-day task-board-column';
        const heading = document.createElement('h3');
        heading.textContent = dates;
        const list = document.createElement('div');
        list.className = 'task-card-list';
        section.append(heading, list);
        records.append(section);
        columns.set(dates, list);
      }
      const row = document.createElement('div');
      row.className = 'ledger-record';
      const label = action([item.title, (item.direction === 'transfer' ? walletName(walletId(item)) + ' → ' + walletName(item.toWallet) : walletName(walletId(item))), directionName(item), categoryName(item.category), formatAmount(share)].join(' · '),
        () => item.direction === 'transfer' ? openTransfer(item) : openEntry(item));
      const remove = action(tr('刪除'), () => {
        const index = data().entries.findIndex(record => record.id === item.id);
        if (index < 0) return;
        deleted = { state: getState(), item: data().entries.splice(index, 1)[0], index };
        save();
        renderTotals();
      });
      row.append(label, remove);
      columns.get(dates).append(row);
    }
    if (!matching.length) records.textContent = tr('沒有符合條件的記錄。');
    fitRecordColumns();
  }

  function render() {
    const wallets = ledgerWallets(data());
    const available = activeWallets();
    const preset = data().shortcuts.find(item => item.id === editingShortcut);
    const retained = new Map([
      [controls.wallet, editing ? walletId(editing) : undefined],
      [shortcut.elements.wallet, preset ? walletId(preset) : undefined],
      [transfer.elements.wallet, editingTransfer ? walletId(editingTransfer) : undefined],
      [transfer.elements.toWallet, editingTransfer?.toWallet],
    ]);
    for (const select of [controls.wallet, shortcut.elements.wallet, balanceForm.elements.wallet, transfer.elements.wallet, transfer.elements.toWallet, walletFilter]) {
      const previous = select.value;
      const items = select === walletFilter ? wallets : wallets.filter(item => !item.deleted || item.id === retained.get(select));
      select.replaceChildren(...(select === walletFilter ? [new Option(tr('全部錢包'), '')] : []),
        ...items.map(item => new Option(walletName(item.id), item.id)));
      select.value = items.some(item => item.id === previous) ? previous : select === walletFilter ? '' : available[0]?.id ?? '';
    }
    $('ledger-wallets').replaceChildren(...available.map(item => {
      const row = document.createElement('div');
      const summary = document.createElement('span');
      summary.textContent = item.title + ' · ' + formatAmount(ledgerBalance(data().entries, item.id));
      const pin = document.createElement('input');
      pin.type = 'checkbox';
      pin.checked = Boolean(item.pinned);
      pin.setAttribute('aria-label', tr('在頂端顯示餘額') + ' · ' + item.title);
      pin.onchange = () => {
        if (item.id === 'default') data().defaultWalletPinned = pin.checked;
        else item.pinned = pin.checked;
        save();
        renderTotals();
      };
      const label = document.createElement('label');
      label.append(pin, ' ' + tr('在頂端顯示餘額'));
      row.append(summary, ' ', label, ' ', action(tr('重新命名'), () => editWallet(item)), action(tr('刪除'), () => openDeleteWallet(item)));
      return row;
    }));
    const active = data().categories.filter(item => !item.deleted);
    for (const select of [controls.category, shortcut.elements.category, filter]) {
      const previous = select.value;
      const items = select === filter ? data().categories :
        select === controls.category ? data().categories.filter(item => !item.deleted || item.id === editing?.category) : active;
      select.replaceChildren(new Option(tr(select === filter ? '全部分類' : '未分類'), ''),
        ...items.map(item => new Option(item.title + (item.deleted ? tr('（已刪除）') : ''), item.id)));
      select.value = items.some(item => item.id === previous) ? previous : '';
    }
    $('ledger-categories').replaceChildren(...active.map(item => {
      const row = document.createElement('div');
      row.append(action(tr('重新命名') + ' · ' + item.title, () => {
        editingCategoryId = item.id;
        categories.elements.title.value = item.title;
        categories.elements.title.setCustomValidity('');
        $('ledger-category-save').textContent = tr('儲存');
        $('ledger-category-cancel').hidden = false;
        categories.elements.title.focus();
        categories.elements.title.select();
      }), action(tr('刪除'), () => {
        if (!window.confirm(tr('刪除此分類？既有記錄仍可查詢。'))) return;
        item.deleted = true;
        if (editingCategoryId === item.id) resetCategory();
        save();
        render();
      }));
      return row;
    }));
    const presets = data().shortcuts.filter(item => available.some(wallet => wallet.id === walletId(item)) &&
      (!item.category || active.some(category => category.id === item.category)));
    const presetLabel = item => [walletName(walletId(item)), directionName(item), categoryName(item.category), item.title,
      formatAmount(item.cents), tr(shortcutPeriodLabels[shortcutPeriod(item)])].join(' · ');
    $('ledger-quick').replaceChildren(...presets.map(item => action(item.title, () => {
      const today = dateAt();
      const [start, end] = ledgerPeriod(shortcutPeriod(item), today, today.slice(0, 7));
      addEntry({ title: item.title, cents: item.cents, category: item.category, direction: item.direction, wallet: walletId(item) }, start, end);
    })));
    $('ledger-shortcuts').replaceChildren(...data().shortcuts.map(item => {
      const row = document.createElement('div');
      row.append(action(tr('編輯快捷記錄') + ' · ' + presetLabel(item), () => {
        editingShortcut = item.id;
        render();
        // Keep retired categories selectable when editing an existing preset.
        if (![...shortcut.elements.category.options].some(option => option.value === item.category)) {
          shortcut.elements.category.add(new Option(categoryName(item.category), item.category));
        }
        shortcut.elements.wallet.value = walletId(item);
        shortcut.elements.direction.value = item.direction ?? 'expense';
        shortcut.elements.category.value = item.category;
        shortcut.elements.period.value = shortcutPeriod(item);
        shortcut.elements.title.value = item.title;
        shortcut.elements.amount.value = (item.cents / 100).toFixed(2);
        $('ledger-shortcut-save').textContent = tr('儲存快捷記錄');
        $('ledger-shortcut-cancel').hidden = false;
        $('ledger-shortcut-delete').hidden = false;
        shortcut.elements.title.focus();
        shortcut.scrollIntoView({ block: 'nearest' });
      }));
      return row;
    }));
    renderTotals();
  }

  function readAmount(form) {
    const title = form.elements.title.value.trim();
    const cents = Math.round(form.elements.amount.valueAsNumber * 100);
    const direction = form.elements.direction.value;
    if (!title || !Number.isSafeInteger(cents) || (direction === 'adjustment' ? cents === 0 : cents <= 0)) {
      setStatus('請輸入項目名稱與有效金額。');
      return null;
    }
    const wallet = form.elements.wallet.value;
    if (!wallet) {
      setStatus('請先新增並選擇錢包。');
      return null;
    }
    return { title, cents, category: form.elements.category.value, direction, wallet };
  }

  function addEntry(item, start, end) {
    data().entries.push({ ...item, id: crypto.randomUUID(), from: start, to: end });
    save();
    setStatus('已新增記錄。');
    renderTotals();
  }

  controls.period.onchange = () => {
    const period = controls.period.value;
    $('ledger-date-label').hidden = controls.day.disabled = period === 'month';
    $('ledger-month-label').hidden = controls.month.disabled = period !== 'month';
    $('ledger-end-label').hidden = controls.end.disabled = period !== 'range';
    $('ledger-date-label').querySelector('span').textContent = tr(period === 'week' ? '週內任一天' : period === 'day' ? '日期（可補記）' : '起日');
  };
  function openEntry(item) {
    editing = item;
    entry.reset();
    render();
    const today = dateAt();
    const adjustment = item?.direction === 'adjustment';
    controls.direction.disabled = adjustment;
    controls.direction.value = item?.direction ?? 'expense';
    controls.category.value = item?.category ?? '';
    controls.wallet.value = item ? walletId(item) : activeWallets().find(wallet => wallet.id === walletFilter.value)?.id ??
      activeWallets()[0]?.id ?? '';
    controls.title.value = item?.title ?? '';
    controls.amount.min = adjustment ? '-999999999.99' : '0.01';
    controls.amount.value = item ? (item.cents / 100).toFixed(2) : '';
    controls.day.value = item?.from ?? today;
    controls.end.value = item?.to ?? today;
    controls.month.value = controls.day.value.slice(0, 7);
    controls.period.value = item && item.from !== item.to ? 'range' : 'day';
    controls.period.onchange();
    $('ledger-entry-heading').textContent = tr(item ? '編輯記錄' : '新增記錄');
    setStatus('');
    entryDialog.showModal();
  }
  entry.onsubmit = event => {
    event.preventDefault();
    const item = readAmount(entry);
    if (!item) return;
    const [start, end] = ledgerPeriod(controls.period.value, controls.day.value, controls.month.value, controls.end.value);
    if (!start || !end || start > end) { setStatus('請選擇有效的記帳日期段。'); return; }
    if (editing) {
      const current = data().entries.find(record => record.id === editing.id);
      if (current !== editing) { setStatus('記錄已變更，請關閉後重新開啟。'); return; }
      Object.assign(current, item, { from: start, to: end });
      save();
      renderTotals();
    } else addEntry(item, start, end);
    entryDialog.close();
  };
  function resetShortcut() {
    editingShortcut = undefined;
    shortcut.reset();
    $('ledger-shortcut-save').textContent = tr('新增快捷記錄');
    $('ledger-shortcut-cancel').hidden = true;
    $('ledger-shortcut-delete').hidden = true;
  }
  $('ledger-shortcut-cancel').onclick = resetShortcut;
  $('ledger-shortcut-delete').onclick = () => {
    if (!editingShortcut) return;
    const index = data().shortcuts.findIndex(item => item.id === editingShortcut);
    if (index >= 0) {
      data().shortcuts.splice(index, 1);
      save();
    }
    resetShortcut();
    render();
    shortcut.elements.title.focus();
  };
  $('ledger-shortcuts-dialog').addEventListener('close', resetShortcut);
  shortcut.onsubmit = event => {
    event.preventDefault();
    const item = readAmount(shortcut);
    if (!item) return;
    item.period = shortcutPeriod({ period: shortcut.elements.period.value });
    if (editingShortcut) {
      const current = data().shortcuts.find(preset => preset.id === editingShortcut);
      if (!current) { resetShortcut(); render(); return; }
      Object.assign(current, item);
    } else data().shortcuts.push({ ...item, id: crypto.randomUUID() });
    save();
    resetShortcut();
    render();
  };
  $('ledger-balance-cancel').onclick = () => balanceDialog.close();
  balanceForm.onsubmit = event => {
    event.preventDefault();
    const form = event.currentTarget;
    const target = Math.round(form.elements.amount.valueAsNumber * 100);
    const wallet = form.elements.wallet.value;
    if (!activeWallets().some(item => item.id === wallet)) return;
    const cents = target - ledgerBalance(data().entries, wallet);
    if (!Number.isSafeInteger(cents)) return;
    if (cents !== 0) {
      const today = dateAt();
      addEntry({ title: tr('積蓄調整'), cents, category: '', direction: 'adjustment', wallet }, today, today);
    }
    form.reset();
    balanceDialog.close();
  };
  function resetCategory() {
    editingCategoryId = undefined;
    categories.reset();
    categories.elements.title.setCustomValidity('');
    $('ledger-category-save').textContent = tr('新增分類');
    $('ledger-category-cancel').hidden = true;
  }
  $('ledger-category-cancel').onclick = resetCategory;
  categoryDialog.addEventListener('close', resetCategory);
  categories.onsubmit = event => {
    event.preventDefault();
    const title = categories.elements.title.value.trim();
    if (!title) return;
    if (data().categories.some(item => !item.deleted && item.id !== editingCategoryId && item.title === title)) {
      categories.elements.title.setCustomValidity(tr('已有同名分類。'));
      categories.elements.title.reportValidity();
      return;
    }
    if (editingCategoryId) {
      const category = data().categories.find(item => item.id === editingCategoryId && !item.deleted);
      if (!category) { resetCategory(); return; }
      category.title = title;
    } else data().categories.push({ title, id: crypto.randomUUID() });
    save();
    resetCategory();
    render();
  };
  categories.elements.title.oninput = () => categories.elements.title.setCustomValidity('');
  function resetWallet() {
    editingWalletId = undefined;
    walletsForm.reset();
    walletsForm.elements.title.setCustomValidity('');
    $('ledger-wallet-save').textContent = tr('新增錢包');
    $('ledger-wallet-cancel').hidden = true;
  }
  function editWallet(item) {
    editingWalletId = item.id;
    walletsForm.elements.title.value = item.title;
    walletsForm.elements.title.setCustomValidity('');
    $('ledger-wallet-save').textContent = tr('儲存');
    $('ledger-wallet-cancel').hidden = false;
    walletsForm.elements.title.focus();
    walletsForm.elements.title.select();
  }
  $('ledger-wallet-cancel').onclick = resetWallet;
  $('ledger-wallets-dialog').addEventListener('close', resetWallet);
  walletsForm.onsubmit = event => {
    event.preventDefault();
    const title = walletsForm.elements.title.value.trim();
    if (!title) return;
    if (activeWallets().some(item => item.id !== editingWalletId && item.title === title)) {
      walletsForm.elements.title.setCustomValidity(tr('已有同名錢包。'));
      walletsForm.elements.title.reportValidity();
      return;
    }
    if (editingWalletId === 'default' && !data().defaultWalletDeleted) data().defaultWalletTitle = title;
    else if (editingWalletId) {
      const wallet = (data().wallets ?? []).find(item => item.id === editingWalletId && !item.deleted);
      if (!wallet) { resetWallet(); render(); return; }
      wallet.title = title;
    } else (data().wallets ??= []).push({ id: crypto.randomUUID(), title });
    save();
    resetWallet();
    render();
  };
  walletsForm.elements.title.oninput = () => walletsForm.elements.title.setCustomValidity('');
  function renderDeleteWallet(wallet) {
    const cents = ledgerBalance(data().entries, wallet.id);
    const destinations = activeWallets().filter(item => item.id !== wallet.id);
    const select = deleteWalletForm.elements.destination;
    const previous = select.value;
    select.replaceChildren(new Option(tr('選擇錢包'), ''),
      ...destinations.map(item => new Option(item.title, item.id)));
    select.value = destinations.some(item => item.id === previous) ? previous : '';
    $('ledger-wallet-delete-destination').hidden = select.disabled = cents === 0;
    $('ledger-wallet-delete-summary').textContent = wallet.title + ' · ' + formatAmount(cents);
    $('ledger-wallet-delete-error').textContent = cents && !destinations.length ? tr('請先新增另一個錢包，再移轉餘額。') : '';
    return { cents, destinations };
  }
  function openDeleteWallet(wallet) {
    deletingWalletId = wallet.id;
    deleteWalletForm.reset();
    renderDeleteWallet(wallet);
    deleteWalletDialog.showModal();
  }
  $('ledger-wallet-delete-cancel').onclick = () => deleteWalletDialog.close();
  deleteWalletForm.onsubmit = event => {
    event.preventDefault();
    const wallet = activeWallets().find(item => item.id === deletingWalletId);
    if (!wallet) { deleteWalletDialog.close(); render(); return; }
    const { cents, destinations } = renderDeleteWallet(wallet);
    const destination = deleteWalletForm.elements.destination.value;
    if (!Number.isSafeInteger(cents)) return;
    if (cents !== 0) {
      if (!destinations.some(item => item.id === destination)) {
        deleteWalletForm.reportValidity();
        return;
      }
      const day = dateAt();
      data().entries.push({ id: 'wallet-closure:' + wallet.id, title: tr('刪除錢包餘額移轉'), direction: 'transfer',
        wallet: cents > 0 ? wallet.id : destination, toWallet: cents > 0 ? destination : wallet.id,
        cents: Math.abs(cents), category: '', from: day, to: day });
    }
    if (wallet.id === 'default') data().defaultWalletDeleted = true;
    else wallet.deleted = true;
    if (editingWalletId === wallet.id) resetWallet();
    save();
    deleteWalletDialog.close();
    render();
  };
  walletFilter.onchange = renderTotals;
  function showFilterDate(date) {
    const text = $(date.id + '-text');
    text.value = date.value;
    text.removeAttribute('aria-invalid');
  }
  for (const date of [from, to]) {
    const text = $(date.id + '-text');
    text.oninput = () => {
      const value = text.value;
      date.value = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
      if (value && !date.value) text.setAttribute('aria-invalid', 'true');
      else text.removeAttribute('aria-invalid');
      renderTotals();
    };
    date.onchange = () => { showFilterDate(date); renderTotals(); };
    $(date.id + '-picker').onclick = () => date.showPicker();
  }
  filter.onchange = renderTotals;
  direction.onchange = search.oninput = renderTotals;
  undo.onclick = () => {
    if (!deleted || deleted.state !== getState()) return;
    const { item, index } = deleted;
    if (!data().entries.some(record => record.id === item.id)) data().entries.splice(index, 0, item);
    deleted = undefined;
    save();
    renderTotals();
  };
  async function exportEntries(entries, shares) {
    if (await exportCsv(ledgerCsv(entries, categoryName, shares, walletName))) {
      $('ledger-export-status').textContent = tr('已匯出記帳記錄。');
    }
  }
  const exportDialog = $('ledger-export-dialog');
  $('ledger-export').onclick = () => exportDialog.showModal();
  $('ledger-export-all').onclick = () => {
    exportDialog.close();
    void exportEntries(data().entries);
  };
  $('ledger-export-filtered').onclick = () => {
    exportDialog.close();
    void exportEntries(matching.map(({ entry }) => entry),
      new Map(matching.map(({ entry, share }) => [entry.id, share])));
  };
  $('ledger-new').onclick = () => openEntry();
  $('ledger-entry-cancel').onclick = () => entryDialog.close();
  entryDialog.onclose = () => { editing = undefined; };
  $('ledger-manage-categories').onclick = () => $('ledger-categories-dialog').showModal();
  $('ledger-manage-wallets').onclick = () => { render(); $('ledger-wallets-dialog').showModal(); };
  function openTransfer(item) {
    editingTransfer = item; transfer.reset(); render();
    const wallets = activeWallets();
    transfer.elements.wallet.value = item?.wallet ?? wallets.find(wallet => wallet.id === walletFilter.value)?.id ?? wallets[0]?.id ?? '';
    transfer.elements.toWallet.value = item?.toWallet ?? wallets.find(w => w.id !== transfer.elements.wallet.value)?.id ?? '';
    transfer.elements.amount.value = item ? (item.cents / 100).toFixed(2) : '';
    transfer.elements.day.value = item?.from ?? dateAt();
    transfer.elements.title.value = item?.title ?? '';
    transfer.elements.toWallet.setCustomValidity('');
    $('ledger-transfer-dialog').showModal();
  }
  transfer.elements.toWallet.onchange = transfer.elements.wallet.onchange = () => transfer.elements.toWallet.setCustomValidity('');
  transfer.onsubmit = event => {
    event.preventDefault();
    const wallet = transfer.elements.wallet.value, toWallet = transfer.elements.toWallet.value;
    const wallets = new Set(activeWallets().map(item => item.id));
    if (editingTransfer) {
      wallets.add(walletId(editingTransfer));
      wallets.add(editingTransfer.toWallet);
    }
    if (wallet === toWallet || !wallets.has(wallet) || !wallets.has(toWallet)) {
      transfer.elements.toWallet.setCustomValidity(tr('請選擇不同的轉出與轉入錢包。')); transfer.elements.toWallet.reportValidity(); return;
    }
    const cents = Math.round(transfer.elements.amount.valueAsNumber * 100), day = transfer.elements.day.value;
    if (!transfer.reportValidity() || !Number.isSafeInteger(cents) || cents <= 0 || !day) return;
    const fields = { title: transfer.elements.title.value.trim() || tr('錢包轉帳'), direction: 'transfer', wallet, toWallet, cents, category: '', from: day, to: day };
    if (editingTransfer) { const current = data().entries.find(e=>e.id===editingTransfer.id); if (!current) return; Object.assign(current, fields); }
    else data().entries.push({ ...fields, id: crypto.randomUUID() });
    save(); render(); $('ledger-transfer-dialog').close();
  };
  $('ledger-transfer-new').onclick = () => openTransfer();
  $('ledger-transfer-cancel').onclick = () => $('ledger-transfer-dialog').close();
  $('ledger-transfer-dialog').addEventListener('close', () => { editingTransfer = undefined; });
  $('ledger-manage-shortcuts').onclick = () => $('ledger-shortcuts-dialog').showModal();
  $('ledger-adjust').onclick = () => balanceDialog.showModal();
  $('close-ledger').onclick = () => { panel.hidden = true; };
  $('ledger-tasks').onclick = () => { panel.hidden = true; $('open-tasks').click(); };

  return {
    refresh() { if (!panel.hidden) render(); },
    open() {
      const today = dateAt();
      from.value ||= today.slice(0, 7) + '-01';
      to.value ||= today;
      showFilterDate(from);
      showFilterDate(to);
      controls.day.value ||= today;
      controls.month.value ||= today.slice(0, 7);
      controls.end.value ||= today;
      panel.hidden = false;
      render();
    }
  };
}
