import { showQty } from '../qtyText.ts';

const COUNTED: Record<string, readonly [string, string]> = {
  unit: ['disponible', 'disponibles'],
  pcs: ['pieza', 'piezas'],
  pack: ['paquete', 'paquetes'],
  box: ['caja', 'cajas'],
  dozen: ['docena', 'docenas'],
  bulto: ['bulto', 'bultos'],
  bottle: ['botella', 'botellas'],
};

const MEASURED = new Set(['kg', 'g', 'L', 'ml', 'lb', 'm', 'cm', 'gal']);

export function stockLabel(milli: number, unit: string | null | undefined): string {
  const key = unit || 'unit';
  const amount = showQty(milli);
  if (MEASURED.has(key)) return `${amount} ${key}`;
  const forms = COUNTED[key];
  if (!forms) return `${amount} ${key}`;
  return `${amount} ${Math.abs(milli) === 1000 ? forms[0] : forms[1]}`;
}
