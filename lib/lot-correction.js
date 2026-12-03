const fs = require('fs');
const path = require('path');
const { connect, resolveIssueReceipts } = require('./jhcis');

function normalizeCorrectionSpec(input = {}, requireTarget = false) {
  const value = {
    outNo: Number(input.outNo), runNo: Number(input.runNo),
    drugCode: String(input.drugCode || '').trim(),
    dateExpire: String(input.dateExpire || '').trim(),
    sourceLotNo: String(input.sourceLotNo || '').trim(),
    packAmount: Number(input.packAmount),
    targetLotNo: String(input.targetLotNo || '').trim(),
    reason: String(input.reason || '').trim(),
  };
  if (!Number.isInteger(value.outNo) || value.outNo <= 0 || !Number.isInteger(value.runNo) || value.runNo <= 0
    || !value.drugCode || !/^\d{4}-\d{2}-\d{2}$/.test(value.dateExpire)
    || !Number.isInteger(value.packAmount) || value.packAmount <= 0 || !value.sourceLotNo) {
    throw new Error('ข้อมูลรายการจ่ายต้นทางไม่ถูกต้อง');
  }
  if (requireTarget && (!value.targetLotNo || value.targetLotNo === value.sourceLotNo)) {
    throw new Error('กรุณาเลือก Lot ปลายทางที่ต่างจาก Lot เดิม');
  }
  if (requireTarget && (value.reason.length < 8 || value.reason.length > 255)) {
    throw new Error('กรุณาระบุเหตุผลอย่างน้อย 8 ตัวอักษร และไม่เกิน 255 ตัวอักษร');
  }
  return value;
}

function calculateLotAvailability(receivedRows, issuedRows, outDate) {
  const totalReceived = receivedRows.reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  const totalIssued = issuedRows.reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  const historicalReceived = receivedRows.filter((row) => String(row.date).slice(0, 10) <= outDate)
    .reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  const historicalIssued = issuedRows.filter((row) => String(row.date).slice(0, 10) <= outDate)
    .reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  const balanceAtIssue = historicalReceived - historicalIssued;
  const currentBalance = totalReceived - totalIssued;
  return {
    totalReceived, totalIssued, balanceAtIssue, currentBalance,
    available: Math.max(0, Math.min(balanceAtIssue, currentBalance)),
  };
}

async function getPairedCorrectionLine(db, settings, source, spec) {
  if (String(source.outtype) !== '3') return null;
  const { pcuCode } = settings;
  const matches = await resolveIssueReceipts(db, pcuCode, [source]);
  const receiveNo = matches.get(JSON.stringify([pcuCode, source.outno, source.runno]));
  if (receiveNo == null) throw new Error('ไม่พบคู่ใบรับคลังย่อยที่ยืนยันได้ จึงไม่อนุญาตให้แก้ Lot');
  const [rows] = await db.query(
    `SELECT * FROM drugstorereceivedetail WHERE pcucode=? AND receiveno=?
      AND drugcode=? AND expiredate=? AND TRIM(COALESCE(lotno,''))=?`,
    [pcuCode, receiveNo, source.drugcode, source.dateexpire, spec.sourceLotNo],
  );
  if (rows.length !== 1) throw new Error('รายการใบรับคลังย่อยคู่กันไม่ตรงเพียงหนึ่งรายการ จึงไม่อนุญาตให้แก้ Lot อัตโนมัติ');
  if (Math.abs(Number(rows[0].amount || 0) - Number(source.lotamount) * Number(source.packamount)) > 1e-9) {
    throw new Error('จำนวนในใบรับคลังย่อยไม่ตรงกับรายการจ่าย จึงไม่อนุญาตให้แก้ Lot อัตโนมัติ');
  }
  return rows[0];
}

async function inspectCorrection(db, settings, spec) {
  const [[source]] = await db.query(
    `SELECT h.outno,h.runno,h.outtype,h.outdate,h.realno,h.companyname,h.remark,
            d.drugcode,d.dateexpire,d.lotno,d.lotamount,d.lotunit,d.lotprice,d.packamount,d.packunit,d.remain,
            COALESCE(c.drugname,d.drugcode) drugname
       FROM drugrepositoryout h
       JOIN drugrepositoryoutdetail d ON d.pcucode=h.pcucode AND d.outno=h.outno AND d.runno=h.runno
       LEFT JOIN cdrug c ON c.drugcode=d.drugcode
      WHERE h.pcucode=? AND h.outno=? AND h.runno=? AND d.drugcode=? AND d.dateexpire=?
        AND TRIM(COALESCE(d.lotno,''))=? AND d.packamount=? LIMIT 1`,
    [settings.pcuCode, spec.outNo, spec.runNo, spec.drugCode, spec.dateExpire, spec.sourceLotNo, spec.packAmount],
  );
  if (!source) throw new Error('ไม่พบรายการจ่ายต้นทาง หรือรายการถูกแก้ไขไปแล้ว');
  const outDate = String(source.outdate).slice(0, 10);

  const [received] = await db.query(
    `SELECT h.takenno,h.takendate date,TRIM(COALESCE(d.lotno,'')) lotno,d.lotamount quantity
       FROM drugrepositorytaken h
       JOIN drugrepositorytakendetail d ON d.pcucode=h.pcucode AND d.takenno=h.takenno
      WHERE d.pcucode=? AND d.drugcode=? AND d.dateexpire=? AND d.packamount=?`,
    [settings.pcuCode, source.drugcode, source.dateexpire, source.packamount],
  );
  const [issued] = await db.query(
    `SELECT h.outno,h.runno,h.outdate date,TRIM(COALESCE(d.lotno,'')) lotno,d.lotamount quantity
       FROM drugrepositoryout h
       JOIN drugrepositoryoutdetail d ON d.pcucode=h.pcucode AND d.outno=h.outno AND d.runno=h.runno
      WHERE d.pcucode=? AND d.drugcode=? AND d.dateexpire=? AND d.packamount=?`,
    [settings.pcuCode, source.drugcode, source.dateexpire, source.packamount],
  );
  const lotNos = [...new Set(received.map((row) => String(row.lotno || '').trim()).filter(Boolean))];
  const balances = new Map(lotNos.map((lotNo) => [lotNo, calculateLotAvailability(
    received.filter((row) => row.lotno === lotNo), issued.filter((row) => row.lotno === lotNo), outDate,
  )]));
  const sourceBalance = calculateLotAvailability(
    received.filter((row) => row.lotno === spec.sourceLotNo), issued.filter((row) => row.lotno === spec.sourceLotNo), outDate,
  );
  if (sourceBalance.currentBalance >= 0) {
    throw new Error('Lot ต้นทางไม่ได้ติดลบในปัจจุบัน จึงไม่เปิดการแก้อ้างอิงจากหน้าตรวจผิดปกติ');
  }
  const quantity = Number(source.lotamount || 0);
  const options = lotNos.filter((lotNo) => lotNo !== spec.sourceLotNo).map((lotNo) => {
    const balance = balances.get(lotNo);
    const receipts = received.filter((row) => row.lotno === lotNo && String(row.date).slice(0, 10) <= outDate);
    return {
      lotNo, ...balance,
      firstReceivedDate: receipts.map((row) => String(row.date).slice(0, 10)).sort()[0] || null,
      receivedDocuments: receipts.map((row) => Number(row.takenno)),
      eligible: balance.available >= quantity,
      afterBalance: balance.currentBalance - quantity,
    };
  }).filter((option) => option.firstReceivedDate).sort((a, b) => Number(b.eligible) - Number(a.eligible)
    || b.available - a.available || a.lotNo.localeCompare(b.lotNo));

  const pairedReceive = await getPairedCorrectionLine(db, settings, source, spec);
  return {
    source: {
      outNo: Number(source.outno), runNo: Number(source.runno), outType: String(source.outtype), outDate,
      realNo: String(source.realno || ''), companyName: String(source.companyname || ''),
      drugCode: source.drugcode, drugName: source.drugname, dateExpire: String(source.dateexpire).slice(0, 10),
      lotNo: String(source.lotno || '').trim(), packAmount: Number(source.packamount), quantity,
      lotUnit: String(source.lotunit || ''), packUnit: String(source.packunit || ''), storedRemain: Number(source.remain || 0),
    },
    sourceBalance: { ...sourceBalance, afterBalance: sourceBalance.currentBalance + quantity },
    options, pairedReceive: pairedReceive ? { receiveNo: Number(pairedReceive.receiveno), lotNo: String(pairedReceive.lotno || '').trim(), amount: Number(pairedReceive.amount) } : null,
    raw: { source, pairedReceive },
  };
}

async function getLotCorrectionPreview(settings, input) {
  const spec = normalizeCorrectionSpec(input);
  const db = await connect(settings);
  try {
    const result = await inspectCorrection(db, settings, spec);
    delete result.raw;
    return result;
  } finally { await db.end(); }
}

function appendAudit(entry) {
  const auditDir = path.join(__dirname, '..', 'data');
  fs.mkdirSync(auditDir, { recursive: true });
  fs.appendFileSync(path.join(auditDir, 'lot-correction-audit.ndjson'), `${JSON.stringify(entry)}\n`, 'utf8');
}

async function correctLotReference(settings, input) {
  const spec = normalizeCorrectionSpec(input, true);
  const db = await connect(settings);
  let lockAcquired = false;
  try {
    const [[lock]] = await db.query('SELECT GET_LOCK(?,10) acquired', [`jhcis_lot_correction_${settings.pcuCode}`]);
    if (Number(lock.acquired) !== 1) throw new Error('มีผู้ใช้อื่นกำลังแก้ Lot กรุณาลองใหม่');
    lockAcquired = true;
    const preview = await inspectCorrection(db, settings, spec);
    const target = preview.options.find((option) => option.lotNo === spec.targetLotNo && option.eligible);
    if (!target) throw new Error('Lot ปลายทางไม่มียอดเพียงพอ หรือไม่ได้รับเข้าก่อนวันที่จ่าย');
    if (preview.raw.pairedReceive) {
      const [[collision]] = await db.query(
        `SELECT COUNT(*) count FROM drugstorereceivedetail WHERE pcucode=? AND receiveno=?
          AND drugcode=? AND TRIM(COALESCE(lotno,''))=?`,
        [settings.pcuCode, preview.raw.pairedReceive.receiveno, spec.drugCode, spec.targetLotNo],
      );
      if (Number(collision.count) > 0) throw new Error('ใบรับคลังย่อยมี Lot ปลายทางนี้อยู่แล้ว จึงไม่สามารถย้ายอัตโนมัติ');
      // Recheck the full pair just before audit/update; the named lock does not cover Desktop.
      const confirmed = await getPairedCorrectionLine(db, settings, preview.raw.source, spec);
      if (confirmed.receiveno !== preview.raw.pairedReceive.receiveno) {
        throw new Error('คู่ใบรับคลังย่อยเปลี่ยนไประหว่างตรวจสอบ กรุณาตรวจสอบใหม่');
      }
      preview.raw.pairedReceive = confirmed;
    }
    const auditId = `${Date.now()}-${spec.outNo}-${spec.runNo}-${spec.drugCode}`;
    appendAudit({
      auditId, status: 'before_update', recordedAt: new Date().toISOString(), pcuCode: settings.pcuCode,
      reason: spec.reason, fromLotNo: spec.sourceLotNo, toLotNo: spec.targetLotNo,
      source: preview.raw.source, pairedReceive: preview.raw.pairedReceive || null,
      projected: { sourceAfter: preview.sourceBalance.afterBalance, targetAfter: target.afterBalance },
    });
    const [updated] = await db.query(
      `UPDATE drugrepositoryoutdetail SET lotno=?
        WHERE pcucode=? AND outno=? AND runno=? AND drugcode=? AND dateexpire=?
          AND TRIM(COALESCE(lotno,''))=? AND packamount=? AND lotamount=?`,
      [spec.targetLotNo, settings.pcuCode, spec.outNo, spec.runNo, spec.drugCode, spec.dateExpire,
        spec.sourceLotNo, spec.packAmount, preview.source.quantity],
    );
    if (Number(updated.affectedRows) !== 1) throw new Error('รายการจ่ายเปลี่ยนไประหว่างตรวจสอบ ระบบยังไม่ได้แก้ Lot');
    try {
      if (preview.raw.pairedReceive) {
        const [pairedUpdated] = await db.query(
          `UPDATE drugstorereceivedetail SET lotno=? WHERE pcucode=? AND receiveno=? AND drugcode=?
            AND expiredate=? AND TRIM(COALESCE(lotno,''))=? AND amount=?`,
          [spec.targetLotNo, settings.pcuCode, preview.raw.pairedReceive.receiveno, spec.drugCode,
            spec.dateExpire, spec.sourceLotNo, preview.raw.pairedReceive.amount],
        );
        if (Number(pairedUpdated.affectedRows) !== 1) throw new Error('แก้ Lot ในใบรับคลังย่อยคู่กันไม่สำเร็จ');
      }
    } catch (error) {
      const [restored] = await db.query(
        `UPDATE drugrepositoryoutdetail SET lotno=? WHERE pcucode=? AND outno=? AND runno=?
          AND drugcode=? AND dateexpire=? AND TRIM(COALESCE(lotno,''))=?`,
        [spec.sourceLotNo, settings.pcuCode, spec.outNo, spec.runNo, spec.drugCode, spec.dateExpire, spec.targetLotNo],
      );
      if (Number(restored.affectedRows) !== 1) error.message += ' และคืน Lot ต้นทางไม่สำเร็จ กรุณาตรวจฐานข้อมูลทันที';
      throw error;
    }
    appendAudit({ auditId, status: 'completed', recordedAt: new Date().toISOString() });
    return {
      auditId, outNo: spec.outNo, runNo: spec.runNo, drugCode: spec.drugCode,
      fromLotNo: spec.sourceLotNo, toLotNo: spec.targetLotNo,
      pairedReceiveNo: preview.pairedReceive?.receiveNo || null,
      sourceAfter: preview.sourceBalance.afterBalance, targetAfter: target.afterBalance,
    };
  } finally {
    if (lockAcquired) { try { await db.query('SELECT RELEASE_LOCK(?)', [`jhcis_lot_correction_${settings.pcuCode}`]); } catch (_) { /* close releases lock */ } }
    await db.end();
  }
}

module.exports = { calculateLotAvailability, correctLotReference, getLotCorrectionPreview, normalizeCorrectionSpec };
