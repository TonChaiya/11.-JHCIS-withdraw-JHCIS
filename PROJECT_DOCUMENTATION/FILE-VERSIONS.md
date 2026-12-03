# ทะเบียนเวอร์ชันไฟล์โครงการ

เอกสารเวอร์ชัน: **1.10.8**
อัปเดตล่าสุด: **3 ธันวาคม 2026**

เลขด้านล่างเป็นเวอร์ชันติดตามภายในที่เริ่มนับจากสภาพระบบวันที่ 6 สิงหาคม 2026 Git history เริ่มที่ snapshot 1.8.2 commit `007a649` จึงยังใช้ Change Log ภายในอธิบายรุ่นก่อนหน้า

## เวอร์ชันรวม

- Application version จาก `package.json`: **1.10.1**
- Documentation version: **1.10.8** (baseline 1.0.0)

### Runtime ที่ตรวจพบในเครื่องนี้

- Node.js: **24.14.0** (`package.json` กำหนดขั้นต่ำ `>=18`)
- Express ที่ติดตั้ง: **4.22.2** (`package.json` กำหนด `^4.21.2`)
- mysql2 ที่ติดตั้ง: **3.23.2** (`package.json` กำหนด `^3.14.3`)

เวอร์ชัน runtime ข้างต้นเป็นค่าที่ติดตั้งในเครื่อง ณ วันที่ตรวจสอบ อาจต่างในเครื่องอื่นตาม lock file และขั้นตอนติดตั้ง

## ไฟล์ Backend และระบบ

| ไฟล์ | เวอร์ชันติดตาม | หน้าที่โดยย่อ |
|---|---:|---|
| `server.js` | 1.7.0 | เพิ่ม GET API รายงานคงเหลือคลังนอกและรายละเอียดรายรหัส |
| `lib/config.js` | 1.1.0 | เพิ่มค่าการเชื่อมฐาน Mapping ของ Laragon |
| `lib/jhcis.js` | 1.1.4 | เปิดใช้ตัวจับคู่ร่วมในโมดูลแก้ Lot โดยไม่เปลี่ยน resolver |
| `lib/invc.js` | 1.1.2 | จัดล็อตหมดอายุก่อนในร่าง Excel และระบุ isExpired รายล็อต |
| `lib/outer-store.js` | 1.1.1 | ส่งและตรวจประเภทจริงของรายการในรายงาน รายละเอียด และก่อนจำหน่าย |
| `lib/negative-stock.js` | 1.1.0 | ใช้ `cdrugremain` และแยกยอดยกมา/รับ/จ่าย/คงเหลือรายเดือนตาม JHCIS |
| `lib/issue-anomalies.js` | 1.0.0 | ตรวจใบย้อนหลังเกินยอดปลอดภัย ล็อตติดลบ และไทม์ไลน์แบบ read-only |
| `lib/lot-correction.js` | 1.0.1 | ยืนยันคู่ทั้งใบก่อนแก้ Lot และตรวจซ้ำภายใต้ named lock เดิม |
| `lib/outer-balance-report.js` | 1.0.0 | คำนวณคงเหลือปลายช่วง/ปัจจุบันตามตัวกรองและ Trace แบบ read-only |
| `package.json` | 1.10.1 | Phase 1 การแสดงใบรับคู่ใน History |
| `package-lock.json` | 1.10.1 | ล็อก dependency และรุ่นโปรแกรม npm |
| `pnpm-lock.yaml` | 1.1.0 | ล็อก multer และ xlsx |
| `start.bat` | 1.1.1 | เปิดระบบบน Windows และตรวจหา Node.js จากหลายตำแหน่งให้เข้ากับ Laragon/Windows หลังย้ายเครื่อง |
| `.htaccess` | 1.0.0 | Apache redirect |
| `.gitignore` | 1.0.0 | Git ignore rules |

## ไฟล์ Frontend และทดสอบ

| ไฟล์ | เวอร์ชันติดตาม | หน้าที่โดยย่อ |
|---|---:|---|
| `public/index.html` | 1.10.0 | โหลด CSS รูปแบบร่วมหลัง CSS เฉพาะหน้า |
| `public/issue-history.css` | 1.0.0 | พื้นผิวต่อเนื่อง ตารางหัวติด และ dialog แบบ scoped |
| `public/app.js` | 1.2.2 | เรียงร่างล็อตหมดอายุก่อนแล้วตามชื่อยา |
| `public/invc.js` | 1.2.2 | ป้ายแดงหมดอายุรายล็อตในพรีวิว Excel |
| `public/invc.css` | 1.3.0 | พื้นผิวต่อเนื่อง หัวตารางติด และกล่อง preview/คู่ยาแบบ scoped |
| `public/outer-store.js` | 1.2.2 | เพิ่มคลาสสถานะการแสดงผลและ aria-pressed ของแท็บ |
| `public/outer-store.css` | 1.2.0 | รูปลักษณ์พื้นที่ทำงานใหม่และ reduced motion แบบมีสโคป |
| `public/negative-stock.js` | 1.1.0 | แปลงเดือน/ปี พ.ศ. และแสดงยอดยกมา รับ จ่าย คงเหลือ |
| `public/negative-stock.css` | 1.2.3 | ลดการเลื่อนซ้อนในรายงานและรายละเอียดโดยรักษาหัวตารางติด |
| `public/issue-anomalies.js` | 1.1.3 | เพิ่ม title ชื่อยาเต็มสำหรับ tooltip |
| `public/issue-anomalies.css` | 1.2.0 | พื้นผิวต่อเนื่อง แท็บขีดเส้นใต้ หัวตารางติด และ dialog แบบ scoped |
| `public/outer-balance-report.js` | 1.0.2 | ไม่โหลดอัตโนมัติ เปิดค้นหาเมื่อเลือกครบ และจัดการ multi-select dropdown |
| `public/outer-balance-report.css` | 1.1.0 | ตัวกรองและแถบสรุปกระชับ หัวตารางติดด้านบน และสไตล์รายละเอียดแบบ scoped |
| `public/downloads/disp_Import_sample.xlsx` | 1.0.1 | ช่อง HostXP ว่างและคำแนะนำระบุว่าไม่ถูกนำไปใช้ |
| `public/downloads/drugs_code_map_template.xlsx` | 1.0.1 | re-export พร้อมชุด template โดยเนื้อหาคู่ยาเดิมไม่เปลี่ยน |
| `public/styles.css` | 1.0.0 | รูปแบบหน้าจอหลัก |
| `public/units.css` | 1.0.0 | รูปแบบหน่วยและล็อต |
| `public/stock-withdrawal.css` | 1.0.1 | ป้ายแดงล็อตหมดอายุในร่างใบเบิก |
| `public/settings.css` | 1.0.0 | พื้นผิวต่อเนื่องเฉพาะหน้าตั้งค่า |
| `public/workspace.css` | 1.0.0 | รูปแบบร่วม เมนู และพื้นที่ต่อเนื่องของสองหน้าคลังนอก |
| `test/validation.test.js` | 1.2.0 | ทดสอบรหัสเดียวสามล็อตต่างวันหมดอายุและบล็อกวันซ้ำ |
| `test/invc.test.js` | 1.1.3 | ตรวจลำดับล็อตหมดอายุ ขอบเขตวัน และป้ายหลังแก้จำนวน |
| `test/draft-cart.test.js` | 1.0.0 | ลำดับแสดงร่าง ขอบเขตวัน ป้าย และการคงข้อมูลร่าง |
| `test/outer-store.test.js` | 1.1.1 | ตรวจประเภทจริงใน response |
| `test/outer-store-ui.test.js` | 1.0.1 | เพิ่มกรณีผลตอบกลับผิดหมวดและห้ามส่งเมื่อประเภทเปลี่ยนหลังเปิด dialog |
| `test/issue-deletion.test.js` | 1.0.1 | ยืนยันคู่ก่อนลบ, ประเภท 1/2, partial delete และป้องกันคู่กำกวม |
| `test/history-receipts.test.js` | 1.0.1 | คง coverage History และตรวจ SELECT ที่ใช้ชื่อตารางตรงกับล็อก |
| `test/lot-correction-receipts.test.js` | 1.0.0 | คู่กำกวม/เปลี่ยนหลังพรีวิว, ล็อกเดิม, การชดเชย และการคงคู่หลังแก้ |
| `test/negative-stock.test.js` | 1.1.0 | เพิ่มทดสอบช่วงเดือน พร้อมรอบติดลบและการไม่มี mutation |
| `test/issue-anomalies.test.js` | 1.1.0 | เพิ่มทดสอบยอดปลายทาง validation เหตุผล และขอบเขต UPDATE |
| `test/outer-balance-report.test.js` | 1.0.1 | เพิ่ม regression test ว่าต้องเลือกตัวกรองและกดค้นหาเอง |
| `README.md` | 1.9.4 | สรุปการใช้ตัวจับคู่ร่วมครบสาม workflow |
| `AGENTS.md` | 1.0.6 | ใช้หลักฐานเดิม ระบุขอบเขตข้อยกเว้นสำรอง และไม่รวม runtime artifacts |
| `C:\laragon\usr\Procfile` | environment | ปัจจุบันไม่มีรายการ autorun ของโครงการ |

## ไฟล์ที่ไม่กำหนดเวอร์ชัน

- `data/settings.json`: ค่า runtime และมีความลับ ไม่ใช่ source file
- `data/deletion-audit.ndjson`: log เพิ่มต่อเนื่อง ไม่ใช่ source file
- `data/lot-correction-audit.ndjson`: log สำรองข้อมูลก่อนแก้ Lot ไม่ใช่ source file
- `node_modules/`: dependency ที่สร้างจาก lock file

## กติกาการเพิ่มเวอร์ชันไฟล์โค้ด

- PATCH: แก้บั๊กหรือปรับเล็กน้อยโดย interface เดิม
- MINOR: เพิ่มความสามารถ route, UI, validation หรือ schema interaction
- MAJOR: เปลี่ยน interface/สถาปัตยกรรมที่ไม่เข้ากับพฤติกรรมเดิม

เมื่อแก้ไฟล์โค้ด ให้เพิ่มเลขของไฟล์นั้นในตารางนี้ อัปเดตเวอร์ชันเอกสาร `FILE-VERSIONS.md` และบันทึกเหตุผลใน `CHANGELOG.md` ไม่จำเป็นต้องใส่เลขเวอร์ชันเป็น comment ซ้ำไว้ใน source code เพราะทะเบียนนี้เป็นจุดอ้างอิงกลาง

คำว่า `1.0.0` ในทะเบียนรายไฟล์หมายถึง “baseline ที่เริ่มติดตาม” ไม่ได้หมายความว่าสามารถพิสูจน์ได้ว่าไฟล์นั้นผ่านการออก release 1.0.0 มาแล้ว
