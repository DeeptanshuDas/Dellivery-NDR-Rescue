// The service binding exists only while a server function is handling a request.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function unavailable() {
  return Response.json(
    { error: "UNAVAILABLE" },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}

async function portal(request: Request) {
  const base =
    process.env.BACKEND_URL ||
    (!process.env.VERCEL &&
      (process.env.PORTAL_API_ORIGIN || "http://127.0.0.1:3001"));
  if (!base) return unavailable();

  const { pathname, search } = new URL(request.url);
  if (pathname !== "/api/portal" && !pathname.startsWith("/api/portal/"))
    return new Response(null, { status: 404 });

  const headers = new Headers();
  for (const name of [
    "accept",
    "content-type",
    "last-event-id",
    "origin",
    "x-rescue",
  ]) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  const cookies = request.headers
    .get("cookie")
    ?.split(/;\s*/)
    .filter((cookie) => /^rescue_(chat|ops)=/.test(cookie));
  if (cookies?.length) headers.set("cookie", cookies.join("; "));

  try {
    // Preserve any path in the binding URL and stream uploads and SSE responses.
    const target = new URL(
      pathname.slice(1),
      base.endsWith("/") ? base : base + "/",
    );
    target.search = search;
    const init = {
      method: request.method,
      headers,
      body: request.body,
      duplex: "half",
      signal: request.signal,
      cache: "no-store",
      redirect: "error",
    } as const;
    const upstream = await fetch(target, init);
    const responseHeaders = new Headers(upstream.headers);
    for (const name of [
      "connection",
      "transfer-encoding",
      "content-encoding",
      "content-length",
      "keep-alive",
    ])
      responseHeaders.delete(name);
    responseHeaders.set("Cache-Control", "no-store, no-transform");
    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    return unavailable();
  }
}

export { portal as GET, portal as POST };
