export async function shopRequest(action, body, signal) {
  let response;
  try {
    response = await fetch("/api/shop/" + action, {
      credentials: "same-origin", cache: "no-store", signal,
      ...(body === undefined ? {} : {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      }),
    });
  } catch (cause) {
    if (cause.name === "AbortError") throw cause;
    throw new Error("No pudimos conectar. Comprueba tu conexión y vuelve a intentar.", { cause });
  }
  let data;
  try { data = await response.json(); }
  catch { throw new Error("El servicio no respondió correctamente. Vuelve a intentar."); }
  if (!response.ok) {
    const error = new Error(data.error || "No pudimos completar la compra.");
    error.status = response.status;
    throw error;
  }
  return data;
}
