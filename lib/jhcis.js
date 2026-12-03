const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');

function connectionOptions(settings) {
  return {
    host: settings.host,
    port: settings.port,
    user: settings.user,
    password: settings.password,
    database: settings.database,
    charset: 'UTF8_GENERAL_CI',
    connectTimeout: 10000,
    dateStrings: true,
    decimalNumbers: true,
    supportBigNumbers: true,
  };
}

async function connect(settings) {
  return mysql.createConnection(connectionOptions(settings));
}

async function testConnection(settings) {
  const db = await connect(settings);
  try {
    const [[version]] = await db.query('SELECT VERSION() AS version');
    const [[schema]] = await db.query(
      `SELECT COUNT(*) AS found
         FROM information_schema.tables
        WHERE table_schema = ?
          AND table_name IN (
            'cdrug','drugrepositorytaken','drugrepositorytakendetail',
            'drugrepositoryout','drugrepositoryoutdetail',
            'drugstorereceive','drugstorereceivedetail'
          )`,
      [settings.database],
    );
    if (Number(schema.found) !== 7) throw new Error('โครงสร้างฐานข้อมูล JHCIS ไม่ครบ');
    const [[office]] = await db.query('SELECT offid FROM office WHERE offid = ? LIMIT 1', [settings.pcuCode]);
    if (!office) throw new Error(`ไม่พบรหัสสถานบริการ ${settings.pcuCode}`);
    return { version: version.version, pcuCode: office.offid };
  } finally {
    await db.end();
  }
}

const stockSql = `
  SELECT physical.pcucode,
         physical.drugcode,
         COALESCE(cdrug.drugname, physical.drugcode) AS drugname,
         physical.dateexpire,
         physical.lotno,
         physical.lotunit,
         physical.lotprice,
         physical.packamount,
         physical.packunit,
         COALESCE(lotunits.unitsellname, physical.lotunit) AS lotunitname,
         COALESCE(outerunits.unitsellname, physical.packunit) AS outerunitdefault,
         physical.remain
    FROM (
      SELECT movement.pcucode,
             movement.drugcode,
             movement.dateexpire,
             TRIM(COALESCE(movement.lotno,'')) AS lotno,
             movement.packamount,
             COALESCE(MAX(CASE WHEN movement.qtyin > 0 THEN movement.lotunit END),
                      MAX(movement.lotunit)) AS lotunit,
             COALESCE(MAX(CASE WHEN movement.qtyin > 0 THEN movement.lotprice END),0) AS lotprice,
             COALESCE(MAX(CASE WHEN movement.qtyin > 0 THEN movement.packunit END),
                      MAX(movement.packunit)) AS packunit,
             SUM(movement.qtyin) - SUM(movement.qtyout) AS remain
        FROM (
      SELECT drugrepositorytakendetail.pcucode,
             drugrepositorytakendetail.drugcode,
             drugrepositorytakendetail.dateexpire,
             drugrepositorytakendetail.lotno,
             drugrepositorytakendetail.lotunit,
             drugrepositorytakendetail.lotprice,
             drugrepositorytakendetail.packamount,
             drugrepositorytakendetail.packunit,
             drugrepositorytakendetail.lotamount AS qtyin,
             0 AS qtyout
       FROM drugrepositorytakendetail
       JOIN drugrepositorytaken
          ON drugrepositorytaken.pcucode = drugrepositorytakendetail.pcucode
         AND drugrepositorytaken.takenno = drugrepositorytakendetail.takenno
       WHERE drugrepositorytakendetail.pcucode = ?
         AND drugrepositorytaken.takendate <= ?
      UNION ALL
      SELECT drugrepositoryoutdetail.pcucode,
             drugrepositoryoutdetail.drugcode,
             drugrepositoryoutdetail.dateexpire,
             drugrepositoryoutdetail.lotno,
             drugrepositoryoutdetail.lotunit,
             drugrepositoryoutdetail.lotprice,
             drugrepositoryoutdetail.packamount,
             drugrepositoryoutdetail.packunit,
             0 AS qtyin,
             drugrepositoryoutdetail.lotamount AS qtyout
        FROM drugrepositoryoutdetail
        JOIN drugrepositoryout
          ON drugrepositoryout.pcucode = drugrepositoryoutdetail.pcucode
         AND drugrepositoryout.outno = drugrepositoryoutdetail.outno
         AND drugrepositoryout.runno = drugrepositoryoutdetail.runno
       WHERE drugrepositoryoutdetail.pcucode = ?
         AND drugrepositoryout.outdate <= ?
        ) movement
       GROUP BY movement.pcucode, movement.drugcode, movement.dateexpire,
                TRIM(COALESCE(movement.lotno,'')), movement.packamount
      HAVING remain > 0
    ) physical
    LEFT JOIN cdrug ON cdrug.drugcode = physical.drugcode
    LEFT JOIN cdrugunitsell AS lotunits ON lotunits.unitsellcode = physical.lotunit
    LEFT JOIN cdrugunitsell AS outerunits ON outerunits.unitsellcode = cdrug.unitsell
   ORDER BY physical.dateexpire, drugname, physical.lotno`;

function todayBangkok() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
}

function normalizeAsOfDate(value) {
  const date = String(value || todayBangkok());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
    throw new Error('วันที่คำนวณสต๊อกไม่ถูกต้อง');
  }
  if (date > todayBangkok()) throw new Error('วันที่คำนวณสต๊อกห้ามเป็นวันในอนาคต');
  return date;
}

function drugCodeCategory(drugCode) {
  const code = String(drugCode || '').trim();
  const match = code.match(/^[A-Za-z]+/);
  return match ? match[0].toUpperCase() : '0-9/อื่นๆ';
}

function displayUnitName(value, fallback = '') {
  const raw = String(value || '').trim();
  const names = {
    TAB: 'เม็ด', BOT: 'ขวด', PCS: 'ชิ้น', TUBE: 'หลอด',
    PACK: 'แพ็ก', ROLL: 'ม้วน', CAP: 'แคปซูล', KG: 'กิโลกรัม',
    SAC: 'ซอง/ถุง', VIAL: 'ขวดไวแอล', AMP: 'หลอดแอมพูล', BOX: 'กล่อง',
  };
  return names[raw.toUpperCase()] || raw || String(fallback || '').trim();
}

async function getStock(settings, connection = null, asOfDate = null) {
  const db = connection || await connect(settings);
  try {
    const asOf = normalizeAsOfDate(asOfDate);
    const [rows] = await db.query(stockSql, [settings.pcuCode, asOf, settings.pcuCode, asOf]);
    let currentByLot = null;
    if (asOf < todayBangkok()) {
      const currentDate = todayBangkok();
      const [currentRows] = await db.query(stockSql, [settings.pcuCode, currentDate, settings.pcuCode, currentDate]);
      currentByLot = new Map(currentRows.map((row) => [
        [row.drugcode, row.dateexpire, String(row.lotno || '').trim(), Number(row.packamount || 1)].join('|'),
        Number(row.remain || 0),
      ]));
    }
    const collator = new Intl.Collator('th', { numeric: true, sensitivity: 'base' });
    return rows.map((row) => {
      const remain = Number(row.remain || 0);
      const packamount = Number(row.packamount || 1);
      const key = [row.drugcode, row.dateexpire, String(row.lotno || '').trim(), packamount].join('|');
      const currentRemain = currentByLot ? Number(currentByLot.get(key) || 0) : remain;
      const availableRemain = Math.max(0, Math.min(remain, currentRemain));
      return {
        ...row,
        category: drugCodeCategory(row.drugcode),
        remain,
        currentRemain,
        availableRemain,
        isHistorical: Boolean(currentByLot),
        isBlocked: Boolean(currentByLot) && currentRemain <= 0,
        isLimited: Boolean(currentByLot) && currentRemain > 0 && currentRemain < remain,
        packamount,
        lotprice: Number(row.lotprice || 0),
        lotunitname: displayUnitName(row.lotunitname || row.lotunit, 'หน่วยใหญ่'),
        packunitname: displayUnitName(row.packunit, row.outerunitdefault || 'หน่วย'),
      };
    }).sort((left, right) => Number(left.category === '0-9/อื่นๆ') - Number(right.category === '0-9/อื่นๆ')
      || collator.compare(left.category, right.category)
      || collator.compare(left.drugname, right.drugname)
      || collator.compare(left.drugcode, right.drugcode)
      || String(left.dateexpire).localeCompare(String(right.dateexpire))
      || collator.compare(left.lotno || '', right.lotno || ''));
  } finally {
    if (!connection) await db.end();
  }
}

async function getLotMovements(settings, filters) {
  const drugCode = String(filters.drugCode || '').trim();
  const lotNo = String(filters.lotNo || '').trim();
  const dateExpire = String(filters.dateExpire || '').trim();
  const packAmount = Number(filters.packAmount);
  const asOf = normalizeAsOfDate(filters.asOf || null);
  if (!drugCode || !/^\d{4}-\d{2}-\d{2}$/.test(dateExpire)
    || !Number.isInteger(packAmount) || packAmount <= 0) {
    throw new Error('ข้อมูลล็อตไม่ถูกต้อง');
  }

  const db = await connect(settings);
  try {
    const params = [settings.pcuCode, drugCode, lotNo, dateExpire, packAmount, asOf];
    const [received] = await db.query(
      `SELECT 'IN' AS movementType, h.takendate AS movementDate,
              h.takenno AS documentNo, h.realno AS realNo,
              h.companyname AS sourceName, d.lotamount AS quantityPacks,
              d.lotprice AS unitPrice, d.lotunit,
              COALESCE(u.unitsellname,d.lotunit) AS lotUnitName,
              d.packamount, d.packunit,
              d.lotamount * d.lotprice AS totalValue
         FROM drugrepositorytakendetail d
         JOIN drugrepositorytaken h
           ON h.pcucode=d.pcucode AND h.takenno=d.takenno
         LEFT JOIN cdrugunitsell u ON u.unitsellcode=TRIM(d.lotunit)
        WHERE d.pcucode=? AND d.drugcode=?
          AND TRIM(COALESCE(d.lotno,''))=? AND d.dateexpire=?
          AND d.packamount=? AND h.takendate<=?
        ORDER BY h.takendate, h.takenno`,
      params,
    );
    const [issued] = await db.query(
      `SELECT 'OUT' AS movementType, h.outdate AS movementDate,
              h.outno AS documentNo, h.realno AS realNo,
              h.companyname AS sourceName, d.lotamount AS quantityPacks,
              d.lotprice AS unitPrice, d.lotunit,
              COALESCE(u.unitsellname,d.lotunit) AS lotUnitName,
              d.packamount, d.packunit,
              d.lotamount * d.lotprice AS totalValue
         FROM drugrepositoryoutdetail d
         JOIN drugrepositoryout h
           ON h.pcucode=d.pcucode AND h.outno=d.outno AND h.runno=d.runno
         LEFT JOIN cdrugunitsell u ON u.unitsellcode=TRIM(d.lotunit)
        WHERE d.pcucode=? AND d.drugcode=?
          AND TRIM(COALESCE(d.lotno,''))=? AND d.dateexpire=?
          AND d.packamount=? AND h.outdate<=?
        ORDER BY h.outdate, h.outno`,
      params,
    );
    return {
      received: received.map((row) => ({ ...row, lotUnitName: displayUnitName(row.lotUnitName || row.lotunit, 'หน่วยใหญ่'), packUnitName: displayUnitName(row.packunit), quantityPacks: Number(row.quantityPacks), unitPrice: Number(row.unitPrice || 0), totalValue: Number(row.totalValue || 0) })),
      issued: issued.map((row) => ({ ...row, lotUnitName: displayUnitName(row.lotUnitName || row.lotunit, 'หน่วยใหญ่'), packUnitName: displayUnitName(row.packunit), quantityPacks: Number(row.quantityPacks), unitPrice: Number(row.unitPrice || 0), totalValue: Number(row.totalValue || 0) })),
    };
  } finally {
    await db.end();
  }
}

function sameLot(row, item) {
  return row.drugcode === item.drugCode
    && row.dateexpire === item.dateExpire
    && String(row.lotno || '').trim() === String(item.lotNo || '').trim()
    && Number(row.packamount) === Number(item.packAmount);
}

function validateRequest(body) {
  if (!body || !Array.isArray(body.items) || body.items.length === 0) {
    throw new Error('ยังไม่มีรายการยาที่ต้องการเบิก');
  }
  const seen = new Set();
  const items = body.items.map((item) => {
    const normalized = {
      drugCode: String(item.drugCode || '').trim(),
      dateExpire: String(item.dateExpire || '').trim(),
      lotNo: String(item.lotNo || '').trim(),
      packAmount: Number(item.packAmount),
      packUnit: String(item.packUnit || '').trim().slice(0, 30),
      quantityPacks: Number(item.quantityPacks),
    };
    if (!normalized.drugCode || !/^\d{4}-\d{2}-\d{2}$/.test(normalized.dateExpire)) {
      throw new Error('ข้อมูลยา/วันหมดอายุไม่ถูกต้อง');
    }
    if (!Number.isInteger(normalized.quantityPacks) || normalized.quantityPacks <= 0) {
      throw new Error(`จำนวนเบิกของ ${normalized.drugCode} ต้องเป็นจำนวนเต็มมากกว่า 0`);
    }
    if (!Number.isInteger(normalized.packAmount) || normalized.packAmount <= 0) {
      throw new Error(`ขนาดบรรจุของ ${normalized.drugCode} ไม่ถูกต้อง`);
    }
    if (!normalized.packUnit) {
      throw new Error(`กรุณาระบุหน่วยคลังย่อยของ ${normalized.drugCode}`);
    }
    const detailKey = `${normalized.drugCode}|${normalized.dateExpire}`;
    if (seen.has(detailKey)) {
      throw new Error(`JHCIS ไม่อนุญาตให้รหัสยา ${normalized.drugCode} มีหลายล็อตที่หมดอายุ ${normalized.dateExpire} ในใบเดียว`);
    }
    seen.add(detailKey);
    return normalized;
  });
  const outDate = String(body.outDate || todayBangkok());
  const today = todayBangkok();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(outDate) || Number.isNaN(Date.parse(`${outDate}T00:00:00Z`))) {
    throw new Error('วันที่เบิกไม่ถูกต้อง');
  }
  if (outDate > today) throw new Error('วันที่เบิกห้ามเป็นวันในอนาคต');

  const issueType = String(body.issueType || '3');
  if (!['1', '2', '3'].includes(issueType)) throw new Error('ประเภทการเบิกไม่ถูกต้อง');

  return {
    items,
    outDate,
    issueType,
    realNo: String(body.realNo || '').trim().slice(0, 30),
    companyName: String(body.companyName || '').trim().slice(0, 255),
    remark: String(body.remark || '').trim().slice(0, 255),
  };
}

async function issueToOuterStore(settings, body) {
  const request = validateRequest(body);
  const db = await connect(settings);
  let locked = false;
  let assigned = null;
  let outHeaderInserted = false;
  let receiveHeaderInserted = false;

  try {
    await db.query(`LOCK TABLES
      office READ,
      drugrepositorytaken READ,
      drugrepositorytakendetail READ,
      drugrepositoryout WRITE,
      drugrepositoryoutdetail WRITE,
      drugstorereceive WRITE,
      drugstorereceivedetail WRITE,
      cdrug READ,
      cdrugunitsell AS lotunits READ,
      cdrugunitsell AS outerunits READ`);
    locked = true;

    const [[office]] = await db.query('SELECT daydrugstore FROM office WHERE offid=? LIMIT 1', [settings.pcuCode]);
    if (office && office.daydrugstore && request.outDate < office.daydrugstore) {
      throw new Error(`วันที่เบิกต้องไม่ก่อนวันเริ่มใช้คลังยา ${office.daydrugstore}`);
    }

    const stock = await getStock(settings, db, request.outDate);
    const selected = request.items.map((item) => {
      const row = stock.find((candidate) => sameLot(candidate, item));
      if (!row) throw new Error(`ไม่พบล็อตหรือสต๊อกของ ${item.drugCode}`);
      if (row.isBlocked) {
        throw new Error(`${row.drugname} Lot ${row.lotno || '-'} ถูกเบิกหมดแล้วในรายการภายหลัง กรุณายกเลิกใบเบิกภายหลังก่อน`);
      }
      if (item.quantityPacks > row.availableRemain) {
        throw new Error(`${row.drugname} Lot ${row.lotno || '-'} เบิกย้อนหลังได้ไม่เกิน ${row.availableRemain} ${row.lotunit || 'หน่วยใหญ่'} เพราะมีการเบิกในวันถัดมาแล้ว`);
      }
      return { ...row, packunit: item.packUnit, quantityPacks: item.quantityPacks };
    });

    const [[outNumbers]] = await db.query(
      `SELECT COALESCE(MAX(CASE WHEN pcucode=? THEN outno END),0)+1 AS outno,
              COALESCE(MAX(runno),0)+1 AS runno
         FROM drugrepositoryout`,
      [settings.pcuCode],
    );
    let receiveNo = null;
    if (request.issueType === '3') {
      const [[receiveNumber]] = await db.query(
        'SELECT COALESCE(MAX(receiveno),0)+1 AS receiveno FROM drugstorereceive WHERE pcucode=?',
        [settings.pcuCode],
      );
      receiveNo = Number(receiveNumber.receiveno);
    }
    assigned = { outNo: Number(outNumbers.outno), runNo: Number(outNumbers.runno), receiveNo };

    await db.query(
      `INSERT INTO drugrepositoryout
        (pcucode,outno,runno,outtype,outdate,realno,companyname,remark)
       VALUES (?,?,?,?,?,?,?,?)`,
      [settings.pcuCode, assigned.outNo, assigned.runNo, request.issueType, request.outDate,
        request.realNo || null, request.companyName || null, request.remark || null],
    );
    outHeaderInserted = true;

    for (const item of selected) {
      await db.query(
        `INSERT INTO drugrepositoryoutdetail
          (pcucode,outno,runno,drugcode,dateexpire,lotno,lotamount,lotunit,
           lotprice,packamount,packunit,remain)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [settings.pcuCode, assigned.outNo, assigned.runNo, item.drugcode,
          item.dateexpire, item.lotno || null, item.quantityPacks, item.lotunit || null,
          item.lotprice, item.packamount, item.packunit || null,
          item.remain],
      );
    }

    if (request.issueType === '3') {
      await db.query(
        `INSERT INTO drugstorereceive
          (pcucode,receiveno,receivedate,receitype,recievenoreal,companyname,remark)
         VALUES (?,?,?,'0',?,?,?)`,
        [settings.pcuCode, assigned.receiveNo, request.outDate, String(assigned.outNo),
          request.companyName || null, request.remark || null],
      );
      receiveHeaderInserted = true;

      for (const item of selected) {
        const amount = item.quantityPacks * item.packamount;
        const unitCost = item.packamount ? item.lotprice / item.packamount : item.lotprice;
        await db.query(
          `INSERT INTO drugstorereceivedetail
            (pcucode,receiveno,drugcode,amount,cost,expiredate,lotno,remark)
           VALUES (?,?,?,?,?,?,?,?)`,
          [settings.pcuCode, assigned.receiveNo, item.drugcode, amount, unitCost,
            item.dateexpire, item.lotno || String(assigned.receiveNo),
            `รับจากคลังยาใน ใบเบิก ${assigned.outNo} หน่วย ${item.packunit}`],
        );
      }
    }

    const [[verified]] = await db.query(
      `SELECT
        (SELECT COUNT(*) FROM drugrepositoryoutdetail
          WHERE pcucode=? AND outno=? AND runno=?) AS outCount,
        (SELECT COUNT(*) FROM drugstorereceivedetail
          WHERE pcucode=? AND receiveno=?) AS receiveCount`,
      [settings.pcuCode, assigned.outNo, assigned.runNo, settings.pcuCode, assigned.receiveNo],
    );
    const expectedReceiveCount = request.issueType === '3' ? selected.length : 0;
    if (Number(verified.outCount) !== selected.length || Number(verified.receiveCount) !== expectedReceiveCount) {
      throw new Error('ตรวจสอบจำนวนรายการหลังบันทึกไม่ผ่าน');
    }

    return {
      ...assigned,
      issueType: request.issueType,
      outDate: request.outDate,
      itemCount: selected.length,
      totalUnits: selected.reduce((sum, item) => sum + item.quantityPacks * item.packamount, 0),
    };
  } catch (error) {
    if (locked && assigned) {
      try {
        if (receiveHeaderInserted) {
          await db.query('DELETE FROM drugstorereceivedetail WHERE pcucode=? AND receiveno=?', [settings.pcuCode, assigned.receiveNo]);
          await db.query('DELETE FROM drugstorereceive WHERE pcucode=? AND receiveno=?', [settings.pcuCode, assigned.receiveNo]);
        }
        if (outHeaderInserted) {
          await db.query('DELETE FROM drugrepositoryoutdetail WHERE pcucode=? AND outno=? AND runno=?', [settings.pcuCode, assigned.outNo, assigned.runNo]);
          await db.query('DELETE FROM drugrepositoryout WHERE pcucode=? AND outno=? AND runno=?', [settings.pcuCode, assigned.outNo, assigned.runNo]);
        }
      } catch (cleanupError) {
        error.message += `; ล้างรายการค้างไม่สำเร็จ: ${cleanupError.message}`;
      }
    }
    throw error;
  } finally {
    if (locked) {
      try { await db.query('UNLOCK TABLES'); } catch (_) { /* connection close releases locks */ }
    }
    await db.end();
  }
}

async function getNextDocument(settings) {
  const db = await connect(settings);
  try {
    const [[numbers]] = await db.query(
      `SELECT
        (SELECT COALESCE(MAX(outno), 0) + 1 FROM drugrepositoryout WHERE pcucode = ?) AS outNo,
        (SELECT COALESCE(MAX(receiveno), 0) + 1 FROM drugstorereceive WHERE pcucode = ?) AS receiveNo`,
      [settings.pcuCode, settings.pcuCode],
    );
    return { outNo: Number(numbers.outNo), receiveNo: Number(numbers.receiveNo) };
  } finally {
    await db.end();
  }
}

// Shared read-only matching: an external reference selects candidates, not a foreign key.
function historyReceiptHeaderKey(pcuCode, reference, date, destination) {
  const name = String(destination ?? '').trim();
  if (!name || name.toLowerCase() === 'null' || !date || date === '0000-00-00') return null;
  return JSON.stringify([pcuCode, reference, date, name]);
}

function historyReceiptLineSignature(rows, side) {
  if (!rows.length) return null;
  const lines = [];
  for (const row of rows) {
    const drugCode = String(row.drugcode ?? '').trim();
    const quantity = side === 'issue' ? row.lotamount * row.packamount : row.amount;
    if (!drugCode || !Number.isSafeInteger(quantity) || quantity <= 0
      || (side === 'issue' && (!Number.isSafeInteger(row.lotamount) || row.lotamount <= 0
        || !Number.isSafeInteger(row.packamount) || row.packamount <= 0))) return null;
    lines.push(JSON.stringify([drugCode, String(row.lotno ?? '').trim(),
      (side === 'issue' ? row.dateexpire : row.expiredate) ?? null, quantity]));
  }
  return lines.sort();
}

function groupHistoryRows(rows, keyOf) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return groups;
}

async function resolveIssueReceipts(db, pcuCode, headers) {
  const issueKey = (row) => JSON.stringify([pcuCode, row.outno, row.runno]);
  const eligible = headers.filter((h) => h.outtype === '3'
    && historyReceiptHeaderKey(pcuCode, String(h.outno), h.outdate, h.companyname));
  const resolved = new Map();
  if (!eligible.length) return resolved;

  const outNos = [...new Set(eligible.map((h) => h.outno))];
  const references = outNos.map(String);
  // Use the table names held by LOCK TABLES when deletion calls this resolver.
  const [issueRows] = await db.query(
    `SELECT drugrepositoryout.outno,drugrepositoryout.runno,drugrepositoryout.outdate,drugrepositoryout.companyname,
            drugrepositoryoutdetail.drugcode,drugrepositoryoutdetail.lotno,drugrepositoryoutdetail.dateexpire,
            drugrepositoryoutdetail.lotamount,drugrepositoryoutdetail.packamount
       FROM drugrepositoryout
       JOIN drugrepositoryoutdetail ON drugrepositoryoutdetail.pcucode=drugrepositoryout.pcucode
        AND drugrepositoryoutdetail.outno=drugrepositoryout.outno AND drugrepositoryoutdetail.runno=drugrepositoryout.runno
      WHERE drugrepositoryout.pcucode=? AND drugrepositoryout.outtype='3' AND drugrepositoryout.outno IN (?)`,
    [pcuCode, outNos],
  );
  const [receiptRows] = await db.query(
    `SELECT drugstorereceive.receiveno,drugstorereceive.recievenoreal,drugstorereceive.receivedate,
            drugstorereceive.companyname,drugstorereceivedetail.drugcode,drugstorereceivedetail.lotno,
            drugstorereceivedetail.expiredate,drugstorereceivedetail.amount
       FROM drugstorereceive
       JOIN drugstorereceivedetail ON drugstorereceivedetail.pcucode=drugstorereceive.pcucode
        AND drugstorereceivedetail.receiveno=drugstorereceive.receiveno
      WHERE drugstorereceive.pcucode=? AND drugstorereceive.recievenoreal IN (?) AND drugstorereceive.receivedate IN (?)`,
    [pcuCode, references, [...new Set(eligible.map((h) => h.outdate))]],
  );

  const issueHeaderKey = (h) => historyReceiptHeaderKey(pcuCode, String(h.outno), h.outdate, h.companyname);
  const candidates = (groups, headerKeyOf, side) => {
    const bySignature = new Map();
    for (const rows of groups.values()) {
      const headerKey = headerKeyOf(rows[0]);
      const lines = historyReceiptLineSignature(rows, side);
      if (!headerKey || !lines) continue;
      const key = JSON.stringify([headerKey, lines]);
      if (!bySignature.has(key)) bySignature.set(key, []);
      bySignature.get(key).push(rows[0]);
    }
    return bySignature;
  };
  // Include other runs of these issue numbers even when they are not on the History page.
  const issues = candidates(groupHistoryRows(issueRows, issueKey), issueHeaderKey, 'issue');
  const receipts = candidates(groupHistoryRows(receiptRows, (r) => r.receiveno),
    (r) => historyReceiptHeaderKey(pcuCode, r.recievenoreal, r.receivedate, r.companyname), 'receipt');
  const requested = new Map(eligible.map((h) => [issueKey(h), issueHeaderKey(h)]));
  for (const [signature, rows] of issues) {
    const matches = receipts.get(signature);
    if (rows.length !== 1 || matches?.length !== 1) continue;
    const key = issueKey(rows[0]);
    if (requested.get(key) === issueHeaderKey(rows[0])) resolved.set(key, matches[0].receiveno);
  }
  return resolved;
}

async function getRecentIssues(settings, limit = 20) {
  const db = await connect(settings);
  try {
    const safeLimit = Math.max(1, Math.min(Number(limit) || 20, 100));
    const [rows] = await db.query(
      `SELECT drugrepositoryout.outno, drugrepositoryout.runno,
              drugrepositoryout.outtype,
              drugrepositoryout.outdate, drugrepositoryout.realno,
              drugrepositoryout.companyname, drugrepositoryout.remark,
              (SELECT COUNT(*) FROM drugrepositoryoutdetail
                WHERE drugrepositoryoutdetail.pcucode=drugrepositoryout.pcucode
                  AND drugrepositoryoutdetail.outno=drugrepositoryout.outno
                  AND drugrepositoryoutdetail.runno=drugrepositoryout.runno) AS itemCount
         FROM drugrepositoryout
        WHERE drugrepositoryout.pcucode=?
        ORDER BY drugrepositoryout.outdate DESC, drugrepositoryout.outno DESC
        LIMIT ${safeLimit}`,
      [settings.pcuCode],
    );
    const receipts = await resolveIssueReceipts(db, settings.pcuCode, rows);
    return rows.map((row) => ({
      ...row, receiveno: receipts.get(JSON.stringify([settings.pcuCode, row.outno, row.runno])) ?? null,
    }));
  } finally {
    await db.end();
  }
}

async function getIssueDetails(settings, outNoValue, runNoValue) {
  const outNo = Number(outNoValue);
  const runNo = Number(runNoValue);
  if (!Number.isInteger(outNo) || outNo <= 0 || !Number.isInteger(runNo) || runNo <= 0) {
    throw new Error('เลขที่ใบเบิกไม่ถูกต้อง');
  }
  const db = await connect(settings);
  try {
    const [[header]] = await db.query(
      `SELECT o.outno, o.runno, o.outtype, o.outdate, o.realno,
              o.companyname, o.remark
         FROM drugrepositoryout o
        WHERE o.pcucode=? AND o.outno=? AND o.runno=?
        LIMIT 1`,
      [settings.pcuCode, outNo, runNo],
    );
    if (!header) throw new Error(`ไม่พบใบเบิก #${outNo}`);

    const [rows] = await db.query(
      `SELECT d.drugcode, COALESCE(c.drugname,d.drugcode) AS drugname,
              d.lotno, d.dateexpire, d.lotamount, d.lotunit,
              COALESCE(u.unitsellname,d.lotunit) AS lotunitname,
              d.lotprice, d.packamount, d.packunit, d.remain
         FROM drugrepositoryoutdetail d
         LEFT JOIN cdrug c ON c.drugcode=d.drugcode
         LEFT JOIN cdrugunitsell u ON u.unitsellcode=TRIM(d.lotunit)
        WHERE d.pcucode=? AND d.outno=? AND d.runno=?
        ORDER BY d.drugcode, d.dateexpire, d.lotno`,
      [settings.pcuCode, outNo, runNo],
    );
    const receipts = await resolveIssueReceipts(db, settings.pcuCode, [header]);
    return {
      header: { ...header, receiveno: receipts.get(JSON.stringify([settings.pcuCode, outNo, runNo])) ?? null },
      rows: rows.map((row) => ({
        ...row,
        lotamount: Number(row.lotamount || 0),
        lotprice: Number(row.lotprice || 0),
        packamount: Number(row.packamount || 1),
        remain: Number(row.remain || 0),
        lotunitname: displayUnitName(row.lotunitname || row.lotunit, 'หน่วยใหญ่'),
        packunitname: displayUnitName(row.packunit, 'หน่วยย่อย'),
        totalSmallUnits: Number(row.lotamount || 0) * Number(row.packamount || 1),
        totalValue: Number(row.lotamount || 0) * Number(row.lotprice || 0),
      })),
    };
  } finally {
    await db.end();
  }
}

function normalizeDeleteRequest(outNoValue, body = {}) {
  const outNo = Number(outNoValue);
  const runNo = Number(body.runNo);
  const mode = body.mode === 'item' ? 'item' : 'whole';
  const drugCode = String(body.drugCode || '').trim();
  const dateExpire = String(body.dateExpire || '').trim();
  if (!Number.isInteger(outNo) || outNo <= 0 || !Number.isInteger(runNo) || runNo <= 0) {
    throw new Error('เลขที่ใบเบิกไม่ถูกต้อง');
  }
  if (mode === 'item' && (!drugCode || !/^\d{4}-\d{2}-\d{2}$/.test(dateExpire))) {
    throw new Error('ระบุรายการที่จะลบไม่ครบ');
  }
  return { outNo, runNo, mode, drugCode, dateExpire, dryRun: Boolean(body.dryRun) };
}

function physicalDetailKey(row) {
  return [row.drugcode, String(row.lotno || '').trim(), row.dateexpire].join('|');
}

async function getOuterBalances(db, settings, drugCodes) {
  const codes = [...new Set(drugCodes.filter(Boolean))];
  const balances = new Map(codes.map((code) => [code, 0]));
  if (!codes.length) return balances;
  const marks = codes.map(() => '?').join(',');
  const [[office]] = await db.query('SELECT daydrugstore FROM office WHERE offid=?', [settings.pcuCode]);
  const startDate = office?.daydrugstore || '1900-01-01';
  const addRows = (rows, field, sign = 1) => rows.forEach((row) => balances.set(row.drugcode, (balances.get(row.drugcode) || 0) + sign * Number(row[field] || 0)));

  const [starts] = await db.query(
    `SELECT drugcode,COALESCE(remain,0) amount FROM cdrugremain WHERE pcucode=? AND drugcode IN (${marks})`,
    [settings.pcuCode, ...codes],
  );
  addRows(starts, 'amount');
  const [received] = await db.query(
    `SELECT drugcode,SUM(amount) amount FROM drugstorereceivedetail
      WHERE pcucode=? AND receiveno IN
        (SELECT receiveno FROM drugstorereceive WHERE pcucode=? AND receivedate>=?)
        AND drugcode IN (${marks}) GROUP BY drugcode`,
    [settings.pcuCode, settings.pcuCode, startDate, ...codes],
  );
  addRows(received, 'amount');
  const validVisits = `SELECT visitno FROM visit WHERE pcucode=? AND visitdate>=?
    AND (flagservice<'04' OR flagservice IS NULL OR LENGTH(TRIM(flagservice))=0)`;
  const [used] = await db.query(
    `SELECT drugcode,SUM(unit) amount FROM visitdrug WHERE pcucode=?
      AND visitno IN (${validVisits}) AND drugcode IN (${marks}) GROUP BY drugcode`,
    [settings.pcuCode, settings.pcuCode, startDate, ...codes],
  );
  addRows(used, 'amount', -1);
  const [vaccines] = await db.query(
    `SELECT vaccinecode drugcode,SUM(CASE WHEN vaccinecode IN ('RB12','RB22','RB32','RB42','RB52') THEN 0.2 ELSE 1 END) amount
       FROM visitepi WHERE pcucode=? AND visitno IN (${validVisits})
        AND vaccinecode IN (${marks}) GROUP BY vaccinecode`,
    [settings.pcuCode, settings.pcuCode, startDate, ...codes],
  );
  addRows(vaccines, 'amount', -1);
  const [fp] = await db.query(
    `SELECT fpcode drugcode,SUM(unit) amount FROM visitfp WHERE pcucode=?
      AND visitno IN (${validVisits}) AND fpcode IN (${marks}) GROUP BY fpcode`,
    [settings.pcuCode, settings.pcuCode, startDate, ...codes],
  );
  addRows(fp, 'amount', -1);
  const [preg] = await db.query(
    `SELECT pregtest drugcode,SUM(pregtestunit) amount FROM visitfp WHERE pcucode=?
      AND visitno IN (${validVisits}) AND pregtest IN (${marks}) GROUP BY pregtest`,
    [settings.pcuCode, settings.pcuCode, startDate, ...codes],
  );
  addRows(preg, 'amount', -1);
  const [loans] = await db.query(
    `SELECT drugcode,SUM(CASE WHEN loantype='2' THEN -amount ELSE amount END) amount
       FROM drugstoretoloan WHERE pcucode=? AND datetoloan>=?
        AND drugcode IN (${marks}) GROUP BY drugcode`,
    [settings.pcuCode, startDate, ...codes],
  );
  addRows(loans, 'amount', -1);
  return balances;
}

async function inspectIssueDeletion(db, settings, spec) {
  const [[header]] = await db.query(
    'SELECT * FROM drugrepositoryout WHERE pcucode=? AND outno=? AND runno=? LIMIT 1',
    [settings.pcuCode, spec.outNo, spec.runNo],
  );
  if (!header) throw new Error(`ไม่พบใบเบิก #${spec.outNo}`);
  const [allOutRows] = await db.query(
    'SELECT * FROM drugrepositoryoutdetail WHERE pcucode=? AND outno=? AND runno=? ORDER BY drugcode,dateexpire',
    [settings.pcuCode, spec.outNo, spec.runNo],
  );
  const outRows = spec.mode === 'whole' ? allOutRows : allOutRows.filter((row) => row.drugcode === spec.drugCode && row.dateexpire === spec.dateExpire);
  if (!outRows.length && spec.mode === 'item') throw new Error('ไม่พบรายการยาที่จะลบ');

  let receiveHeaders = [];
  let allReceiveRows = [];
  if (header.outtype === '3') {
    const matches = await resolveIssueReceipts(db, settings.pcuCode, [header]);
    const receiveNo = matches.get(JSON.stringify([settings.pcuCode, spec.outNo, spec.runNo]));
    const pairingError = 'ไม่พบคู่ใบรับคลังย่อยที่ยืนยันได้ จึงไม่อนุญาตให้ลบ';
    if (receiveNo == null) throw new Error(pairingError);
    const pairParams = [settings.pcuCode, receiveNo];
    [receiveHeaders] = await db.query(
      'SELECT * FROM drugstorereceive WHERE pcucode=? AND receiveno=?',
      pairParams,
    );
    [allReceiveRows] = await db.query(
      'SELECT * FROM drugstorereceivedetail WHERE pcucode=? AND receiveno=? ORDER BY drugcode,lotno',
      pairParams,
    );
    const receipt = receiveHeaders[0];
    const issueKey = historyReceiptHeaderKey(settings.pcuCode, String(header.outno), header.outdate, header.companyname);
    const receiptKey = receipt && historyReceiptHeaderKey(
      settings.pcuCode, receipt.recievenoreal, receipt.receivedate, receipt.companyname,
    );
    const issueLines = historyReceiptLineSignature(allOutRows, 'issue');
    const receiptLines = historyReceiptLineSignature(allReceiveRows, 'receipt');
    if (receiveHeaders.length !== 1 || !issueKey || issueKey !== receiptKey || !issueLines || !receiptLines
      || JSON.stringify(issueLines) !== JSON.stringify(receiptLines)) throw new Error(pairingError);
  }
  const targetKeys = new Set(outRows.map(physicalDetailKey));
  const receiveRows = spec.mode === 'whole' ? allReceiveRows : allReceiveRows.filter((row) => targetKeys.has(physicalDetailKey({ ...row, dateexpire: row.expiredate })));
  if (header.outtype === '3' && receiveRows.length !== outRows.length) {
    throw new Error('พบใบรับคลังย่อย แต่รายการยาไม่ตรงกัน ระบบจึงไม่ลบเพื่อป้องกันยอดคลาดเคลื่อน');
  }

  const removeByDrug = new Map();
  receiveRows.forEach((row) => removeByDrug.set(row.drugcode, (removeByDrug.get(row.drugcode) || 0) + Number(row.amount || 0)));
  const balances = await getOuterBalances(db, settings, [...removeByDrug.keys()]);
  const shortages = [...removeByDrug].filter(([code, amount]) => Number(balances.get(code) || 0) + 1e-9 < amount)
    .map(([code, amount]) => ({ drugCode: code, outerRemain: Number(balances.get(code) || 0), removeAmount: amount }));
  return {
    header, allOutRows, outRows, receiveHeaders, allReceiveRows, receiveRows,
    removeByDrug, balances, shortages,
    willDeleteHeader: spec.mode === 'whole' || outRows.length === allOutRows.length,
  };
}

async function checkIssueDeletion(settings, outNoValue, query) {
  const spec = normalizeDeleteRequest(outNoValue, query);
  const db = await connect(settings);
  try {
    const check = await inspectIssueDeletion(db, settings, spec);
    return {
      canDelete: true,
      mode: spec.mode,
      outNo: spec.outNo,
      itemCount: check.outRows.length,
      receiveItemCount: check.receiveRows.length,
      receiveNo: check.receiveHeaders[0]?.receiveno ?? null,
      willDeleteHeader: check.willDeleteHeader,
      shortages: check.shortages,
      outerImpact: [...check.removeByDrug].map(([drugCode, amount]) => ({ drugCode, removeAmount: amount, outerRemain: Number(check.balances.get(drugCode) || 0) })),
    };
  } finally { await db.end(); }
}

async function deleteIssue(settings, outNoValue, body) {
  const spec = normalizeDeleteRequest(outNoValue, body);
  const db = await connect(settings);
  let locked = false;
  try {
    await db.query(`LOCK TABLES office READ,cdrugremain READ,visit READ,visitdrug READ,visitepi READ,visitfp READ,
      drugstoretoloan READ,drugrepositoryout WRITE,drugrepositoryoutdetail WRITE,
      drugstorereceive WRITE,drugstorereceivedetail WRITE`);
    locked = true;
    const check = await inspectIssueDeletion(db, settings, spec);
    if (spec.dryRun) {
      return { outNo: spec.outNo, mode: spec.mode, dryRun: true, checkedItems: check.outRows.length, checkedOuterItems: check.receiveRows.length };
    }

    const auditDir = path.join(__dirname, '..', 'data');
    fs.mkdirSync(auditDir, { recursive: true });
    fs.appendFileSync(path.join(auditDir, 'deletion-audit.ndjson'), `${JSON.stringify({
      deletedAt: new Date().toISOString(),
      pcuCode: settings.pcuCode,
      spec,
      header: check.header,
      outRows: check.outRows,
      receiveHeaders: check.receiveHeaders,
      receiveRows: check.receiveRows,
    })}\n`, 'utf8');

    for (const row of check.receiveRows) {
      await db.query(
        'DELETE FROM drugstorereceivedetail WHERE pcucode=? AND receiveno=? AND drugcode=? AND lotno=?',
        [settings.pcuCode, row.receiveno, row.drugcode, row.lotno],
      );
    }
    for (const header of check.receiveHeaders) {
      const [[left]] = await db.query('SELECT COUNT(*) count FROM drugstorereceivedetail WHERE pcucode=? AND receiveno=?', [settings.pcuCode, header.receiveno]);
      if (Number(left.count) === 0) await db.query('DELETE FROM drugstorereceive WHERE pcucode=? AND receiveno=?', [settings.pcuCode, header.receiveno]);
    }
    for (const row of check.outRows) {
      await db.query(
        'DELETE FROM drugrepositoryoutdetail WHERE pcucode=? AND outno=? AND runno=? AND drugcode=? AND dateexpire=?',
        [settings.pcuCode, spec.outNo, spec.runNo, row.drugcode, row.dateexpire],
      );
    }
    const [[remaining]] = await db.query('SELECT COUNT(*) count FROM drugrepositoryoutdetail WHERE pcucode=? AND outno=? AND runno=?', [settings.pcuCode, spec.outNo, spec.runNo]);
    if (Number(remaining.count) === 0) await db.query('DELETE FROM drugrepositoryout WHERE pcucode=? AND outno=? AND runno=?', [settings.pcuCode, spec.outNo, spec.runNo]);
    return {
      outNo: spec.outNo,
      mode: spec.mode,
      deletedItems: check.outRows.length,
      deletedOuterItems: check.receiveRows.length,
      deletedHeader: Number(remaining.count) === 0,
    };
  } finally {
    if (locked) { try { await db.query('UNLOCK TABLES'); } catch (_) { /* close releases locks */ } }
    await db.end();
  }
}

module.exports = { checkIssueDeletion, connect, deleteIssue, drugCodeCategory, getIssueDetails, getLotMovements, getNextDocument, getRecentIssues, getStock, issueToOuterStore, normalizeAsOfDate, resolveIssueReceipts, testConnection, validateRequest };
