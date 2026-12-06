import { Ionicons } from '@expo/vector-icons';
import React, { createContext, forwardRef, useContext } from 'react';
import {
  Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  type ScrollViewProps, type StyleProp, type TextInputProps, type TextProps,
  type ViewProps, type ViewStyle,
} from 'react-native';

export const light = {
  bg: '#F7F7F0', surface: '#FFFDF7', surfaceAlt: '#EEF0E6', text: '#1C2A21',
  muted: '#56635A', border: '#DDE2D6', accent: '#D7EF9A', accentText: '#1E3325',
  green: '#2F563F', softGreen: '#E4EDD9', lavender: '#A88AD4',
  softLavender: '#EBE3F7', danger: '#A33B44',
};
export type Theme = typeof light;
export const dark: Theme = {
  bg: '#141C17', surface: '#1B271F', surfaceAlt: '#26332A', text: '#F3F4E9',
  muted: '#B1BBAE', border: '#34443A', accent: '#D7EF9A', accentText: '#1E3325',
  green: '#B6D7AA', softGreen: '#293D30', lavender: '#C9B0F0',
  softLavender: '#392D49', danger: '#FFA4AD',
};
export const ThemeContext = createContext<Theme>(light);
export const useTheme = () => useContext(ThemeContext);

export type IconName = React.ComponentProps<typeof Ionicons>['name'];
export function Icon({ name, size = 22, color }: { name: IconName; size?: number; color?: string }) {
  const theme = useTheme();
  return <Ionicons name={name} size={size} color={color ?? theme.text}
    accessible={false} aria-hidden={true} importantForAccessibility="no-hide-descendants" />;
}

const variants = StyleSheet.create({
  title: { fontFamily: 'Manrope_800ExtraBold', fontSize: 33, lineHeight: 40, letterSpacing: -1.2 },
  heading: { fontFamily: 'Manrope_800ExtraBold', fontSize: 22, lineHeight: 28, letterSpacing: -0.5 },
  body: { fontFamily: 'Manrope_500Medium', fontSize: 15, lineHeight: 22 },
  small: { fontFamily: 'Manrope_500Medium', fontSize: 13, lineHeight: 19 },
  label: { fontFamily: 'Manrope_700Bold', fontSize: 13, lineHeight: 18 },
});
type TextVariant = keyof typeof variants;

export function Txt({ variant = 'body', color, style, ...props }: TextProps & { variant?: TextVariant; color?: string }) {
  const theme = useTheme();
  return <Text {...props} style={[variants[variant], { color: color ?? theme.text }, style]} />;
}

export function Page({ style, contentContainerStyle, children, ...props }: ScrollViewProps) {
  return (
    <ScrollView
      {...props}
      style={[styles.scroll, style]}
      contentContainerStyle={[styles.page, contentContainerStyle]}
      keyboardShouldPersistTaps={props.keyboardShouldPersistTaps ?? 'handled'}
      keyboardDismissMode={props.keyboardDismissMode ?? 'on-drag'}
      showsVerticalScrollIndicator={props.showsVerticalScrollIndicator ?? false}
    >
      {children}
    </ScrollView>
  );
}

export function Panel({ style, ...props }: ViewProps) {
  const theme = useTheme();
  return <View {...props} style={[styles.panel, { backgroundColor: theme.surface, borderColor: theme.border }, style]} />;
}

export const Input = forwardRef<TextInput, TextInputProps & { label?: string }>(
  function Input({ label, multiline, style, ...props }, ref) {
    const theme = useTheme();
    return (
      <View style={styles.field}>
        {label ? <Txt variant="label">{label}</Txt> : null}
        <TextInput
          {...props}
          ref={ref}
          accessibilityLabel={props.accessibilityLabel ?? label}
          multiline={multiline}
          placeholderTextColor={props.placeholderTextColor ?? theme.muted}
          cursorColor={theme.green}
          style={[
            styles.input,
            { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text },
            multiline && styles.multiline, style,
          ]}
        />
      </View>
    );
  },
);

type ButtonKind = 'primary' | 'secondary' | 'ghost' | 'danger';
export function Button({ label, onPress, icon, kind = 'primary', disabled = false, style }: {
  label: string;
  onPress: () => void;
  icon?: IconName;
  kind?: ButtonKind;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const colors = {
    primary: { bg: theme.accent, text: theme.accentText, border: theme.accent },
    secondary: { bg: theme.surface, text: theme.text, border: theme.border },
    ghost: { bg: 'transparent', text: theme.green, border: 'transparent' },
    danger: { bg: theme.surface, text: theme.danger, border: theme.border },
  }[kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button, { backgroundColor: colors.bg, borderColor: colors.border },
        style, { opacity: disabled ? 0.45 : pressed ? 0.72 : 1 },
      ]}
    >
      {icon ? <Icon name={icon} color={colors.text} size={18} /> : null}
      <Txt variant="label" color={colors.text} style={styles.buttonLabel}>{label}</Txt>
    </Pressable>
  );
}

export function Chip({ label, selected, onPress, icon, style }: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const fill = selected ? theme.accent : theme.surface;
  const color = selected ? theme.accentText : theme.text;
  const content = <>
    {icon ? <Icon name={icon} size={15} color={color} /> : null}
    <Txt variant="label" color={color}>{label}</Txt>
  </>;
  const baseStyle = [styles.chip, { backgroundColor: fill, borderColor: selected ? fill : theme.border }, style];
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityState={selected === undefined ? undefined : { selected }}
      {...(Platform.OS === 'web' && selected !== undefined ? { 'aria-pressed': selected } : {})}
      onPress={onPress}
      style={({ pressed }) => [...baseStyle, pressed && { opacity: 0.72 }]}
    >
      {content}
    </Pressable>
  ) : <View style={baseStyle}>{content}</View>;
}

export function IconButton({ label, name, onPress, color, size = 21, style }: {
  label: string; name: IconName; onPress: () => void; color?: string; size?: number; style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [
        styles.iconButton, { backgroundColor: theme.surface, borderColor: theme.border },
        style, pressed && { opacity: 0.65 },
      ]}
    >
      <Icon name={name} size={size} color={color} />
    </Pressable>
  );
}

export const styles = StyleSheet.create({
  scroll: { flex: 1 },
  page: { width: '100%', maxWidth: 620, alignSelf: 'center', paddingHorizontal: 22, paddingTop: 16, paddingBottom: 26 },
  panel: { padding: 16, borderRadius: 19, borderWidth: 1 },
  field: { gap: 7 },
  input: {
    fontFamily: 'Manrope_500Medium', fontSize: 16, lineHeight: 22, borderWidth: 1,
    minHeight: 47, borderRadius: 13, paddingHorizontal: 13, paddingVertical: 10,
  },
  multiline: { minHeight: 85, textAlignVertical: 'top' },
  button: {
    borderRadius: 14, minHeight: 46, paddingVertical: 10, paddingHorizontal: 16,
    alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, borderWidth: 1,
  },
  buttonLabel: { textAlign: 'center', flexShrink: 1, fontSize: 14 },
  chip: {
    flexDirection: 'row', gap: 5, justifyContent: 'center', alignItems: 'center',
    borderWidth: 1, paddingHorizontal: 11, paddingVertical: 9, borderRadius: 10, minHeight: 38,
  },
  iconButton: { width: 43, height: 43, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1 },
});
