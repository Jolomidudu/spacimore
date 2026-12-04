/* eslint-disable react-hooks/error-boundaries */
import type { Metadata } from "next";
import Link from "next/link";
import { getCategory, getCategoryAttributes, getCategoryProducts } from "@/lib/marketplace-api";
import { ProductCard } from "../../components/ProductCard";
import { Pagination } from "../../components/Pagination";

interface CategoryPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({ params }: CategoryPageProps): Promise<Metadata> {
  const { slug } = await params;
  try {
    const category = await getCategory(slug);
    return { title: category.name, description: category.description ?? `Browse ${category.name} products.` };
  } catch {
    return { title: "Category" };
  }
}

export default async function CategoryPage({ params, searchParams }: CategoryPageProps) {
  const { slug } = await params;
  const query = await searchParams;
  const value = (key: string) => typeof query[key] === "string" ? query[key] as string : undefined;
  const sort = value("sort") ?? "newest";
  const page = value("page") ?? "1";
  const availability = value("availability");
  const minPriceKobo = value("minPriceKobo");
  const maxPriceKobo = value("maxPriceKobo");

  try {
    const [category, products, attributes] = await Promise.all([
      getCategory(slug),
      getCategoryProducts(slug, { page, limit: "20", sort, availability, minPriceKobo, maxPriceKobo }),
      getCategoryAttributes(slug),
    ]);
    const baseParams: Record<string, string> = {};
    if (availability) baseParams.availability = availability;
    if (minPriceKobo) baseParams.minPriceKobo = minPriceKobo;
    if (maxPriceKobo) baseParams.maxPriceKobo = maxPriceKobo;
    if (sort !== "newest") baseParams.sort = sort;

    return (
      <main className="shell discovery-page">
        <div className="page-heading">
          <p className="eyebrow">Category</p>
          <h1>{category.name}</h1>
          {category.description && <p>{category.description}</p>}
          {category.children.length > 0 && (
            <div className="subcategory-row">
              {category.children.map((child) => (
                <Link key={child.id} href={`/categories/${child.slug}`}>{child.name}</Link>
              ))}
            </div>
          )}
        </div>

        <div className="discovery-layout">
          <aside className="filters">
            <form action={`/categories/${slug}`} method="get">
              <label>
                Availability
                <select name="availability" defaultValue={availability ?? ""}>
                  <option value="">All products</option>
                  <option value="IN_STOCK">In stock</option>
                  <option value="OUT_OF_STOCK">Out of stock</option>
                </select>
              </label>
              <label>Minimum price (kobo)<input name="minPriceKobo" defaultValue={minPriceKobo ?? ""} /></label>
              <label>Maximum price (kobo)<input name="maxPriceKobo" defaultValue={maxPriceKobo ?? ""} /></label>
              {attributes.filter((item) => item.searchable).length > 0 && (
                <p className="filter-note">
                  {attributes.filter((item) => item.searchable).length} searchable category attribute
                  {attributes.filter((item) => item.searchable).length === 1 ? "" : "s"}.
                </p>
              )}
              <button type="submit">Apply filters</button>
              <a className="clear-filter" href={`/categories/${slug}`}>Clear filters</a>
            </form>
          </aside>
          <section className="results">
            <form className="sort-control" action={`/categories/${slug}`} method="get">
              {Object.entries(baseParams).filter(([key]) => key !== "sort").map(([key, item]) => (
                <input key={key} type="hidden" name={key} value={item} />
              ))}
              <label htmlFor="sort">Sort by</label>
              <select id="sort" name="sort" defaultValue={sort}>
                <option value="newest">Newest</option>
                <option value="oldest">Oldest</option>
                <option value="name_asc">Name: A to Z</option>
                <option value="name_desc">Name: Z to A</option>
                <option value="price_asc">Price: low to high</option>
                <option value="price_desc">Price: high to low</option>
              </select>
              <button type="submit">Apply</button>
            </form>
            {products.items.length > 0 ? (
              <div className="product-grid">
                {products.items.map((product) => <ProductCard key={product.id} product={product} />)}
              </div>
            ) : (
              <div className="empty-state"><h2>No products in this category</h2></div>
            )}
            <Pagination page={products.page} limit={products.limit} total={products.total} baseParams={baseParams} />
          </section>
        </div>
      </main>
    );
  } catch {
    return <main className="shell error-state"><h1>Category unavailable</h1><Link href="/categories">Browse categories</Link></main>;
  }
}
