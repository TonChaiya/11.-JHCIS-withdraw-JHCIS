const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const XLSX = require('xlsx');
const { aggregateDispRows, allocateImportItem, normalizeCodeMapRows, readWorkbookRows } = require('../lib/invc');

const mapping = { working_code: '1000010', drugcode: 'P3', mapActive: '1', drugflag: '1', drugname: 'Test drug' };
const baseItem = { workingCodes: ['1000010'], qtySmall: 1000, sourceRows: [2], errors: [], mapping };

function lot(overrides = {}) {
  return {
    drugcode: 'P3', drugname: 'Test drug', dateexpire: '2027-01-01', lotno: 'L1',
    packamount: 1000, packunit: 'เม็ด', packunitname: 'เม็ด', lotunit: 'กล่อง',
    lotunitname: 'กล่อง', availableRemain: 10, isBlocked: false, ...overrides,
  };
}

test('reads the legacy disp_Import.xls and aggregates duplicate working codes', () => {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.json_to_sheet([
    { HOSP_CODE: 'BMS-A', QTY_DISP: 1, WORKING_CODE: '1000650' },
    { HOSP_CODE: 'BMS-B', QTY_DISP: 1, WORKING_CODE: '1000650' },
    { HOSP_CODE: 'BMS-C', QTY_DISP: 5, WORKING_CODE: '3000330' },
  ]);
  XLSX.utils.book_append_sheet(workbook, sheet, 'Sheet1');
  const input = XLSX.write(workbook, { type: 'buffer', bookType: 'xls' });
  const parsed = readWorkbookRows(input, ['QTY_DISP', 'WORKING_CODE']);
  const grouped = aggregateDispRows(parsed.rows);
  assert.equal(parsed.rows.length, 3);
  assert.equal(grouped.length, 2);
  const duplicate = grouped.find((row) => row.workingCode === '1000650');
  assert.equal(duplicate.qtySmall, 2);
  assert.equal(duplicate.sourceRows.length, 2);
});

test('ignores HostXP HOSP_CODE when grouping disp rows', () => {
  const grouped = aggregateDispRows([
    { HOSP_CODE: 'HOSTXP-A', QTY_DISP: 2, WORKING_CODE: '3000120' },
    { HOST_CODE: 'HOSTXP-B', QTY_DISP: 3, WORKING_CODE: '3000120' },
  ]);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].qtySmall, 5);
  assert.equal('hospitalCode' in grouped[0], false);
});

test('normalizes Unicode drug mappings and preserves identifiers as text', () => {
  const rows = normalizeCodeMapRows([{ WORKING_CODE: '0300010', DRUGCODE: 'P3', NAME: 'ยาทดสอบ UTF-8', ACTIVE: '1' }]);
  assert.deepEqual(rows[0], {
    workingCode: '0300010', drugCode: 'P3', name: 'ยาทดสอบ UTF-8', active: '1', rowNo: 2,
  });
});

test('rejects duplicate working codes in one mapping upload', () => {
  assert.throws(() => normalizeCodeMapRows([
    { WORKING_CODE: '1000010', DRUGCODE: 'P3' },
    { WORKING_CODE: '1000010', DRUGCODE: 'P6' },
  ]), /ซ้ำในไฟล์ mapping/);
});

test('flags a quantity that does not divide into a full JHCIS pack', () => {
  const result = allocateImportItem({ ...baseItem, qtySmall: 950 }, [lot()], '2026-08-07');
  assert.equal(result.status, 'NOT_DIVISIBLE');
  assert.equal(result.suggestedUpper, 1000);
});

test('blocks an imported item when its working code has no drug mapping', () => {
  const result = allocateImportItem({ ...baseItem, mapping: null }, [lot()], '2026-08-13');
  assert.equal(result.status, 'UNMAPPED');
  assert.equal(result.allocations.length, 0);
  assert.match(result.message, /ไม่พบ mapping/);
});

test('ignores packamount 1 when the drug has a packaged size greater than one', () => {
  const result = allocateImportItem(baseItem, [lot(), lot({ lotno: 'loose', packamount: 1, availableRemain: 1000 })], '2026-08-07');
  assert.equal(result.status, 'READY');
  assert.equal(result.packAmount, 1000);
  assert.equal(result.allocations[0].lotno, 'L1');
});

test('allocates full packs FEFO across lots with different expiry dates', () => {
  const result = allocateImportItem({ ...baseItem, qtySmall: 5000 }, [
    lot({ dateexpire: '2027-01-01', lotno: 'A', availableRemain: 3 }),
    lot({ dateexpire: '2028-01-01', lotno: 'B', availableRemain: 5 }),
  ], '2026-08-07');
  assert.equal(result.status, 'READY');
  assert.deepEqual(result.allocations.map((row) => row.quantityPacks), [3, 2]);
});

test('blocks stock that requires two lots with the same expiry date', () => {
  const result = allocateImportItem({ ...baseItem, qtySmall: 5000 }, [
    lot({ lotno: 'A', availableRemain: 3 }),
    lot({ lotno: 'B', availableRemain: 3 }),
  ], '2026-08-07');
  assert.equal(result.status, 'SAME_EXPIRY_LOT_CONFLICT');
});

test('allocates expired lots first, then nearest expiry, and flags only lots expired before the issue date', () => {
  const lots = [
    lot({ lotno: 'later', dateexpire: '2027-01-01', availableRemain: 5 }),
    lot({ lotno: 'expires-today', dateexpire: '2026-08-07', availableRemain: 1 }),
    lot({ lotno: 'expired-newer', dateexpire: '2026-08-01', availableRemain: 1 }),
    lot({ lotno: 'near', dateexpire: '2026-08-08', availableRemain: 1 }),
    lot({ lotno: 'expired-oldest', dateexpire: '2026-07-01', availableRemain: 1 }),
    lot({ lotno: 'already-used', dateexpire: '2025-01-01', isBlocked: true }),
    lot({ lotno: 'unknown-expiry', dateexpire: '0000-00-00' }),
    lot({ lotno: 'zero-stock', dateexpire: '2025-01-02', availableRemain: 0 }),
  ];
  const item = allocateImportItem({ ...baseItem, qtySmall: 5000 }, lots, '2026-08-07');
  assert.equal(item.status, 'READY');
  assert.deepEqual(item.allocations.map((r) => [r.lotno, r.isExpired]), [
    ['expired-oldest', true], ['expired-newer', true], ['expires-today', false], ['near', false], ['later', false],
  ]);
});

test('editing Excel preview quantities keeps expired-first allocation and red per-lot labels', () => {
  const item = allocateImportItem(baseItem, [
    lot({ lotno: 'near', dateexpire: '2026-08-08', availableRemain: 1 }),
    lot({ lotno: 'expired', dateexpire: '2026-07-01', availableRemain: 1 }),
  ], '2026-08-07');
  assert.equal(item.allocations[0].lotno, 'expired');
  const source = fs.readFileSync(path.join(__dirname, '../public/invc.js'), 'utf8');
  const helpers = source.slice(source.indexOf('function calculateInvcItem('), source.indexOf('function renderInvcPreview('));
  const ui = vm.runInNewContext(helpers + '\n({calculateInvcItem, renderInvcAllocation})', { escapeHtml: String });
  const recalculated = ui.calculateInvcItem({ ...item, qtySmall: 2000 });
  assert.deepEqual(Array.from(recalculated.allocations, (r) => r.lotno), ['expired', 'near']);
  assert.match(ui.renderInvcAllocation(recalculated.allocations[0]), /class="import-status blocked">หมดอายุ<\/span>/);
  assert.doesNotMatch(ui.renderInvcAllocation(recalculated.allocations[1]), /หมดอายุ/);
});
