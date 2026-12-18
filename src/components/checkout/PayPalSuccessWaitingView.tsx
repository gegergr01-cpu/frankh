'use client';

import { useRouter } from 'next/navigation';
import { useCartStore } from '@/store/cartStore';
import PayPalDirectWaitingPanel, {
  type PayPalDirectWaitingData,
} from '@/components/checkout/PayPalDirectWaitingPanel';

export default function PayPalSuccessWaitingView({
  data,
}: {
  data: PayPalDirectWaitingData;
}) {
  const router = useRouter();
  const clearCart = useCartStore((s) => s.clearCart);

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
      <PayPalDirectWaitingPanel
        data={data}
        onConfirmed={() => {
          clearCart();
          router.refresh();
        }}
      />
    </div>
  );
}
