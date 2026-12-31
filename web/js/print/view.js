// One print on the page: a canvas, its playback clock, and the text that says the same thing.
// It draws only while something moves. A finished print costs nothing, and neither does a hidden tab.
import { marksOf } from './layout.js';
import { drawPrint, REACH } from './draw.js';
import { gapBefore, lastsFor, scheduleOf } from './schedule.js';
import { clamp, outCubic } from './ease.js';
import { el } from '../dom.js';
import { labelOf, printText } from '../words.js';

const still = matchMedia('(prefers-reduced-motion: reduce)');
export const isStill = () => still.matches;

export class PrintView {
  constructor({ name = 'Print', onEvent, onSettled, tips = true } = {}) {
    this.name = name; this.onEvent = onEvent; this.onSettled = onSettled;
    this.events = []; this.starts = []; this.marks = [];
    this.T = 0; this.end = 0; this.played = 0;
    this.keys = 0; this.wall = 0; this.want = { keys: 0, wall: 0 };
    this.flow = null; this.queue = 0; this.focus = null; this.settled = true;
    this.canvas = el('canvas', { role: 'img', 'aria-label': `${name}: empty` });
    this.tip = el('span', { class: 'print-tip', hidden: true, 'aria-hidden': 'true' });
    this.node = el('div', { class: 'print' }, this.canvas, this.tip);
    this.ctx = this.canvas.getContext('2d');
    this.visible = false;
    this.sizer = new ResizeObserver(() => this.resize()); this.sizer.observe(this.node);
    this.watcher = new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; this.wake(); }, { rootMargin: '0px' }); this.watcher.observe(this.node);
    this.onVisibility = () => this.wake(); document.addEventListener('visibilitychange', this.onVisibility);
    if (tips) { this.canvas.addEventListener('pointermove', (e) => this.point(e)); this.canvas.addEventListener('pointerleave', () => { this.tip.hidden = true; }); }
    document.fonts?.ready.then(() => this.draw());
  }

  /** Before anything runs: the wall is open and the package is on its way in. */
  fetching(until = Infinity) { this.queue = 0; this.flow ??= 0; this.flowEnd = until; this.aim(0, 0); }
  /** Where the keys and the wall should end up. */
  aim(keys, wall) { this.want = { keys, wall }; if (isStill()) { this.keys = keys; this.wall = wall; } this.wake(); }
  waiting(ahead) { this.queue = ahead + 1; this.flow = null; this.draw(); }
  /** Keys planted, wall closed. */
  seal() { this.queue = 0; this.flow = null; this.aim(1, 1); }

  /** Adds events that weren't there before. They queue up behind the ones still playing. */
  feed(events) {
    const from = this.events.length;
    if (events.length <= from) return;
    this.seal();
    const fresh = events.length - from, hurry = fresh > 14 ? 14 / fresh : 1;
    let at = Math.max(this.T, this.starts.at(-1) ?? 0);
    if (!from) at = this.T + (this.keys < 1 && !isStill() ? 1150 : 250);
    for (let i = from; i < events.length; i++) { at += gapBefore(events[i], events[i - 1]) * hurry; this.starts.push(at); this.end = Math.max(this.end, at + lastsFor(events[i]) + 700); }
    this.events = events; this.marks = marksOf(events); this.settled = false;
    if (isStill()) this.finish(); else this.wake();
    this.describe();
  }

  /** The finished print, straight away. */
  show(events) { this.load(events); this.keys = this.wall = 1; this.want = { keys: 1, wall: 1 }; this.finish(); }
  replay(events = this.events, { rebuild = false } = {}) {
    this.load(events);
    if (isStill()) { this.keys = this.wall = 1; this.finish(); return; }
    if (rebuild) { this.keys = this.wall = 0; }
    this.want = { keys: 1, wall: 1 };
    const { starts, end } = scheduleOf(events, { begin: rebuild ? 1250 : 350 });
    this.starts = starts; this.end = end; this.settled = false; this.wake();
  }
  load(events) { this.events = events; this.marks = marksOf(events); this.starts = events.map(() => 0); this.T = 0; this.end = 0; this.played = 0; this.queue = 0; this.flow = null; this.focus = null; this.arrived = false; this.describe(); }
  finish() {
    this.T = Infinity;
    while (this.played < this.events.length) this.tell();
    this.settle(); this.draw();
  }
  tell() { const i = this.played++; this.onEvent?.(this.events[i], i); }
  settle() { if (!this.settled) { this.settled = true; this.onSettled?.(); } else this.settled = true; }

  /** Dims everything except the marks made by these events. */
  look(at) {
    this.focus = at ? new Set(this.marks.filter((m) => m.at.some((i) => at.includes(i))).map((m) => m.id)) : null;
    if (this.focus && !this.focus.size) this.focus = null;
    this.draw();
  }

  describe() { this.canvas.setAttribute('aria-label', `${this.name}: ${printText(this.marks)}`); }

  get moving() { return this.flow !== null || this.keys < this.want.keys || this.wall < this.want.wall || (!this.settled && this.T < this.end); }
  wake() { if (!this.frame && this.visible && !document.hidden && this.moving && !(isStill() && this.flow !== null)) { this.last = performance.now(); this.frame = requestAnimationFrame((t) => this.tick(t)); } else if (!this.moving || isStill()) this.draw(); }

  tick(now) {
    this.frame = 0;
    const dt = Math.min(50, Math.max(0, now - this.last)); this.last = now;
    if (this.flow !== null && (this.flow += dt) >= this.flowEnd) { this.flow = null; this.arrived = true; }
    const toward = (v, want, ms) => (v < want ? Math.min(want, v + dt / ms) : want);
    this.keys = toward(this.keys, this.want.keys, 700);
    if (this.keys > 0.55 || this.want.wall === 0) this.wall = toward(this.wall, this.want.wall, 480);
    if (this.T !== Infinity) this.T += dt;
    while (this.played < this.events.length && this.starts[this.played] <= this.T) this.tell();
    if (!this.settled && this.T >= this.end) this.settle();
    this.draw();
    if (this.moving && this.visible && !document.hidden) this.frame = requestAnimationFrame((t) => this.tick(t));
  }

  resize() {
    const w = this.node.clientWidth, d = Math.min(2, devicePixelRatio || 1);
    if (!w || (w === this.w && d === this.d)) return;
    this.w = w; this.d = d; this.canvas.width = this.canvas.height = Math.round(w * d); this.draw();
  }
  draw() {
    if (!this.w) return;
    const { ctx, w, d } = this;
    ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, w, w); ctx.translate(w / 2, w / 2);
    // Small prints lose their outer names, so they can use the whole space.
    this.R = w / 2 / (w < 300 ? 1.16 : REACH);
    drawPrint(ctx, this.R, { marks: this.marks, events: this.events, starts: this.starts, T: this.T, keys: this.keys, wall: outCubic(clamp(this.wall)), flow: this.flow, queue: this.queue, arrived: this.arrived, focus: this.focus });
  }

  point(e) {
    const box = this.canvas.getBoundingClientRect(), x = e.clientX - box.left - box.width / 2, y = e.clientY - box.top - box.height / 2;
    let best = null, near = 22;
    for (const m of this.marks) {
      if (!m.at.some((i) => this.starts[i] <= this.T)) continue;
      const a = m.angle * Math.PI / 180, r = this.R * (m.type === 'key' ? 0.8 : m.reach), d = Math.hypot(x - Math.sin(a) * r, y + Math.cos(a) * r);
      if (d < near) { near = d; best = [m, Math.sin(a) * r, -Math.cos(a) * r]; }
    }
    this.tip.hidden = !best;
    if (!best) return;
    this.tip.textContent = labelOf(best[0]);
    this.tip.style.left = `${Math.min(box.width - 90, Math.max(90, box.width / 2 + best[1]))}px`; this.tip.style.top = `${box.height / 2 + best[2] - 14}px`;
  }

  destroy() { cancelAnimationFrame(this.frame); this.frame = 0; this.visible = false; this.sizer.disconnect(); this.watcher.disconnect(); document.removeEventListener('visibilitychange', this.onVisibility); }
}
