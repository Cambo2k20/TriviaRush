// The only network implementation used here is the in-memory stub below.
import assert from "node:assert/strict";
const env = {
  SITE_URL: "https://cambo2k20.github.io/TriviaRush/",
  SUPABASE_URL: "https://local.test", SUPABASE_SERVICE_ROLE_KEY: "test-only",
  NOTIFICATION_FROM_EMAIL: "game@example.test", NOTIFICATION_DISPATCH_SECRET: "test-cron",
  RESEND_API_KEY: "test-only", DISCORD_CLIENT_SECRET: "test-only", DISCORD_CLIENT_ID: "test-app"
};

Deno.test("new profiles use neutral aliases and queued internal addresses never reach the mail provider", async () => {
  const previous = Object.fromEntries(Object.keys(env).map(k => [k,Deno.env.get(k)]));
  const original = globalThis.fetch;
  const id = crypto.randomUUID();
  let profile = "";
  let saved = false;
  const recipients:string[] = [];
  const completed:boolean[] = [];
  let email = "discord-123@triviarush.internal";
  const fakeUser = () => ({ id, email, email_confirmed_at: "2026-11-05T12:00:00Z" });
  const empty = () => new Response(null,{status:204});
  try {
    for (const [key,value] of Object.entries(env)) Deno.env.set(key,value);
    globalThis.fetch = async(input,init) => {
      const req = new Request(input,init);
      const url = new URL(req.url);
      switch(url.pathname) {
        case "/api/oauth2/token": return Response.json({ access_token: "fake-token" });
        case "/api/v10/users/@me": return Response.json({id:"123",username:"handle",global_name:"Personal Name"});
        case "/rest/v1/discord_links":
          if(req.method==="GET") return Response.json([]);
          assert.equal((await req.json()).discord_handle,"handle");
          saved=true;
          return empty();
        case "/auth/v1/admin/users":
          assert.equal((await req.json()).user_metadata.discord_username,undefined);
          return Response.json(fakeUser());
        case "/rest/v1/profiles": profile=(await req.json()).display_name; return empty();
        case "/auth/v1/admin/generate_link": return Response.json({...fakeUser(),hashed_token:"test-hash"});
        case "/auth/v1/admin/users/"+id: return Response.json(fakeUser());
        case "/rest/v1/rpc/prepare_notification_dispatch": return empty();
        case "/rest/v1/rpc/claim_notification_deliveries":
          return Response.json([{recipient_id:id,delivery_id:"test",channel:"email",title:"Game",body:"Test",data:{duel:"ABC12345"}}]);
        case "/rest/v1/rpc/complete_notification_delivery":
          completed.push((await req.json()).p_success);
          return empty();
        case "/emails":
          const message = await req.json();
          assert(message.html.includes('href="https://triviarush.cameron-brown00.workers.dev/?duel=ABC12345"'));
          recipients.push(...message.to);
          return Response.json({});
        default: throw new Error("Unexpected request "+url.pathname);
      }
    };
    const login=(await import("../supabase/functions/discord-auth/index.ts")).default;
    const signIn = await login.fetch(new Request("https://local.test/sign-in",{method:"POST",body:JSON.stringify({code:"new"})}));
    assert.deepEqual(await signIn.json(),{token_hash:"test-hash"});
    assert(saved);
    assert.match(profile,/^Player [0-9a-f]{8}$/);
    const delivery=(await import("../supabase/functions/dispatch-notifications/index.ts")).default;
    const dispatch=()=>delivery.fetch(new Request("https://local.test/dispatch",{
      method:"POST",headers:{"x-dispatch-secret":"test-cron"}
    }));
    assert.equal((await dispatch()).status,200);
    assert.deepEqual(recipients,[]);
    email="verified@example.test";
    assert.equal((await dispatch()).status,200);
    assert.deepEqual(recipients,["verified@example.test"]);
    assert.deepEqual(completed,[false,true]);
  } finally {
    globalThis.fetch=original;
    for (const [key,value] of Object.entries(previous)) {
      if(value===undefined) Deno.env.delete(key);
      else Deno.env.set(key,value);
    }
  }
});
