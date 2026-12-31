(() => {
  "use strict";

  const site = "https://playtriviarush.com";
  const callback = site + "/discord-return.html";
  const flowKey = "trivia.discord.flow", replyKey = "trivia.discord.return";
  const maxAge = 10 * 60 * 1000;
  const text = {
    session:"Your player changed. Start again from Account.",
    email:"Finish verifying your email before linking Discord.",
    discord:"Discord could not verify this request. Start again from Account.",
    conflict:"That Discord account is already linked. Sign out and continue with Discord to use its original player. Both profiles stay separate.",
    account:"This account already has a link or a pending privacy request. Check Privacy & safety.",
    expired:"This request has expired. Start again from Account.",
    reauth:"Check your current Trivia Rush password and try again.",
    storage:"Allow temporary site storage to continue with Discord.",
    unavailable:"Discord sign-in is unavailable just now. Try again or sign in with email."
  };

  function random() { return crypto.getRandomValues(new Uint8Array(32)); }
  function encode(bytes) {
    return btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
  }
  function read(key) {
    try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; }
  }
  function remove(key) {
    try { sessionStorage.removeItem(key); } catch { /* A blocked store cannot start a flow. */ }
  }
  const fail = kind => { throw new Error(kind); };

  function create({state, client, url, apikey, account, open, status, refresh, emailMode, signedIn, busy}) {
    if (window.top !== window || ![site,"https://triviarush.cameron-brown00.workers.dev"].includes(location.origin)) return;
    const $ = id => document.getElementById("webDiscord"+id);
    const start = $("Start"), panel = $("Panel"), confirm = $("Confirm"), cancel = $("Cancel");
    const password = $("Password"), paste = $("Return"), error = $("Error");
    let channel;
    try { if (window.BroadcastChannel) channel = new BroadcastChannel("trivia.discord"); }
    catch { /* The isolated return page also supports a manual handoff. */ }
    let flow, preview, mode = "", working = false;
    const eligible = () => {
      const user = state.user;
      if (!user || state.recoveryMode) return "";
      if (user.is_anonymous === true) return "login";
      return user.email && state.profile?.id === user.id && !state.discordIdentity &&
        !/@triviarush\.internal$/i.test(user.email) ? "link" : "";
    };
    const current = item => item && item === flow && item.player === state.user?.id && !state.recoveryMode;
    function sync() {
      const intent = eligible();
      $("").hidden = !mode && (!intent || (intent === "link" && !document.querySelector("#accountSetupForm").hidden));
      start.hidden = $("Hint").hidden = !!mode;
      start.querySelector("span").textContent = intent === "link" ? "Link Discord" : "Continue with Discord";
      $("Hint").textContent = intent === "link" ?
        "Use this player in Discord too. Your email login stays active." :
        "Already play in Discord? Bring back your existing player. To link an email account, sign in with email first.";
    }
    function lock(on) {
      working = on;
      busy(on);
      password.disabled = paste.disabled = confirm.disabled = cancel.disabled = on;
      $("Form").setAttribute("aria-busy",String(on));
    }
    function reset() {
      if (flow?.state && read(flowKey)?.state === flow.state) remove(flowKey);
      flow = preview = null;
      mode = "";
      password.value = paste.value = "";
      error.hidden = panel.hidden = true;
      account.classList.remove("web-discord-active");
      if (working) lock(false);
      sync();
    }
    function show(next, title, detail, button) {
      mode = next;
      open();
      account.classList.add("web-discord-active");
      panel.hidden = false;
      $("Title").textContent = title;
      $("Text").textContent = detail;
      $("PasswordLabel").hidden = next !== "link";
      $("ReturnLabel").hidden = next !== "waiting";
      password.required = next === "link";
      paste.required = next === "waiting";
      error.hidden = true;
      confirm.textContent = button || "";
      confirm.hidden = !button;
      cancel.textContent = next === "create" ? "Use my email account instead" : "Cancel";
      sync();
      $("Title").focus({preventScroll:true});
      panel.scrollIntoView?.({block:"nearest"});
    }
    function problem(kind) {
      const message = text[kind] || text.unavailable;
      if (kind === "reauth" && mode === "link") {
        error.textContent = message;
        error.hidden = false;
        password.focus();
      } else {
        reset();
        open();
        status(message,true);
        document.getElementById("accountStatus")?.scrollIntoView?.({block:"nearest"});
      }
    }
    async function request(item, operation, token) {
      if (!current(item)) fail("session");
      const response = await fetch(url+"/functions/v1/discord-web-auth",{
        method:"POST",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(25000),
        headers:{"Content-Type":"application/json",apikey,Authorization:"Bearer "+token},
        body:JSON.stringify({...operation,intent:item.intent,player:item.player})
      });
      const data = await response.json();
      if (!response.ok) fail(Object.hasOwn(text,data.error) ? data.error : "unavailable");
      return data;
    }
    async function complete(item, result) {
      if (!current(item)) return;
      if (result.linked === true && item.intent === "link") {
        state.discordIdentity = {username:preview.identity.username,display_name:preview.identity.display};
        reset();
        refresh();
        status("Discord linked. You can now use either sign-in for this player.");
      } else if (result.token_hash && item.intent === "login") {
        // Supabase can dispatch SIGNED_IN before verifyOtp resolves.
        const {data,error} = await client.auth.verifyOtp({token_hash:result.token_hash,type:"magiclink"});
        if (error || !data.user?.id || data.user.is_anonymous) fail("expired");
        if (current(item) || state.user?.id === data.user.id) {
          reset();
          await signedIn(data.user);
        }
      } else fail("unavailable");
    }
    async function exchange(reply) {
      const item = flow;
      if (!current(item) || reply?.state !== item.state || Date.now()-item.started > maxAge) {
        problem("expired");
        return;
      }
      remove(flowKey);
      if (reply.code === null) { reset();open();status("Discord cancelled. Your player is unchanged.");return; }
      show("exchange","Checking Discord…","Verifying your player with Trivia Rush.");
      lock(true);
      try {
        const {data:{session}} = await client.auth.getSession();
        if (session?.user?.id !== item.player) fail("session");
        const data = await request(item,{action:"exchange",code:reply.code,verifier:item.verifier},session.access_token);
        if (!current(item)) return;
        if (data.token_hash) { await complete(item,data);return; }
        const link = item.intent === "link";
        if (!data.ticket || !data.identity?.username || data.confirmation !== (link?"link":"create")) fail("unavailable");
        preview = {ticket:data.ticket,identity:data.identity};
        const name = "@"+data.identity.username;
        const player = state.profile?.display_name+" #"+String(state.profile?.account_number).padStart(4,"0");
        if (link) {
          show("link","Link "+name+"?", "Anyone who can sign in as "+name+" will be able to use "+player+
            ". Confirm your Trivia Rush password to keep this player, progress and email login.","Link Discord to this player");
        } else {
          show("create","New to Trivia Rush?",name+" has no linked player. Create a separate player or sign in with email first to link existing progress. Guest results stay separate.","Create a Discord player");
        }
      } catch(e) { if (current(item)) problem(e.message); }
      finally { if (current(item) && working) lock(false); }
    }

    async function begin() {
      if (working || flow || !eligible()) return;
      const item = flow = {intent:eligible(),player:state.user.id,started:Date.now()};
      lock(true);
      try {
        item.state = Array.from(random(),b=>b.toString(16).padStart(2,"0")).join("");
        item.verifier = encode(random());
        const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(item.verifier));
        if (!current(item)) return;
        try { sessionStorage.setItem(flowKey,JSON.stringify(item)); }
        catch { fail("storage"); }
        const address = new URL("https://discord.com/oauth2/authorize");
        address.search = new URLSearchParams({response_type:"code",client_id:"1527828246291550268",
          scope:"identify",redirect_uri:callback,state:item.state,prompt:"consent",
          code_challenge:encode(new Uint8Array(bytes)),code_challenge_method:"S256"}).toString();
        show("waiting","Finish with Discord","Approve in Discord. If your browser shows a return code, paste it here. Only use a code from the request you just started.","Continue");
        lock(false);
        location.assign(address.href);
      } catch(e) { if (current(item)) problem(e.message); }
    }

    async function submit(e) {
      e.preventDefault();
      const item = flow;
      if (working || !current(item)) return;
      if (mode === "waiting") {
        let reply;
        try {
          const code = paste.value.trim();
          if (code.startsWith("TR1.")) reply = JSON.parse(atob(code.slice(4)));
        } catch { /* Show a local validation error. */ }
        paste.value = "";
        if (reply?.state !== item.state || !/^[\w.~-]{8,512}$/.test(reply?.code || "")) {
          error.textContent = "Use the private return code from this sign-in attempt.";
          error.hidden = false;
          return;
        }
        await exchange(reply);
        return;
      }
      if (!preview || !["link","create"].includes(mode)) return;
      lock(true);
      let check;
      try {
        const {data:{session}} = await client.auth.getSession();
        if (!current(item) || session?.user?.id !== item.player) fail("session");
        let token = session.access_token;
        if (item.intent === "link") {
          // Authenticate directly with Supabase. The game server never gets a password.
          check = window.supabase.createClient(url,apikey,{auth:{
            persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:"trivia-link-"+item.state
          }});
          const secret = password.value;
          password.value = "";
          const verified = await check.auth.signInWithPassword({email:session.user.email,password:secret});
          if (verified.error || verified.data.user?.id !== item.player || !verified.data.session) fail("reauth");
          token = verified.data.session.access_token;
        }
        await complete(item,await request(item,{action:"confirm",...preview},token));
      } catch(e) { if (current(item)) { lock(false);problem(e.message); } }
      finally {
        if (current(item) && working) lock(false);
        if (check) void check.auth.signOut({scope:"local"}).catch(()=>{});
      }
    }

    function resume() {
      const reply = read(replyKey), saved = read(flowKey);
      remove(replyKey);
      if (!saved) return false;
      if (!saved.state || saved.player !== state.user?.id || saved.intent !== eligible() ||
          Date.now()-saved.started > maxAge || state.recoveryMode) {
        remove(flowKey);
        if (reply && !state.recoveryMode) problem("session");
        return false;
      }
      flow = saved;
      if (reply) void exchange(reply);
      else show("waiting","Finish with Discord","If Discord opened in a different window, paste your return code here. Otherwise cancel and start again.","Continue");
      return true;
    }
    if (channel) channel.onmessage = ({data}) => {
      if (mode !== "waiting" || working || !data?.code || data?.state !== flow?.state) return;
      channel.postMessage({received:data.state});
      void exchange(data);
    };
    start.addEventListener("click",begin);
    $("Form").addEventListener("submit",submit);
    cancel.addEventListener("click",()=>{
      const email = mode === "create";
      reset();
      if (email) emailMode();
      status("Nothing was linked. Your player is unchanged.");
    });
    account.addEventListener("close",()=>{ if (flow && !working) reset(); });
    account.addEventListener("cancel",event=>{ if (working) event.preventDefault(); });
    window.addEventListener("pageshow",event=>{
      if (event.persisted && flow && !read(flowKey)) reset();
    });
    return {sync,reset,resume,get working(){return working;}};
  }
  window.TriviaWebDiscord = {create};
})();
