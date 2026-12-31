// The number of stars on GitHub. Asked from here and kept for an hour, so that visitors' browsers never talk to GitHub
// and its limit for requests without a key is not reached.
export async function GET() {
  try {
    const r = await fetch("https://api.github.com/repos/mdanassaif/Sayline", { headers: { accept: "application/vnd.github+json", "user-agent": "sayline" } });
    if (!r.ok) throw new Error(String(r.status));
    const { stargazers_count: stars } = await r.json();
    return Response.json({ stars }, { headers: { "cache-control": "public, max-age=600, s-maxage=3600, stale-while-revalidate=86400" } });
  } catch {
    return Response.json({ stars: null }, { headers: { "cache-control": "public, max-age=60, s-maxage=60" } });
  }
}
