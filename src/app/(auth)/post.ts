/** Calls the sign-in service and returns an error message, or null when it worked. */
export async function post(path: string, body: Record<string, unknown>, invalid: string): Promise<string | null> {
  const response = await fetch(`/api/auth${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }).catch(() => null);
  if (response?.ok) return null;
  if (!response || response.status >= 500) return "This is not possible right now. Please try again.";
  if (response.status === 429) {
    const answer = (await response.json().catch(() => null)) as { message?: string } | null;
    return answer?.message ?? "Too many attempts. Please wait and try again.";
  }
  return invalid;
}
