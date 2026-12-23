export async function readApiJson<T>(res: Response, fallback?: string): Promise<T & { error?: string }> {
  const text = await res.text();
  const timedOut = /FUNCTION_INVOCATION_TIMEOUT|An error occurred with your deployment/i.test(text);
  if (!text.trim()) {
    throw new Error(fallback || (res.ok ? "Live data could not be read. Try Refresh." : `Request failed (${res.status})`));
  }
  try {
    return JSON.parse(text) as T & { error?: string };
  } catch {
    if (timedOut) throw new Error(fallback || "The request took too long. Try again.");
    throw new Error(fallback || (res.ok ? "Live data could not be read. Try Refresh." : `Request failed (${res.status})`));
  }
}
