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
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

function syntheticEmail(discordUserId: string) {
  return `discord-${discordUserId}@triviarush.internal`;
}

function sanitiseUsername(raw: string) {
  const cleaned = raw.replace(/[^a-zA-Z0-9 _-]/g, "").trim();
  return cleaned.length >= 3 ? cleaned.slice(0, 24) : `Player${Math.floor(1000 + Math.random() * 9000)}`;
}

async function createProfileWithRetry(userId: string, baseName: string) {
  let attemptName = sanitiseUsername(baseName);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { error } = await admin
      .from("profiles")
      .insert({ id: userId, display_name: attemptName });

    if (!error) {
      return attemptName;
    }

    if (error.code !== "23505") {
      throw error;
    }

    attemptName = sanitiseUsername(baseName).slice(0, 19) + Math.floor(1000 + Math.random() * 9000);
  }

  throw new Error("Could not create a unique display name after several attempts");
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

async function issueSignInToken(email: string, linkedUserId: string) {
  const { data, error } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email
  });

  if (error) {
    throw error;
  }

  const tokenHash = data.properties?.hashed_token;

  if (!tokenHash || data.user?.id !== linkedUserId) {
    throw new Error("Supabase did not return a sign-in token for the linked account");
  }

  return tokenHash;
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
    try {
      const body = await request.json();
      code = typeof body?.code === "string" ? body.code : null;
    } catch {
      return json({ error: "Invalid request body" }, 400);
    }

    if (!code) {
      return json({ error: "Missing authorization code" }, 400);
    }

    try {
      const accessToken = await exchangeCodeForToken(code);
      const discordUser = await fetchDiscordUser(accessToken);
      const discordUserId = String(discordUser.id);
      const discordHandle = discordUser.username;
      if (typeof discordHandle !== "string" || !discordHandle.trim()) {
        throw new Error("Discord returned no account username");
      }
      const discordDisplayName = discordUser.global_name || discordHandle;

      const { data: existingLink, error: lookupError } = await admin
        .from("discord_links")
        .select("user_id, discord_handle, discord_username")
        .eq("discord_user_id", discordUserId)
        .maybeSingle();

      if (lookupError) {
        throw lookupError;
      }

      let email: string;
      let linkedUserId: string;

      if (existingLink) {
        const { data: existingUser, error: userError } =
          await admin.auth.admin.getUserById(existingLink.user_id);

        if (userError || !existingUser?.user?.email) {
          throw userError || new Error("Linked account is missing an email");
        }

        email = existingUser.user.email;
        linkedUserId = existingLink.user_id;
        if (existingLink.discord_handle !== discordHandle || existingLink.discord_username !== discordDisplayName) {
          const { error } = await admin.from("discord_links")
            .update({ discord_handle: discordHandle, discord_username: discordDisplayName })
            .eq("discord_user_id", discordUserId).eq("user_id", linkedUserId);
          if (error) console.warn("Could not refresh the linked Discord name", error.code);
        }
      } else {
        email = syntheticEmail(discordUserId);

        const { data: created, error: createError } = await admin.auth.admin.createUser({
          email,
          email_confirm: true,
          user_metadata: {
            discord_id: discordUserId,
            discord_username: discordDisplayName,
            account_setup_stage: "complete",
            password_setup_complete: true
          }
        });

        if (createError || !created?.user) {
          throw createError || new Error("Could not create account");
        }

        linkedUserId = created.user.id;
        await createProfileWithRetry(linkedUserId, discordDisplayName);

        const { error: linkError } = await admin.from("discord_links").insert({
          discord_user_id: discordUserId,
          user_id: linkedUserId,
          discord_handle: discordHandle,
          discord_username: discordDisplayName
        });

        if (linkError) {
          throw linkError;
        }
      }

      const tokenHash = await issueSignInToken(email, linkedUserId);

      return json({ email, token_hash: tokenHash });
    } catch (error) {
      console.error("Discord auth failed:", error);
      return json({ error: "Discord sign-in could not be completed" }, 500);
    }
  }
};
