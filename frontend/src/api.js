export async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, options);
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error(
      "Unable to reach the server. Check your connection and try again.",
    );
  }
  const data = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(data?.error || `Request failed (${response.status}).`);
  if (data === null) throw new Error("The server returned an invalid response.");
  return data;
}

export const scanPath = (id) => `/scans/${encodeURIComponent(id)}`;
