import ProductForm from '@/components/seller/ProductForm';

export default function NovoProdutoPage() {
  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-7">
        <h1 className="font-display text-2xl font-normal text-ink">Novo produto</h1>
      </div>
      <ProductForm />
    </div>
  );
}
