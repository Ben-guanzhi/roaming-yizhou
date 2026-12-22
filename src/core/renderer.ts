/**
 * 渲染器引导：WebGL 可用性检测、像素比上限 1.5、低/高画质切换。
 * 全程不开实时阴影（低模玩具感用假阴影替代）。
 */
import * as THREE from 'three';

export type Quality = 'low' | 'high';

export class Renderer {
  readonly three: THREE.WebGLRenderer;
  quality: Quality = 'high';
  private container: HTMLElement;
  private w = 1;
  private h = 1;

  constructor(container: HTMLElement) {
    this.container = container;
    // preserveDrawingBuffer=false：拍照模式仅为 UI 提示（不抓取画布像素），无需保留后缓冲
    this.three = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'default', preserveDrawingBuffer: false });
    this.three.setClearColor(0x9ec9e8);
    this.applyQuality('high');
    container.appendChild(this.three.domElement);
    const el = this.three.domElement;
    el.style.display = 'block';
    el.style.touchAction = 'none';
    // 强制提升为独立合成层：避免部分环境（远程桌面/软件渲染）WebGL 前缓冲不上屏
    el.style.transform = 'translateZ(0)';
    el.style.willChange = 'transform';
    // WebGL 上下文丢失/恢复：派发全局事件，便于 UI 提示
    el.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('webgl-context-lost'));
    });
    el.addEventListener('webglcontextrestored', () => {
      window.dispatchEvent(new CustomEvent('webgl-context-restored'));
    });
  }

  setQuality(q: Quality): void {
    this.quality = q;
    this.applyQuality(q);
  }

  private applyQuality(q: Quality): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.three.setPixelRatio(q === 'low' ? 1 : dpr);
    this.three.setSize(this.w, this.h, true);
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.applyQuality(this.quality);
    this.three.setSize(w, h, true);
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.three.render(scene, camera);
  }

  dispose(): void {
    this.three.dispose();
    if (this.three.domElement.parentElement === this.container) {
      this.container.removeChild(this.three.domElement);
    }
  }
}

/** WebGL 可用性检测，失败时展示友好提示页。 */
export function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(window.WebGLRenderingContext
      && (canvas.getContext('webgl2') || canvas.getContext('webgl')));
  } catch {
    return false;
  }
}