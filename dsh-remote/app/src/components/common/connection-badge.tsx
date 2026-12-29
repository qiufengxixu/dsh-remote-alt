import { Pressable, View } from 'react-native';
import { useResolveClassNames } from 'uniwind';
import { Text } from '../../primitives/text';
import { RefreshIcon } from './icons';

import type { ConnectionStatus } from '../../lib/types';

const LABELS: Record<ConnectionStatus, string> = {
  idle: '未连接',
  connecting: '正在连接电脑…',
  connected: '已连接',
  error: '连接异常',
};

const DOT: Record<ConnectionStatus, string> = {
  // 未连接也用红点，和在线绿点形成明确对比（用户 2026-12-29）。
  idle: 'bg-destructive',
  connecting: 'bg-warning',
  connected: 'bg-success',
  error: 'bg-destructive',
};

/**
 * Small connection pill: colored dot + host name + status text.
 *
 * `onRefresh` puts a refresh button inside the same pill (设置页顶部用它，
 * 不再单独放一个「刷新」按钮)。
 */
export function ConnectionBadge({
  status,
  hostName,
  compact = false,
  onRefresh,
  refreshing = false,
}: {
  status: ConnectionStatus;
  hostName?: string;
  compact?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  const { color: mutedColor } = useResolveClassNames('text-muted');
  const label = LABELS[status];
  return (
    <View className="min-w-0 max-w-full flex-row items-center gap-2 rounded-full border border-border bg-surface px-3 py-2">
      <View className={'h-2 w-2 rounded-full ' + DOT[status]} />
      <Text className="shrink text-xs leading-4 text-muted" numberOfLines={1}>
        {compact ? label : hostName ? hostName + ' · ' + label : label}
      </Text>
      {onRefresh !== undefined ? (
        <>
          <View className="h-4 w-px bg-border" />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="刷新"
            accessibilityState={{ disabled: refreshing, busy: refreshing }}
            disabled={refreshing}
            hitSlop={8}
            onPress={onRefresh}
            className="active:opacity-60 disabled:opacity-40"
          >
            <RefreshIcon size={14} color={typeof mutedColor === 'string' ? mutedColor : undefined} />
          </Pressable>
        </>
      ) : null}
    </View>
  );
}
