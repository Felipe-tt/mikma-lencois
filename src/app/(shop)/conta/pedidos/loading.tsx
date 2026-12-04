import { OrdersListSkeleton } from '@/components/ui/Skeleton';
export default function Loading() {
  return (
    <div className="border-mist border-b">
      <div className="container-shop py-12">
        <OrdersListSkeleton />
      </div>
    </div>
  );
}
