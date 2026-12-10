import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import { C, HIT, R } from '../theme';

export function Button({ title, onPress, kind = 'primary', disabled, loading, icon, small, style }: {
  title: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'accent'; disabled?: boolean; loading?: boolean;
  icon?: keyof typeof Ionicons.glyphMap; small?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const bg = { primary: C.primary, secondary: C.primarySoft, danger: '#fff', ghost: 'transparent', accent: C.accent }[kind];
  const fg = { primary: '#fff', secondary: C.primary, danger: C.bad, ghost: C.primary, accent: C.text }[kind];
  const off = disabled || loading;
  return (
    <Pressable onPress={onPress} disabled={off} accessibilityRole="button"
      style={({ pressed }) => [s.btn, { backgroundColor: bg, opacity: off ? 0.5 : pressed ? 0.85 : 1, minHeight: small ? 40 : HIT + 4, paddingHorizontal: small ? 12 : 18 }, kind === 'danger' && { borderWidth: 1.5, borderColor: C.bad }, style]}>
      {loading ? <ActivityIndicator color={fg} /> : (<>
        {icon ? <Ionicons name={icon} size={small ? 18 : 20} color={fg} style={{ marginRight: 8 }} /> : null}
        <Text style={[s.btnText, { color: fg, fontSize: small ? 14 : 16 }]}>{title}</Text></>)}
    </Pressable>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function Field({ label, error, hint, secureTextEntry, ...p }: TextInputProps & { label?: string; error?: string | null; hint?: string }) {
  const isPassword = !!secureTextEntry; const [hidden, setHidden] = useState(true); // password fields get a show / hide eye
  return (
    <View style={{ marginBottom: 12 }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <View style={{ justifyContent: 'center' }}>
        <TextInput placeholderTextColor="#98A2B6" {...p} secureTextEntry={isPassword && hidden}
          style={[s.input, isPassword ? { paddingRight: 52 } : null, error ? { borderColor: C.bad } : null, p.style]} />
        {isPassword ? (
          <Pressable onPress={() => setHidden((h) => !h)} accessibilityRole="button" accessibilityLabel={hidden ? 'Show password' : 'Hide password'} hitSlop={6}
            style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 50, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={hidden ? 'eye-outline' : 'eye-off-outline'} size={22} color={C.muted} />
          </Pressable>
        ) : null}
      </View>
      {hint && !error ? <Text style={s.hint}>{hint}</Text> : null}
      {error ? <Text style={[s.hint, { color: C.bad }]}>{error}</Text> : null}
    </View>
  );
}

export function Chip({ label, active, onPress, disabled, tone }: { label: string; active?: boolean; onPress?: () => void; disabled?: boolean; tone?: 'warn' }) {
  return (
    <Pressable onPress={onPress} disabled={disabled || !onPress}
      style={[s.chip, active && { backgroundColor: C.primary, borderColor: C.primary }, tone === 'warn' && !active && { backgroundColor: C.warnSoft, borderColor: C.warnSoft }, disabled && { opacity: 0.4 }]}>
      <Text style={[s.chipText, active && { color: '#fff' }, tone === 'warn' && !active && { color: C.warn }]}>{label}</Text>
    </Pressable>
  );
}

export function Badge({ text, tone = 'info' }: { text: string; tone?: 'info' | 'good' | 'warn' | 'bad' | 'muted' }) {
  const m = { info: [C.infoSoft, C.info], good: [C.goodSoft, C.good], warn: [C.warnSoft, C.warn], bad: [C.badSoft, C.bad], muted: ['#EDF0F5', C.muted] }[tone];
  return <View style={{ backgroundColor: m[0], paddingHorizontal: 8, paddingVertical: 3, borderRadius: 20, alignSelf: 'flex-start' }}><Text style={{ color: m[1], fontSize: 12, fontWeight: '700' }}>{text}</Text></View>;
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string; disabled?: boolean }[]; onChange: (v: T) => void }) {
  return (
    <View style={s.seg}>
      {options.map((o) => (
        <Pressable key={o.value} disabled={o.disabled} onPress={() => onChange(o.value)} style={[s.segItem, value === o.value && { backgroundColor: C.primary }, o.disabled && { opacity: 0.35 }]}>
          <Text style={{ color: value === o.value ? '#fff' : C.text, fontWeight: '700', fontSize: 13 }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Stepper({ value, onChange, max, min = 0 }: { value: number; onChange: (n: number) => void; max: number; min?: number }) {
  return (
    <View style={s.stepper}>
      <Pressable style={s.stepBtn} onPress={() => onChange(value - 1)} disabled={value <= min} accessibilityLabel="decrease"><Ionicons name="remove" size={22} color={value <= min ? '#B9C1D1' : C.primary} /></Pressable>
      <Text style={s.stepVal}>{value}</Text>
      <Pressable style={s.stepBtn} onPress={() => onChange(value + 1)} disabled={value >= max} accessibilityLabel="increase"><Ionicons name="add" size={22} color={value >= max ? '#B9C1D1' : C.primary} /></Pressable>
    </View>
  );
}

export function Empty({ icon = 'file-tray-outline', title, text }: { icon?: keyof typeof Ionicons.glyphMap; title: string; text?: string }) {
  return (
    <View style={{ alignItems: 'center', padding: 32 }}>
      <Ionicons name={icon} size={44} color="#A8B2C5" />
      <Text style={{ fontSize: 16, fontWeight: '700', color: C.text, marginTop: 8, textAlign: 'center' }}>{title}</Text>
      {text ? <Text style={{ color: C.muted, marginTop: 4, textAlign: 'center' }}>{text}</Text> : null}
    </View>
  );
}

export function Banner({ text, tone = 'warn', onPress, action }: { text: string; tone?: 'warn' | 'bad' | 'good' | 'info'; onPress?: () => void; action?: string }) {
  const m = { warn: [C.warnSoft, C.warn], bad: [C.badSoft, C.bad], good: [C.goodSoft, C.good], info: [C.infoSoft, C.info] }[tone];
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={{ backgroundColor: m[0], padding: 12, borderRadius: R.md, marginBottom: 12, flexDirection: 'row', alignItems: 'center' }}>
      <Text style={{ color: m[1], flex: 1, fontWeight: '600' }}>{text}</Text>
      {action ? <Text style={{ color: m[1], fontWeight: '800' }}>{action}</Text> : null}
    </Pressable>
  );
}

export function Row({ label, value, bold, tone }: { label: string; value: string; bold?: boolean; tone?: 'bad' | 'good' | 'muted' }) {
  const color = tone === 'bad' ? C.bad : tone === 'good' ? C.good : tone === 'muted' ? C.muted : C.text;
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
      <Text style={{ color: bold ? C.text : C.muted, fontWeight: bold ? '800' : '400', fontSize: bold ? 18 : 14, flexShrink: 1, paddingRight: 8 }}>{label}</Text>
      <Text style={{ color, fontWeight: bold ? '800' : '600', fontSize: bold ? 18 : 14 }}>{value}</Text>
    </View>
  );
}

export const SectionTitle = ({ children }: { children: React.ReactNode }) => <Text style={s.section}>{children}</Text>;

/** Scrollable screen with pull-to-refresh and a 16px gutter. */
export function Screen({ children, onRefresh, refreshing, pad = true, bottom = 24 }: { children: React.ReactNode; onRefresh?: () => void; refreshing?: boolean; pad?: boolean; bottom?: number }) {
  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ padding: pad ? 16 : 0, paddingBottom: bottom }} keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} colors={[C.primary]} /> : undefined}>
      {children}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  btn: { borderRadius: R.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  btnText: { fontWeight: '700' },
  card: { backgroundColor: C.card, borderRadius: R.lg, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: C.border },
  label: { fontSize: 13, fontWeight: '700', color: C.muted, marginBottom: 4 },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: R.md, paddingHorizontal: 12, minHeight: HIT, fontSize: 16, color: C.text },
  hint: { fontSize: 12, color: C.muted, marginTop: 3 },
  chip: { paddingHorizontal: 14, minHeight: 40, borderRadius: 22, borderWidth: 1, borderColor: C.border, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', marginRight: 8, marginBottom: 8 },
  chipText: { color: C.text, fontWeight: '600' },
  seg: { flexDirection: 'row', backgroundColor: '#E8ECF4', borderRadius: 10, padding: 3 },
  segItem: { paddingHorizontal: 14, minHeight: 36, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.primarySoft, borderRadius: 12 },
  stepBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  stepVal: { minWidth: 34, textAlign: 'center', fontSize: 17, fontWeight: '800', color: C.text },
  section: { fontSize: 13, fontWeight: '800', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 8, marginBottom: 8 },
});

/** JMC POS logo on a white tile. `full` is the stacked lockup; the default is the mark alone, for small spaces. */
export function Logo({ size = 40, radius, full }: { size?: number; radius?: number; full?: boolean }) {
  const pad = Math.round(size * 0.05);
  return (
    <View style={{ width: size, height: size, borderRadius: radius ?? size * 0.22, backgroundColor: '#fff', padding: pad }}>
      <Image source={full ? require('../../assets/logo-full.png') : require('../../assets/logo-mark.png')} style={{ width: size - pad * 2, height: size - pad * 2 }} resizeMode="contain" accessibilityLabel="JMC POS logo" />
    </View>
  );
}

/** Pulsing grey placeholder shown while data loads. */
export function Skeleton({ width = '100%', height = 14, radius = 6, style }: { width?: number | string; height?: number; radius?: number; style?: StyleProp<ViewStyle> }) {
  const o = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(o, { toValue: 1, duration: 750, useNativeDriver: true }),
      Animated.timing(o, { toValue: 0.45, duration: 750, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [o]);
  return <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[{ width: width as any, height, borderRadius: radius, backgroundColor: '#DDE3EE', opacity: o }, style]} />;
}

/** The JMC POS mark inside a spinning red ring, with an optional caption. */
export function LogoLoader({ size = 72, text = 'Loading…', style }: { size?: number; text?: string | null; style?: StyleProp<ViewStyle> }) {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 900, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [spin]);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={text ?? 'Loading'} style={[{ alignItems: 'center', paddingVertical: 16 }, style]}>
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: 3, borderColor: C.primarySoft, borderTopColor: C.primary, transform: [{ rotate }] }} />
        <Logo size={Math.round(size * 0.66)} radius={size / 3} />
      </View>
      {text ? <Text style={{ color: C.muted, fontWeight: '700', marginTop: 8, textAlign: 'center' }}>{text}</Text> : null}
    </View>
  );
}

/** A card-shaped skeleton; `lines` rows of text-like bars. */
export function SkeletonCard({ lines = 3 }: { lines?: number }) {
  return (
    <Card>
      <Skeleton width="55%" height={18} style={{ marginBottom: 10 }} />
      {Array.from({ length: lines }).map((_, i) => <Skeleton key={i} width={i === lines - 1 ? '40%' : '90%'} height={12} style={{ marginTop: 8 }} />)}
    </Card>
  );
}

/** Logo + several skeleton cards for list screens. A single card (an expanded row) has no logo unless asked. */
export const SkeletonList = ({ count = 4, lines = 3, logo = count > 1, text }: { count?: number; lines?: number; logo?: boolean; text?: string }) => (
  <>
    {logo ? <LogoLoader text={text} /> : null}
    {Array.from({ length: count }).map((_, i) => <SkeletonCard key={i} lines={lines} />)}
  </>
);
