export async function loadReplayData(url) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Could not load ${url}: HTTP ${res.status}`);
  }
  return res.json();
}
