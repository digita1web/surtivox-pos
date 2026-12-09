import { asQty, formatQty } from '@surtivox/pos-core';

export const showQty = (milli: number): string => formatQty(asQty(milli));

export const unitsPhrase = (milli: number, singular: string, plural: string): string =>
  `${showQty(milli)} ${milli === 1000 ? singular : plural}`;
