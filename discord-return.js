// No analytics, game scripts, account tokens or third-party requests on this page.
(() => {
  "use strict";
  const params = new URLSearchParams(location.search);
  history.replaceState(null, "", "/discord-return.html");
  const state = params.get("state");
  const code = params.get("code");
  const denied = params.has("error");
  const valid = window.top === window && location.origin === "https://playtriviarush.com" &&
    params.getAll("state").length === 1 && /^[a-f0-9]{64}$/.test(state || "") &&
    (denied ? !params.has("code") : params.getAll("code").length === 1 && /^[a-zA-Z0-9._~-]{8,512}$/.test(code || ""));
  const result = { state, code:denied ? null : code };
  if (valid) {
    try {
      const flow = JSON.parse(sessionStorage.getItem("trivia.discord.flow"));
      if (flow?.state === state && flow.started > Date.now() - 600000) {
        sessionStorage.setItem("trivia.discord.return", JSON.stringify(result));
        location.replace("/");
        return;
      }
    } catch { /* A standalone app can have its own storage. */ }
  }
  addEventListener("DOMContentLoaded", () => {
    const $ = id => document.getElementById(id);
    const heading = $("returnHeading"), note = $("returnNote"), copy = $("returnCopy"), manual = $("returnManual");
    heading.textContent = denied ? "Discord cancelled" : "Return to your game";
    if (!valid || denied) {
      note.textContent = denied ? "Nothing was linked. Go back to the game to continue." :
        "This return link is incomplete or expired. Start again from Account.";
      return;
    }
    // Safari may have opened outside an installed app. The response can only
    // be redeemed with the original, unshared PKCE verifier in that app.
    note.textContent = "If your game is waiting, copy this private code and paste it into the Trivia Rush window where you started. Never send it to anyone.";
    const value = "TR1." + btoa(JSON.stringify(result));
    copy.hidden = false;
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(value);
        copy.textContent = "Copied · Return to the game";
      } catch {
        manual.hidden = false;
        manual.value = value;
        manual.focus();
        manual.select();
      }
    };
    const finish = () => {
      copy.hidden = manual.hidden = true;
      manual.value = "";
      heading.textContent = "Return to Trivia Rush";
      note.textContent = "Finish in the game window where you started.";
    };
    if (window.BroadcastChannel) {
      const channel = new BroadcastChannel("trivia.discord");
      channel.onmessage = ({data}) => {
        if (data?.received === state) { channel.close(); finish(); }
      };
      channel.postMessage(result);
    }
    setTimeout(finish, 300000);
  });
})();
