const { connect } = require('./jhcis');

const OUTER_DRUG_TYPES = new Set(['01', '03', '04', '10', '11']);
const TARGET_DRUG_FLAG = '1';

function requireOuterDrugType(drugType) {
  if (typeof drugType !== 'string' || !OUTER_DRUG_TYPES.has(drugType)) {
    throw new Error('กรุณาเลือกประเภทยาเพียงหนึ่งประเภท: 01, 03, 04, 10 หรือ 11');
  }
  return drugType;
}

function todayBangkok() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
}

function normalizeDate(value, fallback, label) {
  const date = String(value || fallback || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
    throw new Error(`${label}ไม่ถูกต้อง`);
  }
  return date;
}

function validateReportRange(input = {}, cutoff = '1900-01-01') {
  const today = todayBangkok();
  const defaultStart = `${today.slice(0, 7)}-01`;
  const requestedStart = normalizeDate(input.startDate, defaultStart, 'วันที่เริ่มต้น');
  const endDate = normalizeDate(input.endDate, today, 'วันที่สิ้นสุด');
  if (requestedStart > endDate) throw new Error('วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด');
  if (endDate > today) throw new Error('วันที่สิ้นสุดห้ามเป็นวันในอนาคต');
  if (endDate < cutoff) throw new Error(`วันที่สิ้นสุดต้องไม่ก่อนวันเริ่มระบบคลังย่อย ${cutoff}`);
  return { startDate: requestedStart < cutoff ? cutoff : requestedStart, endDate, cutoff, today };
}

function validateDisposalRequest(input = {}) {
  const drugType = requireOuterDrugType(input.drugType);
  const disposalDate = normalizeDate(input.disposalDate, todayBangkok(), 'วันที่จำหน่าย');
  if (disposalDate > todayBangkok()) throw new Error('วันที่จำหน่ายห้ามเป็นวันในอนาคต');
  const realNo = String(input.realNo || '').trim();
  const remark = String(input.remark || '').trim();
  if (realNo.length > 20) throw new Error('เลขที่เอกสารต้องไม่เกิน 20 ตัวอักษร');
  if (!remark) throw new Error('กรุณาระบุวัตถุประสงค์หรือหมายเหตุการจำหน่าย');
  if (remark.length > 100) throw new Error('หมายเหตุต้องไม่เกิน 100 ตัวอักษร');
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 100) {
    throw new Error('กรุณาเลือกรายการจำหน่าย 1-100 รายการ');
  }
  const seen = new Set();
  const items = input.items.map((item) => {
    const drugCode = String(item.drugCode || '').trim();
    const amount = Number(item.amount);
    if (!drugCode) throw new Error('พบรายการที่ไม่มีรหัสยา');
    if (seen.has(drugCode)) throw new Error(`รหัส ${drugCode} ซ้ำในรายการจำหน่าย`);
    if (!Number.isInteger(amount) || amount <= 0) throw new Error(`จำนวนจำหน่ายของ ${drugCode} ต้องเป็นจำนวนเต็มมากกว่า 0`);
    seen.add(drugCode);
    return { drugCode, amount };
  });
  return { drugType, disposalDate, realNo, remark, items };
}

function blankComponents() {
  return { received: 0, visit: 0, vaccine: 0, fp: 0, pregnancy: 0, loan: 0 };
}

function netOf(parts) {
  return Number(parts.received) - Number(parts.visit) - Number(parts.vaccine)
    - Number(parts.fp) - Number(parts.pregnancy) - Number(parts.loan);
}

function calculateOuterRow(row) {
  const openingBalance = Number(row.startAmount || 0) + netOf(row.opening);
  const periodNet = netOf(row.period);
  const closingBalance = openingBalance + periodNet;
  const currentBalance = Number(row.startAmount || 0) + netOf(row.current);
  return {
    drugCode: row.drugCode,
    drugType: row.drugType,
    drugName: row.drugName,
    unitName: row.unitName || 'หน่วย',
    openingBalance,
    ...row.period,
    periodNet,
    closingBalance,
    currentBalance,
    openingBalanceMissing: Boolean(row.openingBalanceMissing),
    availableToDispose: row.openingBalanceMissing ? 0 : Math.max(0, Math.min(closingBalance, currentBalance)),
    loanToEnd: Number(row.opening.loan) + Number(row.period.loan),
    loanToCurrent: Number(row.current.loan),
  };
}

function addAggregate(targets, rows, field) {
  rows.forEach((row) => {
    const target = targets.get(String(row.drugcode || '').trim());
    if (!target) return;
    target.opening[field] = Number(row.opening || 0);
    target.period[field] = Number(row.period || 0);
    target.current[field] = Number(row.current || 0);
  });
}

function aggregateSql(dateExpression, amountExpression, fromSql, extraWhere = '') {
  return `SELECT c.drugcode,
      COALESCE(SUM(CASE WHEN ${dateExpression}>=? AND ${dateExpression}<? THEN ${amountExpression} ELSE 0 END),0) opening,
      COALESCE(SUM(CASE WHEN ${dateExpression}>=? AND ${dateExpression}<=? THEN ${amountExpression} ELSE 0 END),0) period,
      COALESCE(SUM(CASE WHEN ${dateExpression}>=? AND ${dateExpression}<=? THEN ${amountExpression} ELSE 0 END),0) current
    ${fromSql}
    JOIN cdrug c ON c.drugcode=source.drugcode
   WHERE source.pcucode=? AND c.drugtype=? AND c.drugflag=? ${extraWhere}
   GROUP BY c.drugcode`;
}

function aggregateParams(range, pcuCode, drugType) {
  return [range.cutoff, range.startDate, range.startDate, range.endDate, range.cutoff, range.today, pcuCode, drugType, TARGET_DRUG_FLAG];
}

async function loadOuterStoreReport(db, settings, input, drugType) {
  const [[office]] = await db.query('SELECT daydrugstore FROM office WHERE offid=?', [settings.pcuCode]);
  const cutoff = office?.daydrugstore || '1900-01-01';
  const range = validateReportRange(input, cutoff);
  const [drugs] = await db.query(
    `SELECT c.drugcode,c.drugname,c.drugtype,COALESCE(r.remain,0) startAmount,
            r.drugcode IS NULL openingBalanceMissing,
            COALESCE(NULLIF(TRIM(u.unitsellname),''),NULLIF(TRIM(c.unitsell),''),'หน่วย') unitname
       FROM cdrug c
       LEFT JOIN cdrugremain r ON r.pcucode=? AND r.drugcode=c.drugcode
       LEFT JOIN cdrugunitsell u ON u.unitsellcode=c.unitsell
      WHERE c.drugtype=? AND c.drugflag=?
      ORDER BY c.drugname,c.drugcode`,
    [settings.pcuCode, drugType, TARGET_DRUG_FLAG],
  );
  const targets = new Map(drugs.map((drug) => [String(drug.drugcode).trim(), {
    drugCode: String(drug.drugcode).trim(), drugName: String(drug.drugname || '').trim(),
    drugType: String(drug.drugtype).trim(),
    unitName: String(drug.unitname || 'หน่วย').trim(), startAmount: Number(drug.startAmount ?? 0),
    openingBalanceMissing: Boolean(Number(drug.openingBalanceMissing)),
    opening: blankComponents(), period: blankComponents(), current: blankComponents(),
  }]));

  const queries = [
    ['received', aggregateSql('source.movementdate', 'source.amount', `FROM (
       SELECT d.pcucode,d.drugcode,h.receivedate movementdate,d.amount
         FROM drugstorereceivedetail d JOIN drugstorereceive h
           ON h.pcucode=d.pcucode AND h.receiveno=d.receiveno
     ) source`)],
    ['visit', aggregateSql('source.movementdate', 'source.amount', `FROM (
       SELECT d.pcucode,d.drugcode,v.visitdate movementdate,d.unit amount,v.flagservice
         FROM visitdrug d JOIN visit v ON v.pcucode=d.pcucode AND v.visitno=d.visitno
     ) source`, `AND (source.flagservice<'04' OR source.flagservice IS NULL OR LENGTH(TRIM(source.flagservice))=0)`) ],
    ['vaccine', aggregateSql('source.movementdate', 'source.amount', `FROM (
       SELECT e.pcucode,e.vaccinecode drugcode,v.visitdate movementdate,
              CASE WHEN e.vaccinecode IN ('RB12','RB22','RB32','RB42','RB52') THEN 0.2 ELSE 1 END amount,
              v.flagservice
         FROM visitepi e JOIN visit v ON v.pcucode=e.pcucode AND v.visitno=e.visitno
     ) source`, `AND (source.flagservice<'04' OR source.flagservice IS NULL OR LENGTH(TRIM(source.flagservice))=0)`) ],
    ['fp', aggregateSql('source.movementdate', 'source.amount', `FROM (
       SELECT f.pcucode,f.fpcode drugcode,v.visitdate movementdate,f.unit amount,v.flagservice
         FROM visitfp f JOIN visit v ON v.pcucode=f.pcucode AND v.visitno=f.visitno
        WHERE COALESCE(f.fpcode,'')<>''
     ) source`, `AND (source.flagservice<'04' OR source.flagservice IS NULL OR LENGTH(TRIM(source.flagservice))=0)`) ],
    ['pregnancy', aggregateSql('source.movementdate', 'source.amount', `FROM (
       SELECT f.pcucode,f.pregtest drugcode,v.visitdate movementdate,f.pregtestunit amount,v.flagservice
         FROM visitfp f JOIN visit v ON v.pcucode=f.pcucode AND v.visitno=f.visitno
        WHERE COALESCE(f.pregtest,'')<>''
     ) source`, `AND (source.flagservice<'04' OR source.flagservice IS NULL OR LENGTH(TRIM(source.flagservice))=0)`) ],
    ['loan', aggregateSql('source.movementdate', 'source.amount', `FROM (
       SELECT l.pcucode,l.drugcode,l.datetoloan movementdate,
              CASE WHEN l.loantype='2' THEN -l.amount ELSE l.amount END amount
         FROM drugstoretoloan l
     ) source`)],
  ];
  for (const [field, sql] of queries) {
    const [rows] = await db.query(sql, aggregateParams(range, settings.pcuCode, drugType));
    addAggregate(targets, rows, field);
  }
  const rows = [...targets.values()].map(calculateOuterRow)
    .sort((a, b) => a.closingBalance - b.closingBalance || a.drugName.localeCompare(b.drugName, 'th'));
  return {
    ...range,
    filters: { drugType, drugFlag: TARGET_DRUG_FLAG },
    summary: {
      total: rows.length,
      positive: rows.filter((row) => row.closingBalance > 0).length,
      zero: rows.filter((row) => row.closingBalance === 0).length,
      negative: rows.filter((row) => row.closingBalance < 0).length,
    },
    rows,
  };
}

async function getOuterStoreReport(settings, input = {}) {
  const drugType = requireOuterDrugType(input.drugType);
  const db = await connect(settings);
  try { return await loadOuterStoreReport(db, settings, input, drugType); }
  finally { await db.end(); }
}

function eventSort(left, right) {
  const priority = { OPENING: 0, RECEIVE: 1, LOAN_RETURN: 2, VISIT: 3, VACCINE: 4, FP: 5, PREGNANCY: 6, LOAN_OUT: 7 };
  return String(left.date).localeCompare(String(right.date))
    || (priority[left.type] ?? 99) - (priority[right.type] ?? 99)
    || String(left.documentNo || '').localeCompare(String(right.documentNo || ''), 'th', { numeric: true });
}

async function getOuterStoreTrace(settings, drugCodeValue, input = {}) {
  const drugType = requireOuterDrugType(input.drugType);
  const drugCode = String(drugCodeValue || '').trim();
  const db = await connect(settings);
  try {
    const [[drug]] = await db.query(
      `SELECT c.drugcode,c.drugname,c.drugtype,c.drugflag,COALESCE(r.remain,0) startAmount
         FROM cdrug c LEFT JOIN cdrugremain r ON r.pcucode=? AND r.drugcode=c.drugcode
        WHERE c.drugcode=? AND c.drugtype=? AND c.drugflag=? LIMIT 1`,
      [settings.pcuCode, drugCode, drugType, TARGET_DRUG_FLAG],
    );
    if (!drug || String(drug.drugtype).trim() !== drugType) throw new Error(`ไม่พบรหัส ${drugCode} ที่เปิดใช้งานในประเภท ${drugType}`);
    const report = await loadOuterStoreReport(db, settings, input, drugType);
    const row = report.rows.find((item) => item.drugCode === drugCode);
    if (!row || row.drugType !== drugType) throw new Error(`ไม่พบรหัส ${drugCode} ที่เปิดใช้งานในประเภท ${drugType}`);
    const events = [];
    if (Number(drug.startAmount)) events.push({ type: 'OPENING', date: report.cutoff, amount: Number(drug.startAmount), documentNo: 'ยอดตั้งต้น', detail: 'cdrugremain.remain' });
    const [receives] = await db.query(
      `SELECT h.receivedate date,h.receiveno documentNo,h.recievenoreal realNo,d.amount,
              d.lotno,d.expiredate,d.remark
         FROM drugstorereceivedetail d JOIN drugstorereceive h
           ON h.pcucode=d.pcucode AND h.receiveno=d.receiveno
        WHERE d.pcucode=? AND d.drugcode=? AND h.receivedate>=? AND h.receivedate<=?`,
      [settings.pcuCode, drugCode, report.cutoff, report.endDate],
    );
    receives.forEach((item) => events.push({ type: 'RECEIVE', ...item, amount: Number(item.amount || 0) }));
    const [visits] = await db.query(
      `SELECT v.visitdate date,v.visitno documentNo,v.pid,
              CONCAT(COALESCE(p.prename,''),COALESCE(p.fname,''),' ',COALESCE(p.lname,'')) patientName,
              d.unit amount,d.clinic,d.doctor1,d.dateupdate,v.flagservice
         FROM visitdrug d JOIN visit v ON v.pcucode=d.pcucode AND v.visitno=d.visitno
         LEFT JOIN person p ON p.pcucodeperson=v.pcucodeperson AND p.pid=v.pid
        WHERE d.pcucode=? AND d.drugcode=? AND v.visitdate>=? AND v.visitdate<=?
          AND (v.flagservice<'04' OR v.flagservice IS NULL OR LENGTH(TRIM(v.flagservice))=0)`,
      [settings.pcuCode, drugCode, report.cutoff, report.endDate],
    );
    visits.forEach((item) => events.push({ type: 'VISIT', ...item, amount: -Number(item.amount || 0) }));
    const [loans] = await db.query(
      `SELECT datetoloan date,loanno documentNo,loannoreal realNo,loantype,amount,loanhospital,remark
         FROM drugstoretoloan
        WHERE pcucode=? AND drugcode=? AND datetoloan>=? AND datetoloan<=?`,
      [settings.pcuCode, drugCode, report.cutoff, report.endDate],
    );
    loans.forEach((item) => events.push({
      type: String(item.loantype) === '2' ? 'LOAN_RETURN' : 'LOAN_OUT',
      ...item, amount: (String(item.loantype) === '2' ? 1 : -1) * Number(item.amount || 0),
    }));
    const [vaccines] = await db.query(
      `SELECT v.visitdate date,v.visitno documentNo,v.pid,
              CONCAT(COALESCE(p.prename,''),COALESCE(p.fname,''),' ',COALESCE(p.lname,'')) patientName,
              CASE WHEN e.vaccinecode IN ('RB12','RB22','RB32','RB42','RB52') THEN 0.2 ELSE 1 END amount,
              v.flagservice
         FROM visitepi e JOIN visit v ON v.pcucode=e.pcucode AND v.visitno=e.visitno
         LEFT JOIN person p ON p.pcucodeperson=v.pcucodeperson AND p.pid=v.pid
        WHERE e.pcucode=? AND e.vaccinecode=? AND v.visitdate>=? AND v.visitdate<=?
          AND (v.flagservice<'04' OR v.flagservice IS NULL OR LENGTH(TRIM(v.flagservice))=0)`,
      [settings.pcuCode, drugCode, report.cutoff, report.endDate],
    );
    vaccines.forEach((item) => events.push({ type: 'VACCINE', ...item, amount: -Number(item.amount || 0) }));
    const [familyPlanning] = await db.query(
      `SELECT v.visitdate date,v.visitno documentNo,v.pid,
              CONCAT(COALESCE(p.prename,''),COALESCE(p.fname,''),' ',COALESCE(p.lname,'')) patientName,
              f.unit amount,v.flagservice
         FROM visitfp f JOIN visit v ON v.pcucode=f.pcucode AND v.visitno=f.visitno
         LEFT JOIN person p ON p.pcucodeperson=v.pcucodeperson AND p.pid=v.pid
        WHERE f.pcucode=? AND f.fpcode=? AND v.visitdate>=? AND v.visitdate<=?
          AND (v.flagservice<'04' OR v.flagservice IS NULL OR LENGTH(TRIM(v.flagservice))=0)`,
      [settings.pcuCode, drugCode, report.cutoff, report.endDate],
    );
    familyPlanning.forEach((item) => events.push({ type: 'FP', ...item, amount: -Number(item.amount || 0) }));
    const [pregnancyTests] = await db.query(
      `SELECT v.visitdate date,v.visitno documentNo,v.pid,
              CONCAT(COALESCE(p.prename,''),COALESCE(p.fname,''),' ',COALESCE(p.lname,'')) patientName,
              f.pregtestunit amount,v.flagservice
         FROM visitfp f JOIN visit v ON v.pcucode=f.pcucode AND v.visitno=f.visitno
         LEFT JOIN person p ON p.pcucodeperson=v.pcucodeperson AND p.pid=v.pid
        WHERE f.pcucode=? AND f.pregtest=? AND v.visitdate>=? AND v.visitdate<=?
          AND (v.flagservice<'04' OR v.flagservice IS NULL OR LENGTH(TRIM(v.flagservice))=0)`,
      [settings.pcuCode, drugCode, report.cutoff, report.endDate],
    );
    pregnancyTests.forEach((item) => events.push({ type: 'PREGNANCY', ...item, amount: -Number(item.amount || 0) }));
    events.sort(eventSort);
    let runningBalance = 0;
    let firstNegative = null;
    let lastNegative = null;
    events.forEach((event) => {
      const previousBalance = runningBalance;
      runningBalance += Number(event.amount || 0);
      event.runningBalance = runningBalance;
      event.inRange = event.date >= report.startDate;
      event.negativeTransition = previousBalance >= 0 && runningBalance < 0;
      if (event.negativeTransition) {
        if (!firstNegative) firstNegative = { ...event };
        lastNegative = { ...event };
      }
    });
    const lastNegativeInRange = [...events].reverse().find((event) => event.negativeTransition && event.inRange) || null;
    let explanation = 'ยอดไม่ติดลบในวันสิ้นสุดที่เลือก';
    if (row.closingBalance < 0) {
      if (lastNegativeInRange) explanation = `ยอดติดลบครั้งล่าสุดจาก ${lastNegativeInRange.type} วันที่ ${lastNegativeInRange.date} เอกสาร ${lastNegativeInRange.documentNo || '-'}`;
      else if (row.openingBalance < 0) explanation = `ยอดติดลบมาก่อนวันที่เริ่มต้น ${report.startDate}`;
      else if (lastNegative) explanation = `ยอดติดลบครั้งล่าสุดจาก ${lastNegative.type} วันที่ ${lastNegative.date} เอกสาร ${lastNegative.documentNo || '-'}`;
      else explanation = 'ยอดรวมติดลบจากรายการจ่ายมากกว่ารายการรับ';
    }
    return {
      drug: { drugCode, drugName: drug.drugname, drugType: row.drugType },
      range: { startDate: report.startDate, endDate: report.endDate, cutoff: report.cutoff },
      row, explanation, firstNegative, lastNegative: lastNegativeInRange || lastNegative, events,
    };
  } finally { await db.end(); }
}

async function disposeOuterStore(settings, input = {}) {
  const request = validateDisposalRequest(input);
  const db = await connect(settings);
  let namedLock = false;
  let tableLock = false;
  try {
    const [[lockResult]] = await db.query('SELECT GET_LOCK(?,10) acquired', [`jhcis_outer_disposal_${settings.pcuCode}`]);
    if (Number(lockResult.acquired) !== 1) throw new Error('มีผู้ใช้อื่นกำลังบันทึกการจำหน่าย กรุณาลองใหม่');
    namedLock = true;
    const report = await loadOuterStoreReport(db, settings, { startDate: request.disposalDate, endDate: request.disposalDate }, request.drugType);
    const byCode = new Map(report.rows.map((row) => [row.drugCode, row]));
    for (const item of request.items) {
      const stock = byCode.get(item.drugCode);
      if (!stock || stock.drugType !== request.drugType) throw new Error(`${item.drugCode} ไม่ใช่รายการที่เปิดใช้งานในประเภท ${request.drugType}`);
      if (stock.openingBalanceMissing) throw new Error(`${item.drugCode} ไม่พบข้อมูลยอดตั้งต้นของหน่วยบริการนี้ จึงจำหน่ายไม่ได้`);
      if (item.amount > stock.availableToDispose) {
        throw new Error(`${item.drugCode} จำหน่ายได้ไม่เกิน ${stock.availableToDispose.toLocaleString('th-TH')} ${stock.unitName}`);
      }
    }
    await db.query('LOCK TABLES drugstoretoloan WRITE');
    tableLock = true;
    const [[numberRow]] = await db.query('SELECT COALESCE(MAX(loanno),0)+1 loanno FROM drugstoretoloan WHERE pcucode=?', [settings.pcuCode]);
    const loanNo = Number(numberRow.loanno);
    const realNo = request.realNo || String(loanNo);
    const values = request.items.map((item) => [settings.pcuCode, loanNo, item.drugCode, '3', realNo, request.disposalDate, item.amount, null, request.remark]);
    const [result] = await db.query(
      `INSERT INTO drugstoretoloan
        (pcucode,loanno,drugcode,loantype,loannoreal,datetoloan,amount,loanhospital,remark)
       VALUES ?`,
      [values],
    );
    return { loanNo, realNo, disposalDate: request.disposalDate, itemCount: Number(result.affectedRows), totalAmount: request.items.reduce((sum, item) => sum + item.amount, 0) };
  } finally {
    if (tableLock) { try { await db.query('UNLOCK TABLES'); } catch (_) { /* connection close releases it */ } }
    if (namedLock) { try { await db.query('SELECT RELEASE_LOCK(?)', [`jhcis_outer_disposal_${settings.pcuCode}`]); } catch (_) { /* connection close releases it */ } }
    await db.end();
  }
}

module.exports = {
  TARGET_DRUG_FLAG,
  calculateOuterRow,
  disposeOuterStore,
  getOuterStoreReport,
  getOuterStoreTrace,
  validateDisposalRequest,
  validateReportRange,
};
