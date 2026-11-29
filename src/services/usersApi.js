export async function usersRequest(action, { params, body, signal } = {}) {
  const query = new URLSearchParams(params);
  const response = await fetch("/api/users/" + action + (query.size ? "?" + query : ""), {
    method: body ? "POST" : "GET",
    credentials: "same-origin", cache: "no-store", signal,
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "No pudimos cargar la comunidad.");
  return result;
}
