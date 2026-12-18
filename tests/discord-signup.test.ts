import assert from "node:assert/strict";

Deno.test("interrupted Discord registrations recover without taking over unrelated accounts", async () => {
  const env = { SUPABASE_URL: "https://local.test", SUPABASE_SERVICE_ROLE_KEY: "test-service",
    DISCORD_CLIENT_ID: "test-app", DISCORD_CLIENT_SECRET: "test-only" };
  const previous = Object.keys(env).map(k => [k,Deno.env.get(k)] as const);
  const original = globalThis.fetch;
  const id = crypto.randomUUID();
  const user = { id, email: "discord-123@triviarush.internal", email_confirmed_at: "2026-12-18T00:00:00Z" };
  let accounts = 0, tokens = 0, profileWrites = 0, recoveryCalls = 0;
  let trusted = true, profile = "", winner = "", conflict = "";
  const error = (code: string, status: number) => Response.json({ code, message: code }, { status });
  const empty = () => new Response(null, { status: 204 });
  try {
    for (const [key,value] of Object.entries(env)) Deno.env.set(key,value);
    globalThis.fetch = async (input,init) => {
      const req = new Request(input,init);
      const url = new URL(req.url);
      switch (url.pathname) {
        case "/api/oauth2/token": return Response.json({access_token:"test"});
        case "/api/v10/users/@me": return Response.json({id:"123",username:"handle"});
        case "/rest/v1/discord_links":
          if (req.method === "GET") return Response.json(winner ? [{ user_id: winner }] : []);
          assert.equal((await req.json()).user_id,id);
          if (profileWrites === 2) return error("unavailable",400);
          winner = conflict;
          return error("23505",409);
        case "/auth/v1/admin/users": {
          const body = await req.json();
          assert.equal(body.app_metadata.trivia_signup,"9cb7b5e85673102e6018c593fb76eb96f8ce43f063cd176fb55a4bb719e3d922");
          if (accounts) return error("email_exists",422);
          accounts++;
          return Response.json(user);
        }
        case "/rest/v1/rpc/pending_discord_registration":
          assert.equal(req.headers.get("authorization"),"Bearer test-service");
          assert.deepEqual(await req.json(),{p_discord_id:"123"});
          recoveryCalls++;
          return Response.json(trusted ? id : null);
        case "/rest/v1/profiles": {
          const body = await req.json();
          assert.equal(body.id,id);
          assert.match(req.headers.get("prefer") ?? "",/resolution=ignore-duplicates/);
          assert.equal(url.searchParams.get("on_conflict"),"id");
          if (++profileWrites === 1) return error("unavailable",400);
          profile ||= body.display_name;
          return empty();
        }
        case "/auth/v1/admin/generate_link":
          tokens++;
          return Response.json({ ...user, hashed_token:"test-hash" });
        default: throw new Error("Unexpected request " + url.pathname);
      }
    };
    const handler = (await import("../supabase/functions/discord-auth/index.ts")).default;
    const signIn = () => handler.fetch(new Request("https://local.test/sign-in",
      {method:"POST",body:JSON.stringify({code:"test"})}));
    assert.equal((await signIn()).status,500); // Auth account only
    assert.equal((await signIn()).status,500); // Profile saved, link failed
    assert.match(profile,/^Player [0-9a-f]{8}$/);
    const saved = profile;
    trusted = false;
    assert.equal((await signIn()).status,500);
    assert.equal(profileWrites,2);
    trusted = true;
    conflict = crypto.randomUUID();
    assert.equal((await signIn()).status,500); // Conflicting identity
    assert.equal(tokens,0);
    winner = "";
    conflict = id;
    assert.deepEqual(await (await signIn()).json(),{token_hash:"test-hash"});
    assert.equal(accounts,1);
    assert.equal(tokens,1);
    assert.equal(recoveryCalls,4);
    assert.equal(profile,saved);
  } finally {
    globalThis.fetch=original;
    for (const [key,value] of previous) {
      if (value===undefined) Deno.env.delete(key);
      else Deno.env.set(key,value);
    }
  }
});
