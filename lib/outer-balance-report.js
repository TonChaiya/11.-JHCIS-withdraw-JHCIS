const { connect } = require('./jhcis');

const DEFAULT_DRUG_TYPES = ['01', '04', '10', '11'];
const VALID_FLAGS = new Set(['active', 'inactive', 'all']);
const VALID_BALANCES = new Set(['all', 'positive', 'zero', 'negative']);
const VALID_MOVEMENTS = new Set(['all', 'active', 'none']);

function todayBangkok() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
}

function normalizeDate(value, fallback, label) {
  const date = String(value || fallback || '').trim();
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new Error(`${label}ไม่ถูกต้อง`);
  }
  return date;
}

function normalizeFilters(input = {}, cutoff = '1900-01-01') {
  const today = todayBangkok();
  const endDate = normalizeDate(input.endDate, today, 'วันที่สิ้นสุด');
  const requestedStart = normalizeDate(input.startDate, `${endDate.slice(0, 7)}-01`, 'วันที่เริ่มต้น');
  if (requestedStart > endDate) throw new Error('วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด');
  if (endDate > today) throw new Error('วันที่สิ้นสุดห้ามเป็นวันในอนาคต');
  if (endDate < cutoff) throw new Error(`วันที่สิ้นสุดต้องไม่ก่อนวันเริ่มระบบคลังย่อย ${cutoff}`);
  const rawTypeValue = input.drugTypes === undefined || input.drugTypes === null ? DEFAULT_DRUG_TYPES.join(',') : input.drugTypes;
  const rawTypes = Array.isArray(rawTypeValue) ? rawTypeValue : String(rawTypeValue).split(',');
  const drugTypes = [...new Set(rawTypes.map((value) => String(value).trim()).filter((value) => /^[0-9A-Za-z]{1,10}$/.test(value)))];
  if (!drugTypes.length || drugTypes.length > 30) throw new Error('กรุณาเลือกประเภทยาอย่างน้อย 1 ประเภท');
  const drugFlag = VALID_FLAGS.has(input.drugFlag) ? input.drugFlag : 'active';
  const balanceStatus = VALID_BALANCES.has(input.balanceStatus) ? input.balanceStatus : 'all';
  const movementStatus = VALID_MOVEMENTS.has(input.movementStatus) ? input.movementStatus : 'all';
  return { startDate: requestedStart < cutoff ? cutoff : requestedStart, endDate, cutoff, today, drugTypes, drugFlag, balanceStatus, movementStatus };
}

function blankParts() {
  return { received: 0, visit: 0, vaccine: 0, fp: 0, pregnancy: 0, loanNet: 0 };
}

function movementNet(parts) {
  return Number(parts.received) - Number(parts.visit) - Number(parts.vaccine)
    - Number(parts.fp) - Number(parts.pregnancy) + Number(parts.loanNet);
}

function calculateBalanceRow(row) {
  const openingBalance = Number(row.startAmount || 0) + movementNet(row.opening);
  const serviceIssued = Number(row.period.visit) + Number(row.period.vaccine) + Number(row.period.fp) + Number(row.period.pregnancy);
  const closingBalance = openingBalance + Number(row.period.received) - serviceIssued + Number(row.period.loanNet);
  const currentBalance = Number(row.startAmount || 0) + movementNet(row.current);
  const movementTotal = Math.abs(Number(row.period.received)) + serviceIssued + Math.abs(Number(row.period.loanNet));
  return {
    drugCode: row.drugCode, drugName: row.drugName, drugType: row.drugType,
    drugFlag: row.drugFlag, unitName: row.unitName || 'หน่วย', openingBalance,
    received: Number(row.period.received), serviceIssued, loanNet: Number(row.period.loanNet),
    closingBalance, currentBalance, hasMovement: movementTotal > 0,
  };
}

function rowMatchesFilters(row, filters) {
  if (filters.balanceStatus === 'positive' && row.closingBalance <= 0) return false;
  if (filters.balanceStatus === 'zero' && Math.abs(row.closingBalance) > 1e-9) return false;
  if (filters.balanceStatus === 'negative' && row.closingBalance >= 0) return false;
  if (filters.movementStatus === 'active' && !row.hasMovement) return false;
  if (filters.movementStatus === 'none' && row.hasMovement) return false;
  return true;
}

function aggregateSql(dateExpression, amountExpression, fromSql, extraWhere = '') {
  return `SELECT source.drugcode,
      COALESCE(SUM(CASE WHEN ${dateExpression}>=? AND ${dateExpression}<? THEN ${amountExpression} ELSE 0 END),0) opening,
      COALESCE(SUM(CASE WHEN ${dateExpression}>=? AND ${dateExpression}<=? THEN ${amountExpression} ELSE 0 END),0) period,
      COALESCE(SUM(CASE WHEN ${dateExpression}>=? AND ${dateExpression}<=? THEN ${amountExpression} ELSE 0 END),0) current
    ${fromSql}
   WHERE source.pcucode=? ${extraWhere}
   GROUP BY source.drugcode`;
}

function aggregateParams(filters, pcuCode) {
  return [filters.cutoff, filters.startDate, filters.startDate, filters.endDate, filters.cutoff, filters.today, pcuCode];
}

function addAggregate(targets, rows, field) {
  rows.forEach((source) => {
    const row = targets.get(String(source.drugcode || '').trim());
    if (!row) return;
    row.opening[field] = Number(source.opening || 0);
    row.period[field] = Number(source.period || 0);
    row.current[field] = Number(source.current || 0);
  });
}

async function getOuterBalanceReport(settings, input = {}) {
  const db = await connect(settings);
  try {
    const [[office]] = await db.query('SELECT daydrugstore FROM office WHERE offid=?', [settings.pcuCode]);
    const cutoff = office?.daydrugstore || '1900-01-01';
    const filters = normalizeFilters(input, cutoff);
    const [typeRows] = await db.query(
      `SELECT TRIM(COALESCE(drugtype,'')) drugType,
              SUM(CASE WHEN drugflag='1' THEN 1 ELSE 0 END) activeCount,
              SUM(CASE WHEN drugflag='2' THEN 1 ELSE 0 END) inactiveCount,
              COUNT(*) totalCount
         FROM cdrug WHERE COALESCE(TRIM(drugtype),'')<>''
        GROUP BY TRIM(drugtype) ORDER BY TRIM(drugtype)`,
    );
    const marks = filters.drugTypes.map(() => '?').join(',');
    const flagSql = filters.drugFlag === 'active' ? " AND c.drugflag='1'" : filters.drugFlag === 'inactive' ? " AND c.drugflag='2'" : '';
    const [drugs] = await db.query(
      `SELECT c.drugcode,c.drugname,TRIM(c.drugtype) drugtype,c.drugflag,
              COALESCE(r.remain,0) startAmount,
              COALESCE(NULLIF(TRIM(u.unitsellname),''),NULLIF(TRIM(c.unitsell),''),'หน่วย') unitName
         FROM cdrug c
         LEFT JOIN cdrugremain r ON r.drugcode=c.drugcode AND r.pcucode=?
         LEFT JOIN cdrugunitsell u ON u.unitsellcode=c.unitsell
        WHERE TRIM(c.drugtype) IN (${marks})${flagSql}
        ORDER BY c.drugcode`,
      [settings.pcuCode, ...filters.drugTypes],
    );
    const targets = new Map(drugs.map((drug) => [String(drug.drugcode).trim(), {
      drugCode: String(drug.drugcode).trim(), drugName: String(drug.drugname || '').trim(),
      drugType: String(drug.drugtype || '').trim(), drugFlag: String(drug.drugflag || ''),
      unitName: String(drug.unitName || 'หน่วย').trim(), startAmount: Number(drug.startAmount || 0),
      opening: blankParts(), period: blankParts(), current: blankParts(),
    }]));
    const validVisit = "AND (source.flagservice<'04' OR source.flagservice IS NULL OR LENGTH(TRIM(source.flagservice))=0)";
    const queries = [
      ['received', aggregateSql('source.movementdate', 'source.amount', `FROM (
        SELECT d.pcucode,d.drugcode,h.receivedate movementdate,d.amount
          FROM drugstorereceivedetail d JOIN drugstorereceive h ON h.pcucode=d.pcucode AND h.receiveno=d.receiveno
      ) source`)],
      ['visit', aggregateSql('source.movementdate', 'source.amount', `FROM (
        SELECT d.pcucode,d.drugcode,v.visitdate movementdate,d.unit amount,v.flagservice
          FROM visitdrug d JOIN visit v ON v.pcucode=d.pcucode AND v.visitno=d.visitno
      ) source`, validVisit)],
      ['vaccine', aggregateSql('source.movementdate', 'source.amount', `FROM (
        SELECT e.pcucode,e.vaccinecode drugcode,v.visitdate movementdate,
               CASE WHEN e.vaccinecode IN ('RB12','RB22','RB32','RB42','RB52') THEN 0.2 ELSE 1 END amount,v.flagservice
          FROM visitepi e JOIN visit v ON v.pcucode=e.pcucode AND v.visitno=e.visitno
      ) source`, validVisit)],
      ['fp', aggregateSql('source.movementdate', 'source.amount', `FROM (
        SELECT f.pcucode,f.fpcode drugcode,v.visitdate movementdate,f.unit amount,v.flagservice
          FROM visitfp f JOIN visit v ON v.pcucode=f.pcucode AND v.visitno=f.visitno WHERE COALESCE(f.fpcode,'')<>''
      ) source`, validVisit)],
      ['pregnancy', aggregateSql('source.movementdate', 'source.amount', `FROM (
        SELECT f.pcucode,f.pregtest drugcode,v.visitdate movementdate,f.pregtestunit amount,v.flagservice
          FROM visitfp f JOIN visit v ON v.pcucode=f.pcucode AND v.visitno=f.visitno WHERE COALESCE(f.pregtest,'')<>''
      ) source`, validVisit)],
      ['loanNet', aggregateSql('source.movementdate', 'source.amount', `FROM (
        SELECT l.pcucode,l.drugcode,l.datetoloan movementdate,
               CASE WHEN l.loantype='2' THEN l.amount ELSE -l.amount END amount
          FROM drugstoretoloan l
      ) source`)],
    ];
    for (const [field, sql] of queries) {
      const [rows] = await db.query(sql, aggregateParams(filters, settings.pcuCode));
      addAggregate(targets, rows, field);
    }
    const allRows = [...targets.values()].map(calculateBalanceRow);
    const rows = allRows.filter((row) => rowMatchesFilters(row, filters));
    return {
      generatedAt: new Date().toISOString(), startDate: filters.startDate, endDate: filters.endDate,
      currentAsOf: filters.today, cutoff: filters.cutoff,
      filters: { drugTypes: filters.drugTypes, drugFlag: filters.drugFlag, balanceStatus: filters.balanceStatus, movementStatus: filters.movementStatus },
      availableDrugTypes: typeRows.map((row) => ({ drugType: String(row.drugType), activeCount: Number(row.activeCount), inactiveCount: Number(row.inactiveCount), totalCount: Number(row.totalCount) })),
      summary: {
        total: rows.length, positive: rows.filter((row) => row.closingBalance > 0).length,
        zero: rows.filter((row) => Math.abs(row.closingBalance) <= 1e-9).length,
        negative: rows.filter((row) => row.closingBalance < 0).length,
      },
      rows,
    };
  } finally { await db.end(); }
}

function traceSort(a, b) {
  const priority = { OPENING: 0, RECEIVE: 1, LOAN_RETURN: 2, VISIT: 3, VACCINE: 4, FP: 5, PREGNANCY: 6, LOAN_OUT: 7 };
  return String(a.date).localeCompare(String(b.date)) || (priority[a.type] ?? 99) - (priority[b.type] ?? 99)
    || String(a.documentNo || '').localeCompare(String(b.documentNo || ''), 'th', { numeric: true });
}

async function getOuterBalanceTrace(settings, drugCodeValue, input = {}) {
  const drugCode = String(drugCodeValue || '').trim();
  if (!drugCode) throw new Error('กรุณาระบุรหัสยา');
  const db = await connect(settings);
  try {
    const [[office]] = await db.query('SELECT daydrugstore FROM office WHERE offid=?', [settings.pcuCode]);
    const cutoff = office?.daydrugstore || '1900-01-01';
    const filters = normalizeFilters({ ...input, drugTypes: input.drugTypes || DEFAULT_DRUG_TYPES.join(',') }, cutoff);
    const [[drug]] = await db.query(
      `SELECT c.drugcode,c.drugname,TRIM(c.drugtype) drugtype,c.drugflag,COALESCE(r.remain,0) startAmount,
              COALESCE(NULLIF(TRIM(u.unitsellname),''),NULLIF(TRIM(c.unitsell),''),'หน่วย') unitName
         FROM cdrug c LEFT JOIN cdrugremain r ON r.drugcode=c.drugcode AND r.pcucode=?
         LEFT JOIN cdrugunitsell u ON u.unitsellcode=c.unitsell WHERE c.drugcode=? LIMIT 1`,
      [settings.pcuCode, drugCode],
    );
    if (!drug) throw new Error(`ไม่พบรหัสยา ${drugCode}`);
    const events = [];
    if (Number(drug.startAmount)) events.push({ type: 'OPENING', date: cutoff, documentNo: 'ยอดตั้งต้น', amount: Number(drug.startAmount) });
    const [received] = await db.query(
      `SELECT h.receivedate date,h.receiveno documentNo,h.recievenoreal realNo,d.amount,d.lotno,d.expiredate,d.remark
         FROM drugstorereceivedetail d JOIN drugstorereceive h ON h.pcucode=d.pcucode AND h.receiveno=d.receiveno
        WHERE d.pcucode=? AND d.drugcode=? AND h.receivedate>=? AND h.receivedate<=?`,
      [settings.pcuCode, drugCode, cutoff, filters.today],
    );
    received.forEach((row) => events.push({ type: 'RECEIVE', ...row, amount: Number(row.amount || 0) }));
    const [visits] = await db.query(
      `SELECT v.visitdate date,v.visitno documentNo,v.pid,
              CONCAT(COALESCE(p.prename,''),COALESCE(p.fname,''),' ',COALESCE(p.lname,'')) patientName,d.unit amount
         FROM visitdrug d JOIN visit v ON v.pcucode=d.pcucode AND v.visitno=d.visitno
         LEFT JOIN person p ON p.pcucodeperson=v.pcucodeperson AND p.pid=v.pid
        WHERE d.pcucode=? AND d.drugcode=? AND v.visitdate>=? AND v.visitdate<=?
          AND (v.flagservice<'04' OR v.flagservice IS NULL OR LENGTH(TRIM(v.flagservice))=0)`,
      [settings.pcuCode, drugCode, cutoff, filters.today],
    );
    visits.forEach((row) => events.push({ type: 'VISIT', ...row, amount: -Number(row.amount || 0) }));
    const serviceQueries = [
      ['VACCINE', `SELECT v.visitdate date,v.visitno documentNo,v.pid,CONCAT(COALESCE(p.prename,''),COALESCE(p.fname,''),' ',COALESCE(p.lname,'')) patientName,CASE WHEN e.vaccinecode IN ('RB12','RB22','RB32','RB42','RB52') THEN 0.2 ELSE 1 END amount FROM visitepi e JOIN visit v ON v.pcucode=e.pcucode AND v.visitno=e.visitno LEFT JOIN person p ON p.pcucodeperson=v.pcucodeperson AND p.pid=v.pid WHERE e.pcucode=? AND e.vaccinecode=? AND v.visitdate>=? AND v.visitdate<=? AND (v.flagservice<'04' OR v.flagservice IS NULL OR LENGTH(TRIM(v.flagservice))=0)`],
      ['FP', `SELECT v.visitdate date,v.visitno documentNo,v.pid,CONCAT(COALESCE(p.prename,''),COALESCE(p.fname,''),' ',COALESCE(p.lname,'')) patientName,f.unit amount FROM visitfp f JOIN visit v ON v.pcucode=f.pcucode AND v.visitno=f.visitno LEFT JOIN person p ON p.pcucodeperson=v.pcucodeperson AND p.pid=v.pid WHERE f.pcucode=? AND f.fpcode=? AND v.visitdate>=? AND v.visitdate<=? AND (v.flagservice<'04' OR v.flagservice IS NULL OR LENGTH(TRIM(v.flagservice))=0)`],
      ['PREGNANCY', `SELECT v.visitdate date,v.visitno documentNo,v.pid,CONCAT(COALESCE(p.prename,''),COALESCE(p.fname,''),' ',COALESCE(p.lname,'')) patientName,f.pregtestunit amount FROM visitfp f JOIN visit v ON v.pcucode=f.pcucode AND v.visitno=f.visitno LEFT JOIN person p ON p.pcucodeperson=v.pcucodeperson AND p.pid=v.pid WHERE f.pcucode=? AND f.pregtest=? AND v.visitdate>=? AND v.visitdate<=? AND (v.flagservice<'04' OR v.flagservice IS NULL OR LENGTH(TRIM(v.flagservice))=0)`],
    ];
    for (const [type, sql] of serviceQueries) {
      const [rows] = await db.query(sql, [settings.pcuCode, drugCode, cutoff, filters.today]);
      rows.forEach((row) => events.push({ type, ...row, amount: -Number(row.amount || 0) }));
    }
    const [loans] = await db.query(
      'SELECT datetoloan date,loanno documentNo,loannoreal realNo,loantype,amount,loanhospital,remark FROM drugstoretoloan WHERE pcucode=? AND drugcode=? AND datetoloan>=? AND datetoloan<=?',
      [settings.pcuCode, drugCode, cutoff, filters.today],
    );
    loans.forEach((row) => events.push({ type: String(row.loantype) === '2' ? 'LOAN_RETURN' : 'LOAN_OUT', ...row, amount: (String(row.loantype) === '2' ? 1 : -1) * Number(row.amount || 0) }));
    events.sort(traceSort);
    let balance = 0;
    events.forEach((event) => {
      balance += Number(event.amount || 0);
      event.runningBalance = balance;
      event.inPeriod = event.type !== 'OPENING' && event.date >= filters.startDate && event.date <= filters.endDate;
      event.afterPeriod = event.date > filters.endDate;
    });
    const openingEvent = [...events].reverse().find((event) => event.date < filters.startDate || event.type === 'OPENING');
    const closingEvent = [...events].reverse().find((event) => event.date <= filters.endDate);
    return {
      drug: { drugCode, drugName: drug.drugname, drugType: String(drug.drugtype), drugFlag: String(drug.drugflag || ''), unitName: drug.unitName },
      startDate: filters.startDate, endDate: filters.endDate, currentAsOf: filters.today,
      openingBalance: Number(openingEvent?.runningBalance || 0), closingBalance: Number(closingEvent?.runningBalance || 0), currentBalance: balance, events,
    };
  } finally { await db.end(); }
}

module.exports = { calculateBalanceRow, getOuterBalanceReport, getOuterBalanceTrace, normalizeFilters, rowMatchesFilters };
