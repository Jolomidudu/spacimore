/* eslint-disable react-hooks/error-boundaries */
import type { Metadata } from "next";
import Link from "next/link";
import { getCategories } from "@/lib/marketplace-api";

export const metadata: Metadata = { title: "Categories" };

export default async function CategoriesPage() {
  try {
    const categories = await getCategories();
    return (
      <main className="shell section">
        <div className="page-heading">
          <p className="eyebrow">Shop</p>
          <h1>Product categories</h1>
        </div>
        {categories.length > 0 ? (
          <div className="category-list">
            {categories.map((category) => (
              <Link key={category.id} href={`/categories/${category.slug}`}>
                <span className="category-letter">{category.name.charAt(0)}</span>
                <div>
                  <strong>{category.name}</strong>
                  {category.description && <p>{category.description}</p>}
                </div>
                <span aria-hidden="true">View</span>
              </Link>
            ))}
          </div>
        ) : (
          <div className="empty-state"><h2>No categories available</h2></div>
        )}
      </main>
    );
  } catch {
    return <main className="shell error-state"><h1>Categories unavailable</h1></main>;
  }
}
