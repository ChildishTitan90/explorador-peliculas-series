export async function plansRequest(action, { params, body, signal } = {}) {
  const query = new URLSearchParams(params);
  const response = await fetch("/api/plans/" + action + (query.size ? "?" + query : ""), {
    method: body ? "POST" : "GET",
    credentials: "same-origin",
    cache: "no-store",
    signal,
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "No pudimos cargar los planes.");
  return result;
}
