(() => {
  "use strict";

  // Only an explicit Verify button can open the consent prompt. An SDK code
  // is never proof by itself. The Edge Function checks the linked account.
  window.createServerMembership = function ({ getContext, verify }) {
    let pending;
    let retryAfter = 0;

    async function check(interactive = false) {
      const { sdk, user } = getContext();
      const guild = sdk?.guildId;
      if (!guild || !user?.id || user.is_anonymous) return false;
      const current = () => getContext().sdk === sdk && sdk.guildId === guild && getContext().user?.id === user.id;
      if (pending?.current()) return pending.result;
      const task = { current };
      pending = task;
      task.result = (async () => {
        let timer;
        try {
          const auth = sdk.commands.authorize({
            client_id: sdk.clientId, response_type: "code", scope: ["identify", "guilds.members.read"],
            ...(interactive ? {} : { prompt: "none" })
          });
          const result = await Promise.race([auth, new Promise(resolve => {
            timer = window.setTimeout(resolve, interactive ? 60000 : 8000);
          })]);
          if (!result?.code || !current() || pending !== task) return false;
          const checked = await verify(result.code, guild);
          return current() && pending === task && !checked?.error && checked?.data?.verified === true;
        } catch {
          return false;
        } finally {
          window.clearTimeout(timer);
        }
      })();
      try {
        return await task.result;
      } finally {
        if (pending === task) pending = null;
      }
    }

    function renew(data) {
      const left = Date.parse(data.membership_expires_at) - Date.parse(data.server_now);
      if (!Number.isFinite(left) || left > 10 * 60000 || Date.now() < retryAfter || pending) return;
      retryAfter = Date.now() + 60000;
      // Keep accepting taps and polling while a silent refresh is in flight.
      void check();
    }

    function reset() {
      pending = null;
      retryAfter = 0;
    }
    return { check, renew, reset };
  };
})();
