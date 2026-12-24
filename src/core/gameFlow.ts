/**
 * 总装输入决策(纯函数,供 main.ts 与单测共用):
 * 把「哪个模态在最上层 / 是否允许交互或拍照」从 DOM 控制器中抽离,
 * 避免测试复刻 main.ts 的 if 链而与生产代码漂移。
 */
export interface ModalSnapshot {
  playing: boolean;
  account: boolean;
  questPanel: boolean;
  folkGame: boolean;
  dialog: boolean;
  pause: boolean;
  photo: boolean;
}

export type ConfirmIntent = 'ignore' | 'advance-dialog' | 'interact';

/** E / 空格 / 交互按钮:对话打开时推进台词;其余模态封锁;否则触发交互。 */
export function confirmIntent(s: ModalSnapshot): ConfirmIntent {
  if (!s.playing) return 'ignore';
  if (s.dialog) return 'advance-dialog';
  if (s.account || s.questPanel || s.folkGame || s.pause || s.photo) return 'ignore';
  return 'interact';
}

export type EscIntent =
  | 'ignore'
  | 'close-account'
  | 'close-quest'
  | 'close-folk'
  | 'close-dialog'
  | 'exit-photo'
  | 'toggle-pause';

/** Esc:按最上层模态优先关闭;无任何模态时开/关暂停面板(不叠加)。 */
export function escIntent(s: ModalSnapshot): EscIntent {
  if (!s.playing) return 'ignore';
  if (s.account) return 'close-account';
  if (s.questPanel) return 'close-quest';
  if (s.folkGame) return 'close-folk';
  if (s.dialog) return 'close-dialog';
  if (s.photo) return 'exit-photo';
  return 'toggle-pause';
}

/** P 键:仅游玩中且无其它模态(账号/任务/对话/小游戏/暂停)时允许切换拍照模式。 */
export function canTogglePhoto(s: ModalSnapshot): boolean {
  if (!s.playing) return false;
  return !s.account && !s.questPanel && !s.dialog && !s.folkGame && !s.pause;
}
