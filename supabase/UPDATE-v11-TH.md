# อัปเดต Supabase เป็น v11: ปิดช่องให้ผู้ทดลองใช้แก้/ลบสายของเครื่องอื่น

ทำตามลำดับนี้ (โปรเจกต์ `pejjgshrhimywsuaxjjm`)

## ขั้นที่ 1 — นำหน้าเว็บขึ้นก่อน
อัปโหลด `index.html`, `offline-bridge.js`, `service-worker.js` ขึ้น GitHub แล้วให้ผู้ใช้รีเฟรชหน้า
(หน้าเว็บรุ่นนี้ใช้กับ Edge Function v10 ได้)

## ขั้นที่ 2 — ตรวจคอลัมน์เจ้าของสาย
วางใน SQL Editor แล้วกด **Run** (ถ้าเคยรันแล้ว รันซ้ำได้ ไม่มีผลกับข้อมูล)

```sql
alter table public.cable_summaries add column if not exists created_dev text;
create index if not exists cable_summaries_created_dev_idx on public.cable_summaries (created_dev);
```

ถ้าข้ามขั้นนี้ ผู้ทดลองใช้จะบันทึกช่วงสำรวจไม่ได้

## ขั้นที่ 3 — อัปเดต Edge Function
Edge Functions → `pole-survey-api` → Code → วางโค้ดทั้งหมดจาก
`supabase/functions/pole-survey-api/index.ts` → **Deploy** (เก็บโค้ดเดิมไว้ก่อน เผื่อต้องย้อนกลับ)

## สิ่งที่เปลี่ยนสำหรับผู้ทดลองใช้
- บันทึกต่อ/ยกเลิกช่วง ทำได้เฉพาะรอบสำรวจของเครื่องตัวเอง
- รอบสำรวจที่ยังไม่มีเจ้าของ (บันทึกก่อน v10) หรือกู้คืนมาจากเครื่องอื่น/หลังล้างข้อมูลเบราว์เซอร์: ให้แอดมินทำต่อ
- แอดมินใช้งานได้เหมือนเดิมทุกอย่าง
