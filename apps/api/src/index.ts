// DevOrbyx heavy backend (Bun).
// Scaffold only: health probe + server shell. Routes/orchestration to be filled in.

const port = Number(process.env.PORT_API ?? 4000);

const server = Bun.serve({
  port,
  fetch(req) {
    const url = new URL(req.url);

    if (url.pathname === "/health") {
      return Response.json({ status: "ok", service: "api" });
    }

    return new Response("Not Found", { status: 404 });
  },
});

console.log(`[api] listening on http://localhost:${server.port}`);