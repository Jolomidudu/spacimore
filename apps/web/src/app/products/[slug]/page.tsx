/* eslint-disable react-hooks/error-boundaries */
import type { Metadata } from "next";
import Link from "next/link";
import { getProduct } from "@/lib/marketplace-api";
import { ProductDetailClient } from "../../components/ProductDetailClient";

interface ProductPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  try {
    const product = await getProduct(slug);
    return {
      title: product.name,
      description: product.shortDescription ?? product.description ?? `Shop ${product.name} on Spacimore.`,
    };
  } catch {
    return { title: "Product" };
  }
}

export default async function ProductPage({ params }: ProductPageProps) {
  const { slug } = await params;
  try {
    const product = await getProduct(slug);
    return (
      <main className="shell product-detail-page">
        <nav className="breadcrumbs" aria-label="Breadcrumb">
          <Link href="/">Home</Link>
          <span>/</span>
          <Link href={`/categories/${product.category.slug}`}>{product.category.name}</Link>
          {product.brand && (
            <>
              <span>/</span>
              <Link href={`/brands/${product.brand.slug}`}>{product.brand.name}</Link>
            </>
          )}
        </nav>
        <ProductDetailClient product={product} />
      </main>
    );
  } catch {
    return (
      <main className="shell error-state">
        <h1>Product unavailable</h1>
        <p>This product may no longer be available.</p>
        <Link href="/search">Browse products</Link>
      </main>
    );
  }
}
