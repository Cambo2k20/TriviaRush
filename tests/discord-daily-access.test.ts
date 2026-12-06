// Run with deno test --allow-env tests/discord-daily-access.test.ts.
import assert from "node:assert/strict";

Deno.test("daily access binds Discord membership to the signed-in Supabase player", async () => {
  const keys = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET"] as const;
  const previous = keys.map(key => Deno.env.get(key));
  const savedFetch = globalThis.fetch;
  try {
    Deno.env.set("SUPABASE_URL", "https://local.test");
    Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
    Deno.env.set("DISCORD_CLIENT_ID", "test-app");
    Deno.env.set("DISCORD_CLIENT_SECRET", "test-only");
    const guild = "123456789012345678";
    let memberStatus = 200;
    let discordId = "111";
    let guest = false;
    let grants = 0;
    let codeExchanges = 0;
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (url.href === "https://local.test/auth/v1/user") {
        assert.equal(request.headers.get("Authorization"), "Bearer user-session");
        return Response.json({ id: "player", is_anonymous: guest });
      }
      if (url.href === "https://discord.com/api/oauth2/token") {
        codeExchanges++;
        return Response.json({ access_token: "member-access" });
      }
      if (url.href === `https://discord.com/api/v10/users/@me/guilds/${guild}/member`) {
        assert.equal(request.headers.get("Authorization"), "Bearer member-access");
        return Response.json({ user: { id: discordId } }, { status: memberStatus });
      }
      if (url.href === "https://local.test/rest/v1/rpc/confirm_daily_server_member") {
        assert.equal(request.headers.get("Authorization"), "Bearer test-service-key");
        assert.deepEqual(await request.json(), { p_player_id: "player", p_discord_id: discordId, p_guild_id: guild });
        if (discordId !== "111") return Response.json({ code: "PT403" }, { status: 403 });
        grants++;
        return new Response(null, { status: 204 });
      }
      throw new Error("Unexpected request: " + url.pathname);
    };
    const handler = (await import("../supabase/functions/discord-auth/index.ts")).default;
    const verify = (server: string, signedIn: boolean) => handler.fetch(new Request("https://local.test/verify", {
      method: "POST", headers: signedIn ? { Authorization: "Bearer user-session" } : {},
      body: JSON.stringify({ code: "test-code", guild_id: server, action: "daily_server_access" })
    }));
    assert.equal((await verify("not-a-server", true)).status, 400);
    assert.equal((await verify(guild, false)).status, 401);
    guest = true;
    assert.equal((await verify(guild, true)).status, 401);
    assert.equal(codeExchanges, 0);
    guest = false;
    memberStatus = 404;
    assert.equal((await verify(guild, true)).status, 403);
    memberStatus = 429;
    assert.equal((await verify(guild, true)).status, 503);
    memberStatus = 200;
    discordId = "222";
    assert.equal((await verify(guild, true)).status, 403);
    assert.equal(grants, 0);
    discordId = "111";
    const response = await verify(guild, true);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { verified: true });
    assert.equal(grants, 1);
  } finally {
    globalThis.fetch = savedFetch;
    keys.forEach((key, index) => {
      if (previous[index] === undefined) Deno.env.delete(key);
      else Deno.env.set(key, previous[index]!);
    });
  }
});
