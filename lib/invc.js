const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const mysql = require('mysql2/promise');
const { connect, getStock, normalizeAsOfDate } = require('./jhcis');

const DEFAULT_MAPPING_PATH = path.join(__dirname, '..', 'code-map', 'drugs_code_map.xlsx');

function mappingConnectionOptions(settings, includeDatabase = true) {
  return {
    host: settings.mappingHost,
    port: settings.mappingPort,
    user: settings.mappingUser,
    password: settings.mappingPassword,
    ...(includeDatabase ? { database: settings.mappingDatabase } : {}),
    charset: 'UTF8MB4_GENERAL_CI',
    connectTimeout: 10000,
    dateStrings: true,
  };
}

async function connectMapping(settings, includeDatabase = true) {
  return mysql.createConnection(mappingConnectionOptions(settings, includeDatabase));
}

function normalizeCode(value) {
  if (value === null || value === undefined) return '';
  const text = String(value).trim();
  return text.endsWith('.0') && /^\d+\.0$/.test(text) ? text.slice(0, -2) : text;
}

function readWorkbookRows(buffer, requiredColumns) {
  let workbook;
  try {
    workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false, raw: true });
  } catch (_) {
    throw new Error('ไม่สามารถอ่านไฟล์ Excel ได้ กรุณาตรวจว่าเป็นไฟล์ .xls หรือ .xlsx ที่สมบูรณ์');
  }
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error('ไฟล์ Excel ไม่มีชีตข้อมูล');
  const rawRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: null, raw: true });
  const rows = rawRows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [String(key).trim().toUpperCase(), value])));
  const headers = rows.length ? Object.keys(rows[0]) : [];
  const missing = requiredColumns.filter((column) => !headers.includes(column));
  if (missing.length) throw new Error(`ไฟล์ Excel ขาดคอลัมน์ ${missing.join(', ')}`);
  return { sheetName, rows };
}

function normalizeCodeMapRows(rows) {
  const normalized = rows.map((row, index) => ({
    workingCode: normalizeCode(row.WORKING_CODE ?? row.workingCode),
    drugCode: normalizeCode(row.DRUGCODE ?? row.drugCode),
    name: String(row.NAME ?? row.name ?? '').trim().slice(0, 255),
    active: String(row.ACTIVE ?? row.active ?? '1').trim() === '0' ? '0' : '1',
    rowNo: Number(row.ROW_NO ?? row.rowNo ?? index + 2),
  })).filter((row) => row.workingCode || row.drugCode || row.name);
  if (!normalized.length) throw new Error('ไฟล์ mapping ไม่มีรายการ');

  const seen = new Set();
  normalized.forEach((row) => {
    if (!row.workingCode || !row.drugCode) throw new Error(`mapping แถว ${row.rowNo} กรอกรหัสไม่ครบ`);
    const key = row.workingCode.toLocaleUpperCase('en-US');
    if (seen.has(key)) throw new Error(`working_code ${row.workingCode} ซ้ำในไฟล์ mapping`);
    seen.add(key);
  });
  return normalized;
}

function aggregateDispRows(rows) {
  const groups = new Map();
  rows.forEach((row, index) => {
    const workingCode = normalizeCode(row.WORKING_CODE);
    // HOSP_CODE/HOST_CODE belongs to BMS HostXP. It is deliberately ignored:
    // it is not a JHCIS drug code or a facility code for this workflow.
    const key = workingCode || `__INVALID_ROW_${index + 2}`;
    const quantity = Number(row.QTY_DISP);
    const validQuantity = Number.isInteger(quantity) && quantity > 0;
    const current = groups.get(key) || {
      workingCode,
      qtySmall: 0,
      sourceRows: [],
      errors: [],
    };
    current.sourceRows.push(index + 2);
    if (!workingCode) current.errors.push(`แถว ${index + 2}: WORKING_CODE ว่าง`);
    if (!validQuantity) current.errors.push(`แถว ${index + 2}: QTY_DISP ต้องเป็นจำนวนเต็มมากกว่า 0`);
    else current.qtySmall += quantity;
    groups.set(key, current);
  });
  return [...groups.values()];
}

function chooseCanonicalPack(lots) {
  const sizes = [...new Set(lots.map((lot) => Number(lot.packamount)).filter((size) => Number.isInteger(size) && size > 0))];
  const packagedSizes = sizes.filter((size) => size > 1);
  if (packagedSizes.length > 1) return { conflict: true, sizes };
  return { conflict: false, sizes, packAmount: packagedSizes[0] || sizes[0] || null };
}

function allocateImportItem(item, stockRows, outDate) {
  const base = { ...item, allocations: [], eligibleLots: [] };
  if (item.errors?.length) return { ...base, status: 'INVALID_QTY', message: item.errors.join('; ') };
  if (!item.mapping) return { ...base, status: 'UNMAPPED', message: `ไม่พบ mapping ของ ${item.workingCodes.join(', ')}` };
  if (String(item.mapping.mapActive) !== '1' || String(item.mapping.drugflag) !== '1') {
    return { ...base, status: 'INACTIVE_DRUG', message: `${item.mapping.drugcode} ถูกปิดใช้งาน` };
  }

  const allLots = stockRows.filter((row) => row.drugcode === item.mapping.drugcode
    && !row.isBlocked && Number(row.availableRemain) > 0
    && /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/.test(String(row.dateexpire))
    && !String(row.dateexpire).startsWith('0000-'))
    .map((row) => ({ ...row, isExpired: String(row.dateexpire) < outDate }));
  if (!allLots.length) return { ...base, status: 'NO_STOCK', message: 'ไม่พบล็อตที่มีคงเหลือให้เบิกและมีวันหมดอายุถูกต้อง' };

  const pack = chooseCanonicalPack(allLots);
  if (pack.conflict) {
    return { ...base, status: 'PACK_DATA_CONFLICT', packSizes: pack.sizes, message: `พบขนาดบรรจุมากกว่าหนึ่งค่า: ${pack.sizes.join(', ')}` };
  }
  const packAmount = pack.packAmount;
  const eligibleLots = allLots.filter((row) => Number(row.packamount) === packAmount);
  base.eligibleLots = eligibleLots;
  base.packAmount = packAmount;
  base.packUnitName = eligibleLots[0]?.packunitname || eligibleLots[0]?.packunit || 'หน่วยย่อย';
  base.lotUnitName = eligibleLots[0]?.lotunitname || eligibleLots[0]?.lotunit || 'หน่วยใหญ่';
  if (item.qtySmall % packAmount !== 0) {
    const lower = Math.floor(item.qtySmall / packAmount) * packAmount;
    const upper = Math.ceil(item.qtySmall / packAmount) * packAmount;
    return { ...base, status: 'NOT_DIVISIBLE', suggestedLower: lower, suggestedUpper: upper, message: `${item.qtySmall.toLocaleString('th-TH')} หารขนาดบรรจุ ${packAmount.toLocaleString('th-TH')} ไม่ลงตัว` };
  }

  const packsRequired = item.qtySmall / packAmount;
  base.packsRequired = packsRequired;
  const byExpiry = new Map();
  eligibleLots.forEach((lot) => {
    const existing = byExpiry.get(lot.dateexpire);
    if (!existing || Number(lot.availableRemain) > Number(existing.availableRemain)) byExpiry.set(lot.dateexpire, lot);
  });
  const usableLots = [...byExpiry.values()].sort((left, right) => String(left.dateexpire).localeCompare(String(right.dateexpire))
    || String(left.lotno || '').localeCompare(String(right.lotno || ''), 'th', { numeric: true }));
  const usableCapacity = usableLots.reduce((sum, lot) => sum + Number(lot.availableRemain), 0);
  const totalCapacity = eligibleLots.reduce((sum, lot) => sum + Number(lot.availableRemain), 0);
  if (usableCapacity < packsRequired) {
    const collision = totalCapacity >= packsRequired;
    return {
      ...base,
      status: collision ? 'SAME_EXPIRY_LOT_CONFLICT' : 'INSUFFICIENT_STOCK',
      availablePacks: usableCapacity,
      availableSmall: usableCapacity * packAmount,
      message: collision
        ? 'สต็อกพอแต่ต้องใช้หลายล็อตที่หมดอายุวันเดียวกัน ซึ่ง JHCIS เก็บในใบเดียวไม่ได้'
        : `มีเพียง ${(usableCapacity * packAmount).toLocaleString('th-TH')} หน่วยย่อย`,
    };
  }

  let remaining = packsRequired;
  const allocations = [];
  for (const lot of usableLots) {
    if (remaining <= 0) break;
    const quantityPacks = Math.min(remaining, Number(lot.availableRemain));
    if (quantityPacks > 0) allocations.push({ ...lot, quantityPacks });
    remaining -= quantityPacks;
  }
  return { ...base, status: 'READY', message: `พร้อมเบิก ${packsRequired.toLocaleString('th-TH')} ${base.lotUnitName}`, allocations };
}

async function ensureWebTables(settings, connection = null) {
  if (!/^[0-9A-Za-z_]+$/.test(settings.mappingDatabase)) throw new Error('ชื่อฐานข้อมูล Mapping ไม่ถูกต้อง');
  if (!connection) {
    const server = await connectMapping(settings, false);
    try {
      await server.query(`CREATE DATABASE IF NOT EXISTS \`${settings.mappingDatabase}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci`);
    } finally { await server.end(); }
  }
  const db = connection || await connectMapping(settings);
  try {
    await db.query(`CREATE TABLE IF NOT EXISTS web_drug_code_map (
      pcucode VARCHAR(9) NOT NULL,
      working_code VARCHAR(50) NOT NULL,
      drugcode CHAR(50) NOT NULL,
      map_name VARCHAR(255) NULL,
      active CHAR(1) NOT NULL DEFAULT '1',
      source_file VARCHAR(255) NULL,
      updated_at DATETIME NOT NULL,
      PRIMARY KEY (pcucode, working_code),
      KEY idx_web_drug_code_map_drugcode (drugcode)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  } finally {
    if (!connection) await db.end();
  }
}

async function importCodeMap(settings, buffer, fileName = 'drugs_code_map.xlsx') {
  const { rows } = readWorkbookRows(buffer, ['WORKING_CODE', 'DRUGCODE']);
  const normalized = normalizeCodeMapRows(rows);

  return saveCodeMapRows(settings, normalized, fileName);
}

async function validateDrugCodes(settings, rows) {
  const codes = [...new Set(rows.map((row) => row.drugCode).filter(Boolean))];
  const jhcisDb = await connect(settings);
  try {
    let found = [];
    if (codes.length) [found] = await jhcisDb.query(
      'SELECT drugcode,drugname,drugflag FROM cdrug WHERE drugcode IN (?)',
      [codes],
    );
    const foundByCode = new Map(found.map((row) => [String(row.drugcode).trim(), row]));
    const missing = codes.filter((code) => !foundByCode.has(code));
    if (missing.length) throw new Error(`ไม่พบ drugcode ใน JHCIS: ${missing.slice(0, 20).join(', ')}`);
    return foundByCode;
  } finally { await jhcisDb.end(); }
}

async function saveCodeMapRows(settings, inputRows, fileName = 'manual') {
  const normalized = normalizeCodeMapRows(inputRows);

  await ensureWebTables(settings);
  const foundByCode = await validateDrugCodes(settings, normalized);
  const db = await connectMapping(settings);
  try {
    await db.beginTransaction();
    for (const row of normalized) {
      const jhcisDrug = foundByCode.get(row.drugCode);
      await db.query(
        `INSERT INTO web_drug_code_map
          (pcucode,working_code,drugcode,map_name,active,source_file,updated_at)
         VALUES (?,?,?,?,?,?,NOW())
         ON DUPLICATE KEY UPDATE drugcode=VALUES(drugcode),map_name=VALUES(map_name),
           active=VALUES(active),source_file=VALUES(source_file),updated_at=NOW()`,
        [settings.pcuCode, row.workingCode, row.drugCode, row.name || jhcisDrug.drugname || null,
          row.active, String(fileName).slice(0, 255)],
      );
    }
    await db.commit();
    return { imported: normalized.length, fileName };
  } catch (error) {
    try { await db.rollback(); } catch (_) { /* no active transaction */ }
    throw error;
  } finally {
    await db.end();
  }
}

async function previewCodeMapImport(settings, buffer, fileName = 'drugs_code_map.xlsx') {
  const { sheetName, rows } = readWorkbookRows(buffer, ['WORKING_CODE', 'DRUGCODE']);
  if (rows.length > 5000) throw new Error('ไฟล์ mapping มีมากกว่า 5,000 แถว กรุณาแบ่งไฟล์ก่อนนำเข้า');
  const normalized = normalizeCodeMapRows(rows);
  const foundByCode = await validateDrugCodes(settings, normalized);
  await ensureWebTables(settings);
  const db = await connectMapping(settings);
  try {
    const workingCodes = normalized.map((row) => row.workingCode);
    let existing = [];
    if (workingCodes.length) [existing] = await db.query(
      'SELECT working_code,drugcode FROM web_drug_code_map WHERE pcucode=? AND working_code IN (?)',
      [settings.pcuCode, workingCodes],
    );
    const existingByCode = new Map(existing.map((row) => [String(row.working_code).trim(), String(row.drugcode).trim()]));
    const items = normalized.map((row) => {
      const drug = foundByCode.get(row.drugCode);
      const previousDrugCode = existingByCode.get(row.workingCode) || null;
      return {
        ...row,
        name: row.name || drug.drugname || '',
        jhcisDrugName: drug.drugname || '',
        drugActive: String(drug.drugflag) === '1',
        previousDrugCode,
        action: previousDrugCode ? (previousDrugCode === row.drugCode ? 'unchanged' : 'update') : 'create',
      };
    });
    return {
      mode: 'preview', fileName, sheetName, total: items.length,
      createCount: items.filter((row) => row.action === 'create').length,
      updateCount: items.filter((row) => row.action === 'update').length,
      unchangedCount: items.filter((row) => row.action === 'unchanged').length,
      items,
    };
  } finally { await db.end(); }
}

async function listCodeMaps(settings, search = '') {
  await initializeInvc(settings);
  const db = await connectMapping(settings);
  const term = String(search || '').trim();
  try {
    const params = [settings.pcuCode];
    let where = 'WHERE pcucode=?';
    if (term) {
      where += ' AND (working_code LIKE ? OR drugcode LIKE ? OR map_name LIKE ?)';
      const like = `%${term}%`;
      params.push(like, like, like);
    }
    const [rows] = await db.query(
      `SELECT working_code,drugcode,map_name,active,source_file,updated_at
         FROM web_drug_code_map ${where}
        ORDER BY working_code LIMIT 2000`,
      params,
    );
    return rows.map((row) => ({
      workingCode: String(row.working_code).trim(),
      drugCode: String(row.drugcode).trim(),
      name: row.map_name || '',
      active: String(row.active) === '1',
      sourceFile: row.source_file || '',
      updatedAt: row.updated_at,
    }));
  } finally { await db.end(); }
}

async function saveCodeMap(settings, input, originalWorkingCode = '') {
  const row = normalizeCodeMapRows([{ ...input, rowNo: 1 }])[0];
  await ensureWebTables(settings);
  const foundByCode = await validateDrugCodes(settings, [row]);
  const db = await connectMapping(settings);
  const original = normalizeCode(originalWorkingCode);
  try {
    await db.beginTransaction();
    if (original && original !== row.workingCode) {
      const [collision] = await db.query(
        'SELECT working_code FROM web_drug_code_map WHERE pcucode=? AND working_code=?',
        [settings.pcuCode, row.workingCode],
      );
      if (collision.length) throw new Error(`working_code ${row.workingCode} มีอยู่แล้ว`);
      await db.query('DELETE FROM web_drug_code_map WHERE pcucode=? AND working_code=?', [settings.pcuCode, original]);
    }
    const drug = foundByCode.get(row.drugCode);
    await db.query(
      `INSERT INTO web_drug_code_map
        (pcucode,working_code,drugcode,map_name,active,source_file,updated_at)
       VALUES (?,?,?,?,?,'manual',NOW())
       ON DUPLICATE KEY UPDATE drugcode=VALUES(drugcode),map_name=VALUES(map_name),
         active=VALUES(active),source_file='manual',updated_at=NOW()`,
      [settings.pcuCode, row.workingCode, row.drugCode, row.name || drug.drugname || null, row.active],
    );
    await db.commit();
    return { ...row, name: row.name || drug.drugname || '' };
  } catch (error) {
    try { await db.rollback(); } catch (_) { /* no active transaction */ }
    throw error;
  } finally { await db.end(); }
}

async function deleteCodeMap(settings, workingCode) {
  const code = normalizeCode(workingCode);
  if (!code) throw new Error('กรุณาระบุ working_code');
  await ensureWebTables(settings);
  const db = await connectMapping(settings);
  try {
    const [result] = await db.query(
      'DELETE FROM web_drug_code_map WHERE pcucode=? AND working_code=?',
      [settings.pcuCode, code],
    );
    if (!result.affectedRows) throw new Error(`ไม่พบ working_code ${code}`);
    return { deleted: true, workingCode: code };
  } finally { await db.end(); }
}

async function initializeInvc(settings) {
  await ensureWebTables(settings);
  const db = await connectMapping(settings);
  let existing = 0;
  try {
    await ensureWebTables(settings, db);
    const [[count]] = await db.query('SELECT COUNT(*) count FROM web_drug_code_map WHERE pcucode=?', [settings.pcuCode]);
    existing = Number(count.count);
  } finally { await db.end(); }
  if (existing === 0 && fs.existsSync(DEFAULT_MAPPING_PATH)) {
    return importCodeMap(settings, fs.readFileSync(DEFAULT_MAPPING_PATH), path.basename(DEFAULT_MAPPING_PATH));
  }
  return { imported: 0, existing };
}

async function getCodeMapStats(settings) {
  await initializeInvc(settings);
  const db = await connectMapping(settings);
  const jhcisDb = await connect(settings);
  try {
    const [maps] = await db.query('SELECT working_code,drugcode,active FROM web_drug_code_map WHERE pcucode=?', [settings.pcuCode]);
    const codes = [...new Set(maps.map((row) => String(row.drugcode).trim()))];
    let drugs = [];
    if (codes.length) [drugs] = await jhcisDb.query('SELECT drugcode,drugflag FROM cdrug WHERE drugcode IN (?)', [codes]);
    const drugByCode = new Map(drugs.map((row) => [String(row.drugcode).trim(), row]));
    return {
      database: settings.mappingDatabase,
      host: settings.mappingHost,
      port: settings.mappingPort,
      total: maps.length,
      active: maps.filter((row) => String(row.active) === '1').length,
      missing: maps.filter((row) => !drugByCode.has(String(row.drugcode).trim())).length,
      inactiveDrug: maps.filter((row) => drugByCode.has(String(row.drugcode).trim()) && String(drugByCode.get(String(row.drugcode).trim()).drugflag) !== '1').length,
    };
  } finally { await db.end(); await jhcisDb.end(); }
}

async function previewInvcImport(settings, buffer, fileName, outDateValue) {
  const outDate = normalizeAsOfDate(outDateValue);
  await initializeInvc(settings);
  const { sheetName, rows } = readWorkbookRows(buffer, ['QTY_DISP', 'WORKING_CODE']);
  if (rows.length > 5000) throw new Error('ไฟล์มีมากกว่า 5,000 แถว กรุณาแบ่งไฟล์ก่อนนำเข้า');
  const aggregated = aggregateDispRows(rows);
  const db = await connectMapping(settings);
  const jhcisDb = await connect(settings);
  let mappings;
  try {
    const workingCodes = [...new Set(aggregated.map((row) => row.workingCode).filter(Boolean))];
    if (workingCodes.length) {
      [mappings] = await db.query(
        `SELECT working_code,drugcode,map_name,active mapActive
           FROM web_drug_code_map
          WHERE pcucode=? AND working_code IN (?)`,
        [settings.pcuCode, workingCodes],
      );
    } else mappings = [];
    const drugCodes = [...new Set(mappings.map((row) => String(row.drugcode).trim()))];
    let drugs = [];
    if (drugCodes.length) [drugs] = await jhcisDb.query('SELECT drugcode,drugname,drugflag FROM cdrug WHERE drugcode IN (?)', [drugCodes]);
    const drugByCode = new Map(drugs.map((row) => [String(row.drugcode).trim(), row]));
    mappings = mappings.map((row) => ({ ...row, ...(drugByCode.get(String(row.drugcode).trim()) || { drugname: null, drugflag: null }) }));
  } finally { await db.end(); await jhcisDb.end(); }
  const mappingByWorking = new Map(mappings.map((row) => [String(row.working_code).trim(), row]));

  const resolvedGroups = new Map();
  const unresolved = [];
  aggregated.forEach((row) => {
    const mapping = mappingByWorking.get(row.workingCode) || null;
    if (row.errors.length || !mapping) {
      unresolved.push({ ...row, workingCodes: row.workingCode ? [row.workingCode] : [], mapping });
      return;
    }
    const key = String(mapping.drugcode).trim();
    const current = resolvedGroups.get(key) || {
      workingCodes: [],
      qtySmall: 0,
      sourceRows: [],
      errors: [],
      mapping,
    };
    if (!current.workingCodes.includes(row.workingCode)) current.workingCodes.push(row.workingCode);
    current.qtySmall += row.qtySmall;
    current.sourceRows.push(...row.sourceRows);
    resolvedGroups.set(key, current);
  });

  const stock = await getStock(settings, null, outDate);
  const items = [...resolvedGroups.values(), ...unresolved].map((item) => allocateImportItem(item, stock, outDate));
  const fingerprint = crypto.createHash('sha256').update(buffer).digest('hex');
  return {
    fileName,
    sheetName,
    fingerprint,
    outDate,
    sourceRowCount: rows.length,
    groupedItemCount: items.length,
    readyCount: items.filter((item) => item.status === 'READY').length,
    blockedCount: items.filter((item) => item.status !== 'READY').length,
    items,
  };
}

async function testMappingConnection(settings) {
  await ensureWebTables(settings);
  const db = await connectMapping(settings);
  try {
    const [[version]] = await db.query('SELECT VERSION() version');
    return { version: version.version, database: settings.mappingDatabase, host: settings.mappingHost, port: settings.mappingPort };
  } finally { await db.end(); }
}

module.exports = {
  aggregateDispRows,
  allocateImportItem,
  deleteCodeMap,
  ensureWebTables,
  getCodeMapStats,
  importCodeMap,
  initializeInvc,
  listCodeMaps,
  normalizeCode,
  normalizeCodeMapRows,
  previewInvcImport,
  previewCodeMapImport,
  readWorkbookRows,
  saveCodeMap,
  saveCodeMapRows,
  testMappingConnection,
};
