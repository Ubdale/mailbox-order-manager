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
  return (
    <div className="pagination">
      {page > 1 ? <Link href={hrefFor(page - 1)}>← Previous</Link> : <span className="muted">← Previous</span>}
      <span>
        Page {Math.min(page, pages)} of {pages} · {total} order{total === 1 ? "" : "s"}
      </span>
      {page < pages ? <Link href={hrefFor(page + 1)}>Next →</Link> : <span className="muted">Next →</span>}
    </div>
  );
}
