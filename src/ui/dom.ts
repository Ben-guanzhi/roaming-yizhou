/**
 * UI DOM 构建：按 id 生成全部界面节点（由 registry 查询）。
 * 全部为 DOM 模板，无外部资源。
 */
import { SCENES, CONTROLS_HINT } from '../data/scenes';

export function buildUIDOM(root: HTMLElement): void {
  root.innerHTML = `
    <div id="menu" class="menu hidden">
      <h1>漫游宜州</h1>
      <div class="subtitle">低多边形城市漫游 · 游戏化创作（非官方测绘）</div>
      <div class="scene-grid">
        ${SCENES.map((s) => `
          <div class="scene-card" data-scene="${s.id}">
            <div class="thumb" style="background:${s.thumb}"></div>
            <div class="body">
              <h3>${s.title}</h3>
              <p>${s.desc}</p>
              <span class="tag">${s.subtitle}</span>
            </div>
          </div>`).join('')}
      </div>
      <div class="progress-summary" id="progress-summary"></div>
      <div class="controls">
        ${CONTROLS_HINT.map((c) => `<div>${c}</div>`).join('')}
      </div>
      <div class="footer">
        <button id="btn-sound" class="primary">声音：开</button>
        <button id="btn-quality">画质：高</button>
        <button id="btn-account">登录 / 注册</button>
        <button id="btn-clear" class="danger">清空进度</button>
      </div>
    </div>

    <div id="loading-overlay" class="hidden">
      <div class="spinner"></div>
      <p>正在加载…</p>
    </div>

    <div id="hud" class="hidden">
      <div class="quest-hud hidden" id="quest-hud"></div>
      <div class="interact-prompt hidden" id="interact-prompt">
        <span class="key">E</span><span id="interact-label">交互</span>
      </div>
      <button class="interact-btn" id="interact-btn">交互</button>
    </div>

    <div id="dialog-overlay" class="hidden">
      <div class="speaker" id="dialog-speaker"></div>
      <div class="text" id="dialog-text"></div>
      <div class="options hidden" id="dialog-options"></div>
      <div class="next-hint" id="dialog-next">E / 点击继续</div>
    </div>

    <div id="quest-panel" class="panel hidden">
      <div class="card">
        <h2>任务进度</h2>
        <ul class="quest-list" id="quest-list"></ul>
        <div class="row">
          <button id="quest-close" class="primary">继续漫游</button>
        </div>
      </div>
    </div>

    <div id="pause-panel" class="panel hidden">
      <div class="card">
        <h2>暂停菜单</h2>
        <div class="row">
          <button id="btn-resume" class="primary">继续漫游</button>
          <button id="btn-quest">任务进度</button>
          <button id="btn-sound2">声音</button>
          <button id="btn-quality2">画质</button>
          <button id="btn-back" class="warn">返回主菜单</button>
        </div>
      </div>
    </div>

    <div id="account-panel" class="panel hidden">
      <div class="card">
        <h2>账号</h2>
        <div id="account-body"></div>
        <div class="row">
          <button id="account-close" class="primary">关闭</button>
        </div>
      </div>
    </div>

    <div id="joystick" class="joystick"><div class="knob" id="joystick-knob"></div></div>
    <div id="photo-hint" class="hidden">拍照模式：P / 点击退出</div>
  `;
}