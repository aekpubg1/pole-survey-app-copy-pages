-- v13: เก็บรหัสรายคนแบบเข้ารหัส (AES-GCM) เพื่อให้แอดมินเปิดดูได้ · รันซ้ำได้ ไม่แก้ข้อมูลเดิม
alter table public.app_users add column if not exists code_enc text;
