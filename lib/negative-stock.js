const { connect } = require('./jhcis');

const ACTIVE_DRUG_TYPES = ['01', '04', '10'];

function todayBangkok() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
}

function normalizeAsOf(value) {
  const date = String(value || todayBangkok()).trim();
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) throw new Error('วันที่ตรวจสอบไม่ถูกต้อง');
  if (date > todayBangkok()) throw new Error('วันที่ตรวจสอบห้ามเป็นวันในอนาคต');
  return date;
}

function normalizePeriod(input = {}, cutoff = '1900-01-01') {
  const endDate = normalizeAsOf(input.endDate);
  const requestedStart = input.startDate ? normalizeAsOf(input.startDate) : `${endDate.slice(0, 7)}-01`;
  if (requestedStart > endDate) throw new Error('วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด');
  if (endDate < cutoff) throw new Error(`วันที่ตรวจสอบต้องไม่ก่อนวันเริ่มระบบคลังย่อย ${cutoff}`);
  return { startDate: requestedStart < cutoff ? cutoff : requestedStart, endDate, cutoff };
}

function applyMovement(row, movement) {
  const before = row.balance;
  row.balance += Number(movement.amount || 0);
  if (before >= 0 && row.balance < 0) row.negativeSince = movement.date;
  if (row.balance >= 0) row.negativeSince = null;
  const field = movement.kind;
  row[field] = (row[field] || 0) + Number(movement.amount || 0);
}

async function loadEligibleDrugs(db, settings) {
  const [rows] = await db.query(
    `SELECT c.drugcode,c.drugname,c.drugtype,COALESCE(r.remain,0) startAmount,
            COALESCE(NULLIF(TRIM(u.unitsellname),''),NULLIF(TRIM(c.unitsell),''),'หน่วย') unitName
       FROM cdrug c JOIN cdrugremain r ON r.drugcode=c.drugcode AND r.pcucode=?
       LEFT JOIN cdrugunitsell u ON u.unitsellcode=c.unitsell
      WHERE c.drugtype IN (?,?,?) AND c.drugflag='1'
      ORDER BY c.drugname,c.drugcode`,
    [settings.pcuCode, ...ACTIVE_DRUG_TYPES],
  );
  return rows;
}

async function loadDailyMovements(db, settings, cutoff, endDate, drugCode = null) {
  const codeFilter = drugCode ? ' AND c.drugcode=?' : '';
  const paramsFor = (extra = []) => [settings.pcuCode, cutoff, endDate, ...extra, ...ACTIVE_DRUG_TYPES];
  const definitions = [
    ['received', `SELECT h.receivedate date,c.drugcode,SUM(d.amount) amount
       FROM drugstorereceivedetail d JOIN drugstorereceive h ON h.pcucode=d.pcucode AND h.receiveno=d.receiveno
       JOIN cdrug c ON c.drugcode=d.drugcode
      WHERE d.pcucode=? AND h.receivedate>=? AND h.receivedate<=?${codeFilter}
        AND c.drugtype IN (?,?,?) AND c.drugflag='1' GROUP BY h.receivedate,c.drugcode`],
    ['visit', `SELECT v.visitdate date,c.drugcode,-SUM(d.unit) amount
       FROM visitdrug d JOIN visit v ON v.pcucode=d.pcucode AND v.visitno=d.visitno JOIN cdrug c ON c.drugcode=d.drugcode
      WHERE d.pcucode=? AND v.visitdate>=? AND v.visitdate<=?${codeFilter}
        AND c.drugtype IN (?,?,?) AND c.drugflag='1'
        AND (v.flagservice<'04' OR v.flagservice IS NULL OR LENGTH(TRIM(v.flagservice))=0)
      GROUP BY v.visitdate,c.drugcode`],
    ['vaccine', `SELECT v.visitdate date,c.drugcode,-SUM(CASE WHEN e.vaccinecode IN ('RB12','RB22','RB32','RB42','RB52') THEN 0.2 ELSE 1 END) amount
       FROM visitepi e JOIN visit v ON v.pcucode=e.pcucode AND v.visitno=e.visitno JOIN cdrug c ON c.drugcode=e.vaccinecode
      WHERE e.pcucode=? AND v.visitdate>=? AND v.visitdate<=?${codeFilter}
        AND c.drugtype IN (?,?,?) AND c.drugflag='1'
        AND (v.flagservice<'04' OR v.flagservice IS NULL OR LENGTH(TRIM(v.flagservice))=0)
      GROUP BY v.visitdate,c.drugcode`],
    ['fp', `SELECT v.visitdate date,c.drugcode,-SUM(f.unit) amount
       FROM visitfp f JOIN visit v ON v.pcucode=f.pcucode AND v.visitno=f.visitno JOIN cdrug c ON c.drugcode=f.fpcode
      WHERE f.pcucode=? AND v.visitdate>=? AND v.visitdate<=?${codeFilter}
        AND c.drugtype IN (?,?,?) AND c.drugflag='1'
        AND (v.flagservice<'04' OR v.flagservice IS NULL OR LENGTH(TRIM(v.flagservice))=0)
      GROUP BY v.visitdate,c.drugcode`],
    ['pregnancy', `SELECT v.visitdate date,c.drugcode,-SUM(f.pregtestunit) amount
       FROM visitfp f JOIN visit v ON v.pcucode=f.pcucode AND v.visitno=f.visitno JOIN cdrug c ON c.drugcode=f.pregtest
      WHERE f.pcucode=? AND v.visitdate>=? AND v.visitdate<=?${codeFilter}
        AND c.drugtype IN (?,?,?) AND c.drugflag='1'
        AND (v.flagservice<'04' OR v.flagservice IS NULL OR LENGTH(TRIM(v.flagservice))=0)
      GROUP BY v.visitdate,c.drugcode`],
    ['loan', `SELECT l.datetoloan date,c.drugcode,-SUM(l.amount) amount
       FROM drugstoretoloan l JOIN cdrug c ON c.drugcode=l.drugcode
      WHERE l.pcucode=? AND l.datetoloan>=? AND l.datetoloan<=?${codeFilter}
        AND c.drugtype IN (?,?,?) AND c.drugflag='1' GROUP BY l.datetoloan,c.drugcode`],
  ];
  const movements = [];
  for (const [kind, sql] of definitions) {
    const [rows] = await db.query(sql, paramsFor(drugCode ? [drugCode] : []));
    rows.forEach((row) => movements.push({ date: row.date, drugCode: String(row.drugcode).trim(), kind, amount: Number(row.amount || 0) }));
  }
  return movements.sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.kind.localeCompare(b.kind));
}

async function getNegativeStockReport(settings, input = {}) {
  const db = await connect(settings);
  try {
    const [[office]] = await db.query('SELECT daydrugstore FROM office WHERE offid=?', [settings.pcuCode]);
    const cutoff = office?.daydrugstore || '1900-01-01';
    const { startDate, endDate } = normalizePeriod(input, cutoff);
    const drugs = await loadEligibleDrugs(db, settings);
    const byCode = new Map(drugs.map((drug) => [String(drug.drugcode).trim(), {
      drugCode: String(drug.drugcode).trim(), drugName: String(drug.drugname || '').trim(), drugType: String(drug.drugtype),
      unitName: String(drug.unitName || 'หน่วย'), balance: Number(drug.startAmount || 0), startAmount: Number(drug.startAmount || 0),
      received: 0, visit: 0, vaccine: 0, fp: 0, pregnancy: 0, loan: 0,
      negativeSince: Number(drug.startAmount || 0) < 0 ? cutoff : null,
    }]));
    const movements = await loadDailyMovements(db, settings, cutoff, endDate);
    movements.filter((movement) => movement.date < startDate).forEach((movement) => {
      const row = byCode.get(movement.drugCode);
      if (row) applyMovement(row, movement);
    });
    byCode.forEach((row) => {
      row.openingBalance = row.balance;
      row.openingNegativeSince = row.negativeSince;
      row.received = 0; row.visit = 0; row.vaccine = 0; row.fp = 0; row.pregnancy = 0; row.loan = 0;
    });
    movements.filter((movement) => movement.date >= startDate).forEach((movement) => {
      const row = byCode.get(movement.drugCode);
      if (row) applyMovement(row, movement);
    });
    byCode.forEach((row) => {
      row.issued = -(Number(row.visit) + Number(row.vaccine) + Number(row.fp) + Number(row.pregnancy) + Number(row.loan));
      row.closingBalance = row.balance;
    });
    const rows = [...byCode.values()].filter((row) => row.balance < 0)
      .sort((a, b) => a.balance - b.balance || a.drugName.localeCompare(b.drugName, 'th'));
    const openingNegativeCount = [...byCode.values()].filter((row) => row.openingBalance < 0).length;
    return { startDate, endDate, cutoff, filters: { drugTypes: ACTIVE_DRUG_TYPES, drugFlag: '1' }, eligibleCount: drugs.length, openingNegativeCount, negativeCount: rows.length, rows };
  } finally { await db.end(); }
}

function traceSort(a, b) {
  const priority = { OPENING: 0, RECEIVE: 1, LOAN_RETURN: 2, VISIT: 3, VACCINE: 4, FP: 5, PREGNANCY: 6, LOAN_OUT: 7 };
  return String(a.date).localeCompare(String(b.date)) || (priority[a.type] ?? 99) - (priority[b.type] ?? 99)
    || String(a.documentNo || '').localeCompare(String(b.documentNo || ''), 'th', { numeric: true });
}

async function getNegativeStockTrace(settings, drugCodeValue, input = {}) {
  const drugCode = String(drugCodeValue || '').trim();
  const db = await connect(settings);
  try {
    const [[office]] = await db.query('SELECT daydrugstore FROM office WHERE offid=?', [settings.pcuCode]);
    const cutoff = office?.daydrugstore || '1900-01-01';
    const { startDate, endDate } = normalizePeriod(input, cutoff);
    const [[drug]] = await db.query(
      `SELECT c.drugcode,c.drugname,c.drugtype,COALESCE(r.remain,0) startAmount
         FROM cdrug c JOIN cdrugremain r ON r.drugcode=c.drugcode AND r.pcucode=?
        WHERE c.drugcode=? AND c.drugtype IN (?,?,?) AND c.drugflag='1' LIMIT 1`,
      [settings.pcuCode, drugCode, ...ACTIVE_DRUG_TYPES],
    );
    if (!drug) throw new Error(`ไม่พบรหัส ${drugCode} ในกลุ่มยาที่เปิดใช้`);
    const events = [];
    if (Number(drug.startAmount)) events.push({ type: 'OPENING', date: cutoff, documentNo: 'ยอดตั้งต้น', amount: Number(drug.startAmount) });
    const [received] = await db.query(
      `SELECT h.receivedate date,h.receiveno documentNo,h.recievenoreal realNo,d.amount,d.lotno,d.expiredate,d.remark
         FROM drugstorereceivedetail d JOIN drugstorereceive h ON h.pcucode=d.pcucode AND h.receiveno=d.receiveno
        WHERE d.pcucode=? AND d.drugcode=? AND h.receivedate>=? AND h.receivedate<=?`,
      [settings.pcuCode, drugCode, cutoff, endDate],
    );
    received.forEach((row) => events.push({ type: 'RECEIVE', ...row, amount: Number(row.amount || 0) }));
    const [visits] = await db.query(
      `SELECT v.visitdate date,v.visitno documentNo,v.pid,
              CONCAT(COALESCE(p.prename,''),COALESCE(p.fname,''),' ',COALESCE(p.lname,'')) patientName,
              d.unit amount,d.clinic,d.doctor1,d.dateupdate,v.flagservice
         FROM visitdrug d JOIN visit v ON v.pcucode=d.pcucode AND v.visitno=d.visitno
         LEFT JOIN person p ON p.pcucodeperson=v.pcucodeperson AND p.pid=v.pid
        WHERE d.pcucode=? AND d.drugcode=? AND v.visitdate>=? AND v.visitdate<=?
          AND (v.flagservice<'04' OR v.flagservice IS NULL OR LENGTH(TRIM(v.flagservice))=0)`,
      [settings.pcuCode, drugCode, cutoff, endDate],
    );
    visits.forEach((row) => events.push({ type: 'VISIT', ...row, amount: -Number(row.amount || 0) }));
    const serviceQueries = [
      ['VACCINE', `SELECT v.visitdate date,v.visitno documentNo,v.pid,CONCAT(COALESCE(p.prename,''),COALESCE(p.fname,''),' ',COALESCE(p.lname,'')) patientName,CASE WHEN e.vaccinecode IN ('RB12','RB22','RB32','RB42','RB52') THEN 0.2 ELSE 1 END amount FROM visitepi e JOIN visit v ON v.pcucode=e.pcucode AND v.visitno=e.visitno LEFT JOIN person p ON p.pcucodeperson=v.pcucodeperson AND p.pid=v.pid WHERE e.pcucode=? AND e.vaccinecode=? AND v.visitdate>=? AND v.visitdate<=? AND (v.flagservice<'04' OR v.flagservice IS NULL OR LENGTH(TRIM(v.flagservice))=0)`],
      ['FP', `SELECT v.visitdate date,v.visitno documentNo,v.pid,CONCAT(COALESCE(p.prename,''),COALESCE(p.fname,''),' ',COALESCE(p.lname,'')) patientName,f.unit amount FROM visitfp f JOIN visit v ON v.pcucode=f.pcucode AND v.visitno=f.visitno LEFT JOIN person p ON p.pcucodeperson=v.pcucodeperson AND p.pid=v.pid WHERE f.pcucode=? AND f.fpcode=? AND v.visitdate>=? AND v.visitdate<=? AND (v.flagservice<'04' OR v.flagservice IS NULL OR LENGTH(TRIM(v.flagservice))=0)`],
      ['PREGNANCY', `SELECT v.visitdate date,v.visitno documentNo,v.pid,CONCAT(COALESCE(p.prename,''),COALESCE(p.fname,''),' ',COALESCE(p.lname,'')) patientName,f.pregtestunit amount FROM visitfp f JOIN visit v ON v.pcucode=f.pcucode AND v.visitno=f.visitno LEFT JOIN person p ON p.pcucodeperson=v.pcucodeperson AND p.pid=v.pid WHERE f.pcucode=? AND f.pregtest=? AND v.visitdate>=? AND v.visitdate<=? AND (v.flagservice<'04' OR v.flagservice IS NULL OR LENGTH(TRIM(v.flagservice))=0)`],
    ];
    for (const [type, sql] of serviceQueries) {
      const [rows] = await db.query(sql, [settings.pcuCode, drugCode, cutoff, endDate]);
      rows.forEach((row) => events.push({ type, ...row, amount: -Number(row.amount || 0) }));
    }
    const [loans] = await db.query('SELECT datetoloan date,loanno documentNo,loannoreal realNo,loantype,amount,remark FROM drugstoretoloan WHERE pcucode=? AND drugcode=? AND datetoloan>=? AND datetoloan<=?', [settings.pcuCode, drugCode, cutoff, endDate]);
    loans.forEach((row) => events.push({ type: 'LOAN_OUT', ...row, amount: -Number(row.amount || 0) }));
    events.sort(traceSort);
    let balance = 0;
    let negativeSince = null;
    events.forEach((event) => {
      const before = balance;
      balance += Number(event.amount || 0);
      event.runningBalance = balance;
      event.inPeriod = event.type !== 'OPENING' && event.date >= startDate;
      event.negativeTransition = before >= 0 && balance < 0;
      if (event.negativeTransition) negativeSince = event.date;
      if (balance >= 0) negativeSince = null;
    });
    const openingEvent = [...events].reverse().find((event) => !event.inPeriod);
    return { drug: { drugCode, drugName: drug.drugname, drugType: drug.drugtype }, startDate, endDate, cutoff, openingBalance: openingEvent?.runningBalance || 0, balance, negativeSince, events };
  } finally { await db.end(); }
}

module.exports = { ACTIVE_DRUG_TYPES, applyMovement, getNegativeStockReport, getNegativeStockTrace, normalizeAsOf, normalizePeriod };
