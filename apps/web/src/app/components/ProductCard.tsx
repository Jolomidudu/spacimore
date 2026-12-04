import Link from "next/link";
import { formatKobo, type ProductSummary } from "@/lib/marketplace-api";

export function ProductCard({ product }: { product: ProductSummary }) {
  const priceText =
    product.price === null
      ? "Price unavailable"
      : product.price.minimumKobo === product.price.maximumKobo
        ? formatKobo(product.price.minimumKobo)
        : `From ${formatKobo(product.price.minimumKobo)}`;

  return (
    <article className="product-card">
      <Link className="product-card-link" href={`/products/${product.slug}`}>
        <div className="product-card-image">
          {product.imageUrl ? (
            // Public R2 URLs are validated and returned by the backend.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={product.imageUrl} alt={product.name} loading="lazy" />
          ) : (
            <div className="image-placeholder" aria-label="No product image">
              <span>SP</span>
            </div>
          )}
        </div>
        <div className="product-card-body">
          {product.brand && <p className="product-brand">{product.brand.name}</p>}
          <h3>{product.name}</h3>
          <p className="product-price">{priceText}</p>
          <p className={product.availability.inStock ? "stock-in" : "stock-out"}>
            {product.availability.inStock ? "In stock" : "Out of stock"}
          </p>
        </div>
      </Link>
    </article>
  );
}
