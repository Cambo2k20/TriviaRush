import { discordSignIn } from "../_shared/discord-player.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const DISCORD_CLIENT_ID = Deno.env.get("DISCORD_CLIENT_ID") ?? "";
const DISCORD_CLIENT_SECRET = Deno.env.get("DISCORD_CLIENT_SECRET") ?? "";

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

async function exchangeCodeForToken(code: string) {
  const response = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: DISCORD_CLIENT_ID,
      client_secret: DISCORD_CLIENT_SECRET,
      grant_type: "authorization_code",
      code
    })
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Discord token exchange failed (${response.status}): ${detail.slice(0, 300)}`);
  }

  const data = await response.json();
  return data.access_token as string;
}

async function fetchDiscordUser(accessToken: string) {
  const response = await fetch("https://discord.com/api/v10/users/@me", {
    headers: { Authorization: `Bearer ${accessToken}` }
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Discord user fetch failed (${response.status}): ${detail.slice(0, 300)}`);
  }

  return response.json();
}

async function verifyDailyServer(request: Request, code: string, guildId: string) {
  const jwt = request.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!jwt) return json({ error: "Sign in with Discord first" }, 401);
  const { data: { user }, error: authError } = await admin.auth.getUser(jwt);
  if (authError || !user || user.is_anonymous) return json({ error: "Sign in with Discord first" }, 401);

  const accessToken = await exchangeCodeForToken(code);
  const member = await fetch(`https://discord.com/api/v10/users/@me/guilds/${guildId}/member`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (member.status === 403 || member.status === 404) {
    return json({ error: "Discord could not confirm membership of this server" }, 403);
  }
  if (!member.ok) return json({ error: "Discord membership check is temporarily unavailable" }, 503);
  const membership = await member.json();
  const discordId = membership.user?.id || (await fetchDiscordUser(accessToken)).id;
  const { error } = await admin.rpc("confirm_daily_server_member", {
    p_player_id: user.id, p_discord_id: discordId, p_guild_id: guildId
  });
  if (error?.code === "PT403") return json({ error: "Sign in to Trivia Rush with the same Discord account" }, 403);
  if (error) throw error;
  return json({ verified: true });
}

export default {
  async fetch(request: Request) {
    if (request.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders });
    }

    if (request.method !== "POST") {
      return json({ error: "Method not allowed" }, 405);
    }

    let code: string | null = null;
    let dailyGuild: string | null = null;
    try {
      const body = await request.json();
      code = typeof body?.code === "string" ? body.code : null;
      if (body?.action !== undefined) {
        if (body.action !== "daily_server_access" || typeof body.guild_id !== "string" || !/^[0-9]{1,20}$/.test(body.guild_id)) {
          return json({ error: "Invalid server verification request" }, 400);
        }
        dailyGuild = body.guild_id;
      }
    } catch {
      return json({ error: "Invalid request body" }, 400);
    }

    if (!code) {
      return json({ error: "Missing authorization code" }, 400);
    }

    try {
      if (dailyGuild) return await verifyDailyServer(request, code, dailyGuild);
      const accessToken = await exchangeCodeForToken(code);
      const discordUser = await fetchDiscordUser(accessToken);
      const discordUserId = String(discordUser.id);
      if (!/^[0-9]{1,20}$/.test(discordUserId)) throw new Error("Invalid Discord account");
      const discordHandle = discordUser.username;
      if (typeof discordHandle !== "string" || !discordHandle.trim()) {
        throw new Error("Discord returned no account username");
      }
      const discordDisplayName = discordUser.global_name || discordHandle;

      const tokenHash = await discordSignIn(admin, discordUserId, discordHandle, discordDisplayName, true);
      return json({ token_hash: tokenHash });
    } catch (error) {
      console.error("Discord auth failed", error instanceof Error ? error.name : "Request failed");
      return json({ error: "Discord sign-in could not be completed" }, 500);
    }
  }
};
