/** Browser-side helpers for calling our own API and reading its error shape. */

export interface ApiErrorInfo {
  message: string;
  issues: string[];
}

interface ErrorBodyShape {
  error?: { message?: unknown; details?: unknown };
}

function issuesFrom(details: unknown): string[] {
  if (!Array.isArray(details)) return [];
  return details.flatMap((d: unknown) => {
    if (typeof d === "object" && d !== null && "message" in d) {
      const { path, message } = d as { path?: unknown; message?: unknown };
      return [`${typeof path === "string" && path ? `${path}: ` : ""}${String(message)}`];
    }
    return [];
  });
}

export async function readApiError(response: Response): Promise<ApiErrorInfo> {
  try {
    const body = (await response.json()) as ErrorBodyShape;
    const message = typeof body.error?.message === "string" ? body.error.message : `Request failed (${response.status})`;
    return { message, issues: issuesFrom(body.error?.details) };
  } catch {
    return { message: `Request failed (${response.status})`, issues: [] };
  }
}

export function ErrorAlert({ error }: { error: ApiErrorInfo | null }) {
  if (!error) return null;
  return (
    <div className="alert" role="alert">
      {error.message}
      {error.issues.length > 0 && (
        <ul>
          {error.issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
