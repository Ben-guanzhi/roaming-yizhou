/**
 * 最小 DOM 替身：给 HUD/Menu/Pause/Photo 等控制器测试用，不依赖 jsdom。
 * 支持 classList、元素树、textContent（设置时清空子节点）、事件派发、
 * querySelector（#id / .class）、closest、innerHTML 写入计数（断言未拼 HTML）。
 */
type Listener = (e: unknown) => void;

export class FakeClassList {
  private set = new Set<string>();
  constructor(initial: string[] = []) {
    for (const c of initial) this.set.add(c);
  }
  add(...cs: string[]): void { for (const c of cs) this.set.add(c); }
  remove(...cs: string[]): void { for (const c of cs) this.set.delete(c); }
  contains(c: string): boolean { return this.set.has(c); }
  toggle(c: string, force?: boolean): boolean {
    const on = force === undefined ? !this.set.has(c) : force;
    if (on) this.set.add(c);
    else this.set.delete(c);
    return on;
  }
}

export class FakeEl {
  id = '';
  className = '';
  title = '';
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  classList = new FakeClassList();
  children: FakeEl[] = [];
  parent: FakeEl | null = null;
  innerHTMLWrites = 0;
  private _text = '';
  private _html = '';
  private listeners = new Map<string, Listener[]>();
  private listenersAny = new Map<string, Listener[]>();
  rect = { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };

  constructor(public tagName = 'DIV') {}

  get textContent(): string {
    return this._text + this.children.map((c) => c.textContent).join('');
  }
  set textContent(v: string) {
    this._text = v;
    this.children = [];
  }

  get innerHTML(): string { return this._html; }
  set innerHTML(v: string) {
    this._html = v;
    this.innerHTMLWrites++;
  }

  appendChild<T extends FakeEl>(c: T): T {
    this.children.push(c);
    c.parent = this;
    return c;
  }

  addEventListener(type: string, fn: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  removeEventListener(type: string, fn: Listener): void {
    const list = this.listeners.get(type);
    if (list) this.listeners.set(type, list.filter((f) => f !== fn));
  }
  fire(type: string, e: unknown): void {
    for (const fn of this.listeners.get(type) ?? []) fn(e);
  }

  /** 只搜索后代（与真实 DOM 一致，不含 self）。支持 #id 与 .class。 */
  querySelector<T>(sel: string): T | null {
    return this.findDescendant(sel) as unknown as T | null;
  }
  querySelectorAll<T>(sel: string): T[] {
    const out: FakeEl[] = [];
    const walk = (el: FakeEl): void => {
      for (const c of el.children) {
        if (matches(c, sel)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out as unknown as T[];
  }
  private findDescendant(sel: string): FakeEl | null {
    for (const c of this.children) {
      if (matches(c, sel)) return c;
      const hit = c.findDescendant(sel);
      if (hit) return hit;
    }
    return null;
  }

  closest(sel: string): FakeEl | null {
    let cur: FakeEl | null = this;
    while (cur) {
      if (matches(cur, sel)) return cur;
      cur = cur.parent;
    }
    return null;
  }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number; right: number; bottom: number } {
    return this.rect;
  }
}

function matches(el: FakeEl, sel: string): boolean {
  if (sel.startsWith('#')) return el.id === sel.slice(1);
  if (sel.startsWith('.')) return el.className.split(/\s+/).includes(sel.slice(1));
  return el.tagName === sel.toUpperCase();
}

/** 文档替身：querySelector 从注册表按 #id 取元素；createElement 生成 FakeEl。 */
export class FakeDocument {
  body = new FakeEl('BODY');
  activeElement: FakeEl | null = null;
  byId = new Map<string, FakeEl>();
  private listeners = new Map<string, Listener[]>();

  add(id: string, el?: FakeEl): FakeEl {
    const node = el ?? new FakeEl('DIV');
    node.id = id;
    this.byId.set(id, node);
    return node;
  }

  querySelector<T>(sel: string): T | null {
    if (sel.startsWith('#')) return (this.byId.get(sel.slice(1)) ?? null) as unknown as T | null;
    return null;
  }
  querySelectorAll(): FakeEl[] { return []; }
  getElementById(id: string): FakeEl | null { return this.byId.get(id) ?? null; }
  createElement(tag: string): FakeEl { return new FakeEl(tag.toUpperCase()); }

  addEventListener(type: string, fn: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  fire(type: string, e: unknown): void {
    for (const fn of this.listeners.get(type) ?? []) fn(e);
  }
}

/** 注册一组标准 UI 元素（默认 clamp 隐藏态由调用方控制）。 */
export function makeDoc(ids: string[]): { doc: FakeDocument; els: Record<string, FakeEl> } {
  const doc = new FakeDocument();
  const els: Record<string, FakeEl> = {};
  for (const id of ids) els[id] = doc.add(id);
  return { doc, els };
}
