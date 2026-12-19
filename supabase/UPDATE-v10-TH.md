# อัปเดต Supabase เป็น v10: ผู้ใช้ทั่วไปแก้/ลบได้เฉพาะสายของตัวเอง

หน้าเว็บรุ่นใหม่ใช้กับ Edge Function รุ่นเดิมได้ แต่ถ้าจะให้ผู้ใช้ทั่วไป **ลบ** สายของตัวเองได้
และให้เซิร์ฟเวอร์ตรวจว่าเป็นเจ้าของจริง ต้องทำ 2 ขั้นนี้ใน Supabase Dashboard (โปรเจกต์ `pejjgshrhimywsuaxjjm`) **ตามลำดับ**

## ขั้นที่ 1 — เพิ่มคอลัมน์เจ้าของสาย (ทำครั้งเดียว)

1. เปิด https://supabase.com/dashboard/project/pejjgshrhimywsuaxjjm/sql/new
2. วางคำสั่งนี้ แล้วกด **Run**

```sql
alter table public.cable_summaries add column if not exists created_dev text;
create index if not exists cable_summaries_created_dev_idx on public.cable_summaries (created_dev);
```

(ไฟล์เดียวกันอยู่ที่ `supabase/sql/2026-12-19_created_dev.sql`)

## ขั้นที่ 2 — อัปเดต Edge Function `pole-survey-api`

1. เปิด https://supabase.com/dashboard/project/pejjgshrhimywsuaxjjm/functions/pole-survey-api
2. ไปที่แท็บ **Code** (หรือ Edit)
3. ลบโค้ดเดิมทั้งหมด แล้ววางโค้ดจากไฟล์
   https://raw.githubusercontent.com/aekpubg1/pole-survey-app-copy-pages/main/supabase/functions/pole-survey-api/index.ts
4. กด **Deploy**

ถ้าใช้ Supabase CLI ที่ล็อกอินไว้แล้ว ใช้คำสั่งนี้แทนขั้นที่ 2 ได้:

```
npx supabase functions deploy pole-survey-api --project-ref pejjgshrhimywsuaxjjm
```

## หลังอัปเดต

- สายที่บันทึก **หลังจากนี้** จะจำว่าบันทึกจากเครื่องไหน
  ผู้ใช้ทั่วไปแก้ไข แก้แนวเส้น ต่อสาย ดึง/ย้ายเสา และลบได้เฉพาะสายของเครื่องตัวเอง
- สายที่บันทึก **ก่อนหน้านี้** ยังไม่มีเจ้าของ → แก้/ลบได้เฉพาะแอดมิน
- แอดมินแก้/ลบได้ทุกสายเหมือนเดิม
- ศูนย์แจ้งเตือนของแอดมินจะระบุเครื่องที่บันทึกสายได้แม่นยำขึ้น

## ถ้ามีปัญหา

โค้ด Edge Function รุ่นก่อน (v9) อยู่ใน zip สำรองบน Google Drive โฟลเดอร์
"Backup โค้ดแอพ - Supabase-สำรวจสายสื่อสาร" → วางโค้ดเดิมกลับแล้ว Deploy
(คอลัมน์ `created_dev` ที่เพิ่มไว้ไม่กระทบรุ่นเดิม ปล่อยไว้ได้)
