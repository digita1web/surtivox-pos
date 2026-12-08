import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asMinor, asQty } from '@surtivox/pos-core';
import { buildEscPosReceipt, layoutReceipt, paperColumns, type EscPosOptions, type EscPosReceipt } from './escposReceipt.ts';

const money = (m: number) => `$${String(m).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
const BASE: EscPosOptions = { paper: 'thermal58', money: (m) => money(m), formatDate: () => '07/12/2026 15:30' };

function receipt(overrides: Partial<EscPosReceipt> = {}): EscPosReceipt {
  return {
    shopName: 'Ferretería Don José',
    invoiceNo: 'INV-0001',
    soldAt: 0,
    paymentLabel: 'Efectivo',
    lines: [{ name: 'Tornillo 1/4', quantity: asQty(3000), unitPrice: asMinor(2000), lineTotal: asMinor(6000) }],
    subtotal: asMinor(6000),
    taxTotal: asMinor(0),
    grandTotal: asMinor(6000),
    received: asMinor(10000),
    change: asMinor(4000),
    ...overrides,
  };
}

const textOf = (rows: ReturnType<typeof layoutReceipt>) => rows.map((r) => r.text);
const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(' ');
const has = (bytes: Uint8Array, seq: number[]) => bytes.some((_, i) => seq.every((b, j) => bytes[i + j] === b));
const indexOf = (bytes: Uint8Array, seq: number[]) => bytes.findIndex((_, i) => seq.every((b, j) => bytes[i + j] === b));

test('el ancho del papel: 58 mm son 32 columnas y 80 mm son 48', () => {
  assert.equal(paperColumns('thermal58'), 32);
  assert.equal(paperColumns('thermal80'), 48);
});

test('una cantidad entera se imprime "3 x $2.000" con el total alineado a la derecha', () => {
  const rows = textOf(layoutReceipt(receipt(), BASE));
  const row = rows.find((t) => t.startsWith('3 x $2.000'))!;
  assert.ok(row, rows.join('\n'));
  assert.equal(row.length, 32);
  assert.ok(row.endsWith('$6.000'));
});

test('una cantidad fraccionaria usa coma decimal y la unidad', () => {
  const r = receipt({ lines: [{ name: 'Cable', quantity: asQty(1500), unit: 'm', unitPrice: asMinor(2500), lineTotal: asMinor(3750) }] });
  const row = textOf(layoutReceipt(r, BASE)).find((t) => t.startsWith('1,5 m x $2.500'))!;
  assert.ok(row);
  assert.ok(row.endsWith('$3.750'));
  assert.equal(row.length, 32);
});

test('la unidad "und" no se escribe y 0,25 sale con cero y coma', () => {
  const r = receipt({ lines: [
    { name: 'A', quantity: asQty(2000), unit: 'und', unitPrice: asMinor(100), lineTotal: asMinor(200) },
    { name: 'B', quantity: asQty(250), unit: 'kg', unitPrice: asMinor(4000), lineTotal: asMinor(1000) },
  ] });
  const t = textOf(layoutReceipt(r, BASE));
  assert.ok(t.some((x) => x.startsWith('2 x $100')));
  assert.ok(t.some((x) => x.startsWith('0,25 kg x $4.000')));
});

test('ninguna fila pasa del ancho del papel, con nombres y valores largos', () => {
  const largo = 'Pintura acrílica para exteriores color blanco hueso galón de 3,78 litros marca profesional';
  const r = receipt({
    shopName: 'Ferretería y Distribuidora Don José de los Andes S.A.S.',
    contact: ['Calle 123 # 45-67, Barrio Centro, Bogotá', 'Tel 300 123 4567'],
    footer: 'Gracias por su compra, vuelva pronto y recomiéndenos con sus amigos',
    lines: [{ name: largo, quantity: asQty(12500), unit: 'gal', unitPrice: asMinor(123456789), lineTotal: asMinor(1543209862) }],
    subtotal: asMinor(1543209862), grandTotal: asMinor(1543209862), received: asMinor(2000000000), change: asMinor(456790138),
  });
  for (const paper of ['thermal58', 'thermal80'] as const) {
    const cols = paperColumns(paper);
    for (const row of layoutReceipt(r, { ...BASE, paper })) {
      assert.ok(row.text.length <= cols, `${paper}: "${row.text}" mide ${row.text.length}`);
    }
  }
});

test('un nombre largo se parte entre palabras y la cantidad va en la fila siguiente', () => {
  const r = receipt({ lines: [{ name: 'Tornillo galvanizado cabeza hexagonal 3/8 x 2 pulgadas', quantity: asQty(10000), unitPrice: asMinor(150), lineTotal: asMinor(1500) }] });
  const t = textOf(layoutReceipt(r, BASE));
  const i = t.findIndex((x) => x.startsWith('Tornillo'));
  assert.ok(t[i + 1] && !t[i + 1]!.includes(' x $150'), 'el nombre ocupa más de una fila');
  assert.equal(t.filter((x) => x.includes('10 x $150')).length, 1);
  assert.equal(t.slice(i, i + 3).join(' ').replace(/ +/g, ' ').includes('Tornillo galvanizado cabeza hexagonal 3/8 x 2 pulgadas'), true);
});

test('los totales salen en orden y solo aparecen descuento e impuesto cuando valen más de cero', () => {
  const sin = textOf(layoutReceipt(receipt(), BASE));
  assert.ok(!sin.some((x) => x.startsWith('Descuento')));
  assert.ok(!sin.some((x) => x.startsWith('Impuesto')));
  const con = textOf(layoutReceipt(receipt({ discountTotal: asMinor(600), taxTotal: asMinor(1026), grandTotal: asMinor(6426) }), BASE));
  const orden = ['Subtotal', 'Descuento', 'Impuesto', 'TOTAL', 'Pagado'].map((k) => con.findIndex((x) => x.startsWith(k)));
  assert.ok(orden.every((n) => n >= 0), con.join('\n'));
  assert.deepEqual([...orden].sort((a, b) => a - b), orden);
  assert.ok(con.find((x) => x.startsWith('Descuento'))!.endsWith('- $600'));
});

test('el total va en negrita y lo pagado y el cambio salen al final de los totales', () => {
  const rows = layoutReceipt(receipt(), BASE);
  const total = rows.find((r) => r.text.startsWith('TOTAL'))!;
  assert.equal(total.bold, true);
  const t = textOf(rows);
  assert.ok(t.find((x) => x.startsWith('Pagado'))!.endsWith('$10.000'));
  assert.ok(t.find((x) => x.startsWith('Cambio'))!.endsWith('$4.000'));
});

test('una venta fiada se escribe "A cuenta" y no lleva cambio', () => {
  const t = textOf(layoutReceipt(receipt({ received: undefined, change: undefined, paymentLabel: 'Fiado' }), BASE));
  assert.ok(t.find((x) => x.startsWith('A cuenta'))!.endsWith('$6.000'));
  assert.ok(!t.some((x) => x.startsWith('Cambio')));
  assert.ok(!t.some((x) => x.startsWith('Pagado')));
});

test('NIT, contacto, cliente, empleado y pie solo salen si existen', () => {
  const vacio = textOf(layoutReceipt(receipt(), BASE)).join('\n');
  for (const x of ['NIT', 'Cliente', 'Atendido', 'Gracias']) assert.ok(!vacio.includes(x), x);
  const lleno = textOf(layoutReceipt(receipt({ taxId: '900123456-7', contact: ['Calle 1 # 2-3'], customerName: 'María', staffName: 'Luis', footer: 'Gracias por su compra' }), BASE)).join('\n');
  for (const x of ['NIT: 900123456-7', 'Calle 1 # 2-3', 'Cliente: María', 'Atendido por: Luis', 'Gracias por su compra']) assert.ok(lleno.includes(x), x);
});

test('los espacios especiales de la moneda se vuelven espacios normales', () => {
  const o: EscPosOptions = { ...BASE, money: (m) => `$\u00A0${m}\u202F` };
  const rows = layoutReceipt(receipt(), o);
  assert.ok(rows.some((r) => r.text.includes('$ 6000')), 'el espacio de no separación pasó a espacio normal');
  for (const row of rows) assert.ok(!/[\u00A0\u2007\u2009\u202F]/.test(row.text), JSON.stringify(row.text));
});

test('los saltos de línea y caracteres de control del texto no rompen el recibo', () => {
  const r = receipt({ shopName: 'Tienda\u0007\nDos', lines: [{ name: 'Item\tcon\ttabs\r\n', quantity: asQty(1000), unitPrice: asMinor(1), lineTotal: asMinor(1) }] });
  for (const row of layoutReceipt(r, BASE)) assert.ok(!/[\u0000-\u001F]/.test(row.text), JSON.stringify(row.text));
});

test('un recibo sin renglones se arma igual', () => {
  const r = receipt({ lines: [], subtotal: asMinor(0), grandTotal: asMinor(0), received: undefined, change: undefined });
  assert.doesNotThrow(() => buildEscPosReceipt(r, BASE));
});

/* ------------------------------ bytes ESC/POS ------------------------------ */

test('el recibo empieza inicializando la impresora (ESC @)', () => {
  const b = buildEscPosReceipt(receipt(), BASE);
  assert.deepEqual([b[0], b[1]], [0x1b, 0x40]);
});

test('la ñ y las tildes salen con los bytes de CP437', () => {
  const b = buildEscPosReceipt(receipt({ shopName: 'Ñandú' }), BASE);
  assert.ok(has(b, [0xa5, 0x61, 0x6e, 0x64, 0xa3]), hex(b));
});

test('las vocales acentuadas en mayúscula cambian a CP850 (ESC t 2)', () => {
  const b = buildEscPosReceipt(receipt({ shopName: 'ÁÉÍÓÚ' }), BASE);
  assert.ok(has(b, [0x1b, 0x74, 0x02]), hex(b));
  assert.ok(has(b, [0xb5, 0x90, 0xd6, 0xe0, 0xe9]), hex(b));
});

test('un texto español normal no deja signos de pregunta en lugar de letras', () => {
  const nombre = 'Ferretería Ñu ¿Qué? Cañería ½ pulgada';
  const b = buildEscPosReceipt(receipt({ shopName: nombre }), BASE);
  const preguntas = [...b].filter((x) => x === 0x3f).length;
  assert.equal(preguntas, 1, 'solo el signo de pregunta del texto');
});

test('el cajón se abre con ESC p solo si se pide, y antes del corte', () => {
  const sin = buildEscPosReceipt(receipt(), BASE);
  assert.equal(has(sin, [0x1b, 0x70]), false);
  const con = buildEscPosReceipt(receipt(), { ...BASE, openDrawer: true });
  assert.ok(has(con, [0x1b, 0x70, 0x00]), hex(con));
  assert.ok(indexOf(con, [0x1b, 0x70]) < indexOf(con, [0x1d, 0x56]), 'el pulso va antes del corte');
});

test('el corte es parcial por defecto, total si se pide y no hay corte si se desactiva', () => {
  const parcial = buildEscPosReceipt(receipt(), BASE);
  assert.ok(has(parcial, [0x1d, 0x56]));
  const total = buildEscPosReceipt(receipt(), { ...BASE, cut: 'full' });
  assert.ok(has(total, [0x1d, 0x56]));
  assert.notDeepEqual(hex(parcial), hex(total));
  const ninguno = buildEscPosReceipt(receipt(), { ...BASE, cut: false });
  assert.equal(has(ninguno, [0x1d, 0x56]), false);
});

test('58 mm y 80 mm producen salidas distintas porque cambia el ancho', () => {
  assert.notDeepEqual(hex(buildEscPosReceipt(receipt(), BASE)), hex(buildEscPosReceipt(receipt(), { ...BASE, paper: 'thermal80' })));
});

test('la salida es determinista: el mismo recibo da los mismos bytes', () => {
  assert.equal(hex(buildEscPosReceipt(receipt(), BASE)), hex(buildEscPosReceipt(receipt(), BASE)));
});

test('los bytes del recibo de ejemplo coinciden con la huella verificada a mano (si cambia a propósito, revisar los bytes y actualizarla)', () => {
  const b = buildEscPosReceipt(receipt({ shopName: 'Ferretería Don José', taxId: '900123456-7', lines: [
    { name: 'Tornillo 1/4', quantity: asQty(3000), unitPrice: asMinor(2000), lineTotal: asMinor(6000) },
    { name: 'Cable', quantity: asQty(1500), unit: 'm', unitPrice: asMinor(2500), lineTotal: asMinor(3750) },
  ], subtotal: asMinor(9750), grandTotal: asMinor(9750), received: asMinor(10000), change: asMinor(250), footer: 'Gracias por su compra' }), BASE);
  let h = 0;
  for (const byte of b) h = (Math.imul(h, 31) + byte) | 0;
  assert.equal(b.length, EXPECTED_LENGTH);
  assert.equal(h, EXPECTED_HASH);
});

const EXPECTED_LENGTH = 533;
const EXPECTED_HASH = -2124077708;
