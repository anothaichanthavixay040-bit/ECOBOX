export async function apiRequest<T>(
  path: string,
  method = "GET",
  body?: object,
): Promise<T> {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof payload === "object" && payload !== null && "message" in payload
      ? payload.message
      : `Request failed (${response.status})`;
    throw new Error(Array.isArray(message) ? message.join("; ") : String(message));
  }
  return payload as T;
}
