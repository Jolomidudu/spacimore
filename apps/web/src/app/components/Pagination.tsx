import Link from "next/link";

export function Pagination({
  page,
  limit,
  total,
  baseParams,
}: {
  page: number;
  limit: number;
  total: number;
  baseParams: Record<string, string>;
}) {
  const pageCount = Math.ceil(total / limit);
  if (pageCount <= 1) return null;

  function href(targetPage: number) {
    const params = new URLSearchParams(baseParams);
    params.set("page", String(targetPage));
    return `?${params.toString()}`;
  }

  return (
    <nav className="pagination" aria-label="Pagination">
      {page > 1 ? (
        <Link href={href(page - 1)}>Previous</Link>
      ) : (
        <span aria-disabled="true">Previous</span>
      )}
      <span>Page {page} of {pageCount}</span>
      {page < pageCount ? (
        <Link href={href(page + 1)}>Next</Link>
      ) : (
        <span aria-disabled="true">Next</span>
      )}
    </nav>
  );
}
