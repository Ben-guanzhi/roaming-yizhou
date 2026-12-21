/**
 * 共享几何体 / 材质缓存。
 * 单元基元几何体在整个进程生命周期内共享（体积极小），
 * 场景级合并几何体由各 scene 的 dispose() 负责释放。
 * 不在每帧创建新几何体或材质。
 */
import * as THREE from 'three';

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const cylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
const sphereGeo = new THREE.SphereGeometry(0.5, 10, 8);
const coneGeo = new THREE.ConeGeometry(0.5, 1, 8);
const planeGeo = new THREE.PlaneGeometry(1, 1);
const torusGeo = new THREE.TorusGeometry(0.5, 0.12, 6, 16);

const materialCache = new Map<string, THREE.MeshLambertMaterial>();

function material(key: string, color: number): THREE.MeshLambertMaterial {
  let m = materialCache.get(key);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color, flatShading: true });
    materialCache.set(key, m);
  }
  return m;
}

/** 导出供场景复用的全局材质缓存（按 key 去重）。 */
export const sharedMaterial = (key: string, color: number) => material(key, color);

// ---- 水面流动纹理 ----

/** 程序化生成水面纹理：底色 + 流动波纹笔触（零外部资源）。 */
function makeWaterTexture(color: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#' + color.toString(16).padStart(6, '0');
  ctx.fillRect(0, 0, 128, 128);
  // 浅色波纹线（横向弧线，模拟水流）
  const light = lighten(color, 1.35);
  const dark = lighten(color, 0.75);
  ctx.strokeStyle = '#' + light.toString(16).padStart(6, '0');
  ctx.lineWidth = 2;
  for (let i = 0; i < 14; i++) {
    const y = (i / 14) * 128 + Math.sin(i * 2.7) * 3;
    ctx.beginPath();
    ctx.moveTo(-8, y);
    for (let x = 0; x <= 136; x += 16) {
      ctx.lineTo(x, y + Math.sin(x * 0.08 + i * 1.9) * 4);
    }
    ctx.stroke();
  }
  // 深色碎点（卵石/波影）
  ctx.fillStyle = '#' + dark.toString(16).padStart(6, '0');
  let s = 97;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 26; i++) {
    const x = rand() * 128;
    const y = rand() * 128;
    const r = 1 + rand() * 2.2;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.6, r * 0.7, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.5, 5);
  tex.anisotropy = 2;
  return tex;
}

/** 颜色变亮（用于水面高光色）。 */
function lighten(color: number, k: number): number {
  const r = Math.min(255, Math.round(((color >> 16) & 0xff) * k));
  const g = Math.min(255, Math.round(((color >> 8) & 0xff) * k));
  const b = Math.min(255, Math.round((color & 0xff) * k));
  return (r << 16) | (g << 8) | b;
}

const waterMaterialCache = new Map<number, THREE.MeshLambertMaterial>();

/** 水面材质（带流动纹理；offset 由 tickWaterFlow 每帧推进）。 */
export function waterMaterial(color: number): THREE.MeshLambertMaterial {
  let m = waterMaterialCache.get(color);
  if (!m) {
    m = new THREE.MeshLambertMaterial({
      color,
      map: makeWaterTexture(color),
      transparent: true,
      opacity: 0.96,
    });
    waterMaterialCache.set(color, m);
  }
  return m;
}

/** 水面流动推进：所有水面材质纹理同步偏移（下游方向）。 */
export function tickWaterFlow(dt: number): void {
  for (const m of waterMaterialCache.values()) {
    m.map!.offset.y -= dt * 0.06;
  }
}

export interface BoxPart {
  /** 中心坐标 */
  x: number; y: number; z: number;
  /** 尺寸 */
  sx: number; sy: number; sz: number;
  color: number;
}

/** 盒体六个面的角点表（±1 半尺寸系数），每面按逆时针给出 4 角。 */
const FACES: [number, number, number][][] = [
  [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]],   // +Z
  [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]], // -Z
  [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]],    // +X
  [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]], // -X
  [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]],     // +Y
  [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]], // -Y
];

/**
 * 把一组盒体合并为单个带顶点色的 BufferGeometry（一次 Draw Call）。
 * 非索引、每面 6 顶点，computeVertexNormals 计算平钝法线近似低模观感。
 */
export function buildMergedBoxGeometry(parts: BoxPart[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  for (const p of parts) {
    const hx = p.sx / 2, hy = p.sy / 2, hz = p.sz / 2;
    c.setHex(p.color);
    for (const quad of FACES) {
      for (const tri of [[0, 1, 2], [0, 2, 3]] as const) {
        for (const idx of tri) {
          const cn = quad[idx];
          pos.push(p.x + cn[0] * hx, p.y + cn[1] * hy, p.z + cn[2] * hz);
          col.push(c.r, c.g, c.b);
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

/** 合并几何体 → 单材质（顶点色）网格。材质共用，不随场景释放。 */
export function meshFromMerged(geo: THREE.BufferGeometry): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, material('merged-vertexcolor', 0xffffff));
  (mesh.material as THREE.MeshLambertMaterial).vertexColors = true;
  return mesh;
}

/** 单个缓存基元网格（共享几何体 + 按颜色缓存材质）。 */
export function primitiveMesh(geo: THREE.BufferGeometry, color: number): THREE.Mesh {
  return new THREE.Mesh(geo, material(`prim-${color}`, color));
}

export function boxMesh(sx: number, sy: number, sz: number, color: number): THREE.Mesh {
  const m = primitiveMesh(boxGeo, color);
  m.scale.set(sx, sy, sz);
  return m;
}

export function cylMesh(r: number, h: number, color: number, yOffset = 0): THREE.Mesh {
  const m = primitiveMesh(cylGeo, color);
  m.scale.set(r * 2, h, r * 2);
  m.position.y = yOffset;
  return m;
}

export function sphereMesh(r: number, color: number): THREE.Mesh {
  const m = primitiveMesh(sphereGeo, color);
  m.scale.setScalar(r * 2);
  return m;
}

export function coneMesh(r: number, h: number, color: number): THREE.Mesh {
  const m = primitiveMesh(coneGeo, color);
  m.scale.set(r * 2, h, r * 2);
  return m;
}

/**
 * 天空穹顶：大半径球体内表面，顶点色从地平线色渐变到天顶色。
 * fog 关闭（不受雾染），每个场景 1 Draw Call。
 */
export function buildSkyDome(topColor: number, horizonColor: number, midColor?: number): THREE.Mesh {
  const geo = new THREE.SphereGeometry(400, 16, 10);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const top = new THREE.Color(topColor);
  const horizon = new THREE.Color(horizonColor);
  // 中段色缺省 = 顶部向地平线插值 0.45（暖场景可传更暖的霞光色）
  const mid = new THREE.Color(midColor ?? top.clone().lerp(horizon, 0.45).getHex());
  for (let i = 0; i < pos.count; i++) {
    // y∈[-400,400] → t∈[0,1]（0 地平线，1 天顶）
    const t = THREE.MathUtils.clamp((pos.getY(i) + 400) / 800, 0, 1);
    const c = new THREE.Color();
    if (t < 0.35) c.copy(horizon).lerp(mid, t / 0.35);
    else if (t < 0.72) c.copy(mid).lerp(top, (t - 0.35) / 0.37);
    else c.copy(top);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.BackSide, fog: false });
  return new THREE.Mesh(geo, mat);
}

/** 天空低模云（扁平三团合一），返回组与几何（调用方负责 dispose 与挂载）。 */
export interface CloudLayer {
  group: THREE.Group;
  geo: THREE.BufferGeometry;
}

/** 生成漂浮云层：6 团云固定种子撒点，高度 22~30，缓慢左右漂移由调用方动画。 */
export function buildCloudGroup(seed = 3): CloudLayer {
  const cloudGeo = buildMergedBoxGeometry([
    { x: 0, y: 0, z: 0, sx: 6, sy: 0.8, sz: 2.4, color: 0xf4f8fa },
    { x: -1.6, y: 0.5, z: 0, sx: 3, sy: 0.8, sz: 1.8, color: 0xf4f8fa },
    { x: 1.8, y: 0.45, z: 0.2, sx: 3.4, sy: 0.8, sz: 2, color: 0xf4f8fa },
  ]);
  let s = seed;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  const group = new THREE.Group();
  const mat = sharedMaterial('cloud-white', 0xf4f8fa);
  for (let i = 0; i < 6; i++) {
    const cloud = new THREE.Mesh(cloudGeo, mat);
    cloud.position.set(-55 + rand() * 110, 22 + rand() * 8, -55 + rand() * 110);
    cloud.rotation.y = rand() * Math.PI;
    group.add(cloud);
  }
  return { group, geo: cloudGeo };
}

/**
 * 草地草簇：InstancedMesh（小锥体三叶一簇），确定性随机撒点。
 * 返回实例网格，调用方负责 dispose 与从场景移除。
 */
export function buildGrassTufts(
  parent: THREE.Object3D,
  count: number,
  xRange: [number, number],
  zRange: [number, number],
  seed = 7,
): THREE.InstancedMesh {
  let s = seed >>> 0;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const total = count * 3;
  const grass = new THREE.InstancedMesh(GEO.coneGeo, material('grass', 0x4a7440), total);
  const m = new THREE.Matrix4();
  let i = 0;
  for (let t = 0; t < count; t++) {
    const x = xRange[0] + rand() * (xRange[1] - xRange[0]);
    const z = zRange[0] + rand() * (zRange[1] - zRange[0]);
    for (let b = 0; b < 3; b++) {
      const h = 0.35 + rand() * 0.35;
      m.makeScale(0.07, h, 0.07);
      m.setPosition(x + (rand() - 0.5) * 0.5, h / 2, z + (rand() - 0.5) * 0.5);
      grass.setMatrixAt(i++, m);
    }
  }
  parent.add(grass);
  return grass;
}

/**
 * 河岸卵石：扁平 InstancedMesh 沿两岸撒点。
 */
export function buildBankStones(
  parent: THREE.Object3D,
  count: number,
  xRange: [number, number],
  zRange: [number, number],
  seed = 13,
): THREE.InstancedMesh {
  let s = seed >>> 0;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const stones = new THREE.InstancedMesh(GEO.boxGeo, material('bank-stone', 0x9a9184), count);
  const m = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    const w = 0.3 + rand() * 0.5;
    const x = xRange[0] + rand() * (xRange[1] - xRange[0]);
    const z = zRange[0] + rand() * (zRange[1] - zRange[0]);
    m.makeScale(w, 0.18, w * (0.7 + rand() * 0.5));
    m.setPosition(x, 0.08, z);
    stones.setMatrixAt(i, m);
  }
  parent.add(stones);
  return stones;
}

/** 低模松树（树干 + 三层锥冠），返回 Group（4 个子 Mesh）。 */
export function pineTree(color: number): THREE.Group {
  const g = new THREE.Group();
  const trunk = cylMesh(0.16, 1.1, 0x6a4a2c);
  trunk.position.y = 0.55;
  g.add(trunk);
  const c1 = coneMesh(1.0, 1.5, color);
  c1.position.y = 1.5;
  g.add(c1);
  const c2 = coneMesh(0.78, 1.25, color);
  c2.position.y = 2.25;
  g.add(c2);
  const c3 = coneMesh(0.5, 1.0, color);
  c3.position.y = 2.95;
  g.add(c3);
  return g;
}

export function planeMesh(w: number, h: number, color: number, rotX = -Math.PI / 2): THREE.Mesh {
  const m = primitiveMesh(planeGeo, color);
  m.scale.set(w, h, 1);
  m.rotation.x = rotX;
  return m;
}

export function torusMesh(r: number, color: number, rotX = 0): THREE.Mesh {
  const m = primitiveMesh(torusGeo, color);
  m.scale.setScalar(r * 2);
  m.rotation.x = rotX;
  return m;
}

export const GEO = { boxGeo, cylGeo, sphereGeo, coneGeo, planeGeo, torusGeo };