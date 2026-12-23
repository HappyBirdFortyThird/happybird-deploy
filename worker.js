export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // 1. Verify Stripe Payment & Issue Backup Code
    if (url.pathname === "/verify" && request.method === "GET") {
      const sessionId = url.searchParams.get("session_id");
      if (!sessionId) {
        return new Response(JSON.stringify({ error: "Missing session_id" }), { status: 400 });
      }

      const existingCode = await env.CODES_KV.get(`session:${sessionId}`);
      if (existingCode) {
        return new Response(JSON.stringify({ valid: true, code: existingCode }), {
          headers: { "Content-Type": "application/json" }
        });
      }

      const endpoint = ["https://", "https://stripe.com", "/v1/checkout/sessions/", encodeURIComponent(sessionId)].join("");
      const stripeRes = await fetch(endpoint, {
        headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` }
      });

      if (!stripeRes.ok) {
        return new Response(JSON.stringify({ valid: false, error: "Invalid session" }), { status: 400 });
      }

      const session = await stripeRes.json();
      if (session.payment_status === "paid") {
        const randomPart = Math.random().toString(36).substring(2, 6).toUpperCase();
        const code = `HB-${randomPart}`;
        await env.CODES_KV.put(`code:${code}`, JSON.stringify({ uses: 1, maxUses: 2 }));
        await env.CODES_KV.put(`session:${sessionId}`, code);
        return new Response(JSON.stringify({ valid: true, code }), {
          headers: { "Content-Type": "application/json" }
        });
      }

      return new Response(JSON.stringify({ valid: false, error: "Payment incomplete" }), { status: 402 });
    }

    // 2. Redeem Backup Code (Max 2 Devices)
    if (url.pathname === "/redeem" && request.method === "POST") {
      try {
        const { code } = await request.json();
        const cleanCode = (code || "").trim().toUpperCase();
        if (!cleanCode) return new Response(JSON.stringify({ valid: false, error: "Enter a code" }), { status: 400 });

        const recordRaw = await env.CODES_KV.get(`code:${cleanCode}`);
        if (!recordRaw) return new Response(JSON.stringify({ valid: false, error: "Invalid code" }), { status: 404 });

        const record = JSON.parse(recordRaw);
        if (record.uses >= record.maxUses) {
          return new Response(JSON.stringify({ valid: false, error: "Code max devices (2) reached" }), { status: 403 });
        }

        record.uses += 1;
        await env.CODES_KV.put(`code:${cleanCode}`, JSON.stringify(record));
        return new Response(JSON.stringify({ valid: true, code: cleanCode }), {
          headers: { "Content-Type": "application/json" }
        });
      } catch (err) {
        return new Response(JSON.stringify({ valid: false, error: "Server error" }), { status: 500 });
      }
    }

    // 3. Serve index.html & game.html from public/
    return env.ASSETS.fetch(request);
  }
};
