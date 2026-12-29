/**
 * status-dot.tsx - 设备 / 连接是否在线的小圆点。
 *
 * 在线绿、未连接红（用户 2026-12-29：没连上原来是灰点，看不明显）。
 * 设置页设备列表、清理离线档案页、选择电脑弹层都用这里，别再各写一份颜色。
 */
import { View } from 'react-native';

export function StatusDot({ online }: { online: boolean }) {
  return <View className={'h-2 w-2 rounded-full ' + (online ? 'bg-success' : 'bg-destructive')} />;
}
