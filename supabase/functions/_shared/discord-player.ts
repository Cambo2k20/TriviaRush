import type { SupabaseClient } from "npm:@supabase/supabase-js@2.57.4";

function syntheticEmail(discordUserId: string) {
  return `discord-${discordUserId}@triviarush.internal`;
}

// The admin-only metadata binds a retry to this synthetic address. A client
// can supply its own user_metadata, so it must never be used for this check.
async function signupMarker(email: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function createProfileWithRetry(admin: SupabaseClient, userId: string) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const attemptName = "Player " + crypto.randomUUID().slice(0, 8);
    const { error } = await admin
      .from("profiles")
      .upsert({ id: userId, display_name: attemptName }, { onConflict: "id", ignoreDuplicates: true });

    if (!error) {
      return;
    }

    if (error.code !== "23505") {
      throw error;
    }
  }

  throw new Error("Could not create a unique display name after several attempts");
}

async function issueSignInToken(admin: SupabaseClient, email: string, linkedUserId: string) {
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

// Both clients resolve a verified Discord ID through the same permanent link.
// A website lookup must not create a player before explicit confirmation.
export async function discordSignIn(
  admin: SupabaseClient, discordUserId: string, discordHandle: string,
  discordDisplayName: string, allowCreate: boolean
) {
  const { data: existingLink, error: lookupError } = await admin
    .from("discord_links")
    .select("user_id, discord_handle, discord_username")
    .eq("discord_user_id", discordUserId)
    .maybeSingle();

  if (lookupError) {
    throw lookupError;
  }

  if (!existingLink && !allowCreate) return null;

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
      app_metadata: { trivia_signup: await signupMarker(email) },
      user_metadata: {
        account_setup_stage: "complete",
        password_setup_complete: true
      }
    });

    if (createError && (createError.status === 422 || createError.status === 409 ||
        createError.code === "email_exists" || createError.code === "user_already_exists")) {
      // Never claim an unmarked account, even with an identical email.
      const { data: pending, error } = await admin.rpc("pending_discord_registration", {
        p_discord_id: discordUserId
      });
      if (error || !pending) throw error || createError;
      linkedUserId = pending;
    } else if (createError || !created?.user) {
      throw createError || new Error("Could not create account");
    } else {
      linkedUserId = created.user.id;
    }

    await createProfileWithRetry(admin, linkedUserId);

    const { error: linkError } = await admin.from("discord_links").insert({
      discord_user_id: discordUserId,
      user_id: linkedUserId,
      discord_handle: discordHandle,
      discord_username: discordDisplayName
    });

    if (linkError) {
      // Two launches may finish simultaneously. Both must have linked
      // exactly the same Discord and Supabase identities to proceed.
      if (linkError.code !== "23505") throw linkError;
      const { data: winner, error } = await admin.from("discord_links")
        .select("user_id").eq("discord_user_id", discordUserId).maybeSingle();
      if (error || winner?.user_id !== linkedUserId) throw error || linkError;
    }
  }

  return await issueSignInToken(admin, email, linkedUserId);
}
