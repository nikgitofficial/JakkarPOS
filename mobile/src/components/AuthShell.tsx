import React from 'react';
import { KeyboardAvoidingView, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { C } from '../theme';
import { Logo } from './ui';

export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.primary }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
          <View style={{ padding: 24, paddingBottom: 20, alignItems: 'center' }}>
            <Logo full size={152} radius={24} />
            <Text style={{ color: '#fff', marginTop: 12, fontWeight: '600', textAlign: 'center' }}>Benta sa kalsada, tama ang bilang.</Text>
          </View>
          <View style={{ flex: 1, backgroundColor: C.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingTop: 24 }}>
            <Text style={{ fontSize: 22, fontWeight: '800', color: C.text }}>{title}</Text>
            {subtitle ? <Text style={{ color: C.muted, marginTop: 4, marginBottom: 16 }}>{subtitle}</Text> : <View style={{ height: 16 }} />}
            {children}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
