export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/verify" && request.method === "GET") {
      try {
        const sessionId = url.searchParams.get("session_id");
        if (!sessionId) {
          return new Response(JSON.stringify({ valid: false, error: "Missing session_id" }), {
            status: 400,
            headers: { "Content-Type": "application/json" }
          });
        }

        const existingCode = await env.CODES_KV.get(`session:${sessionId}`);
        if (existingCode) {
          return new Response(JSON.stringify({ valid: true, code: existingCode }), {
            headers: { "Content-Type": "application/json" }
          });
        }

        const host = ["api", "stripe", "com"].join(".");
        const stripeUrl = "https://" + host + "/v1/checkout/sessions/" + encodeURIComponent(sessionId);
        const stripeRes = await fetch(stripeUrl, {
          headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY.trim()}` }
        });

        const session = await stripeRes.json();
        if (!stripeRes.ok) {
          return new Response(JSON.stringify({ valid: false, error: session.error?.message || "Stripe rejected key" }), {
            status: 400,
            headers: { "Content-Type": "application/json" }
          });
        }

        if (session.payment_status === "paid") {
          const randomPart = Math.random().toString(36).substring(2, 6).toUpperCase();
          const code = `HB-${randomPart}`;
          await env.CODES_KV.put(`code:${code}`, JSON.stringify({ uses: 1, maxUses: 2 }));
          await env.CODES_KV.put(`session:${sessionId}`, code);
          return new Response(JSON.stringify({ valid: true, code }), {
            headers: { "Content-Type": "application/json" }
          });
        }

        return new Response(JSON.stringify({ valid: false, error: "Not paid" }), {
          status: 402,
          headers: { "Content-Type": "application/json" }
        });
      } catch (err) {
        return new Response(JSON.stringify({ valid: false, error: err.message }), {
          status: 500,
          headers: { "Content-Type": "application/json" }
        });
      }
    }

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
        return new Response(JSON.stringify({ valid: false, error: err.message }), { status: 500 });
      }
    }

    return env.ASSETS.fetch(request);
  }
};
