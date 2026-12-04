"use client";

import { useMemo, useState } from "react";
import { formatKobo, type ProductDetail } from "@/lib/marketplace-api";
import { addCartItem } from "@/lib/cart-client";

function attributeText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record.label === "string") return record.label;
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (item && typeof item === "object" && "label" in item) {
          return String((item as { label: unknown }).label);
        }
        return String(item);
      })
      .join(", ");
  }
  return value == null ? "Not available" : String(value);
}

export function ProductDetailClient({ product }: { product: ProductDetail }) {
  const orderedOffers = useMemo(
    () =>
      [...product.offers].sort((a, b) =>
        BigInt(a.price.amountKobo) < BigInt(b.price.amountKobo) ? -1 : 1,
      ),
    [product.offers],
  );
  const initialOffer =
    orderedOffers.find((offer) => offer.purchasable) ?? orderedOffers[0] ?? null;
  const [selectedVariantId, setSelectedVariantId] = useState(
    initialOffer?.variant?.id ?? product.variants[0]?.id ?? "",
  );
  const [selectedOfferId, setSelectedOfferId] = useState(initialOffer?.id ?? "");
  const [activeImage, setActiveImage] = useState(product.imageUrl);
  const [quantity, setQuantity] = useState(1);
  const [cartLoading, setCartLoading] = useState(false);
  const [cartMessage, setCartMessage] = useState("");

  const selectedOffer =
    orderedOffers.find((offer) => offer.id === selectedOfferId) ?? null;

  const variationGroups = useMemo(() => {
    const groups = new Map<string, { code: string; name: string; options: Map<string, string> }>();
    for (const variant of product.variants) {
      for (const item of variant.options) {
        const group = groups.get(item.variation.code) ?? {
          code: item.variation.code,
          name: item.variation.name,
          options: new Map<string, string>(),
        };
        group.options.set(item.option.code, item.option.label);
        groups.set(item.variation.code, group);
      }
    }
    return [...groups.values()];
  }, [product.variants]);

  function selectVariant(variantId: string) {
    setSelectedVariantId(variantId);
    const match =
      orderedOffers.find((offer) => offer.variant?.id === variantId && offer.purchasable) ??
      orderedOffers.find((offer) => offer.variant?.id === variantId) ??
      null;
    setSelectedOfferId(match?.id ?? "");
  }

  const offersForVariant = orderedOffers.filter(
    (offer) =>
      product.variants.length === 0 ||
      offer.variant === null ||
      offer.variant.id === selectedVariantId,
  );

  async function addToCart() {
    if (!selectedOffer?.purchasable) {
      setCartMessage("Select an eligible in-stock offer.");
      return;
    }
    setCartLoading(true);
    setCartMessage("");
    try {
      await addCartItem(selectedOffer.id, quantity);
      setCartMessage("Added to cart.");
    } catch (cause) {
      setCartMessage(cause instanceof Error ? cause.message : "Could not add this item.");
    } finally {
      setCartLoading(false);
    }
  }

  return (
    <div className="product-detail-layout">
      <section className="product-gallery" aria-label="Product images">
        <div className="gallery-main">
          {activeImage ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={activeImage} alt={product.name} />
          ) : (
            <div className="image-placeholder large" aria-label="No product image"><span>SP</span></div>
          )}
        </div>
        {product.media.length > 1 && (
          <div className="gallery-thumbnails">
            {product.media.map((media) => (
              <button
                type="button"
                key={media.id}
                className={activeImage === media.url ? "active" : ""}
                onClick={() => setActiveImage(media.url)}
                aria-label={media.altText ?? `View ${product.name} image`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={media.url} alt="" />
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="product-info">
        {product.brand && <p className="product-brand">{product.brand.name}</p>}
        <h1>{product.name}</h1>
        {product.shortDescription && <p className="product-summary">{product.shortDescription}</p>}

        {product.variants.length > 0 && (
          <div className="variant-section">
            <h2>Choose variant</h2>
            {variationGroups.map((group) => (
              <fieldset key={group.code}>
                <legend>{group.name}</legend>
                <div className="option-grid">
                  {[...group.options.entries()].map(([optionCode, label]) => {
                    const matchingVariant = product.variants.find((variant) =>
                      variant.options.some(
                        (item) =>
                          item.variation.code === group.code &&
                          item.option.code === optionCode,
                      ),
                    );
                    if (!matchingVariant) return null;
                    const isSelected =
                      product.variants
                        .find((variant) => variant.id === selectedVariantId)
                        ?.options.some(
                          (item) =>
                            item.variation.code === group.code &&
                            item.option.code === optionCode,
                        ) ?? false;
                    return (
                      <button
                        type="button"
                        className={isSelected ? "active" : ""}
                        key={optionCode}
                        onClick={() => selectVariant(matchingVariant.id)}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            ))}
          </div>
        )}

        <div className="offer-section">
          <h2>Available offers</h2>
          {offersForVariant.length > 0 ? (
            <div className="offer-list">
              {offersForVariant.map((offer) => (
                <button
                  type="button"
                  key={offer.id}
                  className={selectedOfferId === offer.id ? "offer-card active" : "offer-card"}
                  onClick={() => setSelectedOfferId(offer.id)}
                  disabled={!offer.purchasable}
                >
                  <span>
                    <strong>{offer.store.name}</strong>
                    {offer.title && <small>{offer.title}</small>}
                  </span>
                  <span>
                    <strong>{formatKobo(offer.price.amountKobo)}</strong>
                    <small className={offer.availability.inStock ? "stock-in" : "stock-out"}>
                      {offer.availability.inStock ? "In stock" : "Out of stock"}
                    </small>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="availability-note">No eligible offer is available for this selection.</p>
          )}
        </div>

        {selectedOffer && (
          <div className="selected-offer">
            <p>Selected from <strong>{selectedOffer.store.name}</strong></p>
            <strong>{formatKobo(selectedOffer.price.amountKobo)}</strong>
          </div>
        )}
        <div className="cart-actions">
          <label>
            Quantity
            <input
              type="number"
              min="1"
              max="1000"
              value={quantity}
              onChange={(event) =>
                setQuantity(Math.max(1, Math.min(1000, Number(event.target.value) || 1)))
              }
            />
          </label>
          <button
            type="button"
            onClick={addToCart}
            disabled={!selectedOffer?.purchasable || cartLoading}
          >
            {cartLoading ? "Adding..." : "Add to cart"}
          </button>
          {cartMessage && <p className="cart-feedback" role="status">{cartMessage}</p>}
        </div>
      </section>

      <section className="product-description">
        {product.description && (
          <div>
            <h2>Description</h2>
            <p>{product.description}</p>
          </div>
        )}
        {product.attributes.length > 0 && (
          <div>
            <h2>Product information</h2>
            <dl>
              {product.attributes.map((attribute) => (
                <div key={attribute.code}>
                  <dt>{attribute.name}</dt>
                  <dd>
                    {attributeText(attribute.value)}
                    {attribute.unitCode ? ` ${attribute.unitCode}` : ""}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </section>
    </div>
  );
}
