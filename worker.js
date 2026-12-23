export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const json = (data, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { "Content-Type": "application/json", ...corsHeaders }
      });

    if (url.pathname === "/verify" && request.method === "GET") {
      try {
        const sessionId = url.searchParams.get("session_id");
        if (!sessionId) return json({ valid: false, error: "Missing session_id" }, 400);

        const existingCode = await env.CODES_KV.get(`session:${sessionId}`);
        if (existingCode) return json({ valid: true, code: existingCode });

        const stripeUrl = `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`;
        const stripeRes = await fetch(stripeUrl, {
          headers: { Authorization: `Bearer ${(env.STRIPE_SECRET_KEY || "").trim()}` }
        });
        const session = await stripeRes.json();

        if (!stripeRes.ok) {
          return json({ valid: false, error: session.error?.message || "Stripe rejected key" }, 400);
        }

        if (session.payment_status === "paid") {
          const randomPart = Math.random().toString(36).substring(2, 6).toUpperCase();
          const code = `HB-${randomPart}`;
          await env.CODES_KV.put(`code:${code}`, JSON.stringify({ uses: 1, maxUses: 2 }));
          await env.CODES_KV.put(`session:${sessionId}`, code);
          return json({ valid: true, code });
        }

        return json({ valid: false, error: "Not paid" }, 402);
      } catch (err) {
        return json({ valid: false, error: err.message }, 500);
      }
    }

    if (url.pathname === "/redeem" && request.method === "POST") {
      try {
        const { code } = await request.json();
        const cleanCode = (code || "").trim().toUpperCase();
        if (!cleanCode) return json({ valid: false, error: "Enter a code" }, 400);

        const recordRaw = await env.CODES_KV.get(`code:${cleanCode}`);
        if (!recordRaw) return json({ valid: false, error: "Invalid code" }, 404);

        const record = JSON.parse(recordRaw);
        if (record.uses >= record.maxUses) {
          return json({ valid: false, error: "Code max devices (2) reached" }, 403);
        }

        record.uses += 1;
        await env.CODES_KV.put(`code:${cleanCode}`, JSON.stringify(record));
        return json({ valid: true, code: cleanCode });
      } catch (err) {
        return json({ valid: false, error: err.message }, 500);
      }
    }

    // Store & verify signed receipt vouchers in CODES_KV (no RPC required to launch)
    if (url.pathname === "/nft/receipt" && request.method === "POST") {
      try {
        const body = await request.json();
        const code = String(body.code || "").trim().toUpperCase();
        const receipt = body.receipt;
        if (!code || !receipt?.hash) {
          return json({ ok: false, error: "Missing unlock code or receipt hash" }, 400);
        }

        const codeRecord = await env.CODES_KV.get(`code:${code}`);
        if (!codeRecord) {
          return json({ ok: false, error: "Unlock code required for receipts" }, 403);
        }

        const key = `receipt:${code}:${receipt.height || 0}:${receipt.hash.slice(0, 16)}`;
        const secret = env.NFT_SIGNING_SECRET || "dev-secret-change-in-wrangler";
        const payload = `${code}|${receipt.height}|${receipt.kind}|${receipt.value}|${receipt.score}|${receipt.hash}`;

        const enc = new TextEncoder();
        const cryptoKey = await crypto.subtle.importKey(
          "raw",
          enc.encode(secret),
          { name: "HMAC", hash: "SHA-256" },
          false,
          ["sign"]
        );
        const sigBuf = await crypto.subtle.sign("HMAC", cryptoKey, enc.encode(payload));
        const signature = [...new Uint8Array(sigBuf)].map((b) => b.toString(16).padStart(2, "0")).join("");

        const record = {
          code,
          receiptHash: receipt.hash,
          imageHash: receipt.imageHash || null,
          height: receipt.height,
          kind: receipt.kind,
          value: receipt.value,
          score: receipt.score,
          rarity: receipt.traits?.rarity || "Common",
          timestamp: receipt.timestamp || new Date().toISOString(),
          signature,
          chainConfig: {
            network: env.NFT_CHAIN_NAME || "base-sepolia",
            chainId: Number(env.NFT_CHAIN_ID || 84532),
            contractAddress: env.NFT_CONTRACT_ADDRESS || null
          }
        };

        await env.CODES_KV.put(key, JSON.stringify(record));
        return json({ ok: true, record });
      } catch (err) {
        return json({ ok: false, error: err.message }, 500);
      }
    }

    if (url.pathname === "/nft/list" && request.method === "GET") {
      try {
        const code = String(url.searchParams.get("code") || "").trim().toUpperCase();
        if (!code) return json({ ok: false, error: "Missing code" }, 400);
        const prefix = `receipt:${code}:`;
        const listed = await env.CODES_KV.list({ prefix });
        const items = [];
        for (const k of listed.keys) {
          const raw = await env.CODES_KV.get(k.name);
          if (raw) items.push(JSON.parse(raw));
        }
        items.sort((a, b) => (a.height || 0) - (b.height || 0));
        return json({ ok: true, count: items.length, receipts: items });
      } catch (err) {
        return json({ ok: false, error: err.message }, 500);
      }
    }
if (url.pathname === "/nft/receipt" && request.method === "POST") {
      try {
        const { code, receipt, hash } = await request.json();
        const cleanCode = String(code || "").trim().toUpperCase();
        if (!cleanCode || !receipt || !hash) {
          return new Response(JSON.stringify({ ok: false, error: "Missing fields" }), { status: 400, headers: { "Content-Type": "application/json" } });
        }
        const rawCode = await env.CODES_KV.get(`code:${cleanCode}`);
        if (!rawCode) {
          return new Response(JSON.stringify({ ok: false, error: "Invalid code" }), { status: 403, headers: { "Content-Type": "application/json" } });
        }
        const key = `receipt:${cleanCode}:${receipt.height}`;
        await env.CODES_KV.put(key, JSON.stringify({ code: cleanCode, receipt, hash }));
        return new Response(JSON.stringify({ ok: true, key, hash }), { headers: { "Content-Type": "application/json" } });
      } catch (err) {
        return new Response(JSON.stringify({ ok: false, error: err.message }), { status: 500, headers: { "Content-Type": "application/json" } });
      }
    }

    if (url.pathname === "/nft/list" && request.method === "GET") {
      const code = String(url.searchParams.get("code") || "").trim().toUpperCase();
      if (!code) return new Response(JSON.stringify({ ok: false, error: "Missing code" }), { status: 400, headers: { "Content-Type": "application/json" } });
      const list = await env.CODES_KV.list({ prefix: `receipt:${code}:` });
      const items = [];
      for (const k of list.keys) {
        const val = await env.CODES_KV.get(k.name);
        if (val) items.push(JSON.parse(val));
      }
      return new Response(JSON.stringify({ ok: true, items }), { headers: { "Content-Type": "application/json" } });
    }
    return env.ASSETS.fetch(request);
  }
};
