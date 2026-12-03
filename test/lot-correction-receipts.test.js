const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function fixture(outtype = '3') {
  const pcuCode = '11111';
  const header = { outno: 26, runno: 26, outtype, outdate: '2026-11-11', companyname: 'OPD' };
  const spec = { outNo: 26, runNo: 26, drugCode: 'P01', dateExpire: '2027-01-01',
    sourceLotNo: 'OLD', targetLotNo: 'NEW', packAmount: 5, reason: 'Fixture stock review' };
  const issues = [{ ...header, drugcode: spec.drugCode, dateexpire: spec.dateExpire,
    lotno: spec.sourceLotNo, lotamount: 2, packamount: 5 },
  { ...header, drugcode: 'OTHER', dateexpire: spec.dateExpire, lotno: 'B', lotamount: 1, packamount: 5 }];
  const receipt = (receiveno, fields = {}) => ({
    pcucode: pcuCode, receiveno, recievenoreal: '26', receivedate: header.outdate,
    companyname: header.companyname, ...fields,
  });
  const rowsFor = (h, quantity = 5) => [
    { ...h, drugcode: spec.drugCode, expiredate: spec.dateExpire, lotno: spec.sourceLotNo, amount: 10 },
    { ...h, drugcode: 'OTHER', expiredate: spec.dateExpire, lotno: 'B', amount: quantity },
  ];
  const receipts = [
    ...rowsFor(receipt(224, { receivedate: '2025-11-14' })),
    ...rowsFor(receipt(225), 6), // Same reference, date, destination and target line, but not the whole pair.
    ...rowsFor(receipt(471)),
  ];
  const calls = [], audits = [];
  let acquired = false;
  const state = {
    addDuplicate() { receipts.push(...rowsFor(receipt(472))); },
    dropPair() { receipts.find(r => r.receiveno === 471 && r.drugcode === 'OTHER').amount = 19; },
    afterCollisionCheck: null,
    rejectReceiptUpdate: false,
  };
  const db = { end: async () => {}, async query(sql, args) {
    const q = sql.replace(/\s+/g, ' ').trim();
    calls.push({ q, args, acquired });
    if (q.startsWith('SELECT GET_LOCK')) {
      assert.equal(q, 'SELECT GET_LOCK(?,10) acquired');
      assert.equal(args[0], 'jhcis_lot_correction_11111'); acquired = true; return [[{ acquired: 1 }]];
    }
    if (q.startsWith('SELECT RELEASE_LOCK')) {
      assert.equal(q, 'SELECT RELEASE_LOCK(?)');
      assert.equal(args[0], 'jhcis_lot_correction_11111'); acquired = false; return [[]];
    }
    if (q.includes('LEFT JOIN cdrug c')) return [issues.filter(r => r.drugcode === args[3]
      && r.dateexpire === args[4] && r.lotno === args[5] && r.packamount === args[6])];
    if (q.includes('FROM drugrepositorytaken h')) return [[
      { takenno: 7, date: '2026-11-08', lotno: 'NEW', quantity: 7 },
    ]];
    if (q.includes('movementDate')) assert.fail('Unexpected movement query');
    if (q.includes('h.outdate date')) return [issues.filter(r => r.drugcode === args[1]).map(r => ({
      outno: r.outno, runno: r.runno, date: r.outdate, lotno: r.lotno, quantity: r.lotamount,
    }))];
    if (q.includes('JOIN drugrepositoryoutdetail')) {
      assert.equal(args[0], pcuCode);
      return [issues.filter(r => r.outtype === '3' && args[1].includes(r.outno))];
    }
    if (q.includes('JOIN drugstorereceivedetail')) {
      return [receipts.filter(r => r.pcucode === args[0]
        && args[1].includes(r.recievenoreal) && args[2].includes(r.receivedate))];
    }
    if (q.startsWith('SELECT * FROM drugstorereceivedetail')) {
      assert.match(q, /pcucode=\? AND receiveno=\? AND drugcode=\? AND expiredate=\?/);
      return [receipts.filter(r => r.pcucode === args[0] && r.receiveno === args[1]
        && r.drugcode === args[2] && r.expiredate === args[3] && r.lotno === args[4])];
    }
    if (q.startsWith('SELECT COUNT(*) count FROM drugstorereceivedetail')) {
      assert.ok(acquired);
      const count = receipts.filter(r => r.receiveno === args[1] && r.drugcode === args[2] && r.lotno === args[3]).length;
      if (state.afterCollisionCheck) state.afterCollisionCheck();
      return [[{ count }]];
    }
    if (q.startsWith('UPDATE drugrepositoryoutdetail')) {
      assert.ok(acquired);
      const row = issues.find(r => r.outno === args[2] && r.runno === args[3] && r.drugcode === args[4]
        && r.dateexpire === args[5] && r.lotno === args[6]
        && (args.length === 7 || (r.packamount === args[7] && r.lotamount === args[8])));
      if (row) row.lotno = args[0];
      return [{ affectedRows: Number(Boolean(row)) }];
    }
    if (q.startsWith('UPDATE drugstorereceivedetail')) {
      assert.ok(acquired);
      const row = receipts.find(r => r.pcucode === args[1] && r.receiveno === args[2] && r.drugcode === args[3]
        && r.expiredate === args[4] && r.lotno === args[5] && r.amount === args[6]);
      if (row && !state.rejectReceiptUpdate) row.lotno = args[0];
      return [{ affectedRows: Number(Boolean(row) && !state.rejectReceiptUpdate) }];
    }
    assert.fail(q);
  } };
  function load(file, imports) {
    const mod = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../lib', file), 'utf8'), {
      module: mod, __dirname: path.join(__dirname, '../lib'),
      require: name => imports[name] ?? require(name),
    });
    return mod.exports;
  }
  const app = load('jhcis.js', { 'mysql2/promise': { createConnection: async () => db } });
  const lot = load('lot-correction.js', { './jhcis': app,
    fs: { mkdirSync() {}, appendFileSync(_file, json) { assert.ok(acquired); audits.push(JSON.parse(json)); } } });
  return {
    state, spec, calls, audits, issues, receipts,
    preview: () => lot.getLotCorrectionPreview({ pcuCode }, spec),
    write: () => lot.correctLotReference({ pcuCode }, spec),
    matched: async () => (await app.resolveIssueReceipts(db, pcuCode, [header])).get(
      JSON.stringify([pcuCode, header.outno, header.runno])),
  };
}

test('only the verified pair is changed; original keys and quantities still match after correction', async () => {
  const f = fixture();
  const preview = await f.preview();
  assert.equal(preview.pairedReceive.receiveNo, 471);
  assert.ok(!('raw' in preview));
  assert.equal(preview.options[0].eligible, true);
  const result = await f.write();
  assert.equal(result.pairedReceiveNo, 471);
  assert.equal(result.sourceAfter, 0);
  assert.equal(result.targetAfter, 5);
  assert.equal(f.issues[0].lotno, 'NEW');
  assert.deepEqual(f.receipts.filter(r => r.drugcode === 'P01').map(r =>
    [r.receiveno, r.lotno, r.amount, r.expiredate]),
  [[224, 'OLD', 10, f.spec.dateExpire], [225, 'OLD', 10, f.spec.dateExpire], [471, 'NEW', 10, f.spec.dateExpire]]);
  assert.deepEqual(f.audits.map(r => r.status), ['before_update', 'completed']);
  const lockedMatches = f.calls.filter(c => c.acquired && c.q.includes('JOIN drugstorereceivedetail'));
  assert.equal(lockedMatches.length, 2);
  assert.equal(f.calls.at(-1).q, 'SELECT RELEASE_LOCK(?)');
  assert.equal(await f.matched(), 471);
});

test('unresolved type 3 blocks preview and writes even when the requested line matches', async () => {
  const f = fixture();
  f.state.dropPair();
  await assert.rejects(f.preview(), /ไม่พบคู่ใบรับคลังย่อยที่ยืนยันได้/);
  await assert.rejects(f.write(), /ไม่พบคู่ใบรับคลังย่อยที่ยืนยันได้/);
  assert.deepEqual(f.audits, []);
  assert.ok(!f.calls.some(c => c.q.startsWith('UPDATE')));
});

test('a duplicate after a successful preview or during locked validation blocks before writing', async () => {
  for (const phase of ['after-preview', 'after-collision']) {
    const f = fixture();
    assert.equal((await f.preview()).pairedReceive.receiveNo, 471);
    if (phase === 'after-preview') f.state.addDuplicate();
    else f.state.afterCollisionCheck = () => f.state.addDuplicate();
    await assert.rejects(f.write(), /ไม่พบคู่ใบรับคลังย่อยที่ยืนยันได้/);
    assert.equal(f.calls.at(-1).q, 'SELECT RELEASE_LOCK(?)');
    assert.deepEqual(f.audits, []);
    assert.ok(!f.calls.some(c => c.q.startsWith('UPDATE')));
  }
});

test('types 1 and 2 never inspect or update receipts', async () => {
  for (const type of ['1', '2']) {
    const f = fixture(type);
    assert.equal((await f.preview()).pairedReceive, null);
    assert.equal((await f.write()).pairedReceiveNo, null);
    assert.ok(!f.calls.some(c => /drugstorereceive/.test(c.q)));
    assert.ok(f.receipts.filter(r => r.drugcode === 'P01').every(r => r.lotno === 'OLD'));
  }
});

test('failed conditional receipt update compensates the main issue and preserves audit semantics', async () => {
  const f = fixture();
  f.state.rejectReceiptUpdate = true;
  await assert.rejects(f.write(), /แก้ Lot ในใบรับคลังย่อยคู่กันไม่สำเร็จ/);
  assert.equal(f.issues[0].lotno, 'OLD');
  assert.equal(f.receipts.find(r => r.receiveno === 471 && r.drugcode === 'P01').lotno, 'OLD');
  assert.deepEqual(f.audits.map(r => r.status), ['before_update']);
  assert.equal(f.calls.filter(c => c.q.startsWith('UPDATE drugrepositoryoutdetail')).length, 2);
  assert.equal(f.calls.at(-1).q, 'SELECT RELEASE_LOCK(?)');
});
