import React, { createContext, useContext } from 'react';
import { Edit3 } from 'lucide-react';
import { Product } from '../types';

export interface QuickProductEditContextValue {
  canEditProduct: (product: Product) => boolean;
  openQuickEdit: (product: Product) => void;
}

const QuickProductEditContext = createContext<QuickProductEditContextValue>({
  canEditProduct: () => false,
  openQuickEdit: () => {},
});

export function QuickProductEditProvider({
  value,
  children,
}: {
  value: QuickProductEditContextValue;
  children: React.ReactNode;
}) {
  return (
    <QuickProductEditContext.Provider value={value}>
      {children}
    </QuickProductEditContext.Provider>
  );
}

export function useQuickProductEdit(): QuickProductEditContextValue {
  return useContext(QuickProductEditContext);
}

interface QuickEditProductButtonProps {
  product: Product;
  /** Optional override for positioning/size classes */
  className?: string;
  /** Compact size variant for small thumbnails (e.g., mobile restaurant list rows) */
  compact?: boolean;
}

/**
 * Floating quick-edit pencil icon rendered on top of product/meal cards ONLY when
 * the active user is the Site Owner, General Supervisor, Store Supervisor (or Mobile
 * Accessories Supervisor on mobile_accessories items).
 */
export function QuickEditProductButton({
  product,
  className,
  compact = false,
}: QuickEditProductButtonProps) {
  const { canEditProduct, openQuickEdit } = useQuickProductEdit();

  if (!canEditProduct(product)) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        openQuickEdit(product);
      }}
      aria-label={`تعديل سريع للمنتج ${product.name}`}
      title="تعديل سريع (الاسم / السعر / الصورة)"
      className={
        className ??
        `absolute top-1.5 right-1.5 sm:top-3 sm:right-3 z-20 ${
          compact ? 'w-7 h-7' : 'w-7 h-7 sm:w-9 sm:h-9'
        } rounded-full bg-[#13202C]/92 hover:bg-[#C86D24] text-amber-300 hover:text-white border border-amber-400/60 hover:border-white/80 shadow-md flex items-center justify-center transition-all duration-150 active:scale-90 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C86D24]`
      }
    >
      <Edit3 className={compact ? 'w-3.5 h-3.5' : 'w-3.5 h-3.5 sm:w-4 sm:h-4'} />
    </button>
  );
}
