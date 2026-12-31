import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { discordSignIn } from "../_shared/discord-player.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const client = Deno.env.get("DISCORD_CLIENT_ID") ?? "";
const secret = Deno.env.get("DISCORD_CLIENT_SECRET") ?? "";
const admin = createClient(url, key, {auth:{persistSession:false,autoRefreshToken:false}});
const website = "https://playtriviarush.com";
const callback = website + "/discord-return.html";
const trusted = new Set([website, "https://triviarush.cameron-brown00.workers.dev"]);
const pending = "discord_web_confirmations";

type Identity = { id: string; username: string; display: string };
function valid(person: Identity) {
  return person && typeof person.id === "string" && /^[0-9]{1,20}$/.test(person.id)
    && typeof person.username === "string" && person.username.trim().length > 0 && person.username.length <= 100
    && typeof person.display === "string" && person.display.length > 0 && person.display.length <= 128;
}
async function identify(code: string, verifier: string): Promise<Identity | null> {
  const exchange = await fetch("https://discord.com/api/oauth2/token", {
    method:"POST", redirect:"error", signal:AbortSignal.timeout(8000),
    headers:{"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({client_id:client,client_secret:secret,grant_type:"authorization_code",
      redirect_uri:callback, code, code_verifier:verifier})
  });
  if (!exchange.ok) return null;
  const token = await exchange.json();
  if (!token.access_token || !token.scope?.split(" ").includes("identify")) return null;
  const result = await fetch("https://discord.com/api/v10/users/@me", {
    headers:{Authorization:"Bearer " + token.access_token}, redirect:"error",signal:AbortSignal.timeout(8000)
  });
  if (!result.ok) return null;
  const person = await result.json();
  const identity = {id:person.id, username:person.username, display:person.global_name || person.username};
  return valid(identity) ? identity : null;
}

// Called only after Auth has checked this same bearer with getUser.
function recentPassword(jwt: string, player: string) {
  try {
    const payload = jwt.split(".")[1].replaceAll("-", "+").replaceAll("_", "/");
    const claims = JSON.parse(atob(payload));
    const now = Date.now()/1000;
    return claims.sub === player && Array.isArray(claims.amr)
      && claims.amr.some((a:{method:string;timestamp:number}) => a.method === "password"
        && Number.isFinite(a.timestamp) && a.timestamp <= now + 30 && a.timestamp > now - 300);
  } catch { return false; }
}
async function digest(player: string, action: string, person: Identity, nonce: string) {
  const payload = JSON.stringify([player, action, person.id, person.username, person.display, nonce]);
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(bytes), x=>x.toString(16).padStart(2,"0")).join("");
}

export default {
  async fetch(req: Request) {
    const origin = req.headers.get("Origin") || "";
    if (!trusted.has(origin)) return new Response(null, {status:403});
    const headers = {"Access-Control-Allow-Origin":origin, Vary:"Origin","Cache-Control":"no-store",
      "Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, content-type"};
    const send = (value:object, status=200) => Response.json(value,{headers,status});
    const fail = (error:string, status=400) => send({error},status);
    if (req.method === "OPTIONS") return new Response(null,{status:204,headers});
    if (req.method !== "POST") return fail("method",405);
    const jwt = req.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!jwt) return fail("session",401);
    if (!req.headers.get("Content-Type")?.startsWith("application/json") ||
        Number(req.headers.get("Content-Length")) > 4096) return fail("request");
    const input = await req.json().catch(()=>null);
    const {intent, action} = input ?? {};
    if (!["login","link"].includes(intent) || !["exchange","confirm"].includes(action)) return fail("request");
    try {
      // Always use the authenticated caller, including the original guest for login.
      const {data:{user},error} = await admin.auth.getUser(jwt);
      if (error || !user || user.id !== input.player) return fail("session",401);
      const link = intent === "link";
      if (link) {
        if (user.is_anonymous !== false || !user.email_confirmed_at || !user.email ||
            /@triviarush\.internal$/i.test(user.email)) return fail("email",403);
        if (action === "confirm" && !recentPassword(jwt,user.id)) return fail("reauth",403);
        const privacy = await fetch(url+"/rest/v1/rpc/get_player_privacy", {
          method:"POST",headers:{"Content-Type":"application/json",apikey:key,Authorization:"Bearer "+jwt},
          body:"{}",redirect:"error",signal:AbortSignal.timeout(6000)
        });
        if (!privacy.ok) return fail("unavailable",503);
        const controls = await privacy.json();
        if (controls?.linked !== false || controls.request) return fail("account",409);
      } else if (user.is_anonymous !== true) return fail("session",409);

      if (action === "exchange") {
        if (typeof input.code !== "string" || !/^[A-Za-z0-9._~-]{8,512}$/.test(input.code) ||
            typeof input.verifier !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(input.verifier)) return fail("request");
        const identity = await identify(input.code, input.verifier);
        if (!identity) return fail("discord",400);
        if (link) {
          const existing = await admin.from("discord_links").select("user_id")
            .eq("discord_user_id",identity.id).maybeSingle();
          if (existing.error) throw existing.error;
          if (existing.data) return fail("conflict",409);
        } else {
          const token = await discordSignIn(admin,identity.id,identity.username,identity.display,false);
          if (token) return send({token_hash:token});
        }

        const ticket = crypto.randomUUID();
        const expired = await admin.from(pending).delete().lte("expires_at", new Date().toISOString());
        if (expired.error) throw expired.error;
        const saved = await admin.from(pending).insert({digest:await digest(user.id,intent,identity,ticket)});
        if (saved.error) throw saved.error;
        return send({confirmation:link?"link":"create",identity,ticket});
      }

      const {ticket,identity} = input;
      if (!valid(identity) || typeof ticket !== "string" || !/^[a-f0-9-]{36}$/.test(ticket)) return fail("request");
      const proof = await digest(user.id,intent,identity,ticket);
      const claimed = await admin.from(pending).delete().eq("digest",proof)
        .gt("expires_at",new Date().toISOString()).select("digest");
      if (claimed.error) throw claimed.error;
      if (claimed.data?.length !== 1 || claimed.data[0].digest !== proof) return fail("expired",409);

      if (link) {
        // The two unique indexes arbitrate simultaneous claims. Never upsert or move a link.
        const {error:conflict} = await admin.from("discord_links").insert({
          user_id:user.id, discord_user_id:identity.id, discord_handle:identity.username,
          discord_username:identity.display, kept_game_alias:true
        });
        if (conflict?.code === "23505") return fail("conflict",409);
        if (conflict) throw conflict;
        return send({linked:true});
      }
      const token = await discordSignIn(admin,identity.id,identity.username,identity.display,true);
      return send({token_hash:token});
    } catch {
      // Never include Discord payloads, tokens, handles or player information in logs.
      return fail("unavailable",503);
    }
  }
};
