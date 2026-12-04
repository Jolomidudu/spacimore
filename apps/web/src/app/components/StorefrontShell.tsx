import Link from "next/link";
import { CartCount } from "./CartCount";

export function StorefrontHeader({ categories }: { categories: Array<{ name: string; slug: string }> }) {
  return (
    <header className="storefront-header">
      <div className="topbar">
        <div className="shell">
          <Link href="/" className="brand" aria-label="Spacimore home">
            <span className="brand-mark">S</span>
            <span>Spacimore</span>
          </Link>
          <form className="header-search" action="/search" role="search">
            <label className="sr-only" htmlFor="site-search">Search products</label>
            <input id="site-search" name="q" type="search" placeholder="Search products and brands" />
            <button type="submit" aria-label="Submit search">Search</button>
          </form>
          <nav className="header-actions" aria-label="Account and cart">
            <Link href="/dashboard">Account</Link>
            <Link href="/cart" className="cart-link">Cart <CartCount /></Link>
          </nav>
        </div>
      </div>
      <nav className="categorybar" aria-label="Product categories">
        <div className="shell categorybar-inner">
          <Link href="/categories">All categories</Link>
          {categories.slice(0, 7).map((category) => (
            <Link key={category.slug} href={`/categories/${category.slug}`}>
              {category.name}
            </Link>
          ))}
          <Link href="/brands">Brands</Link>
        </div>
      </nav>
    </header>
  );
}

export function StorefrontFooter() {
  return (
    <footer className="storefront-footer">
      <div className="shell footer-grid">
        <section>
          <h2>Spacimore</h2>
          <p>A trusted general-merchandise marketplace for Nigerian shoppers.</p>
        </section>
        <section>
          <h2>Shop</h2>
          <Link href="/categories">Categories</Link>
          <Link href="/brands">Brands</Link>
          <Link href="/search">Browse products</Link>
        </section>
        <section>
          <h2>Account</h2>
          <Link href="/login">Sign in</Link>
          <Link href="/register">Create account</Link>
          <Link href="/account/addresses">Saved addresses</Link>
          <Link href="/vendor/apply">Become a vendor</Link>
        </section>
        <section>
          <h2>Help</h2>
          <p>Customer support information will appear here when configured.</p>
        </section>
      </div>
      <div className="shell footer-bottom">
        <span>&copy; {new Date().getFullYear()} Spacimore</span>
      </div>
    </footer>
  );
}
