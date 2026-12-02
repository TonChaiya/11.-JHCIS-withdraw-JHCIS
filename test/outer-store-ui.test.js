const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function makeOuterStoreUi() {
  const elements = new Map();
  const requests = [];
  let confirmAnswer = true;
  let confirms = 0;
  const $ = key => {
    if (!elements.has(key)) elements.set(key, {
      value: '', open: false, disabled: key === '#loadOuterReport', textContent: '', innerHTML: '',
      listeners: {}, classList: { toggle() {} },
      addEventListener(name, callback) { this.listeners[name] = callback; },
      showModal() { this.open = true; },
      close() { this.open = false; },
    });
    return elements.get(key);
  };
  const state = {};
  const context = vm.createContext({
    $, state, today: '2026-12-02', now: new Date('2026-12-02'), URLSearchParams,
    escapeHtml: String, toast() {},
    document: { querySelector: $, querySelectorAll: () => [] },
    window: { confirm: () => { confirms++; return confirmAnswer; } },
    api: (url, options) => new Promise((resolve, reject) => requests.push({ url, options, resolve, reject })),
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/outer-store.js'), 'utf8'), context);
  const fire = (key, event) => $(key).listeners[event]({ target: $(key), preventDefault() {} });
  const choose = (value) => { $('#outerDrugType').value = value; fire('#outerDrugType', 'change'); };
  const report = () => fire('#outerReportForm', 'submit');
  const row = { drugCode: 'FIXTURE', drugName: 'Fixture', unitName: 'unit', closingBalance: 5, currentBalance: 5, availableToDispose: 5 };
  const resolveReport = (request, drugType, rows) => request.resolve({ result: {
    filters: { drugType }, rows: rows.map(row => ({ drugType, ...row })), cutoff: '2026-10-01', startDate: '2026-12-01', endDate: '2026-12-02',
    summary: { total: rows.length, positive: rows.length, zero: 0, negative: 0 },
  } });
  return { $, state, context, requests, fire, choose, report, row, resolveReport,
    setConfirm: answer => { confirmAnswer = answer; }, getConfirms: () => confirms };
}

test('outer-store category switch, request races, empty state, and disposal refresh', async () => {
  const { $, state, context, requests, fire, choose, report, row, resolveReport, setConfirm, getConfirms } = makeOuterStoreUi();
  await report();
  assert.equal(requests.length, 0);
  assert.equal($('#loadOuterReport').disabled, true);
  choose('11');
  const oldReport = report();
  assert.match(requests[0].url, /drugType=11/);
  choose('03');
  const empty = report();
  resolveReport(requests[0], '11', [row]);
  await oldReport;
  assert.equal($('#loadOuterReport').disabled, true);
  assert.equal(state.outerStoreReport, null);
  resolveReport(requests[1], '03', []);
  await empty;
  assert.match($('#outerReportBody').innerHTML, /ไม่มีรายการเปิดใช้งาน/);
  choose('01');
  const populated = report();
  resolveReport(requests[2], '01', [row]);
  await populated;
  const trace = vm.runInContext("openOuterTrace('FIXTURE')", context);
  assert.match(requests[3].url, /drugType=01/);
  state.outerStoreCart.set(row.drugCode, { ...row, drugType: '01', amount: 1 });
  setConfirm(false);
  choose('10');
  assert.equal($('#outerDrugType').value, '01');
  assert.equal(state.outerStoreCart.size, 1);
  setConfirm(true);
  choose('10');
  assert.equal(getConfirms(), 2);
  assert.equal(state.outerStoreCart.size, 0);
  assert.equal(state.outerStoreReport, null);
  assert.equal($('#outerReportBody').innerHTML, '');
  assert.equal($('#outerTraceDialog').open, false);
  requests[3].resolve({ result: { drug: { drugName: 'STALE' } } });
  await trace;
  assert.doesNotMatch($('#outerTraceTitle').textContent, /STALE/);
  const selected = report();
  resolveReport(requests[4], '10', [row]);
  await selected;
  state.outerStoreCart.set(row.drugCode, { ...row, drugType: '10', amount: 1 });
  $('#outerRemark').value = 'Fixture';
  fire('#outerDisposalForm', 'submit');
  const post = fire('#confirmOuterDisposal', 'click');
  assert.equal(JSON.parse(requests[5].options.body).drugType, '10');
  assert.equal($('#outerDrugType').disabled, true);
  choose('04');
  assert.equal($('#outerDrugType').value, '10');
  requests[5].resolve({ result: { loanNo: 1, itemCount: 1 } });
  await new Promise(resolve => setImmediate(resolve));
  assert.match(requests[6].url, /report\?drugType=10/);
  resolveReport(requests[6], '10', [{ ...row, closingBalance: 4 }]);
  await post;
  assert.equal(state.outerStoreReport.rows[0].closingBalance, 4);
  assert.equal(state.outerStoreCart.size, 0);
  assert.equal($('#outerDrugType').disabled, false);
});

test('outer-store rejects inconsistent rows and will not post after the confirmed category changes', async () => {
  const { $, state, context, requests, fire, choose, report, row, resolveReport } = makeOuterStoreUi();
  choose('10');
  const mixed = report();
  resolveReport(requests[0], '10', [{ ...row, drugType: '11' }]);
  await mixed;
  assert.equal(state.outerStoreReport, null);
  assert.match($('#outerReportNotice').textContent, /ไม่ตรง/);
  assert.equal($('#previewOuterDisposal').disabled, true);
  const silentSelect = $('#outerDrugType');
  silentSelect.value = '04';
  const recovered = report();
  assert.match(requests[1].url, /drugType=04/);
  resolveReport(requests[1], '04', [row]);
  await recovered;
  const mismatchedTrace = vm.runInContext("openOuterTrace('FIXTURE')", context);
  requests[2].resolve({ result: { drug: { drugCode: 'FIXTURE', drugType: '11' }, row: { ...row, drugType: '11' } } });
  await mismatchedTrace;
  assert.match($('#outerTraceBody').innerHTML, /ไม่ตรง/);
  $('#outerTraceDialog').close();
  state.outerStoreCart.set(row.drugCode, { ...row, drugType: '11', amount: 1 });
  fire('#outerDisposalForm', 'submit');
  assert.equal($('#outerConfirmDialog').open, false);
  state.outerStoreCart.set(row.drugCode, { ...row, drugType: '04', amount: 1 });
  $('#outerRemark').value = 'Fixture';
  fire('#outerDisposalForm', 'submit');
  assert.equal($('#outerConfirmDialog').open, true);
  silentSelect.value = '11';
  await fire('#confirmOuterDisposal', 'click');
  assert.equal(requests.length, 3);
  assert.equal($('#outerConfirmDialog').open, false);
});
