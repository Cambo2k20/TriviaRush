(() => {
  "use strict";
  const actions = ["pick", "answer", "play", "watch", "start", "back", "mode", "suggest", "lock", "again", "withdraw"];
  const labels = ["A", "B", "C"];
  const el = (tag, style, text) => {
    const node = document.createElement(tag);
    if (style) node.className = style;
    if (text != null) node.textContent = text;
    return node;
  };
  function button(title, kind, style = "party-subtle", index) {
    const item = el("button", style, title);
    item.type = "button";
    item.dataset.party = kind;
    if (index != null) item.dataset.pick = index;
    return item;
  }
  const seconds = ms => (ms / 1000).toFixed(2) + "s";
  const player = (data, id) => data.players.find(p => p.seat === id);
  const name = p => p?.handle ? "@" + p.handle : p?.name || "Player";
  const playing = data => data.players.filter(p => p.playing);
  const inGame = data => data && !["lobby","final"].includes(data.phase);
  const climb = window.createClimbPanel({el,button,labels,name,player,playing});
  const points = n => n.toLocaleString("en-GB")+" pts";

  function soloStats(stats, expanded) {
    const panel=el("details","pr-solo-stats");
    panel.open=expanded;
    panel.append(el("summary","","My solo stats"));
    const grid=el("div","pc-grid");
    const card=(label,mode,rows)=>{
      const box=el("section","pc-metric"+(mode==="climb"?" coop":""));
      const result=stats[mode];
      box.append(el("span","",label));
      if (!result) {
        box.append(el("strong","","No runs yet"),el("small","","Finish a solo game to set your best."));
      } else {
        box.append(el("strong","",points(result.best)),el("small","",mode==="climb"?"Best prize":"High score"));
        const list=el("dl");
        for (const [key,value] of [["Games",result.games],["Average",points(result.average)],...rows(result)]) {
          list.append(el("dt","",key),el("dd","",value));
        }
        box.append(list);
      }
      grid.append(box);
    };
    card("Party Rush","rush",r=>[["Correct",r.hits+" / "+(9*r.games)],["Accuracy",r.accuracy+"%"],["Best streak",r.streak]]);
    card("The Climb","climb",c=>[["Highest step",c.cleared+" / 12"],["Summits",c.summits],["Banked",c.banked]]);
    if(Object.hasOwn(stats,"give_or_take"))card("Give or Take","give_or_take",g=>[["Locked in",g.submitted+" / "+(5*g.games)],["Exact",g.exact],["Bullseyes",g.bullseyes]]);
    panel.append(grid,el("small","","Only you · Solo games in this server. Unanswered questions count towards accuracy."));
    return panel;
  }

  function sessionStandings(d, expanded) {
    const panel = el("details", "pr-session");
    panel.open = expanded;
    const title = el("summary", "", "Session standings");
    const table = el("table");
    table.setAttribute("aria-label", "Party Rush in this Activity");
    const labels = table.createTHead().insertRow();
    for (const text of ["Player", "Wins", "Games", "Accuracy", "Best streak"]) {
      const heading = el("th", "", text);
      heading.scope = "col";
      labels.append(heading);
    }
    const body = table.createTBody();
    for (const score of d.session) {
      const member = player(d,score.seat);
      if (!member) continue;
      const row = body.insertRow();
      const alias = el("th", "", member.name);
      alias.scope = "row";
      if (score.seat===d.me) {
        row.className = "self";
        alias.append(el("small", "", "You"));
      }
      if (member.title) alias.append(el("small","pr-title",member.title));
      row.append(alias);
      for (const n of [score.wins, score.games, score.accuracy+"%", score.best]) row.insertCell().textContent=n;
    }
    panel.append(title,table,el("small","","Party Rush in this Activity only. Accuracy includes unanswered questions."));
    return panel;
  }

  function finalActions(d,me,host,body) {
    const vote = d.rematch;
    const bar = el("div", "pr-actions pr-rematch");
    if (d.solo && me.playing) {
      bar.append(button("Play again","again","pr-primary"));
    } else if (vote && me.playing && vote.total>=2) {
      const action = button(vote.mine ? "Cancel rematch" : "Play again",
        vote.mine ? "withdraw" : "again", vote.mine ? "party-subtle pr-opted" : "pr-primary");
      action.append(el("span", "pr-ready", vote.ready+" / "+vote.total+" ready"));
      action.setAttribute("aria-describedby","rematchHint");
      bar.append(action);
    }
    if (host) bar.append(button("Back to lobby","back",bar.childElementCount ? "party-subtle" : "pr-primary"));
    if (bar.childElementCount) body.append(bar);
    if (d.solo && me.playing) return;
    const hint = el("small","pr-rematch-hint",
      vote && me.playing && vote.total>=2 ? "Starts when every connected player is ready." :
        me.playing ? "Returning to the lobby together." : "Watching · Join the next game in the lobby.");
    hint.id="rematchHint";
    hint.setAttribute("role","status");
    body.append(hint);
  }

  // Explain the server's placement. Older 15-question games used total points.
  function explainResult(players) {
    const first=players.find(p=>p.rank===1);
    if (first?.rounds_won==null) return "";
    const others=players.filter(p=>p!==first);
    if (others.some(p=>p.rank===1)) return "First place is shared because rounds won and total points are tied.";
    const tied=others.some(p=>p.rounds_won===first.rounds_won);
    const result=others.length===1 ? "The match ended "+first.rounds_won+"–"+others[0].rounds_won+" on rounds." :
      "The player with the most round wins takes the match.";
    const reason=tied ? "Total points broke the tie on rounds won." :
      result+" Total points only break ties.";
    const bonuses=others.some(p=>(p.hits<first.hits && p.score>first.score) || (p.hits>first.hits && p.score<first.score));
    return reason+(bonuses ? " Speed and streak bonuses can give a higher score for fewer correct answers." : "");
  }

  // Build both the live and saved summaries from numeric results alone.
  // Never copy rendered roster text, private identities, prompts or answers.
  function resultControl({mode,players,questions=15,outcome,cleared,points,solo}) {
    const self=players.find(p=>p.you);
    if (!self) return document.createDocumentFragment();
    let text;
    if (mode==="climb") {
      const finish={summit:"Summit reached",bank:"Banked",miss:"Missed",timeout:"Time ran out"}[outcome];
      text="Trivia Rush · The Climb"+(solo?" · Solo":"")+"\n"+finish+" · "+cleared+"/12 cleared · "+points.toLocaleString("en-GB")+" pts";
    } else if (solo) {
      text="Trivia Rush · Party Rush · Solo\n"+self.hits+"/"+questions+" correct · "+self.score.toLocaleString("en-GB")+" pts";
    } else {
      const shared=players.some(p=>!p.you && p.rank===self.rank);
      const rank=(shared?"Tied for #":"#")+self.rank+" of "+players.length;
      const wins=self.rounds_won==null?"":self.rounds_won+(self.rounds_won===1?" round":" rounds")+" won · ";
      text="Trivia Rush · Party Rush\n"+rank+" · "+wins+self.hits+"/"+questions+" correct · "+self.score.toLocaleString("en-GB")+" pts";
    }
    const group=el("div","pr-copy");
    const copy=el("button","party-subtle","Copy result");
    copy.type="button";
    const status=el("small");
    status.setAttribute("role","status");
    const field=el("textarea");
    field.readOnly=true;
    field.hidden=true;
    field.setAttribute("aria-label","Result to copy");
    copy.addEventListener("click",async()=>{
      copy.disabled=true;
      try {
        await navigator.clipboard.writeText(text);
        field.hidden=true;
        status.textContent="Copied without names or answers.";
      } catch {
        if (!group.isConnected) return;
        field.value=text;
        field.hidden=false;
        status.textContent="Copy the selected text to share your result.";
        field.focus();
        field.select();
      } finally { copy.disabled=false; }
    });
    group.append(copy,status,field);
    return group;
  }

  function awards(players, questions) {
    const panel = el("div", "pr-awards");
    function award(title, value, units, lower = false) {
      const list = players.filter(p => Number.isFinite(value(p)));
      if (!list.length) return;
      const best = (lower ? Math.min : Math.max)(...list.map(value));
      if (best === 0 && !lower && units !== "s") return;
      const winners = list.filter(p => value(p) === best);
      const box = el("div", "pr-award");
      box.append(el("small", "", title), el("strong", "", winners.map(name).join(", ")),
        el("span", "", units === "s" ? seconds(best) : best.toLocaleString("en-GB") + (best===1 && units===" places" ? " place" : units)));
      panel.append(box);
    }
    award("Champion", p => p.rank===1 ? p.score : null, " pts");
    award("Quick Draw", p => p.stats.quick, "s", true);
    award("Mastermind", p => p.hits, " / "+questions);
    award("On Fire", p => p.stats.best, " in a row");
    award("Eventually", p => p.stats.slow, "s");
    award("Confidently Wrong", p => p.stats.wrong, "s", true);
    award("Comeback King", p => p.stats.climb, " places");
    return panel;
  }

  window.createPartyRush = function ({ getContext, shop, admit, request, history, collection, competition, partyRankings, social, onDuel, notify, verify, mastery }) {
    const $ = id => document.getElementById("party" + id);
    const dialog = $("Dialog"), stage = $("Stage"), list = $("Players");
    if (!dialog) return;
    const membership = window.createServerMembership({ getContext, verify });
    const standings = window.createPartyCompetition({el,button,seconds,soloStats});
    const roster = window.createPartySocial({el,name,list,dialog});
    const narrow = window.matchMedia?.("(max-width: 710px)");
    const mobileResults = window.matchMedia?.("(max-width: 759px), (max-height: 500px) and (pointer: coarse)");
    const compactLobby = d => d.phase === "lobby" && !!narrow?.matches;
    const entries = new Map();
    let current = null;

    const rooms = admit && window.createPrivateParty?.({ getContext, admit, enter: room => {
      // Keep the server seat until admission succeeds. A start invalidates
      // the code dialog, including any reply still on its way.
      if (current) {
        if (!switchable(current) || current.room) return;
        reset();
      }
      open(room);
    }});
    const roomButton = $("RoomSwitch");
    function switchable(s) {
      return live(s) && !s.pending && !s.socialBusy && (!s.data || s.data.phase === "lobby");
    }
    function updateRoomButton(s) {
      if (!roomButton) return;
      roomButton.hidden = !rooms?.eligible() || !available() || (!!s.data && s.data.phase!=="lobby");
      roomButton.textContent = s.room ? "Server lobby" : "Party code";
      roomButton.setAttribute("aria-label",s.room ? "Leave private party and join server lobby" : "Create or join a private party with a code");
    }
    roomButton?.addEventListener("click", () => {
      if (!current || !switchable(current)) return;
      if (!current.room) return rooms.open(true);
      reset();
      open();
    });

    // Admission and the lobby share the site shell. Keep match play modal
    // so the underlying mode controls cannot interrupt a live game.
    const shell = document.querySelector(".app-shell");
    const home = dialog.parentNode;
    const head = dialog.querySelector(".party-head");
    const sound = head.querySelector("[data-audio-settings]");
    const lounge = head.querySelector("[data-lounge]");
    const voice = head.querySelector("[data-voice-host]");
    const pageOpen = () => dialog.classList.contains("party-page");
    function setPage(enabled) {
      if (enabled === pageOpen()) return;
      if (dialog.open) dialog.close();
      dialog.classList.toggle("party-page", enabled);
      document.body.classList.toggle("party-page-active", enabled);
      if (enabled) {
        shell.querySelector("footer").before(dialog);
        $("Audio").append(lounge, voice);
        voice.textContent = "Leda host";
        dialog.open = true;
        $("Leave").focus({preventScroll:true});
        shell.scrollTop = document.body.scrollTop = 0;
      } else {
        sound.before(voice, lounge);
        voice.textContent = "Leda";
        $("Share").replaceChildren();
        home.append(dialog);
        if (current) dialog.showModal();
      }
      document.dispatchEvent(new Event("trivia-rush:party-page"));
    }

    // On phones the dock is a sibling of the shell.
    document.addEventListener("click", event => {
      if (!current || !pageOpen()) return;
      const link = event.target.closest(".mode-nav-button, .brand, #homeButton, #leaderboardButton");
      if (!link || link === $("ModeButton")) return;
      if (current?.socialBusy || current?.pending) {
        event.stopPropagation();
        event.preventDefault();
        return;
      }
      reset();
    }, true);

    function available() {
      const { sdk, user } = getContext();
      return Boolean(sdk?.guildId && sdk.instanceId && user?.id && !user.is_anonymous);
    }
    function refreshEntries() {
      const enabled = available();
      const modeButton = $("ModeButton");
      if (modeButton) {
        const web = !enabled && Boolean(rooms?.available());
        modeButton.hidden = !enabled && !web;
        modeButton.toggleAttribute("data-private",web);
        modeButton.setAttribute("aria-controls",web ? "privateParty" : "partyDialog");
      }
      if (!entries.size && !enabled) return;
      document.querySelectorAll("[data-party-fallback-anchor]").forEach(anchor => {
        if (!entries.has(anchor)) {
          const link = button("", "join", "daily-entry party-entry");
          const copy = el("span");
          copy.append(el("strong", "", "Discord party"), el("small", "", "Party Rush, The Climb or Give or Take"));
          link.append(el("span", "daily-entry-icon", "ϟ"), copy, el("span", "", "›"));
          link.addEventListener("click", () => open());
          entries.set(anchor, link);
        }
        const link = entries.get(anchor);
        if (link.nextElementSibling !== anchor || !link.parentNode) anchor.before(link);
        link.hidden = !enabled;
      });
    }
    const live = s => {
      const { sdk, user } = getContext();
      return current === s && dialog.open && s.user === user?.id &&
        (s.room ? !!rooms.eligible() : s.guild === sdk?.guildId && s.instance === sdk?.instanceId);
    };
    function estimatesReady() {
      try {
        return window.R6?.estimateReady?.()===true && typeof window.R6.show==="function" &&
          typeof window.R6.hide==="function" && typeof window.R6.clock==="function";
      } catch { return false; }
    }
    const params = (s, action, choice) => ({
      p_guild: s.guild, p_instance: s.instance, p_client: s.client,
      p_action: "v2:"+action, p_step: s.data?.step ?? null,
      // Join and view have no game choice. Older servers ignore this field.
      p_pick: (action==="join" || action==="view") && estimatesReady() ? -701 : choice ?? null
    });

    function message(text, retry) {
      const panel = $("Notice");
      panel.hidden = !text;
      panel.replaceChildren();
      if (text) panel.append(el("span", "", text));
      if (retry) panel.append(button(retry, "retry"));
    }
    function reset(leave = true) {
      try { window.R6?.reset?.(); } catch { closeEstimateStage(); }
      window.TriviaRushVoice?.stop("party");
      const s = current;
      current = null;
      window.RushProfiles?.closeLobby();
      shop?.endLobby();
      membership.reset();
      rooms?.reset();
      if (s) {
        clearTimeout(s.poll);
        clearInterval(s.timer);
        if (s.listen) {
          Promise.resolve(s.sdk.unsubscribe?.("ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE", s.listen)).catch(() => {});
        }
        if (leave && getContext().user?.id === s.user && s.data) {
          void Promise.resolve(request(params(s, "leave"))).catch(() => {});
        }
      }
      if (dialog.open) dialog.close();
      setPage(false);
      roster.reset();
      list.replaceChildren();
      stage.replaceChildren();
      $("Ladder").replaceChildren();
      $("Exit").hidden = true;
      message("");
      refreshEntries();
      if (s) window.TriviaRushAudio?.screen();
    }
    function open(room = null) {
      refreshEntries();
      if (dialog.open || !(room ? rooms?.eligible() : available())) return;
      dialog.setAttribute("aria-label",room ? "Private party" : "Discord party");
      const { sdk, user } = getContext();
      const s = current = {
        sdk, room, user: user.id, guild: room?.scope ?? sdk.guildId, instance: room ? "private" : sdk.instanceId, client: crypto.randomUUID(),
        data: null, serial: 0, previewVersion: 0, pending: false, failures: 0, faces: new Map(), rosterKey: "", stageKey: ""
      };
      dialog.dataset.phase = "joining";
      if (roomButton) roomButton.hidden=true;
      $("Standings").hidden = true;
      $("Connection").textContent = "Connecting";
      $("Leave").textContent = "Other modes";
      stage.replaceChildren(el("small","pr-kicker",s.room ? "PRIVATE PARTY" : "DISCORD PARTY"), el("h2","","Joining the lobby…"),
        el("p","",s.room ? "Connecting to your private party…" : "Discord may ask you to confirm your server membership."));
      s.sharedPage = document.body.matches(".trivia-page-active.rush-global-player-active.shared-mode-navigation-ready");
      if (s.sharedPage) {
        setPage(true);
        $("Leave").textContent = "Leave party";
      } else dialog.showModal();
      window.TriviaRushAudio?.enter("party");
      s.timer = setInterval(() => tick(s), 90);
      void send(s, "join");
      if (!room) watchParticipants(s);
    }

    // The SDK supplies avatar images locally. A handle is shown only if the
    // player enabled sharing. Discord credentials and IDs never go in a link.
    function watchParticipants(s) {
      const update = async ({ participants }) => {
        if (!live(s) || !Array.isArray(participants)) return;
        if (s.data?.phase === "lobby" && !s.pending) queue(s, 100);
        if (!crypto.subtle) return;
        const faces = new Map();
        for (const p of participants) {
          if (!/^[0-9]{1,20}$/.test(p.id) || !/^(a_)?[0-9a-f]{32}$/.test(p.avatar)) continue;
          const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s.instance + ":" + p.id));
          const key = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
          faces.set(key, "https://cdn.discordapp.com/avatars/" + p.id + "/" + p.avatar + ".png?size=64");
        }
        if (!live(s)) return;
        s.faces = faces;
        s.rosterKey = "";
        if (s.data) drawRoster(s);
      };
      s.listen = payload => { void update(payload).catch(() => {}); };
      const get = s.sdk.commands.getActivityInstanceConnectedParticipants || s.sdk.commands.getInstanceConnectedParticipants;
      // Presence hints only. Auth, seats, scoring and host transfer are server-owned.
      if (get) Promise.resolve().then(() => get.call(s.sdk.commands)).then(s.listen).catch(() => {});
      if (s.sdk.subscribe) Promise.resolve().then(() => live(s) &&
        s.sdk.subscribe("ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE", s.listen)).catch(() => {});
    }

    function drawRoster(s) {
      const d = s.data, lobby = d.phase === "lobby", reveal = d.phase === "reveal";
      const ranked = ["standings", "final"].includes(d.phase);
      const rows = d.players;
      const titledLobby = lobby && rows.some(p => p.title);
      const best=d.solo_stats?.[d.mode || "rush"];
      const key = JSON.stringify([d.phase,d.host,rows,d.picker,d.number,d.climb?.suggestions,d.climb?.points,d.solo,best?.best,
        compactLobby(d),lobby && d.next_picker,lobby && d.mode]);
      if (key === s.rosterKey) return;
      s.rosterKey = key;
      const old = new Map([...list.children].map(item => [item.dataset.seat, item.getBoundingClientRect().top]));
      $("Standings").hidden = false;
      $("Ladder").hidden = !d.climb;
      if (d.climb) climb.ladder($("Ladder"),d);
      $("ListTitle").textContent = lobby ? "Players" : reveal ? "Everyone’s answers" : "Standings";
      const connected = playing(d).filter(p => p.online);
      $("Count").textContent = lobby ? rows.filter(p => p.ready).length + (compactLobby(d) ? " ready" : " / 16") :
        d.phase === "question" ? connected.filter(p => p.locked).length + " / " + connected.length + " in" :
        playing(d).length + " playing";
      const inviteFriends = document.getElementById("partyFriendPicker");
      if (inviteFriends) inviteFriends.hidden = !lobby || !rooms?.eligible();
      $("Invite").hidden = !lobby || !!s.room || !s.sdk.commands.openInviteDialog;
      if (d.climb) {
        $("ListTitle").textContent = "Your team";
        $("Count").textContent = connected.length+" playing";
      }
      if (d.solo) {
        $("ListTitle").textContent = d.climb ? "Climber" : "Score";
        $("Count").textContent = best ? "Best · "+points(best.best) : "Solo";
      }
      const items = rows.map(p => {
        const item = el("li", "party-row" + (p.seat===d.me ? " self" : "") + (p.online ? "" : " away"));
        item.dataset.seat = p.seat;
        let icon;
        if (lobby || d.climb || d.solo) {
          icon = el("span", "pr-avatar", Array.from(name(p).replace(/^@/,"")).slice(0,2).join("").toUpperCase());
          icon.setAttribute("aria-hidden","true");
          icon.dataset.colour = String(p.seat%4);
          if (s.faces.has(p.avatar_key)) {
            const img = el("img");
            img.alt = "";
            img.referrerPolicy = "no-referrer";
            img.onerror = () => img.remove();
            img.src = s.faces.get(p.avatar_key);
            icon.append(img);
          }
          item.append(icon);
        } else {
          item.append(el("span","pr-rank",p.playing ? "#" + p.rank : "–"));
        }
        const copy = el("div","pr-row-copy");
        const alias = el("strong","",name(p));
        if (p.seat===d.me) alias.append(el("span","pr-you"," (you)"));

        const style=lobby?p.cosmetics:p.matchLook;
        if(style){
          // Keep the numeric rank in competitive play, even with a portrait equipped.
          if(!icon&&style.portrait){
            icon=el("span","pr-avatar rushRankFace");
            icon.setAttribute("aria-hidden","true");
            item.firstElementChild.prepend(icon);
          }
          window.RushCosmetics?.applyRow(alias,icon||document.createElement("span"),style);
        }
        if (lobby && p.online && p.seat !== d.me && p.friend) {
          window.RushProfiles?.bind(copy, {
            name:name(p), origin:"party",
            party:{guild:s.guild, instance:s.instance, client:s.client, step:d.step, seat:p.seat},
            allowed:()=> live(s) && s.data?.phase==="lobby" && !!player(s.data,p.seat)?.online,
            challenge:()=>openChallenge(s,p)
          });
        }
        copy.append(alias);
        if ((lobby || ranked) && p.title) copy.append(el("small","pr-title",p.title));
        let info = lobby ? "Global Lv " + p.level + (p.seat===d.host ? " · Host" : "") :
          !p.playing ? "Watching" : !p.online ? (p.left ? "Left" : "Reconnecting") : p.hits + " correct";
        if (p.playing && p.online && reveal) info = p.choice == null ? "Time out" :
          labels[p.choice] + " · " + seconds(p.ms) + (p.fastest ? " · Fastest" : "");
        if (p.playing && p.online && d.phase==="question" && p.locked) info = "Locked in";
        if (ranked && p.movement) info += " · " + (p.movement>0 ? "▲ " : "▼ ") + Math.abs(p.movement);
        if (d.climb && p.playing && p.online) info = d.solo ? "Step "+d.number+" of 12" : p.seat===d.picker ? "Captain" : "Teammate";
        if (d.solo && !d.climb && p.playing && p.online && !reveal) info=p.hits+" / 9 correct · Streak "+p.streak;
        const detail = d.climb ? (d.phase!=="question" || p.playing && p.online ? labels[d.climb.suggestions[p.seat]] || "" : "") : lobby ?
          (!p.online ? "Reconnecting" : p.ready ? "Playing" : "Watching") :
          p.playing ? (reveal ? "+" + p.points : p.score.toLocaleString()) : "";
        const value = el("b",d.climb || lobby && p.ready || reveal && p.points ? "pr-mint" : reveal && p.playing ? "pr-red" : "",detail);
        // Keep a two-line lobby row when a title occupies the second line.
        if (titledLobby) value.append(el("small","pr-level",info));
        else copy.append(el("small","",info));
        if (d.solo && p.playing && !d.climb) value.textContent=points(p.score);
        if (d.best_of_three && p.playing && !lobby && !d.climb && !d.solo) {
          value.classList.add("pr-rounds");
          value.textContent=p.rounds_won+(p.rounds_won===1?" round":" rounds");
          value.append(el("small","",ranked?p.score.toLocaleString()+" pts":
            (reveal?"+"+p.points+" · ":"")+p.round_score.toLocaleString()+" this round"));
        }
        item.append(copy,value);
        if (lobby && p.seat!==d.me && p.online && p.friend) {
          item.append(...roster.controls(p,kind=>void submitSocial(s,kind,p.seat),()=>openChallenge(s,p)));
        }
        return item;
      });
      if (compactLobby(d)) roster.preview(d,items);
      roster.replaceRows(items);
      if (reveal && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        for (const row of items) {
          const delta = old.get(row.dataset.seat) - row.getBoundingClientRect().top;
          if (delta) row.animate?.([{transform:"translateY("+delta+"px)"},{transform:"translateY(0)"}],{duration:380,easing:"ease-out"});
        }
      }
    }

    function onClimbControl(data, active) {
      return data?.climb && data.phase==="question" &&
        stage.contains(active) && active.matches("button[data-party]");
    }

    function drawStage(s, previous) {
      const d = s.data, me = player(d,d.me), host = d.host === d.me;
      const players = playing(d);
      const round = Math.ceil(d.number/3);
      const ready = d.players.filter(p=>p.ready).length;
      const phase = d.phase;
      const mobile = compactLobby(d);
      const earlyVote=phase==="final" && !!mobileResults?.matches;
      const soloStart=phase==="lobby" && ready===1 && me.ready;
      const best=d.solo_stats?.[d.mode || "rush"];
      // Keep the live roster and polling while browsing. A new game always
      // takes over the stage, even if a panel request is still in flight.
      if (phase==="lobby" && s.panel) {
        if (s.panel!=="challenge" || player(d,s.target)?.online) return;
        message("That player left the lobby.");
        s.stageKey="";
      }
      s.panel=null;
      const key = JSON.stringify([d.step,d.host,mobile,earlyVote,phase==="lobby" && name(player(d,d.host)),
        d.mine,ready,me.ready,d.picker,player(d,d.picker)?.name,
        d.mode,d.votes,d.vote,d.invite,d.climb?.suggestions,phase==="lobby" && estimatesReady(),
        // Keep the displayed card in sync with narration even on a same-step refresh.
        phase==="question" && [d.question.prompt,d.question.options,d.climb?.removed],
        // A presence-only poll can change the Climb tally without changing any stored picks.
        d.climb && phase==="question" && players.filter(p=>p.online).map(p=>p.seat),s.confirm,d.rematch,d.next_picker,d.solo,d.solo_stats,
        d.reward,d.category_xp,d.coin_preview,d.achievements,
        player(d,d.next_picker)?.name,d.session?.map(row=>[row, player(d,row.seat)?.name, player(d,row.seat)?.title]),
        phase==="standings" && players.slice(0,3).map(p=>[name(p),p.title])]);
      if (s.stageKey === key) return;
      s.stageKey = key;
      const active = document.activeElement;
      const focus = active === document.body ? s.pendingFocus : active?.dataset;
      const climbControl = onClimbControl(previous,active);
      s.pendingFocus = null;
      const rosterFocus = $("Standings").contains(active);
      const keepLobby = phase==="lobby" && !!stage.querySelector(".pr-lobby");
      const rulesOpen = keepLobby && !!stage.querySelector(".pr-rules[open]");
      const rulesFocused = active?.matches(".pr-rules summary");
      const scroll = dialog.scrollTop;
      const shopFocused = document.activeElement?.matches(".shop-entry");
      const sessionOpen = dialog.dataset.phase===phase && !!stage.querySelector(".pr-session[open]");
      const sessionFocused = document.activeElement?.matches(".pr-session summary");
      const masteryOpen = dialog.dataset.phase===phase && !!stage.querySelector(".pr-mastery[open]");
      const masteryFocused = document.activeElement?.matches(".pr-mastery summary");
      const soloOpen = dialog.dataset.phase===phase && !!stage.querySelector(".pr-solo-stats[open]");
      const soloFocused = document.activeElement?.matches(".pr-solo-stats summary");
      dialog.dataset.phase = phase;
      dialog.dataset.mode = d.mode || "rush";
      $("Leave").textContent = inGame(d) ? "Leave" : pageOpen() ? "Leave party" : "Other modes";
      const header = el("div","pr-meta");
      const kicker = el("span","pr-kicker",phase==="lobby" ? (soloStart?"SOLO · ":"UP NEXT · ")+(d.mode==="climb"?"THE CLIMB":"PARTY RUSH") : d.climb ?
        (phase==="final" ? "THE CLIMB" : "THE CLIMB · "+d.number+" / 12") :
          phase==="final" ? "FINAL RESULTS" : "ROUND " + round + (d.best_of_three?" / 3":" / 5"));
      header.append(kicker);
      if (d.solo) kicker.textContent="SOLO · "+kicker.textContent;
      const historyButton = phase==="lobby" && button("Party history","history","party-subtle pr-history-open");
      if (phase==="lobby") {
        const entry = !pageOpen() && shop?.lobbyEntry();
        if (entry) header.append(entry);
        if (!mobile && !s.room) header.append(historyButton);
      }
      const body = el("div","pr-body");
      const title = text => body.append(el("h2","",text));
      const note = text => body.append(el("p","",text));
      let tiedNames;
      if (d.deadline) {
        const clock = el("span","pr-time");
        clock.setAttribute("role","timer");
        header.append(clock);
      }
      if (d.climb) {
        climb.render(s,body);
      } else if (phase === "lobby") {
        const coop = d.mode==="climb";
        body.classList.add("pr-lobby");
        const invite = d.invite && roster.invitation(d.invite,()=>void submitSocial(s,"join",null,{p_code:d.invite.code}));
        if (invite && !mobile) body.append(invite);
        const heading = soloStart ? "Choose a game" : mobile && !me.ready ? "Party lobby" : "Vote for a game";
        if (mobile) {
          header.classList.add("pr-lobby-head");
          header.prepend(el("h2","",heading));
        } else title(heading);
        const modes = el("div","pr-modes");
        for (const [i,label] of ["Party Rush","The Climb"].entries()) {
          const count = d.votes?.[i] || 0;
          const mode = button("","mode","pr-mode",i);
          mode.disabled = !me.ready;
          const chosen=soloStart ? d.mode!=="give_or_take" && Number(coop)===i : d.vote===i;
          mode.setAttribute("aria-pressed",String(chosen));
          const mark = el("span","pr-mark");
          mark.setAttribute("aria-hidden","true");
          const upNext = mobile && !soloStart && d.mode!=="give_or_take" && Number(coop)===i;
          mode.append(mark,el("small","",upNext ? "UP NEXT" : i ? (soloStart?"LADDER":"CO-OP") : "VERSUS"),el("b","",label),
            el("span","pr-votes",soloStart ? (chosen?"✓ Selected":i?"12 steps":"High score") :
              (d.vote===i?"✓ You · ":"")+count+(count===1?" vote":" votes")));
          modes.append(mode);
        }
        body.append(modes);
        const opener = player(d,d.next_picker);
        if (mobile) {
          const facts = coop ? "12 steps · "+climb.lifelineCount+" lifelines · 45s each" :
            soloStart ? "3 rounds · 9 questions · 15s each" : "Best of 3 · 3 per round · 15s each";
          body.append(el("p","pr-brief",facts));
          if (soloStart && best) body.append(el("small","pr-best","Your best · "+points(best.best)));
        } else {
          if (soloStart) note((coop ? "Climb all 12 steps alone or bank your points." :
            "Pick three categories and chase your high score.")+
            (best ? " Your best · "+points(best.best) : " Invite friends to play together."));
          else note(coop ? "Reach 100,000 together. Suggest an answer, then let your captain lock it in." :
            "Best of three. Win two rounds. "+(opener ?
              (d.next_picker===d.me ? "You pick" : opener.name+" picks")+" the first category." :
              "Take turns picking categories."));
          const stats = el("div","pr-facts");
          const facts = coop ? [["12","questions"],[climb.lifelineCount,"lifelines"],["45s","per question"]] :
            soloStart ? [["3","rounds"],["9","questions"],["15s","per question"]] :
            [["3","rounds max"],["3","questions per round"],["15s","per question"]];
          for (const [number,unit] of facts) {
            const group = el("div");
            group.append(el("b","",number),el("small","",unit));
            stats.append(group);
          }
          body.append(stats);
        }
        const bar = el("div","pr-actions");
        if (host && me.ready) {
          const start = button("Start "+(coop?"The Climb":"Party Rush")+(soloStart?" solo":mobile?"":" · "+ready+" players"),
            "start","pr-primary",coop?1:0);
          bar.append(start);
        } else {
          bar.append(el("strong","pr-hint",me.ready ? "Waiting for "+name(player(d,d.host))+" to start" : "You’re watching"));
        }
        const toggle = button(me.ready ? "Sit out" : ready>=16 ? "Party full" : "Join game",me.ready?"watch":"play",
          mobile && !me.ready && ready<16 ? "pr-primary" : "party-subtle");
        toggle.disabled = !me.ready && ready>=16;
        bar.append(toggle);
        body.append(bar);
        if (invite && mobile) body.append(invite);
        if (!coop && d.mode!=="give_or_take" && !soloStart) {
          const info=el("p","pr-ranked-note");
          info.append(el("strong","",ready>=3?"Weekly rankings":"Casual Party Rush"),
            document.createTextNode(ready>=3?" · Global and Friends can show your name and look.":" · Global and Friends need 3 active players."));
          body.append(info);
        }
        if (s.room) {
          const code = s.room.code.match(/.{4}/g).join(" ");
          const copy = button("Copy code", "copy-code", "party-subtle");
          const line = el("div","pr-private");
          line.append(el("span","private-code",code),copy);
          if (pageOpen()) {
            // Keep the focused copy button and its confirmation across polls.
            if (!$("Share").childElementCount) {
              $("Share").append(el("h3","","Party code"),line);
              if (navigator.share) line.append(button("Invite","share-code","party-subtle"));
            }
          } else body.prepend(line);
        } else body.append(standings.entry(s.lastWin));
        const rules = el("details","pr-rules");
        rules.open = rulesOpen;
        rules.append(el("summary","","How to play"));
        if (!estimatesReady() && document.getElementById("numeric")) {
          rules.append(el("p","","Give or Take hasn’t loaded. Reopen Trivia Rush to try again."));
        }
        if (soloStart) rules.append(el("p","",coop ?
          "Choose an answer and lock it in. At zero your selection counts. Bank your prize or keep climbing. A miss drops you to your last checkpoint, 100 at step 4 or 2,000 at step 8." :
          "You pick every category. Each round goes from easy to medium to hard. Earn 100 points for a correct answer, up to 100 for speed and 50 for every third hit in a streak. Play all nine questions."),
          el("p","",s.room ? "Friends can watch and play in the next lobby." : "Solo games count towards your own stats in this server. Friends who join can watch and play in the next lobby."));
        else rules.append(el("p","","The mode with the most votes wins. Among tied leaders, the host’s pick comes first, then Party Rush, then the pick of the earliest player to join who voted for a leader. With no votes, Party Rush starts."),el("p","",coop ?
          "The captain rotates each question. Only the captain can bank points or spend a shared lifeline. A miss drops you to the last checkpoint, 100 after question 4 or 2,000 after question 8. At zero, the captain’s selection counts, then the leading team choice. An unresolved tie or no answer counts as a miss." :
          "When all connected players answer or time runs out, everyone sees the results. Earn 100 for a correct answer, up to 100 for speed, 25 for fastest correct and 50 for every third hit in a streak. No points for a miss or timeout."));
        if (!coop && !soloStart) rules.append(el("p","","Each round goes from easy to medium to hard. Most points in a round wins it. Tied rounds award no win. After three rounds, total points break a tie on rounds won. Equal totals share the result. Picks rotate across games. Players who haven’t picked go first, then whoever picked least recently."));
        if (!coop && !soloStart) rules.append(el("p","","Global and Friends count the first three eligible games with the same active group each UTC day. At least three players must each answer half the questions and stay to the finish. A winner must qualify and score. Ranked aliases and equipped looks appear in weekly standings. Party codes and room details stay private."));
        if (!s.room) rules.append(el("p","","To avoid repeats, both modes remember when this server last saw each question."));
        if (!s.room) rules.append(el("p","","Verified server members can see Party Rush standings and winners under game aliases. The Climb shows a team record without names. Only participants can open a full result."));
        const more = el("div","pr-more");
        if (mobile && !s.room) more.append(historyButton);
        if (d.solo_stats) more.append(soloStats(d.solo_stats,soloOpen));
        if (d.session?.length) more.append(sessionStandings(d,sessionOpen));
        more.append(rules);
        body.append(more);
      } else if (phase==="pick") {
        const canPick = d.picker === d.me;
        title(canPick ? "Your pick!" : d.picker ? name(player(d,d.picker))+" is picking" : "Picking a category");
        note("Easy, medium, then hard. If time runs out, the game picks for you.");
        const stack = el("div","pr-options");
        d.categories.forEach((cat,i) => {
          const b = button("", "pick","pr-option",i);
          b.append(el("span","pr-key",labels[i]),el("span","",cat.label));
          b.disabled = !canPick;
          stack.append(b);
        });
        body.append(stack);
      } else if (phase==="ready") {
        title(d.category);
        note(me.playing ? "Get ready for three questions." : "You’re watching. Join in next game.");
        body.append(el("div","pr-countdown"));
      } else if (phase==="question" || phase==="reveal") {
        const show = phase==="reveal", q=d.question;
        const mine = show ? me.choice : d.mine;
        const difficulty={easy:"Easy",medium:"Medium",hard:"Hard"}[q.difficulty];
        body.append(el("div","pr-topic",d.category+" · Question "+(d.best_of_three?((d.number-1)%3+1)+" of 3":d.number+" of 15")+
          (difficulty?" · "+difficulty:"")));
        title(q.prompt);
        const stack = el("div","pr-options");
        q.options.forEach((option,i) => {
          const selected = mine===i, right = show && option===q.answer;
          const style = right ? " right" : selected ? (show?" wrong":" selected") : "";
          const b = button("", "answer", "pr-option"+style, i);
          b.disabled = show || !me.playing || mine!=null;
          b.append(el("span","pr-key",right ? "✓" : show && selected ? "✕" : labels[i]),el("span","",option));
          if (selected) b.append(el("small","","You"));
          stack.append(b);
        });
        body.append(stack);
        const feedback = !me.playing ? "Watching · You can play next game" : show ?
          me.points ? "+"+me.points+" points"+(me.fastest?" · Fastest correct":"")+(me.streak%3===0?" · Streak bonus":"")
          : mine==null?"Time’s up":"Incorrect" : mine!=null ? "Locked in · Waiting for the others" : "Pick one answer";
        const status = el("p",show && me.points ? "pr-mint" : "",feedback);
        status.setAttribute("role","status");
        body.append(status);
      } else if (d.solo) {
        const runner=players[0];
        title(phase==="final" ? (best?.record?"New high score!":"Run complete") : "Round "+round+" complete");
        body.append(el("div","cl-score",points(runner.score)));
        if (phase==="final") note(runner.hits+"/9 correct · Best streak "+runner.stats.best);
        else note(points(runner.round_score)+" this round · "+runner.hits+"/"+d.number+" correct so far");
        if (phase!=="final") note("Next up · Round "+(round+1));
      } else if (phase==="standings") {
        const winner=players.find(p=>p.won_round);
        title(!d.best_of_three ? "Round "+round+" complete" : !winner ? "Round "+round+" drawn" :
          (winner.seat===d.me?"You":name(winner))+" won round "+round+"!");
        const leaders=players.filter(p=>p.rank===1);
        note(d.best_of_three ? (winner?winner.round_score.toLocaleString()+" points this round":"No round win awarded") :
          leaders.length>1 ? "Tied for first · "+leaders.map(name).join(", ") : name(leaders[0])+" leads the party");
        const top = el("ol","pr-top");
        for (const p of players.slice(0,3)) {
          const row=el("li");
          const alias=el("strong","",name(p));
          if (p.title) alias.append(el("small","pr-title",p.title));
          row.append(el("b","","#"+p.rank),alias,el("span","",
            (d.best_of_three?p.rounds_won+(p.rounds_won===1?" round":" rounds")+" · ":"")+p.score.toLocaleString()+" pts"));
          top.append(row);
        }
        body.append(top);
        note("Next up · Round "+(round+1));
      } else {
        const winners=players.filter(p=>p.rank===1);
        title(winners.length>1?"It’s a tie!": winners[0]?.seat===d.me ? "You win!" : name(winners[0])+" wins!");
        const won=winners[0]?.rounds_won;
        const names=winners.map(name).join(", ");
        if (earlyVote && winners.length>2) tiedNames=names;
        note((tiedNames ? winners.length+" winners" : names)+" · "+(d.best_of_three ? won+(won===1?" round":" rounds")+" won · ":"")+
          (winners[0]?.score ?? 0).toLocaleString()+" points");
        if (!earlyVote && d.best_of_three) note(explainResult(players));
      }
      if (phase==="final") {
        const c=d.climb;
        if (d.solo && best && (c || !best.record)) note((best.record?"New personal best":"Personal best")+" · "+points(best.best));
        // Keep the vote in the same place as private results arrive or expand.
        if (earlyVote) {
          finalActions(d,me,host,body);
          if (tiedNames) note(tiedNames);
          if (!c && !d.solo && d.best_of_three) note(explainResult(players));
        }
        if (me.playing && d.reward && window.renderRushReward) {
          const receipt=el("div","wallet-result");
          receipt.setAttribute("role","status");
          window.renderRushReward(receipt,d.reward);
          body.append(receipt);
        }
        if (me.playing && d.category_xp) {
          window.TriviaRushCategoryProgressionUI?.appendPartyResult?.(body,d.category_xp,d.step);
          if (masteryOpen) body.querySelector(".pr-mastery")?.setAttribute("open","");
        }
        if (!earlyVote) finalActions(d,me,host,body);
        if (!c && !d.solo && me.playing && d.mode==="rush" && partyRankings) {
          if (s.rankingStep!==d.step) {
            s.rankingStep=d.step;
            s.rankingPanel=partyRankings(d.step,standings.weekly,!!s.room);
          }
          if (s.rankingPanel) body.append(s.rankingPanel);
        }
        const credited = d.category_xp?.status === "credited" ? d.category_xp.categories : null;
        const newBadges = credited?.some(row => row.unlocked_titles?.length);
        if (me.playing && (d.achievements || newBadges) && mastery?.renderResult) {
          // Keep an expanded goal board and outstanding equip request through rematch votes.
          const key = JSON.stringify([d.step,d.achievements]);
          let slot = stage.querySelector(".achievement-result");
          if (!slot || s.achievementKey !== key) {
            slot = el("div","achievement-result");
            mastery.renderResult(slot,d.achievements,d.step,credited);
          } else if (newBadges) {
            window.TriviaRushAchievements?.mastered(slot,d.step,credited);
          }
          s.achievementKey = key;
          if (!slot.hidden || newBadges) body.append(slot);
        }
        if (me.playing) body.append(resultControl({
          mode:c?"climb":"rush",players:players.map(p=>({...p,you:p.seat===d.me})),questions:d.number,
          outcome:c?.result,cleared:c?.result==="summit"?12:d.number-1,points:c?.points,solo:d.solo
        }));
        if (d.session?.length) body.append(sessionStandings(d,sessionOpen));
        if (d.solo && d.solo_stats) body.append(soloStats(d.solo_stats,soloOpen));
        if (!c && !d.solo) body.append(awards(players,d.number));
      }
      if(phase==="lobby" && estimatesReady()) window.addEstimateVote?.(d,header,body,mobile);
      if (phase==="lobby" && pageOpen() && !soloStart) {
        const pick = d.mode==="give_or_take" ? 2 : d.mode==="climb" ? 1 : 0;
        const leading = body.querySelector('.pr-mode[data-pick="'+pick+'"]');
        if (leading) {
          leading.dataset.leading = "";
          leading.querySelector("small").textContent = "UP NEXT";
        }
      }
      stage.replaceChildren(header,body);
      if(phase==="lobby") {
        window.R6?.lobby?.(d);
        if(s.shortage)showEstimateShortage(s);
      }
      roster.place(mobile);
      if (rosterFocus) active.focus({preventScroll:true});
      if (rulesFocused) stage.querySelector(".pr-rules summary")?.focus({preventScroll:true});
      if (me && !me.playing && inGame(d)) kicker.textContent += " · SPECTATING";
      if (shopFocused) stage.querySelector(".shop-entry")?.focus({preventScroll:true});
      if (sessionFocused) stage.querySelector(".pr-session summary")?.focus({preventScroll:true});
      if (active?.closest(".achievement-result") && active.isConnected) active.focus({preventScroll:true});
      if (masteryFocused) stage.querySelector(".pr-mastery summary")?.focus({preventScroll:true});
      if (soloFocused) stage.querySelector(".pr-solo-stats summary")?.focus({preventScroll:true});
      const matchingButton = () => [...stage.querySelectorAll("button")].find(
        btn=>btn.dataset.party===focus.party && btn.dataset.pick===focus.pick);
      if (climbControl) {
        // accept() clears confirmations on handover and focuses the stage on
        // a new step. Even a swap at the same prize has a new step token.
        if (previous.step===d.step && $("Exit").hidden) {
          const sameTurn = d.climb && phase==="question" && previous.number===d.number &&
            previous.picker===d.picker && previous.me===d.me && me.playing &&
            (focus.party==="suggest" || d.picker===d.me);
          const sameDecision = !s.confirm || (s.confirm==="bank"
            ? previous.climb.points===d.climb?.points
            : !d.climb?.used.includes(s.confirm));
          const next = sameTurn && sameDecision && !active.disabled && matchingButton();
          (next && !next.disabled && s.end>performance.now() ? next : stage).focus({preventScroll:true});
        }
      } else if (focus?.party && (actions.includes(focus.party) || ["history","competition"].includes(focus.party))) {
        const next=["again","withdraw"].includes(focus.party) ? stage.querySelector(".pr-ready")?.parentElement : matchingButton();
        if (next && !next.disabled) next.focus({preventScroll:true});
      }
      if (keepLobby) dialog.scrollTop = scroll;
    }

    function tick(s) {
      if (!live(s)) {
        if (current===s) reset(false);
        return;
      }
      if (s.estimateProblem) return;
      if(s.data?.estimation){
        try {
          if (!estimatesReady()) throw Error("Stage unavailable");
          window.R6.clock();
        } catch { pauseEstimates(s); }
        return;
      }
      if (!s.data?.deadline) return;
      const remaining = Math.max(0,s.end-performance.now());
      if (!remaining) {
        window.TriviaRushVoice?.stop("party");
        if (onClimbControl(s.data,document.activeElement)) stage.focus({preventScroll:true});
      }
      const n = Math.ceil(remaining/1000);
      window.TriviaRushAudio?.partyClock(s.data, n);
      const clock = stage.querySelector(".pr-time");
      if (!clock) return;
      const label = (s.data.phase==="final" ? "Lobby in " : "") + n+"s";
      if (clock.textContent !== label) clock.textContent = label;
      clock.classList.toggle("urgent",n<=4 && ["pick","question"].includes(s.data.phase));
      const count = stage.querySelector(".pr-countdown");
      if (count && count.textContent!==String(n)) count.textContent = n ? String(n) : "Go!";
      if (!remaining) buttonsToLock(s).forEach(b=>{b.disabled=true;});
    }
    function queue(s, delay) {
      if (s.estimateProblem) return;
      clearTimeout(s.poll);
      s.poll = setTimeout(() => { if (live(s) && !s.pending) void send(s, s.data?"view":"join"); },delay);
    }

    function closeEstimateStage() {
      for (const id of ["inspect","quit","numeric"]) {
        const panel=document.getElementById(id);
        if (panel?.open && !document.getElementById("show")?.dataset.daily) panel.close();
      }
    }

    function pauseEstimates(s) {
      if (!live(s)) return;
      clearTimeout(s.poll);
      // Invalidate an overlapping view and replace the modal independently of
      // the failed renderer. Never retransmit an estimate or a rematch vote.
      ++s.serial;
      s.pending=false;
      const failure=s.estimateProblem??={attempt:0};
      try { window.R6?.hide?.(); } catch { /* the shell owns recovery */ }
      closeEstimateStage();
      s.stageKey="";s.rosterKey="";s.confirm=null;
      $("Connection").textContent="Paused";
      $("Exit").hidden=true;
      $("Standings").hidden=true;
      stage.replaceChildren(el("h2","","Give or Take paused"),
        el("p","","The game screen couldn’t load. The server clock is still running. Retry or reopen Trivia Rush."));
      list.replaceChildren();
      const delay=[1000,2000,4000][failure.attempt++];
      message(delay ? "Checking for the game screen…" : "Automatic retries stopped.", "Retry");
      if (delay) s.poll=setTimeout(()=>retryEstimates(s),delay);
    }

    function retryEstimates(s) {
      if (!s.estimateProblem || !live(s) || s.pending) return;
      clearTimeout(s.poll);
      if (!estimatesReady()) return pauseEstimates(s);
      void send(s,s.data?"view":"join",null,false,true);
    }

    function accept(s,data,latency) {
      const previous = s.data;
      if (["lobby","final"].includes(previous?.phase) && data.phase !== previous.phase) window.RushProfiles?.closeLobby();
      if (data.phase !== "lobby" && document.getElementById("privateParty")?.open) rooms?.reset();
      if (previous?.phase === "lobby" && data.phase !== "lobby") {
        shop?.endLobby();
        roster.reset();
      }
      const different = s.data?.step !== data.step;
      if (different || s.data?.picker!==data.picker) s.confirm=null;
      s.data=data;
      updateRoomButton(s);
      window.RushProfiles?.sync();
      if (different || (data.phase==="lobby" && data.mode!=="give_or_take")) s.shortage=false;
      s.needsConsent=false;
      if (!s.room) membership.renew(data);
      s.failures=0;

      const end=performance.now()+Date.parse(data.deadline)-Date.parse(data.server_now)-Math.min(400,latency/2);
      const sameDeadline=!different&&previous?.deadline===data.deadline&&Number.isFinite(s.end);
      s.end=sameDeadline?Math.min(s.end,end):end;
      $("Connection").textContent = "Connected";
      if (!$("Exit").hidden) explainExit(data);
      message("");
      if (different) {
        s.lastWin=null;
        s.nextPreview=0;
      }
      setPage(data.phase === "lobby" && s.sharedPage);
      if(data.estimation || data.phase?.startsWith("estimate_")){
        try {
          if (!data.estimation || !estimatesReady()) return pauseEstimates(s);
          const next=window.R6.show(s,previous,(kind,pick)=>send(s,kind,pick));
          if (data.phase==="estimate_final") showEstimateShortage(s);
          if (!Number.isFinite(next) || next<=0) return pauseEstimates(s);
          s.estimateProblem=null;
          queue(s,next);
        } catch { pauseEstimates(s); }
        return;
      }
      s.estimateProblem=null;
      window.R6?.hide?.();
      if (data.phase==="lobby" && !estimatesReady() && document.getElementById("numeric")) {
        $("Connection").textContent="Reopen for Give or Take";
      }
      drawStage(s,previous);
      drawRoster(s);
      window.R6?.roster?.(data);
      window.TriviaRushAudio?.party(previous, data, player(data, data.me), s.end);
      if (data.phase === "question" && data.mine == null && (!data.deadline || s.end > performance.now())) {
        const { prompt, options } = data.question;
        const visible = options.filter((_, i) => !data.climb?.removed.includes(i));
        window.TriviaRushVoice?.show("party", data.number, prompt, visible);
      } else {
        window.TriviaRushVoice?.stop("party");
      }
      if (!s.room && data.phase==="lobby" && !s.panel && performance.now()>=s.nextPreview) {
        s.nextPreview=performance.now()+60000;
        void refreshWinner(s,data.step);
      }
      if (different) {
        dialog.scrollTop = 0;
        if (!inGame(data)) $("Exit").hidden = true;
        if ($("Exit").hidden) stage.focus({preventScroll:true});
      }
      tick(s);
      // The last answer can trigger a one-second Rush reveal between regular polls.
      const waitingForReveal = data.phase==="question" && !data.climb &&
        (data.mine!=null || !player(data,data.me)?.playing);
      const delay = waitingForReveal ? 400 : data.phase==="lobby" ? 1600 : data.phase==="pick" ? 750 :
        ["question","final"].includes(data.phase) ? 1100 : 2600;
      // Aim the next read at the common server deadline, independent of the
      // last regular poll. The database decides whether time has elapsed.
      queue(s, data.deadline ? Math.min(delay,Math.max(65,s.end-performance.now()+12)) : delay);
    }

    // Votes and the final countdown share a lock. The reused title card owns its save state.
    function buttonsToLock(s) {
      return stage.querySelectorAll(s.data?.phase === "final" ? "button[data-party]" : "button");
    }

    // Reservations are temporary. Keep the normal ballot and rematch controls
    // usable, and never resubmit a start in the background.
    function showEstimateShortage(s) {
      const final=s.data?.phase==="estimate_final";
      const notice=document.getElementById("estimateShortage");
      const target=final ? document.querySelector("#show .gt-rematch") : stage.querySelector(".pr-actions");
      if (!s.shortage || !target) {
        notice?.remove();
        return;
      }
      if (notice?.parentNode===target.parentNode) return;
      notice?.remove();
      const hint=el("p",final?"gt-shortage":"pr-brief", "Give or Take needs five free questions. Other games may have reserved them. "+
        (final ? (s.data.host===s.data.me?"Try again or go back to the lobby to pick another game.":"Try again or choose another game when the lobby reopens.") :
          "Choose another game or try again in a moment."));
      hint.id="estimateShortage";
      hint.setAttribute("role","status");
      target.before(hint);
      if (!final) {
        const start=target.querySelector('[data-party="start"]');
        if (start) start.textContent="Try Give or Take again";
      }
    }
    async function send(s, kind, choice, interactive=false, recovery=false) {
      if (!live(s) || s.pending || (s.estimateProblem && !recovery)) return;
      if (["answer","suggest","lock","swap","bank"].includes(kind)) window.TriviaRushVoice?.stop("party");
      if (kind === "answer" || kind === "lock") {
        window.TriviaRushAudio?.partyLock?.();
        window.TriviaRushAudio?.cue(kind === "lock" ? "captain-lock" : "lock");
      }
      clearTimeout(s.poll);
      let start = performance.now();
      const serial = ++s.serial;
      const fresh = () => live(s) && s.serial === serial;
      s.pending = kind!=="view" || recovery;
      if (s.pending && !s.data?.estimation) {
        if (["lobby","final"].includes(s.data?.phase)) s.pendingFocus = document.activeElement?.dataset;
        buttonsToLock(s).forEach(b=>{if (!b.closest("#partyStandings")) b.disabled=true;});
        s.stageKey="";
        if (kind==="answer") {
          stage.querySelectorAll(".pr-option")[choice]?.classList.add("selected");
          stage.querySelector("[role=status]").textContent="Locking in…";
        }
      }
      let verifying=false;
      try {
        const original = params(s,kind,choice);
        let response = await request(original);
        if (!fresh()) return;
        if (!s.room && response?.error?.code==="PT403") {
          verifying=true;
          s.pending=true;
          $("Connection").textContent = "Verifying";
          message("Checking Discord server membership…");
          const verified = await membership.check(interactive);
          if (!fresh()) return;
          if (!verified) throw new Error("Membership required");
          verifying=false;
          // PT403 rejected the action before processing it. Keep its original
          // step and client so a late retry cannot act on the next question.
          start = performance.now();
          response = await request(original);
          if (!fresh()) return;
        }
        if (response?.error) throw response.error;
        if (!response?.data?.step || !player(response.data,response.data.me)) throw new Error("No seat");
        accept(s,response.data,performance.now()-start);
      } catch (error) {
        if (!fresh()) return;
        const code=error?.code;
        if (code==="PT409" && error.message==="Five distinct estimates are unavailable" &&
            ["start","solo","again"].includes(kind) && s.data) {
          s.shortage=true;
          s.failures=0;
          $("Connection").textContent="Connected";
          if (s.data.phase==="lobby") {
            drawStage(s);
            drawRoster(s);
          } else showEstimateShortage(s);
          queue(s,1600);
          return;
        }
        if (code==="PT410" && error.message?.includes("Give or Take")) {
          if (!s.data?.estimation) s.data=null;
          return pauseEstimates(s);
        }
        if (recovery && !verifying && !["PT403","PT410","PT423","22023"].includes(code)) {
          return pauseEstimates(s);
        }
        if(s.data?.estimation) {
          try { window.R6?.interrupted?.(); } catch { return pauseEstimates(s); }
        }
        if (verifying || ["PT403","PT410","PT423","22023"].includes(code)) {
          s.estimateProblem=null;
          window.TriviaRushVoice?.stop("party");
          window.TriviaRushAudio?.enter("party");
          shop?.endLobby();
          try { window.R6?.hide?.(); } catch { closeEstimateStage(); }
          s.data=null;
          updateRoomButton(s);
          s.panel=null;
          s.stageKey="";
          s.rosterKey="";
          $("Share").replaceChildren();
          $("Connection").textContent = "Paused";
          roster.reset();
          stage.replaceChildren(el("small","pr-kicker",s.room ? "PRIVATE PARTY" : "DISCORD PARTY"),el("h2","","Party Rush"));
          list.replaceChildren();
          $("Standings").hidden=true;
          $("Exit").hidden=true;
          $("Leave").textContent="Other modes";
          if (s.room) {
            message(code==="PT410" ? "Your seat changed. Rejoin from Party." : "Private party unavailable. Return to Party to try another code.");
            return;
          }
          message(code==="PT423" ? "You can’t join this party with your current block settings." :
            code==="PT410" ? "This session ended or you joined from another device." :
            "Verify your Discord server membership to join this party.", verifying || code==="PT403" ? "Verify and join" : "Rejoin party");
          s.needsConsent=verifying || code==="PT403";
          return;
        }
        $("Connection").textContent = "Reconnecting";
        if (!s.data) stage.replaceChildren(el("h2","","Party Rush"));
        message(code==="PT409" ? "The party changed. Refreshing your place…" :
          "Connection interrupted. Checking what the server saved…", "Retry");
        queue(s,code==="PT409" ? 240 : Math.min(5000,650 * 2**Math.min(3,s.failures++)));
      } finally {
        if (fresh()) s.pending=false;
      }
    }

    async function refreshWinner(s,step) {
      // The lobby can start immediately. Never wait for stats inside a poll.
      const preview=++s.previewVersion;
      try {
        const {data,error}=await competition({p_guild:s.guild,p_lobby_only:true});
        if (!live(s) || s.data?.step!==step || s.previewVersion!==preview || error) return;
        s.lastWin=data?.last_win;
        standings.updateEntry(stage,s.lastWin);
      } catch { /* The full view has its own retry button. */ }
    }
    function openChallenge(s,p) {
      if (!live(s) || s.data?.phase!=="lobby" || s.pending || !player(s.data,p.seat)?.online) return;
      s.panel="challenge";
      s.target=p.seat;
      roster.place(false);
      roster.open(stage,p,()=>closePanel(s),(kind,options)=>void submitSocial(s,kind,p.seat,options));
    }
    async function submitSocial(s,kind,seat,options={}) {
      if (!live(s) || s.data?.phase!=="lobby" || s.pending) return;
      // Invalidate an older lobby poll before sending a seat-scoped action.
      ++s.serial;
      clearTimeout(s.poll);
      s.pending=s.socialBusy=true;
      const controls=dialog.querySelectorAll("#partyStage button:enabled,#partyStage select:enabled,#partyPlayers button:enabled");
      controls.forEach(b=>{b.disabled=true;});
      message("Checking with the server…");
      try {
        const {data,error}=await social({p_guild:s.guild,p_instance:s.instance,p_client:s.client,
          p_step:s.data.step,p_action:kind,p_seat:seat,...options});
        if (!live(s)) return;
        if (error) throw error;
        if (data?.match_id) {
          reset(false);
          onDuel(data,kind);
          return;
        }
        if (!data?.friend) throw new Error();
        const target=player(s.data,seat);
        if (target) target.friend=data.friend;
        drawRoster(s);
        if (kind==="add") notify?.("friend-request:"+seat);
        message(kind==="add"?"Friend request sent.":kind==="accept"?"You’re now friends.":"Request declined.");
      } catch (error) {
        if (live(s)) message(error?.code==="PT409"||error?.code==="P0001" ? error.message :
          "Couldn’t confirm this action. Check your friends and challenges in Online.");
      } finally {
        controls.forEach(b=>{b.disabled=false;});
        s.pending=s.socialBusy=false;
        if (live(s)) queue(s,2200);
      }
    }
    function closePanel(s) {
      if (s.socialBusy || !live(s)) return;
      const target=s.panel;
      s.panel=null;
      s.stageKey="";
      drawStage(s);
      drawRoster(s);
      dialog.scrollTop=0;
      if (target==="challenge") list.querySelector('[data-seat="'+s.target+'"] .ps-toggle')?.focus();
      else stage.querySelector('[data-party="'+target+'"]')?.focus();
    }
    function openPanel(s,kind) {
      if (!live(s) || s.data?.phase!=="lobby" || s.pending) return;
      s.panel=kind;
      roster.place(false);
      const active=()=>live(s) && s.panel===kind;
      const close=()=>closePanel(s);
      const load=async()=>{
        const version=++s.previewVersion;
        const {data,error}=await competition({p_guild:s.guild,p_lobby_only:false});
        if (error || !data?.me) throw error || new Error("Unavailable");
        if (active() && s.previewVersion===version) s.lastWin=data.last_win;
        return {...data,solo_stats:s.data?.solo_stats};
      };
      if (kind==="competition") return standings.open({stage,active,close,load});
      window.openPartyHistory({guild:s.guild,
        stage, el, seconds, close, active, resultControl, explainResult, summary:standings.summary({active,load}),
        loadCollection:page=>collection({p_guild:s.guild,p_page:page}),
        load:before=>history({p_guild:s.guild,p_before:before})
      });
    }
    function explainExit(data) {
      $("Exit").querySelector("span").textContent =
        (data.solo ? "This ends your solo run." : "The party will keep playing.") +
        (data.coins_enabled ? " Leave now and you won’t earn coins for this game." : "");
    }
    function askLeave() {
      const s=current;
      if (!s) return;
      if (s.socialBusy) return;
      if (inGame(s.data) && player(s.data,s.data.me)?.playing) {
        explainExit(s.data);
        $("Exit").hidden=false;
        $("Exit").querySelector("button").focus();
      } else reset();
    }
    $("ModeButton")?.addEventListener("click", () => {
      if (document.documentElement.dataset.discordLayout !== "pip" && !document.querySelector("dialog[open]")) {
        if (available()) open(); else rooms?.open();
      }
    });
    $("Leave").addEventListener("click",askLeave);
    $("Details").addEventListener("click",()=>{
      if (current && live(current)) roster.toggle();
    });
    mobileResults?.addEventListener?.("change",()=>{
      const s = current;
      if (s && live(s) && s.data?.phase==="final" && !s.pending) drawStage(s);
    });
    narrow?.addEventListener?.("change",()=>{
      const s = current;
      if (!s || !live(s) || s.data?.phase!=="lobby" || s.panel || s.pending) return;
      drawStage(s);
      drawRoster(s);
    });
    // Repeated native dialog cancellations can become non-cancelable in Chrome.
    // Handle the panel shortcut before Escape can dismiss the whole party.
    dialog.addEventListener("keydown",e=>{
      if (e.key==="Escape" && (roster.dismiss(true) || roster.collapse())) {
        e.preventDefault();
        return;
      }
      if (e.key==="Escape" && pageOpen() && !e.repeat && !current?.panel && !current?.socialBusy) {
        e.preventDefault();
        askLeave();
        return;
      }
      if (e.key!=="Escape" || (!current?.panel && !e.repeat && !current?.socialBusy)) return;
      e.preventDefault();
      if (!e.repeat && current?.panel) closePanel(current);
    });
    dialog.addEventListener("cancel",e=>{
      e.preventDefault();
      if (roster.dismiss(true) || roster.collapse()) return;
      if (current?.panel) closePanel(current);
      else if (!$("Exit").hidden) $("Exit").hidden=true;
      else askLeave();
    });
    dialog.addEventListener("close",()=>{if (!dialog.open && current) reset();});
    dialog.addEventListener("click",event=>{
      const b=event.target.closest("button[data-party]");
      if (!b || b.disabled || !current) return;
      const kind=b.dataset.party;
      if (kind==="share-code" && current.room) {
        const s = current;
        navigator.share({text:"Join my Trivia Rush party with code " + s.room.code}).catch(error => {
          if (live(s) && error.name !== "AbortError") message("Copy the party code to invite friends.");
        });
        return;
      }
      if (kind==="copy-code" && current.room) {
        const s = current;
        navigator.clipboard?.writeText(s.room.code).then(() => {
          if (live(s) && b.isConnected) b.textContent = "Copied";
        }).catch(() => { if (live(s)) message("Select the party code to copy it."); });
        if (!navigator.clipboard) message("Select the party code to copy it.");
        return;
      }
      if (kind==="history" || kind==="competition") return openPanel(current,kind);
      if (kind==="stay") { $("Exit").hidden=true; stage.focus(); return; }
      if (kind==="leave") return reset();
      if (kind==="retry" && current.estimateProblem) return retryEstimates(current);
      if (kind==="retry") return void send(current,current.data?"view":"join",null,current.needsConsent);
      if (kind==="confirm" && current.confirm) {
        const action=current.confirm;
        current.confirm=null;
        return void send(current,action);
      }
      if (kind==="cancel" || climb.needsConfirmation(kind)) {
        const target=kind==="cancel"?current.confirm:"confirm";
        current.confirm=kind==="cancel"?null:kind;
        drawStage(current);
        const next=stage.querySelector('[data-party="'+target+'"]');
        next?.focus({preventScroll:true});
        next?.scrollIntoView?.({block:"nearest"});
        return;
      }
      if (actions.includes(kind)) {
        const solo=kind==="start" && current.data.players.filter(p=>p.ready).length===1;
        void send(current,solo?"solo":kind,b.dataset.pick==null?null:Number(b.dataset.pick));
      }
    });
    dialog.addEventListener("keydown",e=>{
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || !$("Exit").hidden || current?.confirm) return;
      const i = ["1","2","3","a","b","c"].indexOf(e.key.toLowerCase());
      if (i>=0) stage.querySelectorAll(".pr-option")[i%3]?.click();
    });
    $("Invite").addEventListener("click",async()=>{
      const s=current;
      if (!s) return;
      try { await s.sdk.commands.openInviteDialog(); }
      catch { if (live(s)) message("Friends can join from this Activity in Discord."); }
    });
    document.addEventListener("trivia-rush:estimates-ready",()=>{
      const s=current;
      if (!s || !live(s) || s.pending || !estimatesReady()) return;
      if (s.estimateProblem) retryEstimates(s);
      else if (s.data?.phase==="lobby") queue(s,100);
    });
    window.addEventListener("online",()=>{
      const s=current;
      if(s&&live(s)&&!s.pending&&!s.needsConsent&&(s.data||s.failures))queue(s,0);
    });
    document.addEventListener("visibilitychange",()=>{
      if (current && !document.hidden && current.data && !current.pending) queue(current,0);
    });
    // A reload or suspended Activity may reconnect. Only a deliberate exit
    // sends Leave, otherwise normal presence expiry marks the seat offline.
    window.addEventListener("pagehide",()=>reset(false));
    document.addEventListener("DOMContentLoaded",()=>setTimeout(refreshEntries,0),{once:true});
    // Never leave a lobby on a stale invitation response, or after a match starts.
    function friendLobby() {
      if (!current || !live(current) || current.data?.phase !== "lobby") return null;
      return { session: current.client, scope: current.room?.scope };
    }
    function exitFriendLobby(previous) {
      if (!previous) return !current;
      if (friendLobby()?.session !== previous.session || !switchable(current)) return false;
      reset();
      return true;
    }
    function enterFriendRoom(room, previous) {
      const id = rooms?.eligible();
      if (!id || !/^private:[0-9a-f-]{36}$/i.test(room.scope) || !/^[0-9A-F]{12}$/.test(room.code) ||
          !exitFriendLobby(previous)) return false;
      try { sessionStorage.setItem("tr.private." + id, room.code); } catch {}
      open(room);
      return current?.room === room;
    }
    return { open, reset, refreshEntries, friendLobby, exitFriendLobby, enterFriendRoom, isActive: () => Boolean(current) };
  };
})();
