/**
 * 相机：轨道跟随玩家（第三人称），由 InputController 输出 yaw/pitch/dist。
 */
import * as THREE from 'three';
import type { Player } from './player';

export class OrbitCamera {
  private target = new THREE.Vector3();
  private off = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0.55;
  private dist = 9;
  private cam: THREE.PerspectiveCamera;

  constructor(cam: THREE.PerspectiveCamera) {
    this.cam = cam;
  }

  setOrbit(yaw: number, pitch: number, dist: number): void {
    this.yaw = yaw;
    this.pitch = pitch;
    this.dist = dist;
  }

  update(player: Player, dt: number): void {
    this.target.lerp(player.position, Math.min(1, dt * 8));
    const cp = Math.cos(this.pitch);
    // 偏移向量复用（每帧零分配）
    this.off.set(
      Math.sin(this.yaw) * cp * this.dist,
      Math.sin(this.pitch) * this.dist + 1.2,
      Math.cos(this.yaw) * cp * this.dist,
    );
    this.cam.position.copy(this.target).add(this.off);
    this.cam.lookAt(this.target.x, this.target.y + 1.2, this.target.z);
  }
}