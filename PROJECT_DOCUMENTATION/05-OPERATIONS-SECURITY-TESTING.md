# การติดตั้ง ตั้งค่า ความปลอดภัย และทดสอบ

เอกสารเวอร์ชัน: **1.6.2**
อัปเดตล่าสุด: **30 พฤศจิกายน 2026**

## ความปลอดภัยของหน้าจำหน่ายคลังย่อย

- API ตรวจวันที่ รหัสซ้ำ จำนวนเต็มบวก หมายเหตุ และยอดคงเหลือฝั่ง server ทุกครั้ง
- การจำหน่ายย้อนหลังจำกัดด้วยค่าต่ำสุดระหว่างยอด ณ วันเอกสารกับยอดปัจจุบัน
- คำสั่ง mutation ใน `lib/outer-store.js` ถูกทดสอบแบบ static ว่ามีเป้าหมายเพียง `drugstoretoloan`
- Popup รายละเอียดติดลบมีข้อมูล Visit และชื่อผู้รับบริการ จึงต้องคงระบบไว้ในเครื่อง/LAN ที่เชื่อถือได้
- การทดสอบ API บันทึกที่ใช้ request ไม่ถูกต้องต้องคืน 409 และจำนวนแถว `drugstoretoloan` ต้องไม่เปลี่ยน

ชุดทดสอบรุ่น 1.8.0 มี 41 tests รวมสูตรยอดยกมา/ปลายช่วง/ปัจจุบัน ตัวกรองประเภท/สถานะ/การเคลื่อนไหว และ static test ยืนยันโมดูลรายงานคงเหลือไม่มีคำสั่ง mutation

## ความปลอดภัยของหน้าคงเหลือคลังนอก

- มีเฉพาะ GET API และ UI ไม่มีปุ่มบันทึก แก้ไข หรือลบ
- ตัวกรองประเภทรับเฉพาะอักษร/ตัวเลข 1–10 ตัว ไม่เกิน 30 ประเภท และใช้ parameterized query
- วันสิ้นสุดห้ามเกินวันปัจจุบันและช่วงถูกจำกัดไม่ให้ก่อน `office.daydrugstore`
- `test/outer-balance-report.test.js` ตรวจแบบ static ว่าโมดูลไม่มี INSERT, UPDATE, DELETE, REPLACE หรือ TRUNCATE
- Regression test ตรวจว่าหน้าเริ่มต้นไม่มีเดือน/ปี/ประเภทที่ถูกเลือก ปุ่มค้นหาถูกปิด และ `loadOuterBalanceReport()` ถูกเรียกจาก submit ของผู้ใช้เท่านั้น
- Popup มี PID และชื่อผู้รับบริการ จึงต้องเปิดเฉพาะเครื่องหรือ LAN ที่เชื่อถือได้
- การแก้ชุดทดสอบ `outer-store.test.js` เปลี่ยนเฉพาะวิธีหาวันปัจจุบันเพื่อไม่ให้ test หมดอายุตามปฏิทิน ไม่เปลี่ยนโค้ดหรือพฤติกรรมหน้าจำหน่ายเดิม

## ความปลอดภัยของหน้าตรวจเบิกผิดปกติ

- เส้นทางมีเฉพาะ GET API และไม่มีปุ่มบันทึก แก้ไข หรือลบ
- `test/issue-anomalies.test.js` ตรวจสูตรใบย้อนหลังและตรวจแบบ static ว่าโมดูลไม่มี INSERT, UPDATE, DELETE, REPLACE หรือ TRUNCATE
- ป้ายแหล่งที่มาเป็นคำช่วยตรวจสอบ ไม่ใช่หลักฐานเด็ดขาด เพราะตารางหัวใบจ่ายไม่มี source/timestamp สำหรับข้อมูลเก่า
- การคำนวณอาจใช้ทรัพยากรตามจำนวน movement ทั้งหมด จึงควรเปิดใน LAN และรีเฟรชเมื่อจำเป็น

## ความปลอดภัยของการแก้ Lot

- ปุ่มแสดงเฉพาะ Timeline ของ Lot ที่ยอดปัจจุบันติดลบ และ API ตรวจเงื่อนไขนี้ซ้ำ
- เลือกได้เฉพาะ Lot จากใบรับจริงที่รับทันวันที่จ่ายและยอดย้อนหลัง/ปัจจุบันเพียงพอ ไม่รับชื่อ Lot ที่พิมพ์ขึ้นใหม่
- บังคับ Preview ยอดก่อน–หลัง เหตุผลอย่างน้อย 8 ตัวอักษร และ checkbox ยืนยัน
- ใช้ named lock และ optimistic `WHERE` ที่รวมข้อมูลเดิม เพื่อป้องกันแก้ทับเมื่อรายการเปลี่ยนระหว่าง Preview
- Audit ถูกเขียนก่อน UPDATE ลง `data/lot-correction-audit.ndjson`; static test ยืนยันว่าโมดูล UPDATE ได้เฉพาะ `drugrepositoryoutdetail` และ `drugstorereceivedetail`
- ไม่ทดสอบ POST กับฐานจริงอัตโนมัติ เพราะจะเปลี่ยนข้อมูลยา การตรวจระบบใช้ GET Preview กับ P98 และ unit/static tests

## ความปลอดภัยของหน้าตรวจยาติดลบ

- เส้นทางมีเฉพาะ GET API และ UI ไม่มีปุ่มบันทึก
- `test/negative-stock.test.js` ตรวจแบบ static ว่า `lib/negative-stock.js` ไม่มี INSERT, UPDATE, DELETE, REPLACE หรือ TRUNCATE
- Popup มี Visit, PID และชื่อผู้รับบริการ จึงต้องเปิดเฉพาะเครื่องหรือ LAN ที่เชื่อถือได้เช่นเดียวกับข้อมูลผู้ป่วยส่วนอื่น
- รายงานไม่แก้ยอด ไม่สร้างรายการชดเชย และไม่ขัดขวางการจ่ายยาในโปรแกรม JHCIS

## ค่าตั้ง

`data/settings.json` เก็บค่าฝั่ง JHCIS, `pcuCode`, ค่า Mapping (`mappingHost`, `mappingPort`, `mappingDatabase`, `mappingUser`, `mappingPassword`) และค่าเปิดเว็บ ค่าเริ่มต้น Mapping คือ Laragon `127.0.0.1:3306/jhcis_drug_web`

API ส่งรหัสผ่านออกเป็น `********` และคงค่าเดิมเมื่อผู้ใช้ไม่ได้กรอกรหัสใหม่ หากเปลี่ยน `webHost` หรือ `webPort` ต้อง restart server

ปุ่มทดสอบ/บันทึก Settings ต้องเชื่อมได้ทั้ง JHCIS และ Laragon ก่อนบันทึก ผู้ใช้ Laragon ต้องมีสิทธิ์สร้างฐาน/ตาราง Mapping ห้ามตั้ง `mappingDatabase` เป็น `jhcisdb` และห้ามชี้ Mapping ไป endpoint เดียวกับ MySQL ของ JHCIS

## เริ่มระบบ

1. เปิดโฟลเดอร์ `C:\laragon\www\11.-JHCIS-withdraw-JHCIS`
2. ดับเบิลคลิก `start.bat` หรือรัน `npm start`
3. เข้า `http://127.0.0.1:3080`

`C:\laragon\usr\Procfile` ที่ตรวจเมื่อ 30 พฤศจิกายน 2026 มีเฉพาะข้อความตัวอย่างและยังไม่มีรายการ autorun ของโครงการ จึงต้องเริ่มระบบด้วย `start.bat`/`npm start` จนกว่าจะเพิ่ม Procfile ใหม่ให้ชี้พาธปัจจุบัน

คำสั่งพัฒนา:

```powershell
npm start
npm run dev
npm test
```

ถ้า `npm` ไม่อยู่ใน PATH แต่มี Node runtime ให้ใช้ `node --test`

## Git และ Release

- Repository: `https://github.com/TonChaiya/11.-JHCIS-withdraw-JHCIS.git`
- Branch หลัก: `main`; snapshot แรกคือ commit `007a649` ข้อความ `V.1.8.2`
- ขณะตรวจสอบยังไม่มี tag หากจะออก Release 1.8.2 ให้สร้าง annotated tag `v1.8.2`, push tag แล้วสร้าง GitHub Release จาก tag นั้น
- Git history ยืนยันได้ตั้งแต่ 1.8.2 เป็นต้นไป ส่วนเวอร์ชันก่อนหน้าอ้างอิง Change Log ภายใน
- `data/settings.json` ถูก ignore แต่ `data/deletion-audit.ndjson` และ `data/lot-correction-audit.ndjson` ถูก Git ติดตามอยู่ ต้องตรวจว่ามี PID/ข้อมูลผู้รับบริการหรือข้อมูลจริงหรือไม่ก่อนเปิด repository เป็นสาธารณะหรือทำ Release

## ความปลอดภัย

- ไม่มี login ห้ามเปิดอินเทอร์เน็ตสาธารณะ
- จำกัด Firewall เฉพาะ LAN ที่เชื่อถือได้
- จำกัดสิทธิ์อ่าน `data/settings.json` และ `deletion-audit.ndjson`
- ควรสร้าง MySQL user สำหรับเว็บแทน `root`
- ห้ามเก็บ credential จริงหรือข้อมูลผู้ป่วยใน source/test/docs
- สำรอง JHCIS ก่อนเปลี่ยน SQL เขียน/ลบ
- ใช้ parameterized query สำหรับค่าจากผู้ใช้

## ข้อจำกัด

- เลขเอกสารใช้ `MAX + 1` และอาศัย table lock
- ไม่มี migration layer ต้องตรวจ schema ของ JHCIS ปลายทาง
- การทำงานพร้อม JHCIS Desktop ต้องระวัง table lock
- audit เป็นหลักฐานก่อนลบ ไม่ใช่ระบบ restore อัตโนมัติ

## การทดสอบ

ขั้นต่ำ:

- Backend/validation: `node --test`
- INVC: ทดสอบไฟล์ `.xls` จริง แถวซ้ำ QTY ไม่ลงกล่อง stock ไม่พอ และ FEFO ข้ามล็อต
- Database boundary: ตรวจ `jhcis_drug_web.web_drug_code_map` ใน Laragon และยืนยันว่า `jhcisdb` ไม่มีตาราง `web_%`
- SQL อ่าน: ทดสอบ API แบบ read-only กับฐานเป้าหมาย
- SQL เขียน/ลบ: สำรองฐาน ทดสอบหนึ่งใบ ตรวจทั้งหัว/รายละเอียดและยอดสองคลัง
- Frontend: ตรวจหน้าเบิก ประวัติ ตั้งค่า dialog, console และ responsive
- Setting: ทดสอบ connect และ restart เมื่อเปลี่ยน host/port เว็บ

ก่อนส่งมอบทุกครั้งต้องตรวจไฟล์ที่เปลี่ยน อัปเดตเอกสารที่เกี่ยวข้อง เพิ่มเวอร์ชันในสารบัญ และเพิ่ม `CHANGELOG.md`
