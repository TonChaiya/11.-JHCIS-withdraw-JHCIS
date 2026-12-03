const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const pcu = '11111';
const date = '2026-11-11';
const issue = (outno, overrides = {}) => ({
  pcucode: pcu, outno, runno: outno, outdate: date, outtype: '3',
  companyname: 'OPD', realno: 'shared-reference', remark: '', ...overrides,
});
const outLine = (header, drugcode = 'DRUG-A', overrides = {}) => ({
  ...header, drugcode, lotno: 'LOT-A', dateexpire: '2027-01-01', lotamount: 2, packamount: 5, ...overrides,
});
const receipt = (receiveno, recievenoreal, overrides = {}) => ({
  pcucode: pcu, receiveno, recievenoreal, receivedate: date, receitype: '1', companyname: 'OPD', ...overrides,
});
const receiveLine = (header, drugcode = 'DRUG-A', overrides = {}) => ({
  ...header, drugcode, lotno: 'LOT-A', expiredate: '2027-01-01', amount: 10, ...overrides,
});
const omitPcu = ({ pcucode, ...row }) => row;
const json = (value) => JSON.parse(JSON.stringify(value));

function historyFixture(headers, outRows, receiveRows, visible = headers) {
  const source = fs.readFileSync(path.join(__dirname, '../lib/jhcis.js'), 'utf8');
  const mod = { exports: {} };
  const calls = [];
  const db = { end: async () => {}, async query(sql, args) {
    assert.match(sql, /^SELECT/);
    assert.equal(args[0], pcu);
    assert.doesNotMatch(sql, /MIN\s*\(.*receiveno/i);
    calls.push(sql);
    if (sql.includes('AS itemCount')) return [visible.map((h) => ({
      ...omitPcu(h), itemCount: outRows.filter((d) => d.outno === h.outno && d.runno === h.runno).length,
    }))];
    if (sql.includes('FROM drugrepositoryout o')) return [headers
      .filter((h) => h.pcucode === pcu && h.outno === args[1] && h.runno === args[2]).map(omitPcu)];
    if (sql.includes('LEFT JOIN cdrug c')) return [outRows
      .filter((r) => r.pcucode === pcu && r.outno === args[1] && r.runno === args[2])];
    if (sql.includes('JOIN drugrepositoryoutdetail')) {
      assert.match(sql, /ON drugrepositoryoutdetail\.pcucode=drugrepositoryout\.pcucode\s+AND drugrepositoryoutdetail\.outno=drugrepositoryout\.outno AND drugrepositoryoutdetail\.runno=drugrepositoryout\.runno/);
      assert.match(sql, /WHERE drugrepositoryout\.pcucode=\? AND drugrepositoryout\.outtype='3' AND drugrepositoryout\.outno IN \(\?\)/);
      return [outRows.filter((d) => d.pcucode === pcu && d.outtype === '3' && args[1].includes(d.outno))];
    }
    if (sql.includes('JOIN drugstorereceivedetail')) {
      assert.match(sql, /ON drugstorereceivedetail\.pcucode=drugstorereceive\.pcucode\s+AND drugstorereceivedetail\.receiveno=drugstorereceive\.receiveno/);
      assert.match(sql, /WHERE drugstorereceive\.pcucode=\? AND drugstorereceive\.recievenoreal IN \(\?\) AND drugstorereceive\.receivedate IN \(\?\)/);
      return [receiveRows.filter((r) => r.pcucode === pcu
        && args[1].includes(r.recievenoreal) && args[2].includes(r.receivedate))];
    }
    assert.fail(sql);
  } };
  vm.runInNewContext(source, {
    module: mod, __dirname: path.join(__dirname, '../lib'),
    require: (id) => id === 'mysql2/promise' ? { createConnection: async () => db } : require(id),
  });
  return {
    list: () => mod.exports.getRecentIssues({ pcuCode: pcu }),
    detail: (h) => mod.exports.getIssueDetails({ pcuCode: pcu }, h.outno, h.runno),
    calls,
  };
}

test('History list and detail agree on both confirmed pairs and leave #3 unresolved', async () => {
  const i26 = issue(26), i27 = issue(27), i3 = issue(3, { companyname: null });
  const old26 = receipt(224, '26', { receivedate: '2025-11-14' });
  const old27 = receipt(225, '27', { receitype: '0', receivedate: '2025-11-18' });
  const r471 = receipt(471, '26'), r472 = receipt(472, '27');
  const r452 = receipt(452, '3', { companyname: 'null' });
  const fixtures = historyFixture(
    [i26, i27, i3],
    [outLine(i26), outLine(i26, 'DRUG-B'), outLine(i27), outLine(i3)],
    [receiveLine(old26), receiveLine(old27), receiveLine(r471, 'DRUG-B'),
      receiveLine(r471), receiveLine(r472), receiveLine(r452)],
  );
  assert.deepEqual(json((await fixtures.list()).map((h) => h.receiveno)), [471, 472, null]);
  assert.equal(fixtures.calls.length, 3, 'list reads candidates in batches');
  for (const [h, receiveNo] of [[i26, 471], [i27, 472], [i3, null]]) {
    const result = await fixtures.detail(h);
    assert.equal(result.header.receiveno, receiveNo);
    assert.equal(result.rows[0].totalSmallUnits, 10);
  }
});

test('non-transfer issues never read or associate receipts', async () => {
  const a = issue(10, { outtype: '1' }), b = issue(11, { outtype: '2' });
  const f = historyFixture([a, b], [outLine(a), outLine(b)], [receiveLine(receipt(99, '10'))]);
  assert.deepEqual(json((await f.list()).map((h) => h.receiveno)), [null, null]);
  assert.equal((await f.detail(a)).header.receiveno, null);
  assert.equal((await f.detail(b)).header.receiveno, null);
  assert.equal(f.calls.length, 5, 'no pairing queries');
});

test('wrong PCU, reference, date, destination, lines or converted quantity do not match', async () => {
  const h = issue(26), ref = receipt(471, '26');
  const wrongCandidates = [
    [receiveLine({ ...ref, pcucode: '22222' })],
    [receiveLine({ ...ref, recievenoreal: '026' })],
    [receiveLine({ ...ref, receivedate: '2026-11-12' })],
    [receiveLine({ ...ref, companyname: 'Other' })],
    [receiveLine(ref, 'OTHER')],
    [receiveLine(ref, 'DRUG-A', { lotno: 'OTHER' })],
    [receiveLine(ref, 'DRUG-A', { expiredate: '2027-01-02' })],
    [receiveLine(ref, 'DRUG-A', { amount: 2 })],
    [receiveLine(ref), receiveLine(ref, 'EXTRA')],
  ];
  for (const lines of wrongCandidates) {
    const f = historyFixture([h], [outLine(h)], lines);
    assert.equal((await f.list())[0].receiveno, null);
  }
  const short = historyFixture([h], [outLine(h), outLine(h, 'DRUG-B')], [receiveLine(ref)]);
  assert.equal((await short.detail(h)).header.receiveno, null);
});

test('multiple matching receipts or competing issue runs are unresolved', async () => {
  const h = issue(26), otherRun = issue(26, { runno: 66 });
  const r = receiveLine(receipt(471, '26'));
  const duplicates = historyFixture([h], [outLine(h)], [r, receiveLine(receipt(473, '26'))]);
  assert.equal((await duplicates.detail(h)).header.receiveno, null);
  const competing = historyFixture([h, otherRun], [outLine(h), outLine(otherRun)], [r], [h]);
  assert.equal((await competing.list())[0].receiveno, null);
  const distinct = historyFixture([h, otherRun], [outLine(h), outLine(otherRun, 'OTHER')], [r], [h]);
  assert.equal((await distinct.detail(h)).header.receiveno, 471);
});

test('History labels unresolved type-3 receipts without changing the existing layout', () => {
  const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
  const label = vm.runInNewContext(source.match(/function historyReceiptLabel\(issue\) \{[\s\S]*?\n\}/)[0] + '\nhistoryReceiptLabel');
  assert.equal(label({ outtype: '3', receiveno: null }), 'ไม่พบคู่ใบรับที่ยืนยันได้');
  assert.equal(label({ outtype: '3', receiveno: 471 }), 471);
  assert.equal(label({ outtype: '1', receiveno: null }), '-');
  assert.match(source, /escapeHtml\(historyReceiptLabel\(row\)\)/);
  assert.match(source, /escapeHtml\(historyReceiptLabel\(h\)\)/);
});
