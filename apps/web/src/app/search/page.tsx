import type { Metadata } from "next";
import { searchProducts, listProducts, getCategories, getBrands } from "@/lib/marketplace-api";
import { ProductCard } from "../components/ProductCard";
import { Pagination } from "../components/Pagination";

export const metadata: Metadata = { title: "Search products" };

interface SearchPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const params = await searchParams;
  const value = (key: string) => {
    const result = params[key];
    return typeof result === "string" ? result : undefined;
  };
  const q = value("q");
  const category = value("category");
  const brand = value("brand");
  const minPriceKobo = value("minPriceKobo");
  const maxPriceKobo = value("maxPriceKobo");
  const availability = value("availability");
  const sort = value("sort") ?? "newest";
  const page = value("page") ?? "1";
  const apiParams = {
    q,
    search: q,
    category,
    brand,
    minPriceKobo,
    maxPriceKobo,
    availability,
    sort,
    page,
    limit: "20",
  };

  let result;
  let categories: Awaited<ReturnType<typeof getCategories>> = [];
  let brands: Awaited<ReturnType<typeof getBrands>>["items"] = [];
  try {
    const [loadedResult, loadedCategories, loadedBrands] = await Promise.all([
      q ? searchProducts(apiParams) : listProducts(apiParams),
      getCategories(),
      getBrands({ limit: "100", page: "1" }),
    ]);
    result = loadedResult;
    categories = loadedCategories;
    brands = loadedBrands.items;
  } catch {
    return (
      <main className="shell error-state">
        <h1>Search unavailable</h1>
        <p>We could not load product results. Please try again.</p>
        <a href="/search">Retry</a>
      </main>
    );
  }

  const baseParams: Record<string, string> = {};
  for (const [key, item] of Object.entries({ q, category, brand, minPriceKobo, maxPriceKobo, availability, sort })) {
    if (item) baseParams[key] = item;
  }

  return (
    <main className="shell discovery-page">
      <div className="page-heading">
        <p className="eyebrow">Marketplace</p>
        <h1>{q ? `Results for "${q}"` : "Browse products"}</h1>
        <p>{result.total} product{result.total === 1 ? "" : "s"} found</p>
      </div>

      <div className="discovery-layout">
        <aside className="filters" aria-label="Product filters">
          <form action="/search" method="get">
            {q && <input type="hidden" name="q" value={q} />}
            <label>
              Category
              <select name="category" defaultValue={category ?? ""}>
                <option value="">All categories</option>
                {categories.map((item) => (
                  <option key={item.slug} value={item.slug}>{item.name}</option>
                ))}
              </select>
            </label>
            <label>
              Brand
              <select name="brand" defaultValue={brand ?? ""}>
                <option value="">All brands</option>
                {brands.map((item) => (
                  <option key={item.slug} value={item.slug}>{item.name}</option>
                ))}
              </select>
            </label>
            <label>
              Minimum price (kobo)
              <input name="minPriceKobo" inputMode="numeric" defaultValue={minPriceKobo ?? ""} placeholder="e.g. 500000" />
            </label>
            <label>
              Maximum price (kobo)
              <input name="maxPriceKobo" inputMode="numeric" defaultValue={maxPriceKobo ?? ""} placeholder="e.g. 1000000" />
            </label>
            <label>
              Availability
              <select name="availability" defaultValue={availability ?? ""}>
                <option value="">All products</option>
                <option value="IN_STOCK">In stock</option>
                <option value="OUT_OF_STOCK">Out of stock</option>
              </select>
            </label>
            <button type="submit">Apply filters</button>
            {(q || category || brand || minPriceKobo || maxPriceKobo || availability) && (
              <a className="clear-filter" href="/search">Clear filters</a>
            )}
          </form>
        </aside>

        <section className="results">
          <form className="sort-control" action="/search" method="get">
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

          {result.items.length > 0 ? (
            <div className="product-grid">
              {result.items.map((product) => <ProductCard key={product.id} product={product} />)}
            </div>
          ) : (
            <div className="empty-state">
              <h2>No matching products</h2>
              <p>Try broadening your search or removing a filter.</p>
            </div>
          )}
          <Pagination page={result.page} limit={result.limit} total={result.total} baseParams={baseParams} />
        </section>
      </div>
    </main>
  );
}
