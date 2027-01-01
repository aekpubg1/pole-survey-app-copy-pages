/* รหัสเข้าใช้งานรายคน: สุ่ม · แฮชสำหรับตรวจตอนล็อกอิน · เข้ารหัส AES-GCM สำหรับให้แอดมินเปิดดูภายหลัง */
export async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
export function normCode(v: string) { return v.toUpperCase().replace(/[\s-]+/g, ""); }
/* 8 ตัว ไม่มีตัวที่อ่านสับสน (I L O 0 1) */
export function newCode() {
  const abc = "ABCDEFGHJKMNPQRSTUVWXYZ23456789", max = 256 - (256 % abc.length);
  let out = "";
  while (out.length < 8) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < max && out.length < 8) out += abc[b % abc.length];
  return out;
}
/* กุญแจสร้างจากคีย์ลับของเซิร์ฟเวอร์ ไม่ได้เก็บในฐานข้อมูล — ได้ฐานข้อมูลไปอย่างเดียวจึงถอดรหัสไม่ได้ */
async function aesKey() {
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!secret) throw new Error("ยังไม่ได้ตั้งค่า Supabase server credentials");
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("user-code-key:" + secret));
  return await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
/* ผูกกับ id ผู้ใช้ (additionalData) สลับค่าระหว่างผู้ใช้ไม่ได้ */
export async function sealCode(id: string, code: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), enc = new TextEncoder();
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(id) }, await aesKey(), enc.encode(code)));
  return btoa(String.fromCharCode(...iv, ...ct));
}
export async function openCode(id: string, sealed: string) {
  try {
    const b = Uint8Array.from(atob(sealed), (c) => c.charCodeAt(0));
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.slice(0, 12), additionalData: new TextEncoder().encode(id) }, await aesKey(), b.slice(12));
    return new TextDecoder().decode(pt);
  } catch { return ""; }
}
