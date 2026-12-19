/*!
 * Notify — โมดูลการแจ้งเตือน (แยกจากระบบใบบริการแก้ไฟฟ้าขัดข้อง บร.1)
 * ไม่ต้องพึ่งไลบรารีอื่น · ใส่ CSS และ HTML ให้เองเมื่อเรียกใช้ครั้งแรก
 *
 *   Notify.toast('บันทึกแล้ว')                         ข้อความลอยด้านล่าง หายเองใน 2.6 วินาที
 *   Notify.toast('บันทึกไม่สำเร็จ', 5000)               กำหนดเวลาแสดง (มิลลิวินาที)
 *   Notify.toast('สำเร็จ', { type: 'success' })        type: 'success' | 'error' | 'warn'
 *   await Notify.confirm('ลบ?', 'ลบแล้วกู้คืนไม่ได้')   คืนค่า true / false
 *   await Notify.confirm('ยกเลิกใบ?', 'ใส่เหตุผล', 'เหตุผล (ไม่บังคับ)')
 *        มีช่องกรอก: คืนค่าข้อความที่กรอก, true ถ้ากดตกลงโดยไม่กรอก, false ถ้ายกเลิก
 *   Notify.busy(true, 'กำลังบันทึก...')  /  Notify.busy(false)   หน้าจอรอทับทั้งหน้า
 *   Notify.busyText('กำลังประมวลผล 2/5...')            เปลี่ยนข้อความระหว่างรอ
 *
 * ปรับสี/ข้อความ: Notify.config({ brand: '#5b2a86', okText: 'ตกลง', ... }) หรือกำหนด CSS variable --ntf-*
 */
(function (root) {
  'use strict';

  var CFG = {
    brand: '#5b2a86',        // สีหลัก (ปุ่มตกลง, หัวข้อ, วงหมุน)
    brandSoft: '#efe7f7',    // สีอ่อน (ขอบวงหมุน, เงาโฟกัส)
    ink: '#1f1a2b',
    line: '#e2dcea',
    toastBg: '#2b2238',
    toastBottom: '90px',     // ระยะจากขอบล่าง (เผื่อแถบปุ่มด้านล่างของแอป)
    toastMs: 2600,
    okText: 'ตกลง',
    cancelText: 'ยกเลิก',
    loadingText: 'กำลังโหลด...',
    zIndex: 1000
  };

  var CSS = [
    '.ntf-root{--ntf-brand:#5b2a86;--ntf-brand-soft:#efe7f7;--ntf-ink:#1f1a2b;--ntf-line:#e2dcea;--ntf-toast-bg:#2b2238;--ntf-toast-bottom:90px;--ntf-z:1000}',
    '.ntf-toast{position:fixed;left:50%;bottom:var(--ntf-toast-bottom);transform:translateX(-50%) translateY(20px);background:var(--ntf-toast-bg);color:#fff;padding:10px 18px;border-radius:10px;opacity:0;transition:.25s;z-index:calc(var(--ntf-z) + 2);pointer-events:none;max-width:90vw;font:inherit;line-height:1.45;box-shadow:0 6px 20px rgba(0,0,0,.18)}',
    '.ntf-toast.ntf-show{opacity:1;transform:translateX(-50%) translateY(0)}',
    '.ntf-toast.ntf-success{background:#1f8a4c}.ntf-toast.ntf-error{background:#c0392b}.ntf-toast.ntf-warn{background:#b7791f}',
    '.ntf-dlg{border:0;border-radius:16px;padding:0;max-width:420px;width:92vw;box-shadow:0 20px 60px rgba(0,0,0,.3);color:var(--ntf-ink);font:inherit}',
    '.ntf-dlg::backdrop{background:rgba(30,20,45,.45)}',
    '.ntf-dlg .ntf-in{padding:20px}',
    '.ntf-dlg h3{margin:0 0 12px;color:var(--ntf-brand);font-size:1.15em}',
    '.ntf-dlg .ntf-body{white-space:pre-line}',
    '.ntf-dlg input{box-sizing:border-box;width:100%;margin-top:10px;border:1.5px solid var(--ntf-line);border-radius:10px;padding:10px 12px;min-height:44px;outline:none;font:inherit;color:inherit;background:#fff}',
    '.ntf-dlg input:focus{border-color:var(--ntf-brand);box-shadow:0 0 0 3px var(--ntf-brand-soft)}',
    '.ntf-dlg .ntf-acts{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}',
    '.ntf-btn{display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:10px;padding:10px 16px;min-height:44px;font:inherit;font-weight:600;cursor:pointer;white-space:nowrap}',
    '.ntf-btn:hover{filter:brightness(.97)}',
    '.ntf-btn.ntf-primary{background:var(--ntf-brand);color:#fff}',
    '.ntf-btn.ntf-ghost{background:transparent;border:1.5px solid var(--ntf-line);color:var(--ntf-ink)}',
    '.ntf-overlay{position:fixed;inset:0;background:rgba(244,241,250,.75);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);z-index:calc(var(--ntf-z) + 1);display:none;place-items:center}',
    '.ntf-overlay.ntf-show{display:grid}',
    '.ntf-overlay .ntf-box{background:#fff;border-radius:14px;box-shadow:0 1px 2px rgba(40,20,70,.06),0 4px 16px rgba(40,20,70,.06);padding:18px 22px;display:flex;gap:12px;align-items:center;font-weight:600;color:var(--ntf-ink)}',
    '.ntf-spin{width:22px;height:22px;border:3px solid var(--ntf-brand-soft);border-top-color:var(--ntf-brand);border-radius:50%;animation:ntf-sp .8s linear infinite}',
    '@keyframes ntf-sp{to{transform:rotate(360deg)}}',
    '@media print{.ntf-toast,.ntf-dlg,.ntf-overlay{display:none!important}}'
  ].join('\n');

  var el = null; // { root, toast, dlg, title, body, input, yes, no, overlay, overlayText }

  function h(tag, cls, parent) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  }

  function applyVars() {
    if (!el) return;
    var s = el.root.style;
    s.setProperty('--ntf-brand', CFG.brand);
    s.setProperty('--ntf-brand-soft', CFG.brandSoft);
    s.setProperty('--ntf-ink', CFG.ink);
    s.setProperty('--ntf-line', CFG.line);
    s.setProperty('--ntf-toast-bg', CFG.toastBg);
    s.setProperty('--ntf-toast-bottom', CFG.toastBottom);
    s.setProperty('--ntf-z', String(CFG.zIndex));
    el.yes.textContent = CFG.okText;
    el.no.textContent = CFG.cancelText;
  }

  function ensure() {
    if (el) return el;
    if (!document.getElementById('ntf-style')) {
      var st = h('style'); st.id = 'ntf-style'; st.textContent = CSS;
      (document.head || document.documentElement).appendChild(st);
    }
    var r = h('div', 'ntf-root', document.body);
    var toast = h('div', 'ntf-toast', r);
    toast.setAttribute('role', 'status'); toast.setAttribute('aria-live', 'polite');

    var dlg = h('dialog', 'ntf-dlg', r), inner = h('div', 'ntf-in', dlg);
    var title = h('h3', '', inner), body = h('div', 'ntf-body', inner), input = h('input', '', inner);
    var acts = h('div', 'ntf-acts', inner);
    var no = h('button', 'ntf-btn ntf-ghost', acts), yes = h('button', 'ntf-btn ntf-primary', acts);
    no.type = yes.type = 'button';

    var overlay = h('div', 'ntf-overlay', r), box = h('div', 'ntf-box', overlay);
    h('div', 'ntf-spin', box);
    var overlayText = h('span', '', box);
    overlay.setAttribute('role', 'alert'); overlay.setAttribute('aria-busy', 'true');

    el = { root: r, toast: toast, dlg: dlg, title: title, body: body, input: input, yes: yes, no: no, overlay: overlay, overlayText: overlayText };
    applyVars();
    return el;
  }

  /** ข้อความลอยด้านล่าง: toast(msg, ms) หรือ toast(msg, { ms, type }) */
  function toast(msg, opt) {
    var e = ensure(), t = e.toast;
    var o = typeof opt === 'number' ? { ms: opt } : (opt || {});
    t.textContent = msg == null ? '' : String(msg);
    t.className = 'ntf-toast' + (o.type ? ' ntf-' + o.type : '');
    void t.offsetWidth; // เริ่ม transition ใหม่ทุกครั้ง
    t.classList.add('ntf-show');
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.classList.remove('ntf-show'); }, o.ms || CFG.toastMs);
  }

  var pending = null; // resolve ของกล่องยืนยันที่เปิดอยู่

  /** กล่องยืนยัน: คืน Promise<boolean | string> */
  function confirm(title, body, withInput) {
    var e = ensure();
    if (pending) pending(false); // เปิดกล่องใหม่ทับ: ถือว่ากล่องเดิมถูกยกเลิก
    return new Promise(function (res) {
      var settled = false;
      function done(v) {
        if (settled) return; settled = true; pending = null;
        if (e.dlg.open) e.dlg.close();
        res(v);
      }
      pending = done;
      e.title.textContent = title || '';
      e.body.textContent = body || '';
      e.input.style.display = withInput ? '' : 'none';
      e.input.value = '';
      e.input.placeholder = typeof withInput === 'string' ? withInput : '';
      e.yes.onclick = function () { done(withInput ? (e.input.value.trim() || true) : true); };
      e.no.onclick = function () { done(false); };
      e.input.onkeydown = function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); e.yes.click(); } };
      e.dlg.oncancel = function (ev) { ev.preventDefault(); done(false); }; // กด Esc
      if (typeof e.dlg.showModal === 'function') {
        if (!e.dlg.open) e.dlg.showModal();
        (withInput ? e.input : e.yes).focus();
      } else {
        // เบราว์เซอร์เก่ามากที่ไม่มี <dialog>
        if (withInput) { var v = root.prompt((title ? title + '\n' : '') + (body || ''), ''); done(v === null ? false : (v.trim() || true)); }
        else done(root.confirm((title ? title + '\n' : '') + (body || '')));
      }
    });
  }

  /** หน้าจอรอ: busy(true, 'ข้อความ') / busy(false) */
  function busy(on, text) {
    var e = ensure();
    e.overlayText.textContent = text || CFG.loadingText;
    e.overlay.classList.toggle('ntf-show', !!on);
  }

  function busyText(text) { ensure().overlayText.textContent = text || CFG.loadingText; }

  /** ปรับค่าเริ่มต้น เช่น Notify.config({ brand: '#0a66c2', okText: 'OK' }) */
  function config(opts) {
    for (var k in opts) if (Object.prototype.hasOwnProperty.call(opts, k) && k in CFG) CFG[k] = opts[k];
    applyVars();
    return Object.assign({}, CFG);
  }

  root.Notify = { toast: toast, confirm: confirm, busy: busy, busyText: busyText, config: config };
})(typeof window !== 'undefined' ? window : this);
