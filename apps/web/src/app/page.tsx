/* eslint-disable react-hooks/error-boundaries */
import type { Metadata } from "next";
import Link from "next/link";
import { getMarketplaceHome } from "@/lib/marketplace-api";
import { ProductCard } from "./components/ProductCard";

export const metadata: Metadata = {
  title: "Shop products",
  description: "Discover products across Nigerian marketplace categories.",
};

export default async function Home() {
  try {
    const home = await getMarketplaceHome();
    const topCategories = home.categories.slice(0, 8);

    return (
      <main>
        <section className="hero shell">
          <div className="hero-copy">
            <p className="eyebrow">Nigeria&apos;s marketplace</p>
            <h1>Discover products for everyday life</h1>
            <p>Browse real listings from approved stores across Spacimore.</p>
            <form action="/search" role="search" className="hero-search">
              <label htmlFor="hero-search" className="sr-only">Search products</label>
              <input id="hero-search" name="q" type="search" placeholder="What are you looking for?" />
              <button type="submit">Search</button>
            </form>
          </div>
          <div className="hero-panel" aria-hidden="true">
            <span>Explore</span>
            <strong>{topCategories.length} live categories</strong>
          </div>
        </section>

        {topCategories.length > 0 && (
          <section className="section shell">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Browse</p>
                <h2>Shop by category</h2>
              </div>
              <Link href="/categories">View all</Link>
            </div>
            <div className="category-grid">
              {topCategories.map((category) => (
                <Link className="category-tile" key={category.id} href={`/categories/${category.slug}`}>
                  <span>{category.name.charAt(0)}</span>
                  <strong>{category.name}</strong>
                </Link>
              ))}
            </div>
          </section>
        )}

        <section className="section shell">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Discover</p>
              <h2>Latest products</h2>
            </div>
            <Link href="/search">Browse all</Link>
          </div>
          {home.products.items.length > 0 ? (
            <div className="product-grid">
              {home.products.items.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <h3>No products available yet</h3>
              <p>Approved marketplace products will appear here as vendors publish listings.</p>
            </div>
          )}
        </section>
      </main>
    );
  } catch {
    return (
      <main className="shell error-state">
        <h1>Marketplace unavailable</h1>
        <p>We could not load the marketplace. Please try again.</p>
        <Link href="/">Retry</Link>
      </main>
    );
  }
}
