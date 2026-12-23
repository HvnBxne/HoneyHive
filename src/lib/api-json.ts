export async function readApiJson<T>(res: Response): Promise<T & { error?: string }> {
  const text = await res.text();
  if (!text.trim()) {
    throw new Error(res.ok ? "Live data could not be read. Try Refresh." : `Request failed (${res.status})`);
  }
  try {
    return JSON.parse(text) as T & { error?: string };
  } catch {
    throw new Error(res.ok ? "Live data could not be read. Try Refresh." : `Request failed (${res.status})`);
  }
}
