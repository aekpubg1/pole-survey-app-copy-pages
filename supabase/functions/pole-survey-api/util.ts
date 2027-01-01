/* ฟังก์ชันช่วยทั่วไปของ pole-survey-api */
export function errorMessage(e: unknown) {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && "message" in (e as any)) return String((e as any).message);
  return String(e);
}
export function normTags(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v && typeof v === "object" ? (v as any).tag ?? "" : v ?? "").trim()).filter(Boolean);
  return String(value ?? "").split(",").map((v) => v.trim()).filter(Boolean);
}
export function safeName(value: unknown) {
  return String(value ?? "file").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 100) || "file";
}
export function randomId() { return Date.now().toString(36) + "-" + crypto.randomUUID().slice(0, 12); }
export function thaiDate(value: string | Date) {
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return String(value ?? "");
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  const parts = Object.fromEntries(f.formatToParts(d).map((p) => [p.type, p.value]));
  return parts.day + "/" + parts.month + "/" + (Number(parts.year) + 543) + " " + parts.hour + ":" + parts.minute + ":" + parts.second;
}
