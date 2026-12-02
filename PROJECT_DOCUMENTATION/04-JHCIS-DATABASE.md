# โครงสร้างฐานข้อมูล JHCIS ที่เกี่ยวข้อง

เอกสารเวอร์ชัน: **1.6.3**
อัปเดตล่าสุด: **2 ธันวาคม 2026**

> ข้อบังคับ: ระบบไม่สร้างตารางใหม่ใน `jhcisdb` ตาราง `web_drug_code_map` อยู่ในฐาน MySQL ของ Laragon (`jhcis_drug_web` โดยค่าเริ่มต้น) เท่านั้น

## ตาราง `drugstoretoloan`

หน้าจำหน่ายคลังย่อยอ่านยอดประกอบจาก `cdrug`, `cdrugremain`, `office`, `drugstorereceive`, `drugstorereceivedetail`, `visit`, `visitdrug`, `visitepi`, `visitfp`, `person` และ `drugstoretoloan` แต่เขียนเฉพาะ `drugstoretoloan` เท่านั้น

ยอดตั้งต้น ณ `office.daydrugstore` มาจาก `cdrugremain.remain` (signed BIGINT nullable, MyISAM, PK BTREE `(pcucode, drugcode)`) ไม่อ่านข้ามหน่วยบริการ ต่างจาก Jasper ที่ใช้ INNER JOIN: หน้าจำหน่ายใช้ LEFT JOIN เพื่อคงรายการที่ไม่มีแถวไว้ตรวจสอบ แต่ไม่อนุญาตให้จำหน่าย การตรวจซ้ำก่อนลบเพิ่ม `cdrugremain READ` ในชุดล็อกเดิม

- เป้าหมาย: `cdrug.drugtype=? AND cdrug.drugflag='1'` โดย bind หนึ่งประเภทจาก 01, 03, 04, 10, 11
- `loantype='1'` และ `'3'` เป็นยอดออก; `'2'` เป็นยอดรับคืน
- ใบจำหน่ายใหม่ใช้ `loantype='3'` และหนึ่ง `loanno` ร่วมกันหลาย `drugcode`
- ตารางเป็น MyISAM และไม่มี Lot/วันหมดอายุ จึงตัดยอดระดับรหัสยา ไม่แตะ detail ของคลังใหญ่หรือใบรับคลังย่อย
- named lock ระดับ PCU ครอบคลุมการตรวจและบันทึก ส่วน `LOCK TABLES drugstoretoloan WRITE` เริ่มหลังตรวจยอด เพื่อคุ้มครองการหาเลขถัดไปและ INSERT; ขอบเขต ลำดับ และช่วงล็อกไม่เปลี่ยน

## รายงานยาติดลบแบบอ่านอย่างเดียว

หน้า `ตรวจยาติดลบ` อ่าน `cdrug`, `cdrugremain`, `cdrugunitsell`, `office`, `drugstorereceive`, `drugstorereceivedetail`, `visit`, `visitdrug`, `visitepi`, `visitfp`, `person` และ `drugstoretoloan` สูตรรายเดือนเทียบเท่า `rdrugstore_all`: `opening = cdrugremain.remain + receipts before start - issues before start` และ `closing = opening + receipts in period - issues in period` เฉพาะ `drugtype IN ('01','04','10') AND drugflag='1'` โมดูลไม่มี INSERT, UPDATE, DELETE, REPLACE หรือ TRUNCATE และไม่เปลี่ยนพฤติกรรมที่ JHCIS ยอมให้จ่ายยาเมื่อยอดไม่พอ

## รายงานคงเหลือคลังนอกแบบเลือกตัวกรอง

หน้า `คงเหลือคลังนอก` อ่านตารางชุดเดียวกับรายงานยาติดลบ แต่ผู้ใช้เลือก `cdrug.drugtype` และ `drugflag` ได้ สูตรใช้ `cdrugremain.remain` ณ วันเริ่มคลัง บวกใบรับ หักงานบริการ และรวมผลสุทธิ `drugstoretoloan` โดย `loantype IN ('1','3')` เป็นยอดออกและ `loantype='2'` เป็นยอดรับคืน ระบบคำนวณทั้งยอดปลายช่วงและยอดถึงวันปัจจุบัน โมดูลใหม่ไม่มีคำสั่งเขียนฐานข้อมูลและไม่สร้างตารางใหม่

## รายงานเบิกผิดปกติแบบอ่านอย่างเดียว

หน้า `ตรวจเบิกผิดปกติ` อ่าน `drugrepositorytaken`, `drugrepositorytakendetail`, `drugrepositoryout`, `drugrepositoryoutdetail`, `cdrug`, `drugstorereceive` และ `drugstorereceivedetail` โดยไม่เขียนตารางใด ใช้ `runno` เป็นลำดับการสร้างใบจ่ายและ `outdate` เป็นวันที่เอกสาร เนื่องจากหัวใบจ่ายไม่มี timestamp หรือ source จึงไม่สามารถพิสูจน์แหล่งสร้างใบเก่าทุกรายการได้ การพบหมายเหตุใบรับรูปแบบของเว็บใช้ยืนยัน `web_confirmed`; รายการอื่นแสดงเป็น heuristic เพื่อให้เจ้าหน้าที่ตรวจต่อ

ยอดปลอดภัยของใบย้อนหลังคือค่าต่ำสุดระหว่างยอดที่คำนวณได้ ณ `outdate` กับยอดหลังเอกสาร `runno` ที่มีอยู่ก่อน ส่วนล็อตติดลบใช้ยอดรับทั้งหมดลบยอดจ่ายทั้งหมดของ Physical lot เดียวกัน

### การแก้การอ้างอิง Lot

การยืนยันจาก Timeline ใช้ `UPDATE drugrepositoryoutdetail SET lotno=?` โดยไม่เปลี่ยน `drugcode`, `dateexpire`, `lotamount`, `packamount`, ราคา หรือเลขเอกสาร Lot ปลายทางต้องมีใน `drugrepositorytakendetail` จริงและมียอดปลอดภัยเพียงพอ หากหัวใบจ่ายเป็น `outtype='3'` จะเปลี่ยน `drugstorereceivedetail.lotno` ของใบรับที่ `recievenoreal=outno` คู่กันด้วย เฉพาะเมื่อจับคู่ได้หนึ่งรายการและจำนวนหน่วยย่อยตรงกัน ตารางหัว ใบรับคลังใหญ่ และตารางอื่นไม่ถูกแก้

## เลขใบเบิกและการจับคู่ใบรับ: ข้อจำกัดที่ยืนยันใน DEV

- ทั้ง v1.9.2 (`0e5806a`) และ v1.10.0 หา `outno` จาก `MAX(outno)+1` แยกตาม PCU, `runno` จาก `MAX(runno)+1` ทั้งตาราง และ `receiveno` จาก `MAX(receiveno)+1` แยกตาม PCU ภายในชุดล็อกเดิม ใบเบิกมี PK `(pcucode,outno,runno)`; ใบรับมี PK `(pcucode,receiveno)` ไม่มี FK หรือ `runno` สำหรับจับคู่เอกสาร
- ใบเบิกประเภท 3 สร้างใบรับประเภท 0 พร้อม `recievenoreal=outno` แต่ระบบไม่ตรวจว่าเลขอ้างอิงถูกใช้แล้ว ประวัติเลือก `MIN(receiveno)` จาก PCU และเลขอ้างอิงเดียวกัน การลบและแก้ Lot ก็เริ่มค้นด้วยสองค่านี้
- DEV ไม่พบใบเบิก #28 แต่ใบรับเดิม #226 (ประเภท 1) ใช้เลขอ้างอิง 28 และมี 12 รายการ เลขถัดไปของเว็บจึงชนกับใบรับที่มีอยู่ เลข 28–44 มีผู้ใช้แล้วใน PCU ที่ตรวจ พบใบรับเก่าอีก 28 ใบที่มีหมายเหตุรูปแบบเว็บแต่ไม่พบหัวใบเบิกคู่กัน ไม่สามารถยืนยันที่มาหรือสรุปว่าใบรับเก่าผิด
- การตรวจอ่านอย่างเดียวพบว่า 20 จาก 21 ใบเบิกประเภท 3 มีใบรับที่อ้างเลขเดียวกันแต่รายละเอียดไม่ตรงและจะถูกกันไว้ก่อนลบ ประเภท 1/2 ไม่สร้างใบรับ แต่พบ 5 ใบที่มีเลขอ้างอิงชนกันและเสี่ยงลบใบรับที่ไม่เกี่ยวข้องหากลบทั้งใบ การแก้ Lot อาจปฏิเสธหรือเลือกใบรับผิดเมื่อข้อมูลซ้ำ
- เจ้าของอนุมัติเผยแพร่ v1.10.0 โดยคงเลขเอกสาร SQL กติกา และล็อกเดิม ยังไม่ได้อนุมัติแก้ข้อมูลเก่าหรือแก้ตัวจัดเลข ข้อเสนอแยกงานคือข้ามเลขอ้างอิงที่มีอยู่ภายใน PCU ด้วยชุดล็อกเดิม และจับคู่เฉพาะประเภท 3 ที่ยืนยันใบรับประเภท 0 ได้เพียงใบเดียวจากวันที่ รายละเอียด และจำนวน กรณีไม่ชัดเจนให้ตรวจเอง ห้ามลบหรือเปลี่ยนเลขใบรับเก่าอัตโนมัติ

## ตาราง Mapping ของเว็บใน Laragon

`web_drug_code_map` ใช้ primary key `(pcucode, working_code)` และเก็บ `drugcode`, ชื่อจากไฟล์, สถานะ, ชื่อไฟล์ต้นทาง และเวลาอัปเดต การ import ตรวจว่า drugcode มีใน `jhcisdb.cdrug` แต่ insert/update เกิดผ่าน connection ของ Laragon เท่านั้น

## ตารางที่เว็บเขียน

| ตาราง | หน้าที่ |
|---|---|
| `drugrepositoryout` | หัวใบจ่ายคลังใหญ่ |
| `drugrepositoryoutdetail` | รายการจ่าย ล็อต จำนวน หน่วย ราคา และ remain |
| `drugstorereceive` | หัวรับคลังย่อยสำหรับ `outtype='3'` |
| `drugstorereceivedetail` | รายการรับคลังย่อยในหน่วยย่อย |
| `drugstoretoloan` | หน้า `จำหน่ายคลังย่อย` เพิ่มรายการออกประเภท `loantype='3'`; workflow นี้ไม่เขียนตารางอื่น |

## ตารางที่เว็บอ่าน

| ตาราง | หน้าที่ |
|---|---|
| `cdrug`, `cdrugunitsell` | ชื่อยา หน่วย ยอดตั้งต้น และข้อมูลวัคซีน |
| `drugrepositorytaken`, `drugrepositorytakendetail` | รายการรับคลังใหญ่ |
| `office` | PCU และวันเริ่มคลังย่อย |
| `visit`, `visitdrug` | การใช้ยาทั่วไปในบริการ |
| `visitepi` | การใช้วัคซีน |
| `visitfp` | เวชภัณฑ์วางแผนครอบครัว/ตรวจครรภ์ |
| `drugstoretoloan` | ให้ยืมและรับคืนคลังย่อย |

## สูตรคลังใหญ่

```text
คงเหลือรายล็อต
= SUM(drugrepositorytakendetail.lotamount)
- SUM(drugrepositoryoutdetail.lotamount)
```

Physical lot ใช้ `pcucode + drugcode + dateexpire + TRIM(lotno) + packamount` ราคาและหน่วยเลือกจากรายการรับของล็อตนั้น

### วันที่ย้อนหลัง

```text
จำนวนที่อนุญาต = MIN(ยอด ณ วันที่เลือก, ยอดปัจจุบัน)
```

ล็อตที่เคยมีแต่ปัจจุบันหมดจะแสดงเพื่อเป็นประวัติและห้ามกรอก ต้องยกเลิกใบจ่ายครั้งหลังที่ใช้ล็อตก่อน เพื่อไม่ให้ยอดปัจจุบันติดลบ

## การแปลงจำนวนและราคาเมื่อเข้าคลังย่อย

```text
drugstorereceivedetail.amount = lotamount × packamount
drugstorereceivedetail.cost   = lotprice ÷ packamount
```

`lotamount` ฝั่งคลังใหญ่เป็นจำนวนหน่วยใหญ่ ส่วน `amount` ฝั่งคลังย่อยเป็นหน่วยย่อย

## วัคซีน

วัคซีนส่วนใหญ่มี `cdrug.drugtype='05'` การย้ายระหว่างคลังใช้ตารางใบจ่าย/ใบรับข้างต้น เมื่อฉีดผู้รับบริการ JHCIS บันทึก `visitepi` ไม่ใช่ `visitdrug`

`visitepi` เก็บ `vaccinecode`, `lotno`, วันหมดอายุ และ visit โดยทั่วไปหนึ่งแถวเป็นหนึ่ง dose รหัส `RB12`, `RB22`, `RB32`, `RB42`, `RB52` ถูกคิดการใช้ `0.2` หน่วยต่อแถวในสูตร JHCIS

การนับใช้ใน View เดิมรวมตามรหัส/กลุ่มวัคซีน ไม่ใช่บัญชี FEFO รายล็อตที่สมบูรณ์ จึงต้องระวังเมื่อแก้ล็อตย้อนหลัง
