/* ค่าของโปรเจกต์ Supabase แยก: pejjgshrhimywsuaxjjm
 * ห้ามใส่ service_role/secret key ในไฟล์นี้
 * MAPS_KEY = Google Maps JavaScript API key (คีย์เดียวกับ Apps Script v97, จำกัดด้วย HTTP referrer ใน Google Cloud)
 */
window.POLE_APP_CONFIG = {
  API_URL: 'https://pejjgshrhimywsuaxjjm.supabase.co/functions/v1/pole-survey-api',
  PUBLISHABLE_KEY: 'sb_publishable_5yMxtzsNJB4tq_PkuSwbkg_fqpbzekT',
  MAPS_KEY: 'AIzaSyDj7KuWbBs_VTIVsxbI4j4ymZrDekMKY04',
  /* ลิงก์ในเมนู "ตั้งค่า" (ปุ่มรูปเฟือง) — แก้/เพิ่มได้ที่นี่ ไม่ต้องแก้ index.html
   * group: supabase | google | dev   type: supabase | sheet | drive | script | github | link
   * adminOnly: true = ซ่อนจากรหัสผู้ทดลองใช้ (ซ่อนบนหน้าจอเท่านั้น ไฟล์นี้เปิดอ่านได้สาธารณะ ห้ามใส่รหัสผ่าน/คีย์ลับ) */
  LINKS: [
    { group: 'supabase', type: 'supabase', adminOnly: true, name: 'Supabase Dashboard', note: 'โปรเจกต์ pejjgshrhimywsuaxjjm', url: 'https://supabase.com/dashboard/project/pejjgshrhimywsuaxjjm' },
    { group: 'supabase', type: 'supabase', adminOnly: true, name: 'ตารางข้อมูล (Table Editor)', note: 'poles · pole_surveys · cable_summaries · pole_photos · saved_routes · rd_rows', url: 'https://supabase.com/dashboard/project/pejjgshrhimywsuaxjjm/editor' },
    { group: 'supabase', type: 'supabase', adminOnly: true, name: 'ที่เก็บรูป (Storage)', note: 'bucket pole-survey-app-files', url: 'https://supabase.com/dashboard/project/pejjgshrhimywsuaxjjm/storage/buckets/pole-survey-app-files' },
    { group: 'supabase', type: 'supabase', adminOnly: true, name: 'Edge Function pole-survey-api', note: 'API ของแอป · ดู log ได้', url: 'https://supabase.com/dashboard/project/pejjgshrhimywsuaxjjm/functions/pole-survey-api' },
    { group: 'google', type: 'sheet', name: 'Google Sheet เก็บข้อมูลสำรวจ', note: 'ข้อมูลสำรวจสายสื่อสารบนเสา-Supabase', url: 'https://docs.google.com/spreadsheets/d/1a0Z91lnnaeK8jczYHQtcvqft7VfAtCey1irM70B77FU/edit' },
    { group: 'google', type: 'drive', name: 'Google Drive เก็บรูปภาพ', note: 'รูปสำรวจสายสื่อสารบนเสา-Supabase', url: 'https://drive.google.com/drive/folders/1SQkrNEr-9I2NDDIYeEsCGNg_Jsw_5_mP' },
    { group: 'google', type: 'drive', adminOnly: true, name: 'โฟลเดอร์โปรเจกต์ (Drive)', note: 'Supabase-สำรวจสายสื่อสาร', url: 'https://drive.google.com/drive/folders/1iDLuDBrzfZrKCErEpsT_oxXhnruWPPMz' },
    { group: 'google', type: 'drive', adminOnly: true, name: 'Backup โค้ดแอป (Drive)', note: 'สำรองอัตโนมัติรายวัน', url: 'https://drive.google.com/drive/folders/1p5oLiyfrgWZecBkeSzenvlZZAW7ZcviP' },
    { group: 'dev', type: 'script', adminOnly: true, name: 'Apps Script (ระบบเดิม)', note: 'Supabase-สำรวจสายสื่อสาร', url: 'https://script.google.com/home/projects/1NRRrbNhoGOlTmPWM8_TYeCXVvhzW5aI2xzBELeF7ngeJ1vrdR-m7CE2l/edit' },
    { group: 'dev', type: 'github', adminOnly: true, name: 'โค้ดแอปบน GitHub', note: 'aekpubg1/pole-survey-app-copy-pages', url: 'https://github.com/aekpubg1/pole-survey-app-copy-pages' }
  ]
};
