import type { ReactNode } from "react";
import { InboxIcon } from "./icons";

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <InboxIcon />
      </div>
      <h2>{title}</h2>
      {children}
    </div>
  );
}
