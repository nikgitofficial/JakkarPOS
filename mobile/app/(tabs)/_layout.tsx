import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import React from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Logo } from '../../src/components/ui';
import { HeaderRight, usePendingCount } from '../../src/components/StatusPills';
import { C } from '../../src/theme';

const icon = (name: keyof typeof Ionicons.glyphMap, focused: keyof typeof Ionicons.glyphMap) => ({ color, size, focused: f }: any) => <Ionicons name={f ? focused : name} size={size} color={color} />;

export default function TabsLayout() {
  const { pending, attention } = usePendingCount();
  const { bottom } = useSafeAreaInsets();
  return (
    <Tabs screenOptions={{
      headerStyle: { backgroundColor: C.primary }, headerTintColor: '#fff', headerTitleStyle: { fontWeight: '700' }, headerRight: () => <HeaderRight />, headerLeft: () => <View style={{ marginLeft: 12 }}><Logo size={34} radius={8} /></View>,
      tabBarActiveTintColor: C.primary, tabBarLabelStyle: { fontSize: 11, fontWeight: '700' }, tabBarStyle: { height: 62 + bottom, paddingBottom: 6 + bottom, paddingTop: 4 },
    }}>
      <Tabs.Screen name="index" options={{ title: 'Sell', tabBarIcon: icon('cart-outline', 'cart') }} />
      <Tabs.Screen name="stock" options={{ title: 'Van Stock', tabBarIcon: icon('cube-outline', 'cube') }} />
      <Tabs.Screen name="sales" options={{ title: 'Sales', tabBarIcon: icon('receipt-outline', 'receipt'), tabBarBadge: pending + attention > 0 ? pending + attention : undefined }} />
      <Tabs.Screen name="customers" options={{ title: 'Customers', tabBarIcon: icon('people-outline', 'people') }} />
      <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: icon('menu-outline', 'menu') }} />
    </Tabs>
  );
}
