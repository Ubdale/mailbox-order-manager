import Link from "next/link";

interface Props {
  page: number;
  pageSize: number;
  total: number;
  /** Builds the link for a page number, keeping any filters. */
  hrefFor: (page: number) => string;
}

export function Pagination({ page, pageSize, total, hrefFor }: Props) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <div className="pagination">
      <span>
        {total === 0 ? "No results" : `Showing ${from}–${to} of ${total}`}
      </span>
      <span className="pager">
        <Link href={hrefFor(page - 1)} className={`button secondary small${page > 1 ? "" : " disabled"}`} aria-disabled={page <= 1}>
          ← Previous
        </Link>
        <Link href={hrefFor(page + 1)} className={`button secondary small${page < pages ? "" : " disabled"}`} aria-disabled={page >= pages}>
          Next →
        </Link>
      </span>
    </div>
  );
}
