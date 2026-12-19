-- v10: เก็บรหัสเครื่องที่บันทึกสายแต่ละเส้น เพื่อให้ผู้ทดลองใช้แก้/ลบได้เฉพาะสายของเครื่องตัวเอง
-- รันครั้งเดียวใน Supabase Dashboard → SQL Editor (โปรเจกต์ pejjgshrhimywsuaxjjm) ก่อน deploy Edge Function v10
alter table public.cable_summaries add column if not exists created_dev text;
create index if not exists cable_summaries_created_dev_idx on public.cable_summaries (created_dev);
