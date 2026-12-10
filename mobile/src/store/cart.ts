import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { jsonStorage } from '../lib/storage';
import { addToCart, NO_DISCOUNT, setQty, setUom, type CartLine, type DiscountInput } from '../lib/cart';
import type { Item } from '../api/types';
import type { Uom } from '../lib/qty';

type ItemRef = Pick<Item, 'id' | 'pcsPerBox'>;
interface CartState {
  lines: CartLine[];
  customerId: string | null;
  discount: DiscountInput;
  note: string;
  add: (item: ItemRef, avail: number) => void;
  qty: (item: ItemRef, avail: number, q: number) => void;
  uom: (item: ItemRef, avail: number, u: Uom) => void;
  setCustomer: (id: string | null) => void;
  setDiscount: (d: Partial<DiscountInput>) => void;
  setNote: (n: string) => void;
  clear: () => void;
}

export const useCart = create<CartState>()(
  persist(
    (set) => ({
      lines: [], customerId: null, discount: NO_DISCOUNT, note: '',
      add: (item, avail) => set((s) => ({ lines: addToCart(s.lines, item, avail) })),
      qty: (item, avail, q) => set((s) => ({ lines: setQty(s.lines, item, avail, q) })),
      uom: (item, avail, u) => set((s) => ({ lines: setUom(s.lines, item, avail, u) })),
      setCustomer: (id) => set({ customerId: id }),
      setDiscount: (d) => set((s) => ({ discount: { ...s.discount, ...d } })),
      setNote: (note) => set({ note }),
      clear: () => set({ lines: [], customerId: null, discount: NO_DISCOUNT, note: '' }),
    }),
    { name: 'routevan.cart', storage: jsonStorage },
  ),
);
