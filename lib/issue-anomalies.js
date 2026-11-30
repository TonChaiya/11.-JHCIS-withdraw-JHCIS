const { connect } = require('./jhcis');

function lotKey(row) {
  return [
    String(row.drugcode || row.drugCode || '').trim(),
    String(row.dateexpire || row.dateExpire || '').slice(0, 10),
    String(row.lotno || row.lotNo || '').trim(),
    Number(row.packamount || row.packAmount || 1),
  ].join('|');
}

function normalizeMovementRows(receivedRows, issuedRows) {
  const groups = new Map();
  for (const row of receivedRows) {
    const key = lotKey(row);
    if (!groups.has(key)) groups.set(key, { key, received: [], issued: [] });
    groups.get(key).received.push({ ...row, movementDate: String(row.movementDate).slice(0, 10), quantity: Number(row.quantity || row.lotamount || 0) });
  }
  for (const row of issuedRows) {
    const key = lotKey(row);
    if (!groups.has(key)) groups.set(key, { key, received: [], issued: [] });
    groups.get(key).issued.push({ ...row, movementDate: String(row.movementDate).slice(0, 10), quantity: Number(row.quantity || row.lotamount || 0), runno: Number(row.runno), outno: Number(row.outno) });
  }
  return groups;
}

function analyzeMovements(receivedRows, issuedRows) {
  const groups = normalizeMovementRows(receivedRows, issuedRows);
  const backdatedRows = [];
  const negativeLots = [];

  for (const group of groups.values()) {
    const totalReceived = group.received.reduce((sum, row) => sum + row.quantity, 0);
    const totalIssued = group.issued.reduce((sum, row) => sum + row.quantity, 0);
    const currentBalance = totalReceived - totalIssued;
    const sample = group.issued[0] || group.received[0] || {};
    if (currentBalance < 0) {
      negativeLots.push({
        key: group.key,
        drugCode: String(sample.drugcode || '').trim(), drugName: String(sample.drugname || sample.drugcode || '').trim(),
        dateExpire: String(sample.dateexpire || '').slice(0, 10), lotNo: String(sample.lotno || '').trim(),
        packAmount: Number(sample.packamount || 1), lotUnit: String(sample.lotunit || '').trim(),
        totalReceived, totalIssued, currentBalance,
      });
    }

    for (const candidate of group.issued) {
      const priorIssues = group.issued.filter((row) => row.runno < candidate.runno);
      const priorFutureIssues = priorIssues.filter((row) => row.movementDate > candidate.movementDate);
      if (!priorFutureIssues.length) continue;
      const historicalReceived = group.received.filter((row) => row.movementDate <= candidate.movementDate)
        .reduce((sum, row) => sum + row.quantity, 0);
      const historicalPriorIssued = priorIssues.filter((row) => row.movementDate <= candidate.movementDate)
        .reduce((sum, row) => sum + row.quantity, 0);
      const balanceAtSelectedDate = historicalReceived - historicalPriorIssued;
      const balanceAfterPriorDocuments = totalReceived - priorIssues.reduce((sum, row) => sum + row.quantity, 0);
      const safeQuantity = Math.max(0, Math.min(balanceAtSelectedDate, balanceAfterPriorDocuments));
      if (candidate.quantity <= safeQuantity) continue;
      backdatedRows.push({
        key: `${candidate.outno}|${candidate.runno}|${group.key}`,
        lotKey: group.key,
        outNo: candidate.outno, runNo: candidate.runno, outDate: candidate.movementDate,
        realNo: String(candidate.realno || '').trim(), companyName: String(candidate.companyname || '').trim(),
        remark: String(candidate.headerRemark || '').trim(), outType: String(candidate.outtype || ''),
        drugCode: String(candidate.drugcode || '').trim(), drugName: String(candidate.drugname || candidate.drugcode || '').trim(),
        dateExpire: String(candidate.dateexpire || '').slice(0, 10), lotNo: String(candidate.lotno || '').trim(),
        packAmount: Number(candidate.packamount || 1), lotUnit: String(candidate.lotunit || '').trim(),
        quantity: candidate.quantity, storedRemain: Number(candidate.remain || 0),
        balanceAtSelectedDate, balanceAfterPriorDocuments, safeQuantity,
        excessQuantity: candidate.quantity - safeQuantity,
        sourceHint: Number(candidate.webSignature) === 1 ? 'web_confirmed' : 'jhcis_likely',
        conflictingDocuments: priorFutureIssues.map((row) => ({
          outNo: row.outno, runNo: row.runno, outDate: row.movementDate,
          realNo: String(row.realno || '').trim(), quantity: row.quantity,
        })),
      });
    }
  }

  backdatedRows.sort((a, b) => b.runNo - a.runNo || a.drugName.localeCompare(b.drugName, 'th'));
  negativeLots.sort((a, b) => a.currentBalance - b.currentBalance || a.drugName.localeCompare(b.drugName, 'th'));
  const documentCount = new Set(backdatedRows.map((row) => `${row.outNo}|${row.runNo}`)).size;
  return { backdatedRows, negativeLots, summary: { backdatedRows: backdatedRows.length, backdatedDocuments: documentCount, negativeLots: negativeLots.length } };
}

async function loadMovements(db, settings) {
  const [received] = await db.query(
    `SELECT h.takenno,h.takendate movementDate,d.drugcode,d.dateexpire,d.lotno,d.packamount,d.lotamount quantity,
            d.lotunit,d.packunit,d.lotprice,c.drugname,h.realno,h.companyname,h.remark headerRemark
       FROM drugrepositorytakendetail d
       JOIN drugrepositorytaken h ON h.pcucode=d.pcucode AND h.takenno=d.takenno
       LEFT JOIN cdrug c ON c.drugcode=d.drugcode
      WHERE d.pcucode=?`,
    [settings.pcuCode],
  );
  const [issued] = await db.query(
    `SELECT h.outno,h.runno,h.outtype,h.outdate movementDate,h.realno,h.companyname,h.remark headerRemark,
            d.drugcode,d.dateexpire,d.lotno,d.packamount,d.lotamount quantity,d.lotunit,d.packunit,d.lotprice,d.remain,
            c.drugname,
            EXISTS(SELECT 1 FROM drugstorereceive r
                   JOIN drugstorereceivedetail rd ON rd.pcucode=r.pcucode AND rd.receiveno=r.receiveno
                  WHERE r.pcucode=h.pcucode AND r.recievenoreal=CAST(h.outno AS CHAR)
                    AND rd.drugcode=d.drugcode AND rd.expiredate=d.dateexpire
                    AND TRIM(COALESCE(rd.lotno,''))=TRIM(COALESCE(d.lotno,''))
                    AND rd.remark LIKE CONCAT('รับจากคลังยาใน ใบเบิก ',h.outno,' หน่วย%')) webSignature
       FROM drugrepositoryoutdetail d
       JOIN drugrepositoryout h ON h.pcucode=d.pcucode AND h.outno=d.outno AND h.runno=d.runno
       LEFT JOIN cdrug c ON c.drugcode=d.drugcode
      WHERE d.pcucode=?`,
    [settings.pcuCode],
  );
  return { received, issued };
}

async function getIssueAnomalyReport(settings) {
  const db = await connect(settings);
  try {
    const { received, issued } = await loadMovements(db, settings);
    const result = analyzeMovements(received, issued);
    return { generatedAt: new Date().toISOString(), method: 'read-only heuristic v1', ...result };
  } finally { await db.end(); }
}

function validateLotFilters(input = {}) {
  const value = {
    drugCode: String(input.drugCode || '').trim(), dateExpire: String(input.dateExpire || '').trim(),
    lotNo: String(input.lotNo || '').trim(), packAmount: Number(input.packAmount),
  };
  if (!value.drugCode || !/^\d{4}-\d{2}-\d{2}$/.test(value.dateExpire)
    || !Number.isInteger(value.packAmount) || value.packAmount <= 0) throw new Error('ข้อมูลล็อตไม่ถูกต้อง');
  return value;
}

async function getIssueAnomalyTimeline(settings, input) {
  const filters = validateLotFilters(input);
  const db = await connect(settings);
  try {
    const { received, issued } = await loadMovements(db, settings);
    const key = lotKey({ drugcode: filters.drugCode, dateexpire: filters.dateExpire, lotno: filters.lotNo, packamount: filters.packAmount });
    const groups = normalizeMovementRows(received, issued);
    const group = groups.get(key);
    if (!group) throw new Error('ไม่พบประวัติของล็อตนี้');
    const events = [
      ...group.received.map((row) => ({ type: 'IN', date: row.movementDate, documentNo: Number(row.takenno), realNo: row.realno, companyName: row.companyname, quantity: row.quantity })),
      ...group.issued.map((row) => ({ type: 'OUT', date: row.movementDate, documentNo: row.outno, runNo: row.runno, realNo: row.realno, companyName: row.companyname, quantity: -row.quantity, storedRemain: Number(row.remain || 0), sourceHint: Number(row.webSignature) === 1 ? 'web_confirmed' : 'unknown' })),
    ].sort((a, b) => {
      const dateOrder = String(a.date).localeCompare(String(b.date));
      if (dateOrder) return dateOrder;
      if (a.type !== b.type) return a.type === 'IN' ? -1 : 1;
      return Number(a.runNo || a.documentNo) - Number(b.runNo || b.documentNo);
    });
    let balance = 0;
    events.forEach((event) => { balance += Number(event.quantity); event.runningBalance = balance; event.negativeTransition = balance < 0 && balance - Number(event.quantity) >= 0; });
    const sample = group.issued[0] || group.received[0];
    return {
      lot: { ...filters, drugName: String(sample.drugname || filters.drugCode), lotUnit: String(sample.lotunit || '') },
      totalReceived: group.received.reduce((sum, row) => sum + row.quantity, 0),
      totalIssued: group.issued.reduce((sum, row) => sum + row.quantity, 0), balance, events,
    };
  } finally { await db.end(); }
}

module.exports = { analyzeMovements, getIssueAnomalyReport, getIssueAnomalyTimeline, lotKey, validateLotFilters };
