// The number field of every dialog: a text box that takes only numbers, with "−" glued on its left
// and "+" on its right. The buttons (held down: they repeat) and the arrow keys (Shift: ×10) change
// it by `step`, within min and max; leaving the box brings a value outside them back in. It fires
// "input" at every change and "change" when a change is done, like a native field, so the code
// around it listens to it as to any input.
import { bi } from "./icons.js";
import { el } from "./util.js";

/**
 * A number field. Returns the <input> (read and set `.value`, listen to "input" / "change",
 * focus / select it); its box with the two buttons, to put in the page, is `input.wrap`.
 * decimals: how many digits after the point (0: whole numbers only).
 */
export function numField({ value = 0, min = -Infinity, max = Infinity, step = 1, decimals = 0, width } = {}) {
  const input = el("input", {
    type: "text", class: "nf-input", inputmode: decimals ? "decimal" : "numeric", spellcheck: "false", autocomplete: "off",
    value: String(value), "aria-valuemin": Number.isFinite(min) ? String(min) : null, "aria-valuemax": Number.isFinite(max) ? String(max) : null,
    style: width ? `width:${width}px` : null,
  });
  const round = (n) => (decimals ? Math.round(n * 10 ** decimals) / 10 ** decimals : Math.round(n));
  const clamp = (n) => Math.max(min, Math.min(max, n));
  const fire = (type) => input.dispatchEvent(new Event(type, { bubbles: true }));
  // only what a number of this field can have: digits, one point (with decimals), a minus first (when below 0 is allowed)
  const clean = (t) => {
    let s = String(t).replace(",", ".");
    const neg = min < 0 && s.trimStart().startsWith("-");
    s = s.replace(decimals ? /[^\d.]/g : /[^\d]/g, "");
    if (decimals) {
      const i = s.indexOf(".");
      if (i >= 0) s = `${s.slice(0, i + 1)}${s.slice(i + 1).replace(/\./g, "").slice(0, decimals)}`;
    }
    return (neg ? "-" : "") + s;
  };
  input.addEventListener("input", (e) => {
    if (!e.isTrusted) return; // ours, already clean
    const before = input.value;
    const c = clean(before);
    if (c !== before) {
      const at = Math.max(0, (input.selectionStart ?? c.length) - (before.length - c.length));
      input.value = c;
      input.setSelectionRange(at, at);
    }
    marks();
  });
  const set = (n, done) => {
    const v = round(clamp(n));
    if (String(v) !== input.value) {
      input.value = String(v);
      fire("input");
    }
    marks();
    if (done) fire("change");
  };
  const now = () => {
    const n = Number(input.value);
    return input.value.trim() === "" || !Number.isFinite(n) ? (Number.isFinite(min) ? min : 0) : n;
  };
  const bump = (dir, big) => set(now() + dir * step * (big ? 10 : 1));
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      bump(e.key === "ArrowUp" ? 1 : -1, e.shiftKey);
      fire("change");
    }
  });
  // leaving the box: a value out of range comes back in
  input.addEventListener("blur", () => {
    if (input.value.trim() === "") return;
    const n = Number(input.value);
    if (Number.isFinite(n) && (n < min || n > max || round(n) !== n)) set(n, true);
  });
  // a button: one step at a click; held down, it goes on
  const button = (dir, icon, title) => {
    const b = el("button", { type: "button", class: `nf-btn ${dir < 0 ? "minus" : "plus"}`, tabindex: "-1", title, "aria-label": title }, bi(icon, 12));
    let timer = null;
    const stop = () => {
      if (timer === null) return;
      clearTimeout(timer);
      timer = null;
      fire("change");
    };
    b.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || b.disabled) return;
      e.preventDefault(); // the focus stays in the box
      e.stopPropagation();
      bump(dir, e.shiftKey);
      const again = (wait) => {
        timer = setTimeout(() => {
          bump(dir, e.shiftKey);
          again(Math.max(30, wait * 0.85));
        }, wait);
      };
      timer = 0;
      again(400);
      b.setPointerCapture?.(e.pointerId);
    });
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(ev, stop);
    return b;
  };
  const minus = button(-1, "dash-lg", `Less (−${step}; Shift: −${step * 10})`);
  const plus = button(1, "plus-lg", `More (+${step}; Shift: +${step * 10})`);
  // the buttons go grey at the ends
  function marks() {
    const n = Number(input.value);
    minus.disabled = Number.isFinite(n) && input.value.trim() !== "" && n <= min;
    plus.disabled = Number.isFinite(n) && input.value.trim() !== "" && n >= max;
  }
  // a value set by the code around (another unit, a sync) greys the buttons too
  const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  Object.defineProperty(input, "value", {
    get() {
      return native.get.call(this);
    },
    set(v) {
      native.set.call(this, v);
      marks();
    },
  });
  input.wrap = el("div", { class: "numfield" }, minus, input, plus);
  input.setRange = (lo, hi) => {
    min = lo;
    max = hi;
    marks();
  };
  marks();
  return input;
}
