import { useCallback, useMemo, useState } from 'react';
import { showQty } from '../../src/qtyText';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { showAlert } from '../../src/pos/alert';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { asMinor, qtyFromUnits, type Minor, asQty } from '@surtivox/pos-core';
import { allowedRefundMethods, computeReturnRefunds } from '../../src/effectiveLines';
import { getSale, processReturn, type SaleDetail, type RefundMethod } from '../../src/repos';
import { useSession, useRole } from '../../src/session';
import { can } from '../../src/roles';
import { useMoney, PAYMENT_LABEL } from '../../src/pos/ui';
import { printInvoice, shareInvoicePdf, type PrintableReceipt } from '../../src/print';
import { useTheme, space, radius, type as ty } from '../../src/theme';
import { Screen, IconButton } from '../../src/pos/Screen';

const METHODS: { key: RefundMethod; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'cash', label: 'Efectivo', icon: 'cash-outline' },
  { key: 'card', label: 'Tarjeta', icon: 'card-outline' },
  { key: 'bank', label: 'Transferencia', icon: 'swap-horizontal-outline' },
  { key: 'account', label: 'A la cuenta', icon: 'person-outline' },
];

export default function SaleDetailScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const store = useSession((s) => s.store)!;
  const canReturn = can(useRole(), 'returns');
  const money = useMoney();
  const [detail, setDetail] = useState<SaleDetail | null>(null);
  const [picks, setPicks] = useState<Record<string, number>>({});
  const [method, setMethod] = useState<RefundMethod>('cash');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => { if (id) getSale(id).then((d) => { setDetail(d); setPicks({}); }); }, [id]);
  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));

  const setQty = (itemId: string, q: number, max: number) =>
    setPicks((p) => ({ ...p, [itemId]: Math.max(0, Math.min(q, max)) }));

  const refundPreview = useMemo(() => {
    if (!detail) return 0;
    const picked = Object.entries(picks).map(([saleItemId, quantity]) => ({ saleItemId, quantity: qtyFromUnits(quantity) }));
    return computeReturnRefunds(detail.header.grand_total, detail.items, picked).reduce((sum, share) => sum + share.line, 0);
  }, [detail, picks]);

  const anySelected = refundPreview > 0;
  const allowed = detail ? allowedRefundMethods(detail.header.payment_method, Boolean(detail.header.customer_id)) : [];
  const isWallet = detail?.header.payment_method === 'wallet';
  const methods = METHODS
    .filter((m) => allowed.includes(m.key))
    .map((m) => (isWallet && m.key === 'bank' ? { ...m, label: 'Nequi / Daviplata' } : m));
  const activeMethod: RefundMethod | null = allowed.includes(method) ? method : (allowed[0] ?? null);

  const submit = async () => {
    if (!detail || !anySelected || busy || !activeMethod) return;
    setBusy(true);
    try {
      const list = Object.entries(picks).filter(([, q]) => q > 0).map(([saleItemId, quantity]) => ({ saleItemId, quantity: qtyFromUnits(quantity) }));
      const r = await processReturn(store.id, detail.header.id, list, activeMethod);
      const methodLabel = methods.find((m) => m.key === activeMethod)?.label ?? activeMethod;
      showAlert('Devolución procesada', `Se devolvieron ${money(r.grandTotal)} por ${activeMethod === 'account' ? 'la cuenta del cliente' : methodLabel}.`);
      refresh();
    } catch (e) {
      showAlert('No se pudo procesar la devolución', e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };

  const printable = (): PrintableReceipt | null => {
    if (!detail) return null;
    const { header, items } = detail;
    const isCredit = header.payment_method === 'credit';
    return {
      invoiceNo: header.invoice_no, soldAt: header.sold_at,
      lines: items.map((i) => ({ name: i.name, quantity: asQty(i.quantity), unitPrice: asMinor(i.unit_price), lineTotal: i.line_total as Minor })),
      subtotal: header.subtotal as Minor, discountTotal: header.discount_total as Minor,
      taxTotal: header.tax_total as Minor, grandTotal: header.grand_total as Minor,
      paymentLabel: PAYMENT_LABEL[header.payment_method] ?? header.payment_method,
      received: isCredit ? undefined : (header.grand_total as Minor), change: isCredit ? undefined : asMinor(0),
      staffName: header.staff_name ?? undefined,
    };
  };
  const reprint = () => {
    const p = printable(); if (!p) return;
    printInvoice(store, p).catch((e) => showAlert('No se pudo imprimir', e instanceof Error ? e.message : String(e)));
  };
  const sharePdf = () => {
    const p = printable(); if (!p) return;
    shareInvoicePdf(store, p).catch((e) => showAlert('No se pudo compartir', e instanceof Error ? e.message : String(e)));
  };

  if (!detail) return <Screen title="Venta"><View /></Screen>;
  const { header, items, refundedTotal } = detail;
  const fullyReturned = items.every((i) => i.quantity - i.returned <= 0);
  const showReturns = canReturn && !fullyReturned;

  const refundFooter = showReturns ? (
    <Pressable onPress={submit} disabled={!anySelected || busy}
      style={[s.primary, { backgroundColor: t.danger, opacity: !anySelected || busy ? 0.5 : 1 }]}>
      <Ionicons name="arrow-undo-outline" size={18} color="#fff" />
      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16, marginLeft: space.sm }}>
        {busy ? 'Procesando…' : anySelected ? `Devolver ${money(asMinor(refundPreview))}` : 'Selecciona artículos para devolver'}
      </Text>
    </Pressable>
  ) : undefined;

  return (
    <Screen
      title={header.invoice_no}
      subtitle={new Date(header.sold_at).toLocaleString()}
      footer={refundFooter}
      right={
        <>
          <IconButton icon="share-outline" label="Compartir factura" onPress={sharePdf} />
          <IconButton icon="print-outline" label="Imprimir factura" onPress={reprint} />
        </>
      }
    >
      <View style={[s.card, { backgroundColor: t.panel, borderColor: t.line }]}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={[ty.body, { color: t.muted }]}>Total de la venta</Text>
          <Text style={[ty.h1, { color: t.fg }]}>{money(asMinor(header.grand_total))}</Text>
        </View>
        {header.staff_name && (
          <View style={s.metaRow}>
            <Ionicons name="person-circle-outline" size={15} color={t.muted} />
            <Text style={[ty.small, { color: t.muted, marginLeft: 5 }]}>Vendido por {header.staff_name}</Text>
          </View>
        )}
        {refundedTotal > 0 && (
          <View style={[s.refundedTag, { backgroundColor: t.warn + '22' }]}>
            <Ionicons name="arrow-undo-outline" size={14} color={t.warn} />
            <Text style={{ color: t.warnText, fontWeight: '700', marginLeft: 6 }}>{money(asMinor(refundedTotal))} devueltos</Text>
          </View>
        )}
      </View>

      <Text style={[ty.h2, s.section, { color: t.fg }]}>{showReturns ? 'Artículos a devolver' : 'Artículos'}</Text>
        <View style={[s.card, { backgroundColor: t.panel, borderColor: t.line }]}>
          {items.map((it, i) => {
            const remaining = it.quantity - it.returned;
            const maxPick = Math.floor(remaining / 1000);
            const q = picks[it.id] ?? 0;
            return (
              <View key={it.id} style={[s.item, i < items.length - 1 && { borderBottomWidth: 1, borderColor: t.line }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: t.fg, fontWeight: '600' }} numberOfLines={1}>{it.name}</Text>
                  <Text style={{ color: t.muted, fontSize: 12, marginTop: 2 }}>
                    {showQty(it.quantity)} × {money(asMinor(it.unit_price))}{it.returned > 0 ? ` · ${showQty(it.returned)} devueltos` : ''}
                  </Text>
                </View>
                {showReturns && remaining > 0 ? (
                  <View style={[s.stepper, { borderColor: q > 0 ? t.accent : t.line, backgroundColor: t.surfaceAlt }]}>
                    <Pressable onPress={() => setQty(it.id, q - 1, maxPick)} style={s.stepBtn} hitSlop={6}><Ionicons name="remove" size={18} color={t.fg} /></Pressable>
                    <Text style={{ color: t.fg, fontWeight: '800', minWidth: 18, textAlign: 'center' }}>{q}</Text>
                    <Pressable onPress={() => setQty(it.id, q + 1, maxPick)} style={s.stepBtn} hitSlop={6}><Ionicons name="add" size={18} color={t.fg} /></Pressable>
                  </View>
                ) : remaining <= 0 ? (
                  <Text style={{ color: t.muted, fontSize: 12 }}>Devuelto</Text>
                ) : null}
              </View>
            );
          })}
        </View>

      {!canReturn && !fullyReturned && (
        <View style={[s.noteRow, { backgroundColor: t.accentSoft }]}>
          <Ionicons name="lock-closed-outline" size={16} color={t.muted} />
          <Text style={[ty.small, { color: t.muted, marginLeft: space.sm, flex: 1 }]}>Solo gerentes y propietarios pueden procesar devoluciones.</Text>
        </View>
      )}

      {showReturns && (
        <>
          <Text style={[ty.h2, s.section, { color: t.fg }]}>Método de devolución</Text>
          {header.payment_method === 'credit' && (
            <View style={[s.noteRow, { backgroundColor: t.accentSoft, marginTop: 0, marginBottom: space.sm }]}>
              <Ionicons name="information-circle-outline" size={16} color={t.muted} />
              <Text style={[ty.small, { color: t.muted, marginLeft: space.sm, flex: 1 }]}>Esta venta se fió: la devolución se abona a la cuenta del cliente y no sale dinero de la caja.</Text>
            </View>
          )}
          <View style={s.methods}>
            {methods.map((m) => {
              const on = activeMethod === m.key;
              return (
                <Pressable key={m.key} onPress={() => setMethod(m.key)}
                  style={[s.method, { borderColor: on ? t.accent : t.line, backgroundColor: on ? t.accentSoft : t.panel }]}>
                  <Ionicons name={m.icon} size={18} color={on ? t.accent : t.fg} />
                  <Text style={{ color: on ? t.accent : t.fg, fontWeight: '700', marginTop: 3, fontSize: 12 }}>{m.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.lg, padding: 14 },
  metaRow: { flexDirection: 'row', alignItems: 'center', marginTop: space.sm },
  refundedTag: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4, marginTop: space.md },
  noteRow: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.md, padding: 14, marginTop: space.xl },
  section: { marginTop: space.xl, marginBottom: space.sm },
  item: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.md },
  stepper: { borderWidth: 1, borderRadius: radius.sm, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.xs, paddingVertical: 3, gap: space.xs },
  stepBtn: { width: 34, height: 30, alignItems: 'center', justifyContent: 'center' },
  methods: { flexDirection: 'row', gap: space.sm },
  method: { flex: 1, borderWidth: 1, borderRadius: radius.md, paddingVertical: 10, alignItems: 'center' },
  primary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, height: 52 },
});
