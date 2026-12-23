export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const sessionId = url.searchParams.get("session_id");

  if (!sessionId) {
    return new Response(JSON.stringify({ error: "Missing session_id" }), {
      status: 400,
      headers: { "Content-Type": "application/json" }
    });
  }

  const existingCode = await context.env.CODES_KV.get(`session:${sessionId}`);
  if (existingCode) {
    return new Response(JSON.stringify({ valid: true, code: existingCode }), {
      headers: { "Content-Type": "application/json" }
    });
  }

  const stripeRes = await fetch(
    `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
    {
      headers: { Authorization: `Bearer ${(context.env.STRIPE_SECRET_KEY || "").trim()}` }
    }
  );

  if (!stripeRes.ok) {
    return new Response(JSON.stringify({ valid: false, error: "Invalid session" }), {
      status: 400,
      headers: { "Content-Type": "application/json" }
    });
  }

  const session = await stripeRes.json();
  if (session.payment_status === "paid") {
    const randomPart = Math.random().toString(36).substring(2, 6).toUpperCase();
    const code = `HB-${randomPart}`;
    await context.env.CODES_KV.put(`code:${code}`, JSON.stringify({ uses: 1, maxUses: 2 }));
    await context.env.CODES_KV.put(`session:${sessionId}`, code);
    return new Response(JSON.stringify({ valid: true, code }), {
      headers: { "Content-Type": "application/json" }
    });
  }

  return new Response(JSON.stringify({ valid: false, error: "Payment incomplete" }), {
    status: 402,
    headers: { "Content-Type": "application/json" }
  });
}
