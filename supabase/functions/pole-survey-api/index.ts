import { createClient } from "npm:@supabase/supabase-js@2.95.0";

/*
 * pole-survey-api — API ของหน้าเว็บสำรวจสายสื่อสาร (GitHub Pages) บน Supabase
 * รูปแบบคำขอ: POST { method, args } เหมือน google.script.run ของ Apps Script
 * v11: saveCableStop/undoCableStop ตรวจเจ้าของสายด้วย · ไม่ส่งรหัสเครื่องของคนอื่นให้ผู้ทดลองใช้
 * v10: เจ้าของสาย (cable_summaries.created_dev) — ผู้ทดลองใช้แก้/ลบได้เฉพาะสายของเครื่องตัวเอง
 * v9: หน้า login + รหัส 2 ระดับ (แอดมิน / ผู้ทดลองใช้) — checkCode คืน { role }
 * v2: รองรับคำสั่งของหน้าเว็บ Apps Script v97 (getPolesPacked, RD03/RD05, heartbeat,
 *     งานค้างแยกตามเครื่อง, undoCableStop) และยังรองรับหน้าเว็บรุ่นก่อน
 */
const BUCKET = "pole-survey-app-files";
const RD_KINDS = ["RD03", "RD05"];
const RD_HEADERS = ["ที่", "พื้นที่รับผิดชอบ", "ชื่อเส้นทาง", "tag สายสื่อสาร", "หน่วยงานเจ้าของ", "ประเภทสาย",
  "จำนวนเสา(ต้น)", "ระยะทาง(กม.)", "วันที่", "ค่าสินไหมทดแทน", "หมายเหตุ", "พิกัดต้น", "พิกัดปลาย", "tag เสาไฟฟ้าที่ผ่าน"];
const RD_TAG_IDX = RD_HEADERS.length - 1;
const HB_TTL_MS = 150 * 1000;
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
function errorMessage(e: unknown) {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && "message" in (e as any)) return String((e as any).message);
  return String(e);
}
function normTags(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v && typeof v === "object" ? (v as any).tag ?? "" : v ?? "").trim()).filter(Boolean);
  return String(value ?? "").split(",").map((v) => v.trim()).filter(Boolean);
}
function safeName(value: unknown) {
  return String(value ?? "file").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 100) || "file";
}
function randomId() { return Date.now().toString(36) + "-" + crypto.randomUUID().slice(0, 12); }
function thaiDate(value: string | Date) {
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return String(value ?? "");
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  const parts = Object.fromEntries(f.formatToParts(d).map((p) => [p.type, p.value]));
  return parts.day + "/" + parts.month + "/" + (Number(parts.year) + 543) + " " + parts.hour + ":" + parts.minute + ":" + parts.second;
}
async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
function suppliedCode(method: string, args: any[]) {
  if (["saveSurvey", "saveCableStop", "updateSurveyedCable", "undoCableStop"].includes(method)) return String(args[0]?.code ?? "");
  return String(args[0] ?? "");
}
/* v9: ทุกคำสั่งต้องใช้รหัส — มี 2 ระดับ
   admin = app_settings.access_code_sha256 (ใช้ได้ทุกอย่าง)
   user  = app_settings.user_code_sha256   (ผู้ทดลองใช้: ห้ามอัปโหลดเสา/RD · แก้/ลบสายได้เฉพาะสายที่บันทึกจากเครื่องตัวเอง)
   v10: cable_summaries.created_dev = รหัสเครื่องที่บันทึกสายนั้นครั้งแรก (ต้องรัน supabase/sql/2026-12-19_created_dev.sql ก่อน) */
const ADMIN_ONLY = new Set<string>(["importPoles", "importRdData"]);
function devOf(v: unknown) { return String(v ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40); }
/* ผู้ทดลองใช้แก้/ลบได้เฉพาะสายที่เครื่องตัวเองบันทึกไว้ (สายเก่าที่ไม่มีเจ้าของ = แอดมินเท่านั้น) */
function assertCableOwner(role: string, old: any, dev: string, what: string) {
  if (role !== "user") return;
  const owner = String(old?.created_dev ?? "");
  if (!owner || !dev || owner !== dev) throw new Error("สิทธิ์ไม่พอ: " + what + "ได้เฉพาะสายที่บันทึกจากเครื่องนี้ (สายอื่นให้แอดมินดำเนินการ)");
}
/* v11: ตรวจสิทธิ์ก่อนเขียน/ลบสายผ่าน saveCableStop และ undoCableStop (ตรวจครบทุกเส้นก่อน จึงไม่มีการเขียนค้างครึ่งทาง)
   - สายที่มีอยู่แล้ว: ต้องเป็นของเครื่องนี้ · สายใหม่ในรอบสำรวจเดิม: เครื่องนี้ต้องเป็นเจ้าของสายในรอบนั้นอย่างน้อย 1 เส้น */
async function assertRunWritable(db: any, role: string, runId: string, lineNos: number[], dev: string, what: string) {
  if (role !== "user") return;
  if (!dev) throw new Error("สิทธิ์ไม่พอ: ไม่พบรหัสเครื่อง กรุณารีเฟรชหน้าแล้วลองใหม่");
  const { data, error } = await db.from("cable_summaries").select("line_no,created_dev").eq("run_id", runId);
  if (error) {
    if (/created_dev/.test(String(error.message ?? ""))) throw new Error("ฐานข้อมูลยังไม่มีคอลัมน์ created_dev กรุณาแจ้งแอดมินให้รัน SQL ใน supabase/UPDATE-v11-TH.md");
    throw error;
  }
  const rows = data ?? [];
  if (!rows.length) return;
  const byNo = new Map<number, any>(rows.map((r: any) => [Number(r.line_no), r]));
  for (const no of lineNos) if (byNo.has(no)) assertCableOwner(role, byNo.get(no), dev, what);
  if (!rows.some((r: any) => String(r.created_dev ?? "") === dev)) assertCableOwner(role, rows[0], dev, what);
}
/* v11: ผู้ทดลองใช้เห็นรหัสเครื่องจริงเฉพาะของตัวเอง เครื่องอื่นได้นามแฝงที่ย้อนกลับเป็นรหัสจริงไม่ได้ (แอดมินเห็นรหัสจริง) */
async function maskDevs(role: string, self: string, devs: string[]) {
  const out = new Map<string, string>();
  for (const d of new Set(devs)) {
    if (!d || role === "admin" || d === self) { out.set(d, d); continue; }
    out.set(d, "x" + (await sha256("dev-alias:" + (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "") + ":" + d)).slice(0, 16));
  }
  return out;
}
async function settingHash(db: any, key: string) {
  const { data, error } = await db.from("app_settings").select("value").eq("key", key).maybeSingle();
  if (error) throw error;
  return String(data?.value ?? "").trim().toLowerCase();
}
async function authorize(db: any, method: string, args: any[]) {
  const adminHash = Deno.env.get("POLE_APP_ACCESS_CODE_SHA256")?.trim().toLowerCase() || await settingHash(db, "access_code_sha256");
  if (!adminHash) throw new Error("ยังไม่ได้ตั้งค่ารหัสเข้าใช้งานของโปรเจกต์ Supabase ใหม่");
  const supplied = suppliedCode(method, args).trim();
  if (!supplied) throw new Error("รหัสเข้าใช้งานไม่ถูกต้อง");
  const h = await sha256(supplied);
  if (h === adminHash) return "admin";
  const userHash = await settingHash(db, "user_code_sha256");
  if (!userHash || h !== userHash) throw new Error("รหัสเข้าใช้งานไม่ถูกต้อง");
  if (ADMIN_ONLY.has(method)) throw new Error("สิทธิ์ไม่พอ: งานนี้ใช้ได้เฉพาะรหัสแอดมิน");
  return "user";
}
function normalizeOwner(value: unknown) {
  return String(value ?? "").trim().replace(/\s+\((?=[A-Za-z0-9])/g, "(").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")");
}
function routeNameBase(owner: unknown, no: unknown, tag: unknown) {
  const ownerPart = normalizeOwner(owner || "ไม่ทราบเจ้าของสาย").replace(/\s+/g, "_") || "ไม่ทราบเจ้าของสาย";
  return ownerPart + "_เส้นที่_" + (String(no ?? "").trim() || "ไม่ระบุ") + "_" + (String(tag ?? "").trim() || "ไม่ระบุTAG");
}
function storageKeyFromUrl(value: unknown) {
  const s = String(value ?? "");
  if (!s) return "";
  try {
    const u = new URL(s, "https://invalid.local");
    const marker = "/object/sign/" + BUCKET + "/";
    const i = u.pathname.indexOf(marker);
    if (i >= 0) return decodeURIComponent(u.pathname.slice(i + marker.length));
    const publicMarker = "/object/public/" + BUCKET + "/";
    const j = u.pathname.indexOf(publicMarker);
    if (j >= 0) return decodeURIComponent(u.pathname.slice(j + publicMarker.length));
  } catch { /* not a URL */ }
  return s.startsWith("survey-photos/") || s.startsWith("route-kml/") ? s : "";
}
function storageKeysFrom(values: unknown) {
  if (!Array.isArray(values)) return [] as string[];
  return [...new Set(values.map(storageKeyFromUrl).filter(Boolean))];
}
async function signedUrl(db: any, key: string) {
  if (!key) return "";
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(key, 60 * 60 * 24 * 7);
  if (error) throw error;
  return data?.signedUrl ?? "";
}
async function uploadBlob(db: any, key: string, bytes: Uint8Array, contentType: string, upsert = true) {
  const { error } = await db.storage.from(BUCKET).upload(key, bytes, { contentType, upsert, cacheControl: "3600" });
  if (error) throw new Error("บันทึกไฟล์ใน Supabase Storage ไม่สำเร็จ: " + error.message);
}

/* ---------- เสา ---------- */
async function listAllPoles(db: any) {
  const all: any[] = [];
  let cursor = "";
  while (true) {
    let q = db.from("poles").select("tag,latitude,longitude,pole_type").order("tag", { ascending: true }).limit(1000);
    if (cursor) q = q.gt("tag", cursor);
    const { data, error } = await q;
    if (error) throw error;
    const rows = data ?? [];
    all.push(...rows.map((p: any) => ({ tag: String(p.tag), lat: Number(p.latitude), lon: Number(p.longitude), size: String(p.pole_type ?? "") })));
    if (rows.length < 1000) break;
    cursor = String(rows[rows.length - 1].tag);
  }
  return all;
}
/* เวอร์ชันข้อมูลเสา = จำนวนแถว + เวลานำเข้าล่าสุด (ตาราง poles เปลี่ยนผ่านการนำเข้าเท่านั้น)
   ตรวจได้ด้วยคำค้นเล็ก ๆ สองคำ โดยไม่ต้องอ่านเสาทั้งหมดเมื่อเครื่องมีสำเนาล่าสุดอยู่แล้ว */
async function polesVersion(db: any) {
  const { count, error } = await db.from("poles").select("tag", { count: "exact", head: true });
  if (error) throw error;
  const { data, error: e2 } = await db.from("poles").select("imported_at").order("imported_at", { ascending: false }).limit(1);
  if (e2) throw e2;
  const last = data?.[0]?.imported_at ? new Date(data[0].imported_at).getTime() : 0;
  return "s" + (await sha256(String(count ?? 0) + "|" + last)).slice(0, 15);
}
async function getPolesPacked(db: any, haveVer: unknown) {
  const ver = await polesVersion(db);
  if (haveVer && String(haveVer) === ver) return { ver, same: true };
  const list = await listAllPoles(db);
  const text = list.map((p) => [p.tag, p.lat, p.lon, p.size].map((v) => String(v).replace(/[\t\n\r]/g, " ")).join("\t")).join("\n");
  return { ver, text };
}

/* นำเข้า/อัปเดตข้อมูลเสาจากไฟล์ Excel/CSV: rows = [[TAG, LAT, LON, ขนาดเสา], ...]
   เพิ่มเสาใหม่และแก้พิกัด/ขนาดของเสาที่มี TAG ซ้ำ ไม่ลบเสาที่ไม่อยู่ในไฟล์
   ช่องขนาดเสาว่าง = คงขนาดเดิมของเสานั้นไว้ */
async function importPoles(db: any, rows: unknown) {
  if (!Array.isArray(rows) || !rows.length) throw new Error("ไม่พบแถวข้อมูลเสาในไฟล์");
  if (rows.length > 20000) throw new Error("ส่งข้อมูลครั้งละไม่เกิน 20,000 แถว");
  const map = new Map<string, { tag: string; latitude: number; longitude: number; pole_type?: string }>();
  let skipped = 0;
  for (const r of rows) {
    const a = Array.isArray(r) ? r : [];
    const tag = String(a[0] ?? "").trim().toUpperCase();
    const lat = Number(a[1]), lon = Number(a[2]);
    if (!tag || tag.length > 60 || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) { skipped++; continue; }
    const size = String(a[3] ?? "").trim().slice(0, 40);
    const row: any = { tag, latitude: lat, longitude: lon };
    if (size) row.pole_type = size;
    map.set(tag, row);
  }
  const list = [...map.values()];
  if (!list.length) throw new Error("ไม่มีแถวที่ใช้ได้ (ต้องมี TAG, LAT, LON เป็นตัวเลข)");
  let existing = 0;
  for (let i = 0; i < list.length; i += 200) {
    const { count, error } = await db.from("poles").select("tag", { count: "exact", head: true }).in("tag", list.slice(i, i + 200).map((x) => x.tag));
    if (error) throw error;
    existing += count ?? 0;
  }
  const now = new Date().toISOString();
  const withSize = list.filter((x) => x.pole_type !== undefined).map((x) => ({ ...x, imported_at: now }));
  const noSize = list.filter((x) => x.pole_type === undefined).map((x) => ({ ...x, imported_at: now }));
  for (const group of [withSize, noSize]) {
    for (let i = 0; i < group.length; i += 1000) {
      const { error } = await db.from("poles").upsert(group.slice(i, i + 1000), { onConflict: "tag" });
      if (error) throw error;
    }
  }
  return { n: list.length, added: list.length - existing, updated: existing, skipped: skipped + (rows.length - skipped - list.length) };
}

/* ---------- รูปถ่าย ---------- */
async function storePhoto(db: any, meta: any, b64: string) {
  meta = meta ?? {};
  const tag = String(meta.tag ?? "").trim();
  if (!tag) throw new Error("กรุณาระบุ TAG เสาก่อนบันทึกรูป");
  if (!b64) throw new Error("ไม่มีข้อมูลรูปสำหรับอัปโหลด");
  const encoded = String(b64).replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "");
  let binary: string;
  try { binary = atob(encoded); } catch { throw new Error("ข้อมูลรูปถ่ายไม่ถูกต้อง"); }
  if (binary.length > 15 * 1024 * 1024) throw new Error("รูปมีขนาดเกิน 15 MB");
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  const captured = new Date(meta.takenAt ?? Date.now());
  const when = Number.isFinite(captured.getTime()) ? captured : new Date();
  const id = safeName(meta.clientPhotoId || randomId());
  const fileName = safeName(tag) + "_" + id + "_" + Math.max(1, Number(meta.idx) || 1) + ".jpg";
  const key = "survey-photos/" + when.toISOString().slice(0, 10) + "/" + fileName;
  await uploadBlob(db, key, bytes, "image/jpeg", true);
  const row = {
    id, tag, latitude: Number.isFinite(Number(meta.lat)) ? Number(meta.lat) : null,
    longitude: Number.isFinite(Number(meta.lon)) ? Number(meta.lon) : null,
    captured_at: when.toISOString(), file_name: fileName, storage_key: key,
    source: String(meta.source ?? ""), run_id: String(meta.runId ?? ""), cable_no: String(meta.cableNo ?? ""),
    status: "อัปโหลดแล้ว · ยังไม่บันทึกเส้นทาง", metadata_json: meta,
  };
  const { error } = await db.from("pole_photos").upsert(row, { onConflict: "id" });
  if (error) throw error;
  return { ok: true, id, url: await signedUrl(db, key), fileName, tag, takenAt: when.toISOString(), storageKey: key };
}
async function getPolePhotos(db: any, tag: string) {
  const { data, error } = await db.from("pole_photos").select("*").eq("tag", tag).order("captured_at", { ascending: false }).limit(200);
  if (error) throw error;
  const result = [];
  for (const p of data ?? []) result.push({
    uploadedAt: thaiDate(p.created_at), takenAt: thaiDate(p.captured_at), tag: p.tag,
    lat: p.latitude, lon: p.longitude, fileName: p.file_name, url: await signedUrl(db, p.storage_key),
    source: p.source, runId: p.run_id, cableNo: p.cable_no, status: p.status,
  });
  return result;
}
async function photoCounts(db: any, tags: string[]) {
  const counts = new Map<string, number>();
  const originals = [...new Set((tags ?? []).map((t) => String(t ?? "").trim()).filter(Boolean))];
  for (const t of originals) counts.set(t.toUpperCase(), 0);
  for (let i = 0; i < originals.length; i += 100) {
    const batch = originals.slice(i, i + 100);
    const { data, error } = await db.from("pole_photos").select("tag").in("tag", batch).limit(10000);
    if (error) throw error;
    for (const row of data ?? []) {
      const k = String(row.tag ?? "").toUpperCase();
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  }
  return (tags ?? []).map((tag) => ({ tag: String(tag ?? ""), count: counts.get(String(tag ?? "").toUpperCase()) ?? 0 }));
}

/* ส่งออกรูปตามเส้นทาง: routes = [{runId, no}] → รายการรูปของแต่ละสาย พร้อมลิงก์ดาวน์โหลดชั่วคราว (1 ชม.)
   รูปของสาย = storage key ที่บันทึกในสรุปสาย + รูปที่ผูก run_id/cable_no ของสายนั้น */
async function getRoutePhotos(db: any, routesInput: unknown) {
  const routes = (Array.isArray(routesInput) ? routesInput : []).slice(0, 500)
    .map((x: any) => ({ runId: String(x?.runId ?? "").trim(), no: Number(x?.no) || 0 })).filter((x) => x.runId && x.no);
  if (!routes.length) throw new Error("ไม่มีเส้นทางที่บันทึกแล้วให้ส่งออกรูป");
  const out: any[] = [];
  let total = 0;
  for (const rt of routes) {
    const { data: sum, error } = await db.from("cable_summaries").select("route_name,owner,tags_json,photo_keys_json,status").eq("run_id", rt.runId).eq("line_no", rt.no).maybeSingle();
    if (error) throw error;
    if (!sum) continue;
    const keys = new Set<string>((Array.isArray(sum.photo_keys_json) ? sum.photo_keys_json : []).map(String).filter((k: string) => k.startsWith("survey-photos/")));
    const { data: linked, error: le } = await db.from("pole_photos").select("storage_key").eq("run_id", rt.runId).eq("cable_no", String(rt.no)).limit(2000);
    if (le) throw le;
    for (const x of linked ?? []) if (x.storage_key) keys.add(String(x.storage_key));
    const list = [...keys];
    const meta = new Map<string, any>();
    for (let i = 0; i < list.length; i += 200) {
      const { data, error: me } = await db.from("pole_photos").select("storage_key,tag,captured_at,file_name").in("storage_key", list.slice(i, i + 200));
      if (me) throw me;
      for (const m of data ?? []) meta.set(String(m.storage_key), m);
    }
    const photos: any[] = [];
    for (let i = 0; i < list.length; i += 100) {
      const batch = list.slice(i, i + 100);
      const { data: signed, error: se } = await db.storage.from(BUCKET).createSignedUrls(batch, 60 * 60);
      if (se) throw se;
      (signed ?? []).forEach((sg: any, j: number) => {
        const key = batch[j], m = meta.get(key) ?? {};
        if (!sg?.signedUrl) return;
        photos.push({ key, url: sg.signedUrl, tag: String(m.tag ?? ""), takenAt: m.captured_at ?? null, fileName: String(m.file_name ?? key.split("/").pop() ?? "") });
      });
    }
    photos.sort((a, b) => String(a.takenAt ?? "").localeCompare(String(b.takenAt ?? "")));
    total += photos.length;
    out.push({ runId: rt.runId, no: rt.no, routeName: String(sum.route_name ?? ""), owner: String(sum.owner ?? ""), status: String(sum.status ?? ""), tags: normTags(sum.tags_json), photos });
    if (total > 5000) break;
  }
  return { routes: out, total };
}

/* ---------- ข้อมูลเสา (ฟอร์มสำรวจ) ---------- */
async function saveSurvey(db: any, p: any) {
  const toNullableNumber = (v: unknown) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null;
  const id = String(p.id || randomId());
  const keys = storageKeysFrom([...(Array.isArray(p.photoUrls) ? p.photoUrls : []), ...(Array.isArray(p.photoItems) ? p.photoItems.map((x: any) => x?.url) : [])]);
  const now = new Date().toISOString();
  const row = {
    id, tag: String(p.tag ?? "").trim(), latitude: toNullableNumber(p.lat),
    longitude: toNullableNumber(p.lon), coord_src: String(p.coordSrc ?? ""), gps_accuracy: toNullableNumber(p.gpsAcc),
    note: String(p.note ?? ""), cables_json: Array.isArray(p.cables) ? p.cables : [],
    photo_items_json: Array.isArray(p.photoItems) ? p.photoItems.map((x: any) => ({ ...x, storageKey: storageKeyFromUrl(x?.url) })) : [],
    photo_keys_json: keys, updated_at: now,
  };
  if (!row.tag) throw new Error("กรุณาระบุ TAG เสา");
  const { error } = await db.from("pole_surveys").upsert(row, { onConflict: "id" });
  if (error) throw error;
  const { error: delError } = await db.from("survey_cables").delete().eq("survey_id", id);
  if (delError) throw delError;
  const cableRows = (Array.isArray(p.cables) ? p.cables : []).map((c: any, i: number) => ({
    survey_id: id, line_no: i + 1, operator: String(c.operator ?? ""), cable_type: String(c.type ?? ""),
    quantity: String(c.count ?? ""), height: String(c.height ?? ""), condition: String(c.condition ?? ""),
    has_tag: String(c.hasTag ?? ""), permit: String(c.permit ?? ""), note: String(c.note ?? ""),
  }));
  for (let i = 0; i < cableRows.length; i += 100) {
    const { error: insertError } = await db.from("survey_cables").insert(cableRows.slice(i, i + 100));
    if (insertError) throw insertError;
  }
  if (keys.length) {
    const { error: photoError } = await db.from("pole_photos").update({ status: "บันทึกข้อมูลเสาแล้ว", run_id: id }).in("storage_key", keys);
    if (photoError) throw photoError;
  }
  return { ok: true, id, photos: keys.length };
}

/* ---------- สำรวจแนวสาย ---------- */
async function updateSurveyState(db: any) {
  const { error } = await db.from("app_state").upsert({ id: 1, survey_version: Date.now() }, { onConflict: "id" });
  if (error) throw error;
}
async function uniqueCableRouteName(db: any, owner: unknown, no: unknown, startTag: unknown, keepName = "") {
  if (keepName) return keepName;
  const base = routeNameBase(owner, no, startTag);
  let candidate = base, suffix = 2;
  while (true) {
    const { data: cable } = await db.from("cable_summaries").select("run_id").ilike("route_name", candidate).limit(1);
    const { data: saved } = await db.from("saved_routes").select("id").ilike("name", candidate).limit(1);
    if (!(cable?.length) && !(saved?.length)) return candidate;
    candidate = base + "_" + suffix++;
    if (suffix > 10000) throw new Error("สร้างชื่อเส้นทางที่ไม่ซ้ำไม่สำเร็จ");
  }
}
/* ชื่อเส้นทางของสายต้นทาง (ต่อจากสาย): ใช้ชื่อจริงในฐานข้อมูลเมื่อรู้ runId/เส้นที่ของสายเดิม */
async function continuationName(db: any, r: any, fallback: string) {
  const runId = String(r.contFromRunId ?? "").trim(), no = Number(r.contFromNo) || 0;
  if (runId && no) {
    const { data } = await db.from("cable_summaries").select("route_name").eq("run_id", runId).eq("line_no", no).maybeSingle();
    if (data?.route_name) return String(data.route_name);
  }
  return String(r.contFrom ?? fallback ?? "");
}
async function upsertSummaries(db: any, runId: string, runName: string, summaries: any[], currentTag: string, dev = "") {
  for (const r of summaries) {
    const lineNo = Number(r.no) || 1;
    const { data: old, error: readError } = await db.from("cable_summaries").select("*").eq("run_id", runId).eq("line_no", lineNo).maybeSingle();
    if (readError) throw readError;
    const tags = normTags(r.tags);
    const addKeys = storageKeysFrom(r.photoUrls ?? []);
    const photoKeys = [...new Set([...(old?.photo_keys_json ?? []), ...addKeys])];
    const startTag = String(r.startTag ?? tags[0] ?? "");
    const routeName = await uniqueCableRouteName(db, r.owner, lineNo, startTag, old?.route_name ?? "");
    const startedAt = old?.started_at ?? new Date().toISOString();
    const ended = String(r.status ?? "") === "สิ้นสุด";
    const toNullable = (v: unknown) => Number.isFinite(Number(v)) && v !== "" && v != null ? Number(v) : null;
    const row = {
      run_id: runId, line_no: lineNo, run_name: String(runName || old?.run_name || ""), route_name: routeName,
      owner: normalizeOwner(r.owner ?? ""), cable_type: String(r.type ?? ""), category: String(r.cat ?? ""), cable_size: String(r.size ?? ""),
      core_count: String(r.core ?? ""), diameter_mm: String(r.dia ?? ""), note: String(r.note ?? ""),
      continuation_route_name: await continuationName(db, r, old?.continuation_route_name ?? ""), start_tag: startTag,
      end_tag: ended ? String(r.endTag ?? currentTag) : "", pole_count: Number(r.poles) || tags.length,
      distance_km: Number(r.km) || 0, tags_json: tags, photo_keys_json: photoKeys,
      start_lat: toNullable(r.startLat), start_lon: toNullable(r.startLon), end_lat: ended ? toNullable(r.endLat) : null,
      end_lon: ended ? toNullable(r.endLon) : null, started_at: startedAt, updated_at: new Date().toISOString(),
      status: String(r.status ?? "กำลังสำรวจ"), photo_count: Number(r.photos) || photoKeys.length,
    } as any;
    const ownerDev = String(old?.created_dev ?? "") || dev;
    if (ownerDev) row.created_dev = ownerDev;
    let { error } = await db.from("cable_summaries").upsert(row, { onConflict: "run_id,line_no" });
    /* ยังไม่ได้เพิ่มคอลัมน์ created_dev: บันทึกต่อได้โดยไม่เก็บเจ้าของ */
    if (error && /created_dev/.test(String(error.message ?? ""))) { delete row.created_dev; ({ error } = await db.from("cable_summaries").upsert(row, { onConflict: "run_id,line_no" })); }
    if (error) throw error;
    const keysForStatus = storageKeysFrom(Array.isArray(r.photoUrls) ? r.photoUrls : []);
    if (keysForStatus.length) {
      const { error: statusError } = await db.from("pole_photos").update({ run_id: runId, cable_no: String(lineNo), status: "บันทึกเส้นทางแล้ว" }).in("storage_key", keysForStatus);
      if (statusError) throw statusError;
    }
  }
}
async function saveCableStop(db: any, p: any, role: string) {
  const runId = String(p.runId ?? "").trim();
  if (!runId) throw new Error("ไม่พบรหัสสำรวจ กรุณาเริ่มรอบสำรวจใหม่");
  const summaries = Array.isArray(p.summaries) ? p.summaries : [], dev = devOf(p.dev);
  await assertRunWritable(db, role, runId, summaries.map((r: any) => Number(r.no) || 1), dev, "บันทึกต่อ");
  await upsertSummaries(db, runId, String(p.runName ?? ""), summaries, String(p.tag ?? "").trim(), dev);
  const newKeys = storageKeysFrom(p.newPhotoUrls ?? []);
  if (newKeys.length) {
    const { error } = await db.from("pole_photos").update({ run_id: runId, status: "บันทึกเส้นทางแล้ว" }).in("storage_key", newKeys);
    if (error) throw error;
  }
  await updateSurveyState(db);
  return { ok: true };
}
/* ยกเลิกช่วงล่าสุดที่บันทึกแล้ว: ลบสายที่เริ่มในช่วงนั้น และคืนค่าสายที่ผ่านต่อกลับเป็นค่าก่อนบันทึก */
async function undoCableStop(db: any, p: any, role: string) {
  const runId = String(p?.runId ?? "").trim();
  if (!runId) throw new Error("ไม่พบรหัสสำรวจของงานนี้");
  const nos = [...new Set((Array.isArray(p.deleteNos) ? p.deleteNos : []).map((n: unknown) => Number(n)).filter((n: number) => Number.isFinite(n)))];
  const summaries = Array.isArray(p.summaries) ? p.summaries : [], dev = devOf(p.dev);
  await assertRunWritable(db, role, runId, [...nos, ...summaries.map((r: any) => Number(r.no) || 1)] as number[], dev, "ยกเลิกช่วง");
  let deleted = 0;
  if (nos.length) {
    let q = db.from("cable_summaries").delete().eq("run_id", runId).in("line_no", nos);
    if (role === "user") q = q.eq("created_dev", dev);
    const { data, error } = await q.select("line_no");
    if (error) throw error;
    deleted = (data ?? []).length;
  }
  if (summaries.length) await upsertSummaries(db, runId, String(p.runName ?? ""), summaries, "", dev);
  await updateSurveyState(db);
  return { ok: true, deleted, reverted: summaries.length };
}
async function getSurveyedChanges(db: any, sinceInput: unknown, role: string, devInput: unknown) {
  const since = Number(sinceInput) || 0;
  const all: any[] = [];
  let start = 0;
  while (true) {
    let q = db.from("cable_summaries").select("*").order("updated_at", { ascending: false }).order("run_id", { ascending: true }).order("line_no", { ascending: true }).range(start, start + 999);
    if (since > 0) q = q.gt("updated_at", new Date(since).toISOString());
    const { data, error } = await q;
    if (error) throw error;
    const got = data ?? [];
    all.push(...got);
    if (got.length < 1000 || all.length >= 50000) break;
    start += got.length;
  }
  const devs = await maskDevs(role, devOf(devInput), all.map((r) => String(r.created_dev ?? "")));
  const items = all.map((r) => {
    const tags = normTags(r.tags_json);
    return {
      runId: String(r.run_id), runName: String(r.route_name), no: Number(r.line_no), owner: String(r.owner ?? ""),
      type: String(r.cable_type ?? ""), size: String(r.cable_size ?? ""), core: String(r.core_count ?? ""),
      cat: String(r.category ?? ""), dia: String(r.diameter_mm ?? ""), note: String(r.note ?? ""),
      startTag: String(r.start_tag ?? tags[0] ?? ""), endTag: String(r.end_tag ?? ""), status: String(r.status ?? ""),
      km: Number(r.distance_km) || 0, tags, a: r.start_lat == null || r.start_lon == null ? null : [Number(r.start_lat), Number(r.start_lon)],
      z: r.end_lat == null || r.end_lon == null ? null : [Number(r.end_lat), Number(r.end_lon)],
      t: new Date(r.updated_at).getTime(), poles: Number(r.pole_count) || tags.length, dev: devs.get(String(r.created_dev ?? "")) ?? "",
    };
  });
  const { data: st, error: stateError } = await db.from("app_state").select("survey_version").eq("id", 1).maybeSingle();
  if (stateError) throw stateError;
  return { t: Number(st?.survey_version) || Date.now(), items };
}
async function getCablesAtPole(db: any, tagInput: unknown, excludeRunId: unknown) {
  const tag = String(tagInput ?? "").trim().toUpperCase();
  if (!tag) return [];
  /* ค้นเฉพาะแถวที่มี TAG นี้ในรายการเสา (jsonb contains) แทนการอ่านแถวล่าสุด 1,000 แถว */
  const variants = [...new Set([tag, String(tagInput ?? "").trim()])].filter(Boolean);
  const found: any[] = [];
  for (const v of variants) {
    const { data, error } = await db.from("cable_summaries").select("*").neq("status", "ลบแล้ว").contains("tags_json", JSON.stringify([v])).order("updated_at", { ascending: false }).limit(50);
    if (error) throw error;
    for (const r of data ?? []) if (!found.some((x) => x.run_id === r.run_id && x.line_no === r.line_no)) found.push(r);
  }
  found.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
  const out: any[] = [];
  for (const r of found) {
    if (excludeRunId && String(r.run_id) === String(excludeRunId)) continue;
    const tags = normTags(r.tags_json);
    const pos = tags.findIndex((t) => t.toUpperCase() === tag);
    if (pos < 0) continue;
    const keys = (Array.isArray(r.photo_keys_json) ? r.photo_keys_json : []) as string[];
    const photoUrls: string[] = [];
    if (keys.length) {
      const { data: photos, error: photosError } = await db.from("pole_photos").select("storage_key,tag").in("storage_key", keys.slice(0, 200));
      if (photosError) throw photosError;
      for (const p of photos ?? []) if (String(p.tag ?? "").trim().toUpperCase() === tag) photoUrls.push(await signedUrl(db, p.storage_key));
    }
    out.push({ runId: String(r.run_id), runName: String(r.route_name), no: Number(r.line_no), owner: String(r.owner ?? ""),
      type: String(r.cable_type ?? ""), cat: String(r.category ?? ""), size: String(r.cable_size ?? ""), core: String(r.core_count ?? ""),
      dia: String(r.diameter_mm ?? ""), note: String(r.note ?? ""), startTag: String(r.start_tag ?? ""), endTag: String(r.end_tag ?? ""),
      status: String(r.status ?? ""), poles: Number(r.pole_count) || tags.length, pos: pos + 1, tags,
      time: thaiDate(r.updated_at).slice(0, 16), photoUrls });
    if (out.length >= 20) break;
  }
  return out;
}
async function updateSurveyedCable(db: any, p: any, role = "admin") {
  const runId = String(p.runId ?? ""), lineNo = Number(p.no);
  const { data: old, error: readError } = await db.from("cable_summaries").select("*").eq("run_id", runId).eq("line_no", lineNo).maybeSingle();
  if (readError) throw readError;
  if (!old) throw new Error("ไม่พบสายนี้ในฐานข้อมูล (อาจถูกลบไปแล้ว)");
  assertCableOwner(role, old, devOf(p.dev), "แก้ไข");
  const ended = !!p.ended;
  const tags = normTags(p.tags ?? old.tags_json);
  const toNullable = (v: unknown) => Number.isFinite(Number(v)) && v !== "" && v != null ? Number(v) : null;
  const updated = {
    owner: normalizeOwner(p.owner ?? ""), cable_type: String(p.type ?? ""), category: String(p.cat ?? ""), cable_size: String(p.size ?? ""),
    core_count: String(p.core ?? ""), diameter_mm: String(p.dia ?? ""), note: String(p.note ?? ""),
    start_tag: String(p.startTag ?? ""), end_tag: ended ? String(p.endTag ?? "") : "", pole_count: Number(p.poles) || tags.length,
    distance_km: Number(p.km) || 0, tags_json: tags, start_lat: toNullable(p.startLat), start_lon: toNullable(p.startLon),
    end_lat: ended ? toNullable(p.endLat) : null, end_lon: ended ? toNullable(p.endLon) : null,
    updated_at: new Date().toISOString(), status: "เปลี่ยนแปลงเมื่อ " + thaiDate(new Date()).slice(0, 16),
  };
  const { error } = await db.from("cable_summaries").update(updated).eq("run_id", runId).eq("line_no", lineNo);
  if (error) throw error;
  await updateSurveyState(db);
  return { ok: true, status: updated.status, updatedAt: Date.now() };
}
async function deleteSurveyedCable(db: any, runIdInput: unknown, lineInput: unknown, role = "admin", devInput: unknown = "") {
  const runId = String(runIdInput ?? ""), lineNo = Number(lineInput);
  if (role === "user") {
    const { data: old, error: readError } = await db.from("cable_summaries").select("*").eq("run_id", runId).eq("line_no", lineNo).maybeSingle();
    if (readError) throw readError;
    if (!old) throw new Error("ไม่พบสายนี้ในฐานข้อมูล");
    assertCableOwner(role, old, devOf(devInput), "ลบ");
  }
  const { data, error } = await db.from("cable_summaries").update({ status: "ลบแล้ว", updated_at: new Date().toISOString() }).eq("run_id", runId).eq("line_no", lineNo).select("run_id").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("ไม่พบสายนี้ในฐานข้อมูล");
  await updateSurveyState(db);
  return { ok: true, deleted: true, style: "line-through" };
}

/* ---------- KML ---------- */
async function saveRouteKml(db: any, args: any[]) {
  const fileName = safeName(args[1] || "cable-route.kml").replace(/\.kml$/i, "") + ".kml";
  const kml = String(args[2] ?? "");
  const routes = Array.isArray(args[3]) ? args[3] : [];
  const requestId = safeName(args[4] || randomId());
  if (!kml) throw new Error("ไม่มีข้อมูล KML ที่จะบันทึก");
  const key = "route-kml/requests/" + requestId + "_" + fileName;
  const names = routes.map((r: any) => String(r?.name ?? "").trim()).filter(Boolean);
  if (!names.length) throw new Error("ไม่มีชื่อเส้นทางที่จะบันทึก");
  if (new Set(names.map((n) => n.toLocaleLowerCase())).size !== names.length) throw new Error("ชื่อเส้นทางในชุดนี้ซ้ำกัน กรุณาแก้ชื่อให้ไม่ซ้ำก่อนบันทึก");
  for (const name of names) {
    const { data: existing, error } = await db.from("saved_routes").select("name,kml_key").eq("name", name).maybeSingle();
    if (error) throw error;
    if (existing && existing.kml_key !== key) throw new Error("ชื่อเส้นทาง \"" + name + "\" ซ้ำกับเส้นทางที่บันทึกไว้แล้ว กรุณาเปลี่ยนชื่อก่อนบันทึก KML");
  }
  await uploadBlob(db, key, new TextEncoder().encode(kml), "application/vnd.google-earth.kml+xml", true);
  for (const r of routes) {
    const name = String(r?.name ?? "").trim();
    if (!name) continue;
    const row = { name, owner: String(r.owner ?? ""), cable_type: String(r.type ?? ""), core_count: String(r.core ?? ""),
      pole_count: Number(r.poles) || 0, distance_km: Number(r.km) || 0, tags_json: normTags(r.tags), route_json: r,
      kml_key: key, updated_at: new Date().toISOString() };
    const { error } = await db.from("saved_routes").upsert(row, { onConflict: "name" });
    if (error) throw error;
  }
  return await signedUrl(db, key);
}

/* ---------- แบบร่าง ----------
   route: saveRouteDraft(code, json) / loadRouteDraft(code)
   run:   saveRunDraft(code, json, dev) / loadRunDraft(code, dev) / clearRunDraft(code, dev) / listRunDrafts(code)
   งานค้างของแต่ละเครื่องเก็บแยกด้วย draft_key "run:<dev>" (ไม่มี dev = "run" แบบเดิม) */
function runDraftKey(dev: unknown) {
  const d = String(dev ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  return d ? "run:" + d : "run";
}
async function putDraft(db: any, key: string, type: string, payload: string) {
  if (!payload) throw new Error("ไม่มีข้อมูลแบบร่างให้บันทึก");
  const bytes = new TextEncoder().encode(payload).length;
  if (bytes > 12 * 1024 * 1024) throw new Error("ข้อมูลแบบร่างใหญ่เกิน 12 MB");
  const { error } = await db.from("app_drafts").upsert({ draft_key: key, draft_type: type, payload, byte_size: bytes, updated_at: new Date().toISOString() }, { onConflict: "draft_key" });
  if (error) throw error;
  return thaiDate(new Date());
}
async function getDraft(db: any, key: string, type: string) {
  const { data, error } = await db.from("app_drafts").select("payload").eq("draft_key", key).eq("draft_type", type).maybeSingle();
  if (error) throw error;
  return data?.payload ?? "";
}
async function listRunDrafts(db: any, role: string, devInput: unknown) {
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  const { data, error } = await db.from("app_drafts").select("draft_key,payload,updated_at").eq("draft_type", "run").gte("updated_at", since).order("updated_at", { ascending: false }).limit(10);
  if (error) throw error;
  const devKey = (r: any) => String(r.draft_key).startsWith("run:") ? String(r.draft_key).slice(4) : "";
  const devs = await maskDevs(role, devOf(devInput), (data ?? []).map(devKey));
  return (data ?? []).map((r: any) => ({ dev: devs.get(devKey(r)) ?? "", t: new Date(r.updated_at).getTime(), json: String(r.payload ?? "") }));
}

/* ---------- อุปกรณ์ออนไลน์ ---------- */
async function heartbeat(db: any, devInput: unknown, info: any, role: string) {
  const dev = String(devInput ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  const now = Date.now();
  if (dev) {
    const { error } = await db.from("device_heartbeats").upsert({ dev, seen_at: new Date(now).toISOString(), kind: String(info?.kind ?? "").slice(0, 24), mode: String(info?.mode ?? "").slice(0, 30) }, { onConflict: "dev" });
    if (error) throw error;
  }
  const { data, error } = await db.from("device_heartbeats").select("dev,seen_at,kind,mode").gt("seen_at", new Date(now - HB_TTL_MS).toISOString()).order("seen_at", { ascending: false }).limit(50);
  if (error) throw error;
  /* ลบเครื่องที่หายไปนานแล้ว (นาน ๆ ครั้ง) */
  if (Math.random() < 0.02) await db.from("device_heartbeats").delete().lt("seen_at", new Date(now - 7 * 864e5).toISOString());
  const devs = await maskDevs(role, dev, (data ?? []).map((r: any) => String(r.dev)));
  const list = (data ?? []).map((r: any) => ({ dev: devs.get(String(r.dev)) ?? "", t: new Date(r.seen_at).getTime(), kind: r.kind, mode: r.mode }));
  return { n: list.length, now, list };
}

/* ---------- ชั้นข้อมูล RD03 / RD05 ---------- */
function rdKind(kind: unknown) {
  const k = String(kind ?? "").toUpperCase();
  if (!RD_KINDS.includes(k)) throw new Error("ชนิดรายงานไม่ถูกต้อง (ต้องเป็น RD03 หรือ RD05)");
  return k;
}
function rdSplitTags(s: unknown) { return String(s ?? "").toUpperCase().split(/[\s,;|]+/).map((t) => t.trim()).filter(Boolean); }
async function importRdData(db: any, kindInput: unknown, fileName: unknown, rows: unknown) {
  const kind = rdKind(kindInput);
  if (!Array.isArray(rows) || !rows.length) throw new Error("ไม่พบแถวข้อมูลในไฟล์");
  const w = RD_HEADERS.length;
  const data = rows.map((r: any, i: number) => {
    const o: unknown[] = [];
    for (let c = 0; c < w; c++) { const v = Array.isArray(r) && r[c] != null ? r[c] : ""; o.push(typeof v === "number" ? v : String(v).slice(0, 49000)); }
    return { kind, row_no: i + 1, data: o, tags: rdSplitTags(o[RD_TAG_IDX]).join(","), imported_at: new Date().toISOString() };
  });
  const { error: delError } = await db.from("rd_rows").delete().eq("kind", kind);
  if (delError) throw delError;
  for (let i = 0; i < data.length; i += 500) {
    const { error } = await db.from("rd_rows").insert(data.slice(i, i + 500));
    if (error) throw error;
  }
  const meta = { file: String(fileName ?? ""), at: new Date().toISOString(), n: data.length };
  const { error: metaError } = await db.from("app_settings").upsert({ key: "rd_meta_" + kind, value: JSON.stringify(meta), updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (metaError) throw metaError;
  return { kind, n: data.length, url: "" };
}
async function rdAllRows(db: any, kind: string) {
  const all: any[] = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await db.from("rd_rows").select("row_no,data,tags").eq("kind", kind).order("row_no", { ascending: true }).range(start, start + 999);
    if (error) throw error;
    all.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return all;
}
async function getRdLayers(db: any) {
  const out: any = { url: "", layers: {} };
  for (const kind of RD_KINDS) {
    const info: any = { sheet: kind, url: "", routes: 0, tags: "" };
    const { data: m } = await db.from("app_settings").select("value").eq("key", "rd_meta_" + kind).maybeSingle();
    try { const meta = m?.value ? JSON.parse(m.value) : null; if (meta) { info.file = meta.file; info.at = meta.at; } } catch { /* ignore */ }
    const cnt: Record<string, number> = {};
    for (const r of await rdAllRows(db, kind)) {
      const tags = String(r.tags ?? "").split(",").filter(Boolean);
      if (!tags.length) continue;
      info.routes++;
      for (const t of new Set(tags)) cnt[t] = (cnt[t] || 0) + 1;
    }
    info.tags = Object.keys(cnt).map((t) => t + "\t" + cnt[t]).join("\n");
    out.layers[kind] = info;
  }
  return out;
}
async function getRdPoleInfo(db: any, tagInput: unknown) {
  const t = String(tagInput ?? "").trim().toUpperCase();
  const out: any = { tag: t };
  if (!t) return out;
  const MAX = 50;
  const like = "%" + t.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
  for (const kind of RD_KINDS) {
    const { data, error } = await db.from("rd_rows").select("row_no,data,tags").eq("kind", kind).ilike("tags", like).order("row_no", { ascending: true }).limit(500);
    if (error) throw error;
    const list: any[] = [];
    let matched = 0;
    for (const r of data ?? []) {
      const tags = String(r.tags ?? "").split(",").filter(Boolean);
      const k = tags.indexOf(t);
      if (k < 0) continue; /* ค้นแบบ ilike เจอส่วนหนึ่งของ TAG อื่น */
      matched++;
      if (list.length >= MAX) continue;
      const vals = Array.isArray(r.data) ? r.data : [];
      const o: any = { _seq: k + 1, _n: tags.length, _tags: tags };
      RD_HEADERS.forEach((h, c) => { if (c !== RD_TAG_IDX) o[h] = vals[c] == null ? "" : String(vals[c]); });
      list.push(o);
    }
    out[kind] = list;
    if (matched > MAX) out[kind + "_more"] = true;
  }
  return out;
}

/* ---------- ที่อยู่จากพิกัด ---------- */
async function reverseGeocode(db: any, latInput: unknown, lonInput: unknown) {
  const lat = Number(latInput), lon = Number(lonInput);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return "";
  const cacheKey = lat.toFixed(5) + "," + lon.toFixed(5);
  const { data: cached, error: cacheError } = await db.from("geocode_cache").select("display_address").eq("cache_key", cacheKey).maybeSingle();
  if (cacheError) throw cacheError;
  if (cached) return String(cached.display_address ?? "");
  const { data: waitMs, error: limitError } = await db.rpc("reserve_geocode_slot");
  if (limitError) throw limitError;
  const delayMs = Math.max(0, Math.min(120000, Number(waitMs) || 0));
  if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
  const url = "https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=" + encodeURIComponent(lat) + "&lon=" + encodeURIComponent(lon);
  try {
    const res = await fetch(url, { headers: { "Accept-Language": "th", "User-Agent": "PoleSurveyAppSupabase/1.0 (reverse geocoding for pole survey)" } });
    if (!res.ok) return "";
    const body = await res.json();
    const address = String(body.display_name ?? "").replace(/[ ,\s]*(ประเทศไทย|Thailand)\s*$/, "");
    const { error } = await db.from("geocode_cache").upsert({ cache_key: cacheKey, latitude: lat, longitude: lon, display_address: address, updated_at: new Date().toISOString() }, { onConflict: "cache_key" });
    if (error) console.warn("Unable to cache reverse-geocoding result:", error.message);
    return address;
  } catch { return ""; }
}

async function compat(db: any, method: string, args: any[]) {
  const role = await authorize(db, method, args);
  switch (method) {
    case "checkCode": return { role };
    case "getPoles": return await listAllPoles(db);
    case "getPolesPacked": return await getPolesPacked(db, args[1]);
    case "importPoles": return await importPoles(db, args[2]);
    case "getPolePhotos": return await getPolePhotos(db, String(args[1] ?? "").trim());
    case "getPolePhotoCounts": return await photoCounts(db, Array.isArray(args[1]) ? args[1].map(String) : []);
    case "uploadPolePhoto": return await storePhoto(db, args[1], String(args[2] ?? ""));
    case "uploadPhoto": {
      const meta = { clientPhotoId: String(args[1] || randomId()), tag: args[2], idx: args[3], runId: "", source: "survey-form" };
      return (await storePhoto(db, meta, String(args[4] ?? ""))).url;
    }
    case "saveSurvey": return await saveSurvey(db, args[0] ?? {});
    case "saveCableStop": return await saveCableStop(db, args[0] ?? {}, role);
    case "undoCableStop": return await undoCableStop(db, args[0] ?? {}, role);
    case "getSurveyedChanges": return await getSurveyedChanges(db, args[1], role, args[2]);
    case "getSurveyedRoutes": return (await getSurveyedChanges(db, 0, role, args[1])).items;
    case "getSurveyVersion": {
      const { data, error } = await db.from("app_state").select("survey_version").eq("id", 1).maybeSingle();
      if (error) throw error;
      return String(data?.survey_version ?? 0);
    }
    case "allocRunId": {
      const { data, error } = await db.rpc("next_run_id");
      if (error) throw error;
      return data;
    }
    case "getRoutePhotos": return await getRoutePhotos(db, args[1]);
    case "getCablesAtPole": return await getCablesAtPole(db, args[1], args[2]);
    case "updateSurveyedCable": return await updateSurveyedCable(db, args[0] ?? {}, role);
    case "deleteSurveyedCable": return await deleteSurveyedCable(db, args[1], args[2], role, args[3]);
    case "saveRouteKml": return await saveRouteKml(db, args);
    case "saveRouteDraft": return await putDraft(db, "route", "route", String(args[1] ?? ""));
    case "loadRouteDraft": return await getDraft(db, "route", "route");
    case "saveRunDraft": return await putDraft(db, runDraftKey(args[2]), "run", String(args[1] ?? ""));
    case "loadRunDraft": return await getDraft(db, runDraftKey(args[1]), "run");
    case "clearRunDraft": {
      const { data, error } = await db.from("app_drafts").delete().eq("draft_key", runDraftKey(args[1])).eq("draft_type", "run").select("draft_key");
      if (error) throw error;
      return (data ?? []).length;
    }
    case "listRunDrafts": return await listRunDrafts(db, role, args[1]);
    case "heartbeat": return await heartbeat(db, args[1], args[2], role);
    case "getRdLayers": return await getRdLayers(db);
    case "getRdPoleInfo": return await getRdPoleInfo(db, args[1]);
    case "importRdData": return await importRdData(db, args[1], args[2], args[3]);
    case "reverseGeocode": return await reverseGeocode(db, args[1], args[2]);
    default: throw new Error("ยังไม่ได้รองรับ API " + method + " ใน Supabase ฉบับนี้");
  }
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
  try {
    const body = await req.json();
    if (!body || typeof body.method !== "string" || !Array.isArray(body.args)) return json({ ok: false, error: "รูปแบบคำขอไม่ถูกต้อง" }, 400);
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return json({ ok: false, error: "ยังไม่ได้ตั้งค่า Supabase server credentials" }, 500);
    const db = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    try {
      const result = await compat(db, body.method, body.args);
      return json({ ok: true, result });
    } catch (e) {
      const msg = errorMessage(e);
      const status = msg.includes("รหัสเข้าใช้งาน") ? 401 : msg.startsWith("สิทธิ์ไม่พอ") ? 403 : 400;
      return json({ ok: false, error: msg }, status);
    }
  } catch (e) {
    return json({ ok: false, error: errorMessage(e) }, 400);
  }
});
