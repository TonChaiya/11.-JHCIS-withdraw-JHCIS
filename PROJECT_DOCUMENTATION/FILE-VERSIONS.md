# ทะเบียนเวอร์ชันไฟล์โครงการ

เอกสารเวอร์ชัน: **1.8.2**  
อัปเดตล่าสุด: **30 พฤศจิกายน 2026**

เลขด้านล่างเป็นเวอร์ชันติดตามภายในโครงการ เริ่มนับจากสภาพระบบวันที่ 6 สิงหาคม 2026 ไม่ได้อ้างว่าเป็นเวอร์ชันเดิมจากผู้ผลิตหรือประวัติการแก้ไขก่อนวันดังกล่าว เนื่องจากไม่พบ Git history หรือ release tag ในโครงการ

## เวอร์ชันรวม

- Application version จาก `package.json`: **1.8.2**
- Documentation version: **1.8.2** (baseline 1.0.0)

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
| `lib/jhcis.js` | 1.1.0 | รองรับยารหัสเดียวหลายวันหมดอายุจาก FEFO |
| `lib/invc.js` | 1.1.1 | ละเว้น HOSP_CODE/HOST_CODE ของ HostXP ในทุกขั้นนำเข้า |
| `lib/outer-store.js` | 1.0.0 | คำนวณคลังย่อยตามช่วงวัน ตรวจยอดติดลบ และเขียนเฉพาะ `drugstoretoloan` |
| `lib/negative-stock.js` | 1.1.0 | ใช้ `cdrugremain` และแยกยอดยกมา/รับ/จ่าย/คงเหลือรายเดือนตาม JHCIS |
| `lib/issue-anomalies.js` | 1.0.0 | ตรวจใบย้อนหลังเกินยอดปลอดภัย ล็อตติดลบ และไทม์ไลน์แบบ read-only |
| `lib/lot-correction.js` | 1.0.0 | Preview, validation, Audit และ UPDATE Lot ของรายการจ่าย/ใบรับคู่กัน |
| `lib/outer-balance-report.js` | 1.0.0 | คำนวณคงเหลือปลายช่วง/ปัจจุบันตามตัวกรองและ Trace แบบ read-only |
| `package.json` | 1.8.2 | รุ่นโปรแกรมที่รอผู้ใช้เลือกตัวกรองและกดค้นหาเอง |
| `package-lock.json` | 1.8.2 | ล็อก dependency และรุ่นโปรแกรม npm |
| `pnpm-lock.yaml` | 1.1.0 | ล็อก multer และ xlsx |
| `start.bat` | 1.1.1 | เปิดระบบบน Windows และตรวจหา Node.js จากหลายตำแหน่งให้เข้ากับ Laragon/Windows หลังย้ายเครื่อง |
| `.htaccess` | 1.0.0 | Apache redirect |
| `.gitignore` | 1.0.0 | Git ignore rules |

## ไฟล์ Frontend และทดสอบ

| ไฟล์ | เวอร์ชันติดตาม | หน้าที่โดยย่อ |
|---|---:|---|
| `public/index.html` | 1.8.2 | ช่องเดือน/ปีว่าง ปุ่มค้นหาปิด และดรอปดาวน์ประเภทยาแบบหลายรายการ |
| `public/app.js` | 1.2.0 | เลือกเองหลายล็อตต่างวันหมดอายุและจำร่างแยกล็อต |
| `public/invc.js` | 1.2.1 | ไม่ใช้ข้อมูล HostXP เติมผู้รับ/ปลายทางใบเบิก |
| `public/invc.css` | 1.2.0 | รูปแบบคำเตือนและปุ่มจับคู่ยาจากรายการนำเข้า |
| `public/outer-store.js` | 1.1.0 | แปลงเดือน/ปี พ.ศ. เป็นช่วงวันที่อัตโนมัติ |
| `public/outer-store.css` | 1.1.0 | รูปแบบ responsive ของตัวเลือกเดือนแบบด่วน |
| `public/negative-stock.js` | 1.1.0 | แปลงเดือน/ปี พ.ศ. และแสดงยอดยกมา รับ จ่าย คงเหลือ |
| `public/negative-stock.css` | 1.1.0 | รูปแบบตัวเลือกเดือน สรุปสี่ช่อง และบัญชีรายเดือน |
| `public/issue-anomalies.js` | 1.1.3 | เพิ่ม title ชื่อยาเต็มสำหรับ tooltip |
| `public/issue-anomalies.css` | 1.1.2 | จำกัดความกว้างชื่อยาและตัดท้ายด้วย ellipsis |
| `public/outer-balance-report.js` | 1.0.2 | ไม่โหลดอัตโนมัติ เปิดค้นหาเมื่อเลือกครบ และจัดการ multi-select dropdown |
| `public/outer-balance-report.css` | 1.0.2 | เพิ่มเส้นขอบ focus และรูปแบบดรอปดาวน์หลายตัวเลือก |
| `public/downloads/disp_Import_sample.xlsx` | 1.0.1 | ช่อง HostXP ว่างและคำแนะนำระบุว่าไม่ถูกนำไปใช้ |
| `public/downloads/drugs_code_map_template.xlsx` | 1.0.1 | re-export พร้อมชุด template โดยเนื้อหาคู่ยาเดิมไม่เปลี่ยน |
| `public/styles.css` | 1.0.0 | รูปแบบหน้าจอหลัก |
| `public/units.css` | 1.0.0 | รูปแบบหน่วยและล็อต |
| `test/validation.test.js` | 1.2.0 | ทดสอบรหัสเดียวสามล็อตต่างวันหมดอายุและบล็อกวันซ้ำ |
| `test/invc.test.js` | 1.1.2 | ทดสอบว่า HostXP code ต่างกันยังรวมตาม WORKING_CODE |
| `test/outer-store.test.js` | 1.0.1 | ทำวันที่ปัจจุบันใน test ให้ไม่หมดอายุตามปฏิทิน โดยไม่เปลี่ยน runtime |
| `test/negative-stock.test.js` | 1.1.0 | เพิ่มทดสอบช่วงเดือน พร้อมรอบติดลบและการไม่มี mutation |
| `test/issue-anomalies.test.js` | 1.1.0 | เพิ่มทดสอบยอดปลายทาง validation เหตุผล และขอบเขต UPDATE |
| `test/outer-balance-report.test.js` | 1.0.1 | เพิ่ม regression test ว่าต้องเลือกตัวกรองและกดค้นหาเอง |
| `README.md` | 1.7.2 | อธิบายการเลือกตัวกรองก่อนกดค้นหาและ multi-select |
| `AGENTS.md` | 1.0.0 baseline | กติกาดูแลโครงการแบบแยกเอกสาร |
| `C:\laragon\usr\Procfile` | 1.0.0 environment | ให้ Laragon เปิด Node backend อัตโนมัติ |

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
