const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('deletion preview and locked recheck use only scoped opening balances; shortages stay advisory', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../lib/jhcis.js'), 'utf8');
  const fixtures = [['MISSING', '22222', 100], ['NULL', '11111', null], ['ZERO', '11111', 0],
    ['PLUS', '11111', 4], ['MINUS', '11111', -3], ['MINUS', '22222', 100]];
  const codes = [...new Set(fixtures.map(([code]) => code))];
  const header = { outtype: '3', outno: 1, runno: 1, outdate: '2026-08-02', companyname: 'OPD' };
  const receipt = { receiveno: 9, recievenoreal: '1', receivedate: header.outdate, companyname: header.companyname };
  const details = codes.map(drugcode => ({ drugcode, lotno: 'L', dateexpire: '2027-01-01', lotamount: 1, packamount: 5 }));
  const receiveDetails = details.map(row => ({ ...row, expiredate: row.dateexpire, receiveno: 9, amount: 5 }));
  const calls = [];
  let lock = '';
  let audits = 0;
  const db = { end: async () => {}, async query(sql, args = []) {
    calls.push(sql);
    if (sql.startsWith('LOCK TABLES')) { lock = sql; return []; }
    if (sql === 'UNLOCK TABLES') { lock = ''; return []; }
    if (sql.includes('COUNT(*)')) return [[{ count: 0 }]];
    if (sql.startsWith('DELETE')) { assert.ok(lock); return []; }
    if (sql.includes('SELECT * FROM drugrepositoryout WHERE')) return [[header]];
    if (sql.includes('SELECT * FROM drugrepositoryoutdetail')) return [details];
    if (sql.includes('JOIN drugrepositoryoutdetail')) return [details.map(row => ({ ...header, ...row }))];
    if (sql.includes('JOIN drugstorereceivedetail')) return [receiveDetails.map(row => ({ ...receipt, ...row }))];
    if (sql.includes('SELECT * FROM drugstorereceive WHERE')) return [[receipt]];
    if (sql.includes('SELECT * FROM drugstorereceivedetail')) return [receiveDetails];
    if (sql.includes('FROM office')) return [[{ daydrugstore: '2026-08-01' }]];
    if (sql.includes('FROM cdrugremain')) {
      assert.match(sql, /FROM cdrugremain WHERE pcucode=\? AND drugcode IN/);
      assert.equal(args[0], '11111');
      if (lock) assert.match(lock, /\bcdrugremain READ\b/);
      return [fixtures.filter(([drug, pcu]) => pcu === args[0] && args.slice(1).includes(drug))
        .map(([drugcode, , amount]) => ({ drugcode, amount: amount ?? 0 }))];
    }
    if (sql.includes('FROM drugstorereceivedetail')) return [codes.map(drugcode => ({ drugcode, amount: 5 }))];
    if (/^\s*SELECT/.test(sql)) return [[]];
    assert.fail(sql);
  } };
  const mod = { exports: {} };
  const fakeFs = { mkdirSync() {}, appendFileSync() { audits++; } };
  vm.runInNewContext(source, { module: mod, __dirname: path.join(__dirname, '../lib'),
    require: id => id === 'mysql2/promise' ? { createConnection: async () => db } : id === 'fs' ? fakeFs : require(id) });
  const settings = { pcuCode: '11111' };
  const app = mod.exports;
  const plain = value => JSON.parse(JSON.stringify(value));
  const preview = await app.checkIssueDeletion(settings, 1, { runNo: 1 });
  assert.equal(preview.canDelete, true);
  assert.deepEqual(plain(preview.outerImpact.map(row => [row.drugCode, row.outerRemain, row.removeAmount])),
    [['MISSING', 5, 5], ['NULL', 5, 5], ['ZERO', 5, 5], ['PLUS', 9, 5], ['MINUS', 2, 5]]);
  assert.deepEqual(plain(preview.shortages), [{ drugCode: 'MINUS', outerRemain: 2, removeAmount: 5 }]);
  calls.length = 0;
  const dry = await app.deleteIssue(settings, 1, { runNo: 1, dryRun: true });
  assert.equal(dry.checkedOuterItems, 5);
  assert.match(calls[0], /^LOCK TABLES .*cdrugremain READ/);
  assert.ok(calls.some(sql => sql.includes('FROM cdrugremain')));
  assert.equal(calls.at(-1), 'UNLOCK TABLES');
  assert.equal(audits, 0);
  assert.ok(!calls.some(sql => sql.startsWith('DELETE')));
  const result = await app.deleteIssue(settings, 1, {
    runNo: 1, mode: 'item', drugCode: 'MINUS', dateExpire: '2027-01-01',
  });
  assert.equal(result.deletedOuterItems, 1);
  assert.equal(audits, 1);
});

function deletionFixture() {
  const source = fs.readFileSync(path.join(__dirname, '../lib/jhcis.js'), 'utf8');
  const pcuCode = '11111', date = '2026-11-11', expiry = '2027-03-01';
  const stableKey = (row) => [row.pcucode, row.outno, row.runno];
  let orders = [26, 27, 3, 11, 12].map(outno => ({
    pcucode: pcuCode, outno, runno: outno, outdate: date,
    outtype: outno === 11 ? '1' : outno === 12 ? '2' : '3',
    companyname: outno === 3 ? null : 'OPD',
  }));
  let issueLines = orders.flatMap(h => (h.outno === 26 ? ['A', 'B'] : ['A']).map(drugcode => ({
    pcucode: h.pcucode, outno: h.outno, runno: h.runno,
    drugcode, dateexpire: expiry, lotno: 'L', lotamount: 1, packamount: 5,
  })));
  let receipts = [[224, '26', '2025-11-14'], [225, '27', '2025-11-18'],
    [471, '26', date], [472, '27', date], [452, '3', date],
    [111, '11', date], [112, '12', date], [227, '26', date]].map(([receiveno, recievenoreal, receivedate]) => ({
    pcucode: pcuCode, receiveno, recievenoreal, receivedate,
    companyname: receiveno === 452 ? 'null' : 'OPD',
  }));
  let receiveLines = receipts.flatMap(h => (h.receiveno === 471 ? ['A', 'B'] : h.receiveno === 227 ? ['X'] : ['A']).map(drugcode => ({
    pcucode: pcuCode, receiveno: h.receiveno, drugcode, expiredate: expiry, lotno: 'L', amount: 5,
  })));
  const calls = [], writes = [], audits = [];
  let locked = false;
  const byIssue = (r, a) => r.pcucode === a[0] && r.outno === a[1] && r.runno === a[2];
  const byReceipt = (r, a) => r.pcucode === a[0] && r.receiveno === a[1];
  const tables = 'LOCK TABLES office READ,cdrugremain READ,visit READ,visitdrug READ,visitepi READ,visitfp READ, drugstoretoloan READ,drugrepositoryout WRITE,drugrepositoryoutdetail WRITE, drugstorereceive WRITE,drugstorereceivedetail WRITE';
  const db = { end: async () => {}, async query(sql, args = []) {
    const q = sql.replace(/\s+/g, ' ').trim();
    calls.push({ q, args, locked });
    if (q.startsWith('LOCK TABLES')) { assert.equal(q, tables); locked = true; return []; }
    if (q === 'UNLOCK TABLES') { locked = false; return []; }
    assert.equal(args[0], pcuCode, q);
    if (q.includes('JOIN drugrepositoryoutdetail')) {
      assert.match(q, /FROM drugrepositoryout JOIN drugrepositoryoutdetail ON /);
      return [orders.filter(h => h.outtype === '3' && args[1].includes(h.outno)).flatMap(h =>
        issueLines.filter(d => byIssue(d, stableKey(h))).map(d => ({ ...h, ...d })))];
    }
    if (q.includes('JOIN drugstorereceivedetail')) {
      assert.match(q, /FROM drugstorereceive JOIN drugstorereceivedetail ON /);
      return [receipts.filter(r => args[1].includes(r.recievenoreal) && args[2].includes(r.receivedate)).flatMap(r =>
        receiveLines.filter(d => byReceipt(d, [r.pcucode, r.receiveno])).map(d => ({ ...r, ...d })))];
    }
    if (q.startsWith('SELECT * FROM drugrepositoryout WHERE')) return [orders.filter(r => byIssue(r, args))];
    if (q.startsWith('SELECT * FROM drugrepositoryoutdetail WHERE')) return [issueLines.filter(r => byIssue(r, args))];
    if (q.startsWith('SELECT * FROM drugstorereceive WHERE')) {
      assert.match(q, /WHERE pcucode=\? AND receiveno=\?$/);
      return [receipts.filter(r => byReceipt(r, args))];
    }
    if (q.startsWith('SELECT * FROM drugstorereceivedetail WHERE')) {
      assert.match(q, /WHERE pcucode=\? AND receiveno=\? ORDER BY/);
      return [receiveLines.filter(r => byReceipt(r, args))];
    }
    if (q.startsWith('SELECT COUNT(*) count FROM drugstorereceivedetail')) {
      return [[{ count: receiveLines.filter(r => byReceipt(r, args)).length }]];
    }
    if (q.startsWith('SELECT COUNT(*) count FROM drugrepositoryoutdetail')) {
      return [[{ count: issueLines.filter(r => byIssue(r, args)).length }]];
    }
    if (q.startsWith('DELETE')) {
      assert.ok(locked); writes.push({ q, args });
      if (q.startsWith('DELETE FROM drugstorereceivedetail')) receiveLines = receiveLines.filter(
        r => !(byReceipt(r, args) && r.drugcode === args[2] && r.lotno === args[3]));
      else if (q.startsWith('DELETE FROM drugstorereceive')) receipts = receipts.filter(r => !byReceipt(r, args));
      else if (q.startsWith('DELETE FROM drugrepositoryoutdetail')) issueLines = issueLines.filter(
        r => !(byIssue(r, args) && r.drugcode === args[3] && r.dateexpire === args[4]));
      else if (q.startsWith('DELETE FROM drugrepositoryout')) orders = orders.filter(r => !byIssue(r, args));
      else assert.fail(q);
      return [];
    }
    if (q.includes('FROM office')) return [[{ daydrugstore: '2026-01-01' }]];
    if (q.includes('SUM(') || q.includes('FROM cdrugremain')) return [[]];
    assert.fail(q);
  } };
  const mod = { exports: {} };
  const fakeFs = { mkdirSync() {}, appendFileSync(_path, json) { audits.push(JSON.parse(json)); } };
  vm.runInNewContext(source, { module: mod, __dirname: path.join(__dirname, '../lib'),
    require: id => id === 'mysql2/promise' ? { createConnection: async () => db } : id === 'fs' ? fakeFs : require(id) });
  const { checkIssueDeletion, deleteIssue } = mod.exports;
  return {
    preview: (outno, spec = {}) => checkIssueDeletion({ pcuCode }, outno, { runNo: outno, ...spec }),
    remove: (outno, spec = {}) => deleteIssue({ pcuCode }, outno, { runNo: outno, ...spec }),
    addDuplicate() {
      receipts.push({ ...receipts.find(r => r.receiveno === 471), receiveno: 473 });
      receiveLines.push(...receiveLines.filter(r => r.receiveno === 471).map(r => ({ ...r, receiveno: 473 })));
    },
    stockRestored: (outno) => !issueLines.some(r => r.outno === outno),
    receiptIds: () => receipts.map(r => r.receiveno),
    receiptLines: (no) => receiveLines.filter(r => r.receiveno === no).map(r => r.drugcode),
    calls, writes, audits, expiry,
  };
}

test('whole deletion rechecks #26/#471 and #27/#472 under unchanged locks and leaves unrelated receipts intact', async () => {
  const f = deletionFixture();
  for (const [outNo, receiveNo, count] of [[26, 471, 2], [27, 472, 1]]) {
    assert.equal((await f.preview(outNo)).receiveItemCount, count);
    f.calls.length = 0;
    const result = await f.remove(outNo);
    assert.equal(result.deletedOuterItems, count);
    assert.equal(result.deletedHeader, true);
    assert.ok(f.stockRestored(outNo));
    assert.deepEqual(f.audits.at(-1).receiveHeaders.map(r => r.receiveno), [receiveNo]);
    assert.ok(f.calls.some(r => r.locked && r.q.includes('JOIN drugstorereceivedetail')));
    assert.equal(f.calls.at(-1).q, 'UNLOCK TABLES');
  }
  assert.deepEqual(f.receiptIds(), [224, 225, 452, 111, 112, 227]);
  assert.deepEqual(f.receiptLines(224), ['A']);
  assert.deepEqual(f.receiptLines(225), ['A']);
  assert.deepEqual(f.receiptLines(227), ['X']);
});

test('partial deletion leaves the verified headers and remaining lines until the final item', async () => {
  const f = deletionFixture();
  const spec = (drugCode) => ({ mode: 'item', drugCode, dateExpire: f.expiry });
  const preview = await f.preview(26, spec('A'));
  assert.equal(preview.willDeleteHeader, false);
  assert.equal(preview.receiveNo, 471);
  assert.equal(preview.receiveItemCount, 1);
  const first = await f.remove(26, spec('A'));
  assert.deepEqual([first.deletedItems, first.deletedOuterItems, first.deletedHeader], [1, 1, false]);
  assert.deepEqual(f.receiptLines(471), ['B']);
  assert.deepEqual(f.receiptLines(224), ['A']);
  const last = await f.remove(26, spec('B'));
  assert.equal(last.deletedHeader, true);
  assert.ok(!f.receiptIds().includes(471));
  assert.ok(f.stockRestored(26));
});

test('unresolved #3 and a duplicate introduced after preview block before writes or audit', async () => {
  const f = deletionFixture();
  for (const action of [f.preview, f.remove]) await assert.rejects(action(3), /ไม่พบคู่ใบรับคลังย่อยที่ยืนยันได้/);
  assert.equal((await f.preview(26)).canDelete, true);
  f.addDuplicate();
  for (const action of [f.preview, f.remove]) await assert.rejects(action(26), /ไม่พบคู่ใบรับคลังย่อยที่ยืนยันได้/);
  assert.equal(f.calls.at(-1).q, 'UNLOCK TABLES');
  assert.deepEqual(f.writes, []);
  assert.deepEqual(f.audits, []);
});

test('types 1 and 2 delete only main-warehouse records despite equal receipt references', async () => {
  const f = deletionFixture();
  for (const outNo of [11, 12]) {
    const preview = await f.preview(outNo);
    assert.equal(preview.receiveItemCount, 0);
    assert.equal(preview.receiveNo, null);
    const result = await f.remove(outNo);
    assert.equal(result.deletedOuterItems, 0);
    assert.ok(f.stockRestored(outNo));
  }
  assert.ok(!f.calls.some(r => /^(?:SELECT|DELETE).*\bdrugstorereceive(?:detail)?\b/.test(r.q)));
  assert.ok(f.receiptIds().includes(111) && f.receiptIds().includes(112));
});

const frontend = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const renderPreview = vm.runInNewContext(
  frontend.slice(frontend.indexOf('function renderIssueDeletePreview'), frontend.indexOf('async function prepareIssueDelete'))
    + '\nrenderIssueDeletePreview',
  { escapeHtml: (value) => String(value).replaceAll('<', '&lt;').replaceAll('>', '&gt;') },
);
const viewed = { header: { outno: 28, receiveno: 226 }, rows: [{ drugcode: 'P216', drugname: 'เจลว่านหางจระเข้' }] };
const preview = {
  itemCount: 1, receiveItemCount: 1, receiveNo: 473, willDeleteHeader: false,
  outerImpact: [{ drugCode: 'P216', outerRemain: 12, removeAmount: 3 }], shortages: [],
};

test('deletion preview separates document lines from returned stock and uses the receipt verified by the preview', () => {
  const html = renderPreview(preview, viewed);
  assert.match(html, /ลบ 1 รายการจากใบเบิก #28 และลบรายการรับที่ตรงกัน 1 รายการจากใบรับคลังย่อย #473/);
  assert.match(html, /P216 เจลว่านหางจระเข้.*คลังใหญ่ได้คืน 3 หน่วยย่อย · คลังย่อยคงเหลือจาก 12 เหลือ 9 หน่วยย่อย/);
  assert.doesNotMatch(html, /226|คำเตือน/);
});

test('deletion preview distinguishes whole documents, no receipt, and shortage warnings', () => {
  const deficit = { ...preview.outerImpact[0], outerRemain: 2 };
  const html = renderPreview({ ...preview, willDeleteHeader: true, outerImpact: [deficit], shortages: [deficit] }, viewed);
  assert.match(html, /ลบใบเบิก #28 ทั้งใบ.*และลบใบรับคลังย่อย #473 ทั้งใบ/);
  assert.match(html, /คงเหลือจาก 2 เหลือ -1 หน่วยย่อย/);
  assert.match(html, /คำเตือน:.*ติดลบ/);
  const noReceipt = renderPreview({ ...preview, receiveItemCount: 0, receiveNo: null, outerImpact: [] }, viewed);
  assert.match(noReceipt, /ยอดจะคืนเข้าคลังใหญ่อัตโนมัติ ไม่เปลี่ยนยอดคลังย่อย/);
  assert.doesNotMatch(noReceipt, /ใบรับคลังย่อย/);
});
