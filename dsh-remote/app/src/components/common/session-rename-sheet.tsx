/**
 * session-rename-sheet.tsx - 会话行「重命名」的底部弹层。
 *
 * 和电脑端一样，确认未改动的标题也是允许的（把自动标题钉住）；这里只拦空标题。
 */
import { useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '../../primitives/text';
import { Input } from '../input';
import { KeyboardAvoider } from '../chat/keyboard-avoider';
import { AppButton } from './app-button';
import { WallpaperPlate } from './wallpaper-plate';

export function SessionRenameSheet({
  visible,
  initial,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  initial: string;
  onClose: () => void;
  onSubmit: (title: string) => void;
}) {
  // 不显示时不挂载：每次打开都是一份新草稿，不需要 effect 同步。
  if (!visible) return null;
  return <SheetBody initial={initial} onClose={onClose} onSubmit={onSubmit} />;
}

function SheetBody({
  initial,
  onClose,
  onSubmit,
}: {
  initial: string;
  onClose: () => void;
  onSubmit: (title: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const [name, setName] = useState(initial);
  const trimmed = name.trim();
  const submit = () => {
    if (trimmed.length === 0) return;
    onSubmit(trimmed);
  };
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoider className="flex-1">
        <View className="flex-1 justify-end bg-black/40">
          <Pressable accessibilityRole="button" accessibilityLabel="关闭" className="flex-1" onPress={onClose} />
          <WallpaperPlate
            className="gap-3 overflow-hidden rounded-t-3xl border-t border-border px-4 pt-4"
            style={{ paddingBottom: Math.max(insets.bottom, 12) + 8 }}
          >
            <Text className="text-base font-semibold text-foreground">重命名对话</Text>
            <Input
              label="名称"
              value={name}
              onChangeText={setName}
              placeholder="对话名称"
              maxLength={200}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={submit}
            />
            <View className="flex-row gap-2">
              <View className="flex-1">
                <AppButton size="sm" variant="ghost" onPress={onClose}>
                  取消
                </AppButton>
              </View>
              <View className="flex-1">
                <AppButton size="sm" variant="primary" disabled={trimmed.length === 0} onPress={submit}>
                  保存
                </AppButton>
              </View>
            </View>
          </WallpaperPlate>
        </View>
      </KeyboardAvoider>
    </Modal>
  );
}
