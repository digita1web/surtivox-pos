import { useState } from 'react';
import { asQty } from '@surtivox/pos-core';
import { View, Text, TextInput, Pressable, Modal, KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCart } from '../cart';
import { useSession } from '../session';
import { useCheckoutUI } from '../checkoutUI';
import { newId } from '../id';
import { useTheme } from '../theme';
import { useMoney } from './ui';
import { APP_CURRENCY, parseCurrencyInput } from '../branding';
import type { Product } from '../repos';

/** Sell an ad-hoc item that isn't in the catalog (records product_id = NULL). */
export function QuickSaleModal() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const money = useMoney();
  const cart = useCart();
  const store = useSession((s) => s.store);
  const open = useCheckoutUI((s) => s.quickOpen);
  const close = useCheckoutUI((s) => s.closeQuick);
  const openCheckout = useCheckoutUI((s) => s.openCheckout);

  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState('1');
  const [err, setErr] = useState<string | null>(null);

  if (!store) return null;

  const pricePreview = (() => {
    if (!price.trim()) return null;
    try { return money(parseCurrencyInput(price, APP_CURRENCY.code)); } catch { return null; }
  })();

  const add = () => {
    setErr(null);
    try {
      const selling = parseCurrencyInput(price || '0', APP_CURRENCY.code);
      if (selling <= 0) throw new Error('Ingresa un precio');
      const quantity = Math.max(1, Math.floor(parseFloat(qty || '1')));
      const product: Product = {
        id: `quick-${newId()}`,
        name: name.trim() || 'Artículo rápido',
        barcode: null,
        image_uri: null,
        selling_price: selling,
        cost_price: 0,
        tax_bps: 0,
        stock: asQty(Number.MAX_SAFE_INTEGER),
        isQuick: true,
      };
      cart.add(product);
      if (quantity > 1) cart.setQty(product.id, quantity);
      setName(''); setPrice(''); setQty('1');
      close();
      openCheckout();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <Modal visible={open} animationType="slide" transparent onRequestClose={close}>
      <KeyboardAvoidingView style={s.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={[s.sheet, { backgroundColor: t.panel, paddingBottom: 20 + insets.bottom }]}>
          <View style={[s.grabber, { backgroundColor: t.line }]} />
          <View style={s.head}>
            <Text style={{ color: t.fg, fontSize: 19, fontWeight: '800' }}>Venta rápida</Text>
            <Pressable onPress={close} hitSlop={10}><Ionicons name="close" size={24} color={t.muted} /></Pressable>
          </View>

          <Text style={[s.label, { color: t.muted }]}>DESCRIPCIÓN (OPCIONAL)</Text>
          <TextInput value={name} onChangeText={setName} placeholder="Varios" placeholderTextColor={t.muted}
            style={[s.input, { color: t.fg, borderColor: t.line, backgroundColor: t.bg }]} />

          <View style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ flex: 2 }}>
              <Text style={[s.label, { color: t.muted }]}>PRECIO</Text>
              <TextInput value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="0" placeholderTextColor={t.muted}
                style={[s.input, { color: t.fg, borderColor: t.line, backgroundColor: t.bg }]} />
              {pricePreview && <Text style={{ color: t.muted, fontSize: 12, marginTop: 4 }}>Se mostrará como {pricePreview}</Text>}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[s.label, { color: t.muted }]}>CANT.</Text>
              <TextInput value={qty} onChangeText={setQty} keyboardType="number-pad" placeholder="1" placeholderTextColor={t.muted}
                style={[s.input, { color: t.fg, borderColor: t.line, backgroundColor: t.bg }]} />
            </View>
          </View>

          {err && <Text style={{ color: t.dangerText, marginTop: 12 }}>{err}</Text>}

          <Pressable onPress={add} style={[s.primary, { backgroundColor: t.accent }]}>
            <Text style={{ color: t.accentFg, fontWeight: '800', fontSize: 17 }}>Agregar al carrito</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingTop: 10, paddingBottom: 32 },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: 12 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  label: { fontSize: 12, fontWeight: '700', letterSpacing: 0.6, marginTop: 16, marginBottom: 8 },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, fontSize: 18 },
  primary: { borderRadius: 14, paddingVertical: 16, alignItems: 'center', marginTop: 24 },
});
