(() => {
  "use strict";

  const QUESTION_DELAY_MS = 850;
  const PUBLIC_GAME_URL = "https://playtriviarush.com/";
  const TIMER_CIRCUMFERENCE = 2 * Math.PI * 52;
  function isDiscordActivity() {
    return window.location.hostname.endsWith(".discordsays.com");
  }
  let discordSdk = null;

  // Discord embeds the game on a proxy host. Open the public documents
  // without passing along the Activity's launch or account parameters.
  if (isDiscordActivity()) {
    // Reveals and the post-game review are rendered after startup.
    document.addEventListener("click", async event => {
      const link = event.target.closest?.("#numeric a.gt-source");
      if (!link || link.protocol !== "https:" || !discordSdk?.commands?.openExternalLink) return;
      event.preventDefault();
      try {
        await discordSdk.commands.openExternalLink({ url: link.href });
      } catch {
        link.textContent = link.href;
      }
    });
    for (const link of document.querySelectorAll(".legal-links a")) {
      const url = new URL(link.getAttribute("href"), PUBLIC_GAME_URL);
      link.href = url.href;
      link.addEventListener("click", async (event) => {
        if (!discordSdk?.commands?.openExternalLink) return;
        event.preventDefault();
        try {
          await discordSdk.commands.openExternalLink({ url: url.href });
        } catch {
          // A client without external link support can still copy the URL.
          let hint = link.parentElement.querySelector("[role=status]");
          if (!hint) {
            hint = document.createElement("span");
            hint.setAttribute("role", "status");
            link.parentElement.append(hint);
          }
          hint.textContent = `Open in your browser — ${url.href}`;
        }
      });
    }
  }

  async function initDiscordSdk() {
    if (!isDiscordActivity()) {
      return;
    }

    const { DiscordSDK } = window.DiscordEmbeddedApp;
    const clientId = "1527828246291550268";
    discordSdk = new DiscordSDK(clientId);
    await withTimeout(discordSdk.ready(), 10000);
    window.__discordSdk = discordSdk;

    return resolveDiscordPlayer();
  }

  async function signInWithDiscord() {
    const { code } = await withTimeout(discordSdk.commands.authorize({
      client_id: "1527828246291550268",
      response_type: "code",
      state: "",
      prompt: "none",
      scope: ["identify"]
    }), 10000);

    const response = await fetch(`${SUPABASE_URL}/functions/v1/discord-auth`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_PUBLISHABLE_KEY
      },
      body: JSON.stringify({ code }),
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error(`Discord exchange failed (${response.status})`);
    const { token_hash } = await response.json();
    if (!token_hash) throw new Error("Missing Discord sign-in token");

    const { data, error } = await supabaseClient.auth.verifyOtp({ token_hash, type: "magiclink" });
    if (error) throw error;
    if (!data.session?.user?.id || data.session.user.is_anonymous !== false) {
      throw new Error("Discord sign-in did not return a permanent account");
    }
    return data.session.user;
  }

  async function resolveDiscordPlayer() {
    const dialog = document.querySelector("#discordSignInDialog");
    const retry = dialog.querySelector("#retryDiscordSignIn");
    const guest = dialog.querySelector("#continueDiscordGuest");
    const status = dialog.querySelector("[role=status]");
    dialog.addEventListener("cancel", (event) => event.preventDefault());
    let useGuest = false;
    while (true) {
      try {
        const user = useGuest ? await getBrowserPlayer(true) : await signInWithDiscord();
        if (dialog.open) dialog.close();
        return user;
      } catch {
        status.textContent = useGuest
          ? "Your guest session could not be opened. Please try again."
          : "Discord sign-in failed. If you play as a guest, your progress will be saved to a separate guest account.";
      }

      retry.disabled = guest.disabled = false;
      if (!dialog.open) dialog.showModal();
      const choice = await new Promise((resolve) => {
        dialog.addEventListener("click", function choose(event) {
          if (event.target !== retry && event.target !== guest) return;
          dialog.removeEventListener("click", choose);
          resolve(event.target);
        });
      });
      useGuest = choice === guest;
      retry.disabled = guest.disabled = true;
      status.textContent = useGuest ? "Opening your guest session…" : "Signing in with Discord…";
    }
  }

  const runtimeConfig = window.TRIVIA_RUSH_CONFIG;
  if (!runtimeConfig?.supabaseUrl || !runtimeConfig?.supabasePublishableKey) {
    throw new Error("Trivia Rush runtime configuration is missing");
  }
  const SUPABASE_URL = isDiscordActivity()
    ? `${window.location.origin}/supabase-api`
    : runtimeConfig.supabaseUrl;
  const SUPABASE_PUBLISHABLE_KEY = runtimeConfig.supabasePublishableKey;
  function discordAuthFetch(input, options) {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname.endsWith("/auth/v1/verify") || url.pathname.endsWith("/auth/v1/signup")) {
      // Abort the auth request itself so it cannot install a session after a retry.
      return fetch(input, { ...options, signal: AbortSignal.timeout(10000) });
    }
    return fetch(input, options);
  }
  const supabaseClient = window.supabase.createClient(
    SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY,
    isDiscordActivity() ? { global: { fetch: discordAuthFetch } } : undefined
  );
  const state = {
    categories: [],
    currentQuestion: null,
    questionIndex: 0,
    score: 0,
    streak: 0,
    bestStreak: 0,
    correct: 0,
    answered: 0,
    soloMisses: new Map(),
    remainingMs: 60 * 1000,
    durationSeconds: 60,
    runId: null,
    completedSessionId: null,
    serverEndsAtMs: 0,
    serverClockOffsetMs: 0,
    questionStartedAt: 0,
    timerStartedAt: 0,
    timerFrame: null,
    locked: false,
    starting: false,
    gameEnded: false,
    pendingQuestionTimer: null,
    soloStep: null,
    hostEnabled: false,
    recognition: null,
    voiceQuestion: null,
    listening: false,
    selectedCategory: "mixed",
    user: null,
    accountVersion: 0,
    discordIdentity: null,
    profile: null,
    scoreSaved: false,
    savingRunId: null,
    saveFailed: false,
    responseTimes: [],
    accountMode: "create",
    recoveryMode: false,
    authSubscription: null,
    leaderboardPeriod: "all",
    leaderboardCategory: "overall",
    leaderboardCategories: [],
    leaderboardReturnScreen: null,
    leaderboardRows: [],
    leaderboardRequestId: 0,
    homeRanksRequestId: 0,
    homeBest: null,
    roundBest: null,
    socialReturnScreen: null,
    activeDuelId: null,
    activeDuelCode: null,
    activeDuelFormat: "live",
    duelState: null,
    duelQuestion: null,
    duelLocked: true,
    duelPollTimer: null,
    duelTimerFrame: null,
    duelSubscription: null,
    duelServerOffsetMs: 0,
    duelRefreshPending: false,
    rematchSettings: null,
    duelLeaderboardFormat: "all",
    notificationSubscription: null,
    notificationPreferences: null,
    notificationDispatchKey: null
  };

  const elements = {
    playerNameTitle: document.querySelector("#playerNameTitle"),
    playerNameHint: document.querySelector("#playerNameHint"),
    leaveDuelButton: document.querySelector("#leaveDuelButton"),
    leaveDuelDialog: document.querySelector("#leaveDuelDialog"),
    leaveDuelHint: document.querySelector("#leaveDuelHint"),
    leaveDuelError: document.querySelector("#leaveDuelError"),
    stayDuelButton: document.querySelector("#stayDuelButton"),
    confirmLeaveDuel: document.querySelector("#confirmLeaveDuel"),
    playerNameDialog: document.querySelector("#playerNameDialog"),
    playerNameInput: document.querySelector("#playerNameInput"),
    playerNameError: document.querySelector("#playerNameError"),
    playerNameConfirmButton: document.querySelector("#playerNameConfirmButton"),
    playerNameCancelButton: document.querySelector("#playerNameCancelButton"),
    screens: [...document.querySelectorAll(".screen")],
    startScreen: document.querySelector("#startScreen"),
    countdownScreen: document.querySelector("#countdownScreen"),
    gameScreen: document.querySelector("#gameScreen"),
    resultsScreen: document.querySelector("#resultsScreen"),
    leaderboardScreen: document.querySelector("#leaderboardScreen"),
    startButton: document.querySelector("#startButton"),
    playAgainButton: document.querySelector("#playAgainButton"),
    homeButton: document.querySelector("#homeButton"),
    categorySelect: document.querySelector("#categorySelect"),
    startStatus: document.querySelector("#startStatus"),
    notificationButton: document.querySelector("#notificationButton"),
    notificationBadge: document.querySelector("#notificationBadge"),
    duelButton: document.querySelector("#duelButton"),
    socialScreen: document.querySelector("#socialScreen"),
    closeSocialButton: document.querySelector("#closeSocialButton"),
    duelAccountGate: document.querySelector("#duelAccountGate"),
    openAccountForDuelButton: document.querySelector("#openAccountForDuelButton"),
    socialContent: document.querySelector("#socialContent"),
    socialStatus: document.querySelector("#socialStatus"),
    duelFormatSelect: document.querySelector("#duelFormatSelect"),
    duelFormatNote: document.querySelector("#duelFormatNote"),
    duelInviteAccountLabel: document.querySelector("#duelInviteAccountLabel"),
    duelCategorySelect: document.querySelector("#duelCategorySelect"),
    duelDurationSelect: document.querySelector("#duelDurationSelect"),
    duelInviteAccount: document.querySelector("#duelInviteAccount"),
    createDuelButton: document.querySelector("#createDuelButton"),
    duelRoomCode: document.querySelector("#duelRoomCode"),
    joinDuelButton: document.querySelector("#joinDuelButton"),
    duelInvitations: document.querySelector("#duelInvitations"),
    turnChallenges: document.querySelector("#turnChallenges"),
    turnChallengeActivity: document.querySelector("#turnChallengeActivity"),
    friendAccountNumber: document.querySelector("#friendAccountNumber"),
    addFriendButton: document.querySelector("#addFriendButton"),
    friendRequests: document.querySelector("#friendRequests"),
    friendsList: document.querySelector("#friendsList"),
    historyOpponentFilter: document.querySelector("#historyOpponentFilter"),
    duelHistory: document.querySelector("#duelHistory"),
    duelLeaderboard: document.querySelector("#duelLeaderboard"),
    duelLeaderboardFormatButtons: [
      ...document.querySelectorAll("[data-duel-leaderboard-format]")
    ],
    notificationCard: document.querySelector("#notificationCard"),
    notificationList: document.querySelector("#notificationList"),
    markNotificationsReadButton: document.querySelector("#markNotificationsReadButton"),
    challengeNotificationsToggle: document.querySelector("#challengeNotificationsToggle"),
    friendNotificationsToggle: document.querySelector("#friendNotificationsToggle"),
    emailNotificationsToggle: document.querySelector("#emailNotificationsToggle"),
    pushNotificationsButton: document.querySelector("#pushNotificationsButton"),
    notificationStatus: document.querySelector("#notificationStatus"),
    duelWaitingScreen: document.querySelector("#duelWaitingScreen"),
    duelWaitingEyebrow: document.querySelector("#duelWaitingEyebrow"),
    duelWaitingTitle: document.querySelector("#duelWaitingTitle"),
    duelWaitingDescription: document.querySelector("#duelWaitingDescription"),
    duelWaitingCode: document.querySelector("#duelWaitingCode"),
    duelWaitingStatus: document.querySelector("#duelWaitingStatus"),
    copyDuelLinkButton: document.querySelector("#copyDuelLinkButton"),
    startTurnChallengeButton: document.querySelector("#startTurnChallengeButton"),
    declineTurnChallengeButton: document.querySelector("#declineTurnChallengeButton"),
    cancelDuelButton: document.querySelector("#cancelDuelButton"),
    backFromDuelWaitingButton: document.querySelector("#backFromDuelWaitingButton"),
    duelGameScreen: document.querySelector("#duelGameScreen"),
    duelSelfScore: document.querySelector("#duelSelfScore"),
    duelSelfProgress: document.querySelector("#duelSelfProgress"),
    duelOpponentName: document.querySelector("#duelOpponentName"),
    duelOpponentScore: document.querySelector("#duelOpponentScore"),
    duelOpponentProgressText: document.querySelector("#duelOpponentProgressText"),
    duelTimerValue: document.querySelector("#duelTimerValue"),
    duelPhaseLabel: document.querySelector("#duelPhaseLabel"),
    duelCategoryBadge: document.querySelector("#duelCategoryBadge"),
    duelQuestionNumber: document.querySelector("#duelQuestionNumber"),
    duelQuestionText: document.querySelector("#duelQuestionText"),
    duelAnswerGrid: document.querySelector("#duelAnswerGrid"),
    duelPassButton: document.querySelector("#duelPassButton"),
    duelFeedback: document.querySelector("#duelFeedback"),
    duelResultsScreen: document.querySelector("#duelResultsScreen"),
    duelResultBadge: document.querySelector("#duelResultBadge"),
    duelResultTitle: document.querySelector("#duelResultTitle"),
    duelResultMessage: document.querySelector("#duelResultMessage"),
    duelFinalSelfScore: document.querySelector("#duelFinalSelfScore"),
    duelFinalOpponentName: document.querySelector("#duelFinalOpponentName"),
    duelFinalOpponentScore: document.querySelector("#duelFinalOpponentScore"),
    duelRematchButton: document.querySelector("#duelRematchButton"),
    duelResultsHomeButton: document.querySelector("#duelResultsHomeButton"),
    startHighScore: document.querySelector("#startHighScore"),
    startAccuracy: document.querySelector("#startAccuracy"),
    startBestStreak: document.querySelector("#startBestStreak"),
    homeSoloStats: document.querySelector("#homeSoloStats"),
    mobileSoloGoal: document.querySelector("#mobileSoloGoal"),
    homeStatsStatus: document.querySelector("#homeStatsStatus"),
    homeRanksStatus: document.querySelector("#homeRanksStatus"),
    homeRanksTitle: document.querySelector("#homeRanksTitle"),
    homeRankList: document.querySelector("#homeRankList"),
    countdownNumber: document.querySelector("#countdownNumber"),
    scoreValue: document.querySelector("#scoreValue"),
    streakValue: document.querySelector("#streakValue"),
    soloMultiplier: document.querySelector("#soloMultiplier"),
    duelMultiplier: document.querySelector("#duelMultiplier"),
    timerValue: document.querySelector("#timerValue"),
    timerProgress: document.querySelector("#timerProgress"),
    categoryIcon: document.querySelector("#categoryIcon"),
    categoryBadge: document.querySelector("#categoryBadge"),
    questionNumber: document.querySelector("#questionNumber"),
    questionText: document.querySelector("#questionText"),
    answerGrid: document.querySelector("#answerGrid"),
    passButton: document.querySelector("#passButton"),
    voiceButton: document.querySelector("#voiceButton"),
    voiceButtonText: document.querySelector("#voiceButtonText"),
    feedback: document.querySelector("#feedback"),
    finalScore: document.querySelector("#finalScore"),
    correctTotal: document.querySelector("#correctTotal"),
    incorrectTotal: document.querySelector("#incorrectTotal"),
    passedTotal: document.querySelector("#passedTotal"),
    accuracyTotal: document.querySelector("#accuracyTotal"),
    bestStreakTotal: document.querySelector("#bestStreakTotal"),
    resultMessage: document.querySelector("#resultMessage"),
    resultComparison: document.querySelector("#resultComparison"),
    resultTopic: document.querySelector("#resultTopic"),
    replayTarget: document.querySelector("#replayTarget"),
    roundDetails: document.querySelector("#roundDetails"),
    hostToggle: document.querySelector("#hostToggle"),

    leaderboardButton: document.querySelector("#leaderboardButton"),
    closeLeaderboardButton: document.querySelector("#closeLeaderboardButton"),
    leaderboardPeriodButtons: [
      ...document.querySelectorAll("[data-leaderboard-period]")
    ],
    leaderboardCategorySelect: document.querySelector(
      "#leaderboardCategorySelect"
    ),
    leaderboardCategoryButton: document.querySelector(
      "#leaderboardCategoryButton"
    ),
    leaderboardCategoryButtonText: document.querySelector(
      "#leaderboardCategoryButtonText"
    ),
    leaderboardCategoryMenu: document.querySelector(
      "#leaderboardCategoryMenu"
    ),
    retrySaveButton: document.querySelector("#retrySaveButton"),
    leaderboardFilterSummary: document.querySelector("#leaderboardFilterSummary"),
    currentPlayerRank: document.querySelector("#currentPlayerRank"),
    leaderboardStatus: document.querySelector("#leaderboardStatus"),
    leaderboardList: document.querySelector("#leaderboardList"),
    leaderboardRetryButton: document.querySelector("#leaderboardRetryButton"),

    accountButton: document.querySelector("#accountButton"),
    accountButtonText: document.querySelector("#accountButtonText"),
    accountDialog: document.querySelector("#accountDialog"),
    closeAccountDialogButton: document.querySelector("#closeAccountDialogButton"),
    accountDescription: document.querySelector("#accountDescription"),
    accountPlayerName: document.querySelector("#accountPlayerName"),
    accountDiscordName: document.querySelector("#accountDiscordName"),
    accountIdentifier: document.querySelector("#accountIdentifier"),
    accountAuthTabs: document.querySelector("#accountAuthTabs"),
    showCreateAccountButton: document.querySelector("#showCreateAccountButton"),
    showSignInButton: document.querySelector("#showSignInButton"),
    createAccountForm: document.querySelector("#createAccountForm"),
    createUsername: document.querySelector("#createUsername"),
    createEmail: document.querySelector("#createEmail"),
    createAccountButton: document.querySelector("#createAccountButton"),
    signInForm: document.querySelector("#signInForm"),
    signInEmail: document.querySelector("#signInEmail"),
    signInPassword: document.querySelector("#signInPassword"),
    signInButton: document.querySelector("#signInButton"),
    forgotPasswordButton: document.querySelector("#forgotPasswordButton"),
    accountSetupForm: document.querySelector("#accountSetupForm"),
    setupPassword: document.querySelector("#setupPassword"),
    setupPasswordConfirm: document.querySelector("#setupPasswordConfirm"),
    finishAccountSetupButton: document.querySelector("#finishAccountSetupButton"),
    manageAccountForm: document.querySelector("#manageAccountForm"),
    manageEmail: document.querySelector("#manageEmail"),
    manageEmailLabel: document.querySelector('label[for="manageEmail"]'),
    manageUsername: document.querySelector("#manageUsername"),
    saveUsernameButton: document.querySelector("#saveUsernameButton"),
    newPassword: document.querySelector("#newPassword"),
    newPasswordConfirm: document.querySelector("#newPasswordConfirm"),
    changePasswordButton: document.querySelector("#changePasswordButton"),
    signOutButton: document.querySelector("#signOutButton"),
    passwordRecoveryForm: document.querySelector("#passwordRecoveryForm"),
    recoveryPassword: document.querySelector("#recoveryPassword"),
    recoveryPasswordConfirm: document.querySelector("#recoveryPasswordConfirm"),
    completeRecoveryButton: document.querySelector("#completeRecoveryButton"),
    accountStatus: document.querySelector("#accountStatus"),

    howToButton: document.querySelector("#howToButton"),
    howToDialog: document.querySelector("#howToDialog"),
    closeDialogButton: document.querySelector("#closeDialogButton")
  };
  const playerPrivacy = window.createPlayerPrivacy?.({
    player: () => state.user,
    rpc: (name, params) => supabaseClient.rpc(name, params)
  });
  const wallet = window.createRushWallet?.(() => readOptionalRpc("get_my_wallet"));
  const shop = window.createRushShop?.({
    rpc: readOptionalRpc,
    refreshWallet: () => wallet?.refresh()
  });
  const profiles = window.RushProfiles = window.createPlayerShowcase?.({
    rpc: readOptionalRpc,
    player: () => isPermanentAccount() && state.profile.id === state.user.id && state.profile.display_name
      ? {id:state.user.id, number:Number(state.profile.account_number), name:state.profile.display_name} : null,
    prepare: (account, format) => {
      openSocialScreen();
      prepareFriendChallenge(account,format);
      const config = document.getElementById("duelConfigDialog");
      if (config && !config.open) config.showModal();
    },
    refreshSocial: kind => {
      if (kind === "friend") void requestNotificationDispatch("friend-request");
      void friends?.refresh();
      if (elements.socialScreen.classList.contains("active")) void loadSocialData();
    }
  });
  const showProfile = document.getElementById("accountShowcase");
  const showAwards = document.getElementById("accountAwards");
  const showLook = document.getElementById("accountLook");
  showAwards?.addEventListener("click", () => profiles?.open({origin:"account", awards:{}}));
  showLook?.addEventListener("click", () => document.getElementById("walletShop")?.click());
  showProfile?.addEventListener("click", () => profiles?.open({origin:"account"}));
  const identity = window.createGlobalPlayerIdentity?.({
    rpc: readOptionalRpc,
    openShop: () => shop?.openGlobal(),
    closeShop: () => shop?.closeGlobal(),
    openAccount: () => profiles?.open() || openAccountDialog(),
    openWallet: () => {
      openAccountDialog();
      const section = document.querySelector("#accountWallet");
      if (section) { section.open = true; section.scrollIntoView?.({block:"nearest"}); }
    }
  });
  const mastery = window.createMasteryTitles?.({
    awards: profiles && showAwards,
    readTracking: () => readOptionalRpc("my_tracked_award", { p_change: null }),
    readAll: () => readOptionalRpc("get_my_titles"),
    equipAll: id => readOptionalRpc("equip_title", { p_title_id: id }),
    read: () => readOptionalRpc("get_my_mastery_titles"),
    equip: id => readOptionalRpc("equip_mastery_title", { p_title_id: id })
  });
  const reviewDialog = document.querySelector("#reviewDialog");
  const reviewList = document.querySelector("#reviewList");
  const reviewStatus = document.querySelector("#reviewStatus");
  const reviewRetry = document.querySelector("#reviewRetry");
  let reviewRequest = 0;

  function clearReview() {
    reviewRequest++;
    reviewList.replaceChildren();
    reviewStatus.textContent = "";
    reviewRetry.hidden = true;
    reviewRetry.onclick = null;
  }

  function renderReview(list, rows, timed = false) {
    list.replaceChildren();
    for (const row of rows) {
      const li = document.createElement("li");
      li.className = row.is_correct ? "hit" : "miss";
      const heading = document.createElement("strong");
      heading.textContent = row.position + ". " + row.prompt;
      li.append(heading);
      if (row.choice_unavailable) {
        const result = document.createElement("p");
        result.textContent = (row.is_correct ? "Correct" : "Incorrect") + " · Original choice unavailable";
        li.append(result);
      } else if (!row.is_correct) {
        const choice = document.createElement("p");
        choice.textContent = row.choice == null ? (timed ? "Time ran out" : "Passed") : "Your answer · " + row.choice;
        li.append(choice);
      }
      const key = document.createElement("p");
      key.className = "correct-choice";
      key.textContent = "✓ " + row.correct_answer;
      if (row.is_correct && (timed || row.points != null)) {
        key.textContent += "   +" + (timed ? 100 + row.bonus : row.points);
      }
      li.append(key);
      list.append(li);
    }
  }

  async function openReview(format, id) {
    if (!id) return;
    clearReview();
    const ticket = reviewRequest;
    const version = state.accountVersion;
    reviewStatus.textContent = "Loading your answers…";
    if (!reviewDialog.open) reviewDialog.showModal();
    reviewDialog.scrollTop = 0;
    const { data, error } = await readOptionalRpc("get_round_review", { p_format: format, p_round_id: id });
    if (ticket !== reviewRequest || !reviewDialog.open || version !== state.accountVersion) return;
    if (error || !Array.isArray(data)) {
      reviewStatus.textContent = "Couldn't load your answers.";
      reviewRetry.hidden = false;
      reviewRetry.onclick = () => void openReview(format, id);
      return;
    }
    const missed = data.filter(row => !row.is_correct);
    const correct = data.filter(row => row.is_correct);
    reviewStatus.textContent = !data.length ? "No answers recorded." :
      missed.length ? correct.length + " of " + data.length + " correct · Missed questions first" :
      "Perfect round · " + correct.length + " correct";
    renderReview(reviewList, [...missed, ...correct]);
  }

  document.querySelectorAll("[data-review]").forEach(button => {
    button.addEventListener("click", () => {
      const format = button.dataset.review;
      void openReview(format, format === "solo" ? state.runId : state.duelState?.match_id);
    });
  });
  document.querySelector("#reviewClose").addEventListener("click", () => reviewDialog.close());
  reviewDialog.addEventListener("close", () => { if (!reviewDialog.open) clearReview(); });

  // The server multiplies hits 4, 7, 10 and 13. Show the next possible award.
  function showMultiplier(id, streak = 0) {
    const badge = elements[id];
    const value = Math.min(3, 1 + 0.5 * Math.floor(Number(streak) / 3));
    badge.textContent = "×" + value;
    badge.classList.toggle("boosted", value > 1);
    badge.setAttribute("aria-label", "Next correct answer scores " + value + " times the points");
    badge.title = "Next correct answer · " + streak + " in a row";
  }

  function revealChoices(buttons, answers, selected, result) {
    const right = result.is_correct ? selected : answers.indexOf(result.correct_answer);
    buttons.forEach((button, index) => {
      button.disabled = true;
      if (index !== right && index !== selected) return;
      const correct = index === right;
      button.classList.add(correct ? "correct" : "wrong");
      button.querySelector(".answer-key").textContent = correct ? "✓" : "✕";
      button.setAttribute("aria-label", (correct ? "Correct answer, " : "Incorrect choice, ") + answers[index]);
    });
  }

  // Share the existing verified Discord guild membership with the daily quiz.
  const verifyServer = (code, guildId) => supabaseClient.functions.invoke("discord-auth", {
    body: { action: "daily_server_access", code, guild_id: guildId },
    signal: AbortSignal.timeout(15000)
  });

  const party = window.r6Party = window.createPartyRush?.({
    shop, mastery,
    getContext: () => ({ sdk: discordSdk, user: state.user, embedded: isDiscordActivity() }),
    admit: params => readOptionalRpc("private_party", params),
    request: params => readOptionalRpc("party_rush", params),
    history: params => readOptionalRpc("get_party_history", params),
    collection: params => readOptionalRpc("get_party_collection", params),
    competition: params => readOptionalRpc("get_party_competition", params),
    partyRankings: (step,weekly,privateRoom) => rankings?.partyResult(step,weekly,privateRoom),
    social: params => readOptionalRpc("party_social", params),
    notify: requestNotificationDispatch,
    onDuel: (data, action) => {
      if (action === "live") void requestNotificationDispatch("live:" + data.match_id);
      enterDuelRoom(data.match_id, data.room_code || "", action !== "join",
        action === "turn_based" ? "turn_based" : "live");
    },
    verify: verifyServer
  });

  const friends = window.createRushFriends?.({
    player: () => isPermanentAccount() && state.profile.id === state.user.id ? state.user : null,
    rpc: readOptionalRpc, show: showScreen, party, profiles, joinDuel,
    returnHome: () => showScreen(elements.startScreen),
    dispatch: requestNotificationDispatch, updateBadge: updateUnreadNotificationCount,
    openAccount: openAccountDialog,
    challenge(account, format) {
      openSocialScreen();
      prepareFriendChallenge(account, format);
      const config = document.getElementById("duelConfigDialog");
      if (config && !config.open) config.showModal();
    },
    openNotice: notice => openNotification(notice, () => notice.data.challenge
      ? openTurnChallenge(notice.data.challenge) : joinDuel(notice.data.duel)),
    async settings() {
      const account = state.accountVersion;
      const { data, error } = await readOptionalRpc("get_notification_preferences", {});
      if (account !== state.accountVersion) return;
      if (error || !data) throw new Error("Notification preferences unavailable");
      renderNotificationPreferences(Array.isArray(data) ? data[0] : data);
      const dialog = document.getElementById("notificationDialog");
      if (dialog && !dialog.open) dialog.showModal();
    }
  });

  const dailyServer = window.createDailyServerChallenge?.({
    renderReview, mastery,
    getContext: () => ({ sdk: discordSdk, user: state.user }),
    request: (params) => readOptionalRpc("daily_server_challenge", params),
    verify: verifyServer,
    discordName
  });

  const dailyHub = window.TriviaRushDailyHub?.create({
    getContext: () => ({ user: state.user, profile: state.profile, sdk: discordSdk }),
    // Use the same proxy as the game in Discord. Only the visible lines are requested.
    voiceBase: SUPABASE_URL + "/storage/v1/object/public/daily-voice/",
    request: params => readOptionalRpc("daily_hub_challenge", params),
    calendar: params => readOptionalRpc("daily_hub_calendar", params),
    practice: params => readOptionalRpc("daily_hub_practice", params),
    standings: params => readOptionalRpc("daily_hub_standings", params),
    openRankings: mode => openLeaderboard({ mode: "dailies", daily: mode }),
    verify: verifyServer,
    showScreen,
    category: formatCategory,
    revealChoices
  });

  const rankings = window.createRushRankings?.({
    rpc: readOptionalRpc, profiles, discordName,
    context: () => ({
      owner: state.user?.id, account: state.profile?.account_number, guild: discordSdk?.guildId,
      permanent: isPermanentAccount(), categories: state.leaderboardCategories
    }),
    applySoloFilters: (period, category) => {
      state.leaderboardPeriod = period;
      state.leaderboardCategory = category;
      updateLeaderboardFilterButtons();
    },
    closeMenu: () => closeLeaderboardCategoryMenu()
  });

  // A visible tab owns just its heartbeat. The database determines whether
  // this account is in a timed game, independently of names or invitations.
  let presenceClient, presenceTimer, presenceUser = null;
  let historySerial = 0, historyFormat = "all", historyPage = null;
  async function setPresence(visible) {
    if (!presenceClient || !isPermanentAccount() || presenceUser !== state.user.id) return;
    await readOptionalRpc("update_friend_presence", { p_client: presenceClient, p_visible: visible });
  }
  async function refreshPresence() {
    if (document.hidden || !isPermanentAccount() || !window.crypto?.randomUUID) return;
    presenceClient ??= window.crypto.randomUUID();
    presenceTimer ??= window.setInterval(refreshPresence, 25000);
    presenceUser = state.user.id;
    const version = state.accountVersion;
    await setPresence(true);
    if (version === state.accountVersion) void friends?.refresh();
    if (version !== state.accountVersion || !elements.socialScreen.classList.contains("active")) return;
    const {data,error} = await readOptionalRpc("get_social_dashboard", {});
    if (version === state.accountVersion && data && !error && elements.socialScreen.classList.contains("active")) {
      renderSocialDashboard(data);
    }
  }
  window.addEventListener("pagehide", () => void setPresence(false));
  window.addEventListener("pageshow", event => { if (event.persisted) void refreshPresence(); });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) void setPresence(false);
    else void refreshPresence();
  });

  let identityRead = 0;
  const webDiscord = isDiscordActivity() ? null : window.TriviaWebDiscord?.create({
    state, client:supabaseClient, url:SUPABASE_URL, apikey:SUPABASE_PUBLISHABLE_KEY,
    account:elements.accountDialog, open:openAccountDialog, status:setAccountStatus,
    refresh(){ identityRead++; updateAccountUI(); },
    emailMode:()=>setAccountMode("signin"), busy:setAccountBusy,
    async signedIn(user) {
      setPlayer(user);
      clearPasswordFields();
      try {
        await loadPlayerProfile();
        if (state.user?.id === user.id) setAccountStatus("Signed in with Discord. Your player is ready.");
      } catch {
        if (state.user?.id === user.id) setAccountStatus("Signed in. Refresh to load your profile.", true);
      }
    }
  });

  async function init() {
    const discordPlayer = await initDiscordSdk();
    bindEvents();
    loadPreferences();
    configureSpeechRecognition();
    setupAuthStateListener();
    updateDuelFormatUI();
    updateLeaderboardFilterButtons();

    if (elements.timerProgress) {
      elements.timerProgress.style.strokeDasharray =
        `${TIMER_CIRCUMFERENCE}`;
      elements.timerProgress.style.strokeDashoffset = "0";
    }

    // A delayed launch check must never undo an explicit choice, including
    // a click on the already selected Solo tab while the account loads.
    const launch = new AbortController();
    for (const event of ["pointerdown", "click", "keydown", "input"]) {
      document.addEventListener(event, () => launch.abort(), { capture: true, signal: launch.signal });
    }
    try {
      await openInitialScreen(discordPlayer, launch.signal);
    } finally {
      launch.abort();
    }

    // Only watch once startup, saved-game recovery and deep links have settled.
    window.watchTriviaRushUpdates?.(() =>
      state.starting || (state.runId && !state.gameEnded) || state.savingRunId || state.saveFailed ||
      state.recoveryMode || state.activeDuelId || pendingDuelRequests ||
      party?.isActive?.() || dailyHub?.isBusy?.()
    );
  }

  async function sharedDiscordLaunch() {
    if (!discordSdk?.guildId || !discordSdk.instanceId) return false;
    const commands = discordSdk.commands;
    const participants = commands?.getActivityInstanceConnectedParticipants || commands?.getInstanceConnectedParticipants;
    if (!participants) return false;
    try {
      // Presence is only a hint for choosing a screen. Party still verifies
      // membership and joins through its own server-controlled entry point.
      const connected = await withTimeout(participants.call(commands), 1800);
      return Array.isArray(connected?.participants) && connected.participants.length > 1;
    } catch {
      return false;
    }
  }

  async function openInitialScreen(discordPlayer, intent) {
    const version = state.accountVersion;
    const player = discordPlayer || await getBrowserPlayer();
    if (version === state.accountVersion) setPlayer(player);
    await loadPlayerProfile();
    const account = state.accountVersion;
    const recovery = readRecovery();
    const shared = dailyHub?.initialDaily && isPermanentAccount() ? sharedDiscordLaunch() : null;
    await loadQuestionCategories();
    if (account !== state.accountVersion) return;
    updateAccountUI();
    webDiscord?.resume();
    void refreshNotificationRuntime();
    const saved = await recovery;
    if (account !== state.accountVersion || state.starting || state.recoveryMode ||
        !elements.startScreen.classList.contains("active") || document.querySelector("dialog[open]")) return;
    await handleDuelLink(saved);
    const canDefault = () => !intent.aborted && account === state.accountVersion &&
      !state.starting && !state.recoveryMode && elements.startScreen.classList.contains("active") &&
      !document.querySelector("dialog[open]") && document.documentElement.dataset.discordLayout !== "pip";
    if (!canDefault()) return;
    if (!dailyHub?.initialDaily) {
      party?.open();
      return;
    }
    const link = new URL(window.location.href).searchParams;
    if (!isPermanentAccount() || saved?.solo || saved?.duel ||
        ["duel", "challenge", "social"].some(key => link.get(key)?.trim())) return;
    if (await shared) {
      if (canDefault()) party?.open();
      return;
    }
    if (!saved || !canDefault()) return;
    const hasRemaining = await withTimeout(dailyHub.initialDaily(), 2000).catch(() => false);
    if (hasRemaining && canDefault()) document.dispatchEvent(new Event("trivia-rush:open-dailies"));
  }

  function setPlayer(user) {
    const previousId = state.user?.id;
    state.user = user;
    if (previousId === user?.id) return;
    window.clearInterval(presenceTimer);
    presenceTimer = null;
    presenceUser = null;
    historySerial++;
    historyFormat = "all";
    historyPage = null;
    state.accountVersion++;
    rankings?.reset();
    friends?.reset();
    if (document.getElementById("friendsScreen")?.classList.contains("active")) showScreen(elements.startScreen);
    if (elements.leaderboardScreen?.classList.contains("active")) showScreen(elements.startScreen);
    if (previousId) webDiscord?.reset();
    window.TriviaRushVoice?.stop();
    window.TriviaRushAudio?.reset();
    dailyServer?.reset();
    dailyHub?.reset();
    if (document.querySelector("#dailyHubScreen.active")) showScreen(elements.startScreen);
    party?.reset();
    clearReview();
    if (reviewDialog.open) reviewDialog.close();
    playerPrivacy?.reset();
    profiles?.close();
    identity?.reset();
    shop?.setPlayer(null);
    wallet?.setAvailable(false);
    mastery?.setAvailable(false);
    window.renderRushReward?.(document.querySelector("#duelReward"));
    state.discordIdentity = null;
    renderAccountDiscordName();
    state.profile = null;
    state.recoveryMode = false;
    clearHomeScores();
    if (previousId) {
      if (elements.playerNameDialog.open) elements.playerNameDialog.close();
      if (state.starting || state.runId) {
        cancelAnimationFrame(state.timerFrame);
        stopRecognition();
        stopSpeaking();
        resetGame();
        state.starting = false;
        showScreen(elements.startScreen);
      }
      localStorage.removeItem("triviaRushPlayerName");
      stopDuelRuntime();
      state.duelState = null;
      state.rematchSettings = null;
      if ([elements.duelGameScreen, elements.duelWaitingScreen, elements.duelResultsScreen]
        .some(screen => screen.classList.contains("active"))) showScreen(elements.startScreen);
    }
    stopNotificationRuntime();
    setUnreadNotificationCount(0);
    renderNotificationPreferences(null);
    state.notificationPreferences = null;
    setSocialStatus("");
    setNotificationStatus("");
    setAccountStatus("");
    for (const list of [elements.friendRequests, elements.friendsList, elements.duelHistory,
      elements.duelInvitations, elements.turnChallenges, elements.turnChallengeActivity,
      elements.notificationList, elements.duelLeaderboard]) {
      list.replaceChildren();
    }
    for (const field of [elements.historyOpponentFilter, elements.friendAccountNumber,
      elements.duelInviteAccount, elements.duelRoomCode]) field.value = "";
    elements.duelAccountGate.hidden = false;
    window.dispatchEvent(new Event("trivia-rush:social-reset"));
  }

  function updateCurrentUser(user) {
    if (user && user.id !== state.user?.id) return false;
    if (user) state.user = user;
    return true;
  }

  function setupAuthStateListener() {
    const { data } = supabaseClient.auth.onAuthStateChange((event, session) => {
      if (!["SIGNED_IN", "SIGNED_OUT", "USER_UPDATED", "TOKEN_REFRESHED", "PASSWORD_RECOVERY"].includes(event)) return;
      const previousVersion = state.accountVersion;
      setPlayer(session?.user ?? null);
      const version = state.accountVersion;
      // Supabase auth callbacks run under its session lock. Defer network reads.
      window.setTimeout(() => {
        if (state.accountVersion !== version) return;
        if (version !== previousVersion) void loadHomeRankings();
        void handleAuthStateChange(event, version);
      }, 0);
    });
    state.authSubscription = data.subscription;
  }

  async function handleAuthStateChange(event, version) {
    if (event === "PASSWORD_RECOVERY") {
      state.recoveryMode = true;
      state.profile = null;

      if (state.user) {
        await loadPlayerProfile();
      } else {
        updateAccountUI();
      }

      if (state.accountVersion !== version) return;
      openAccountDialog(false);
      setAccountStatus(
        "Recovery link accepted. Choose a new password."
      );
      return;
    }

    if (event === "SIGNED_OUT") {
      stopNotificationRuntime();
      state.profile = null;
      state.recoveryMode = false;
      updateAccountUI();
      return;
    }

    if (
      event === "SIGNED_IN" ||
      event === "USER_UPDATED" ||
      event === "TOKEN_REFRESHED"
    ) {
      if (!state.user) {
        state.profile = null;
        updateAccountUI();
        return;
      }

      // Phase 3: token refreshes happen roughly hourly and do not change
      // profile data, so skip the profile query when one is already loaded.
      if (
        event === "TOKEN_REFRESHED" &&
        state.profile
      ) {
        return;
      }

      await loadPlayerProfile();
      if (state.accountVersion === version) {
        await refreshNotificationRuntime();
        if (event === "SIGNED_IN" && isPermanentAccount() && !state.recoveryMode &&
            elements.startScreen.classList.contains("active") && !party?.isActive?.()) friends?.linkIntent();
      }
    }
  }


  async function getBrowserPlayer(guestOnly = false) {
    const { data: { session }, error } = await supabaseClient.auth.getSession();
    if (error) throw error;
    if (session?.user && (!guestOnly || session.user.is_anonymous === true)) return session.user;

    const result = await supabaseClient.auth.signInAnonymously();
    if (result.error) throw result.error;
    const user = result.data.session?.user;
    if (!user?.id || user.is_anonymous !== true) throw new Error("Guest sign-in failed");
    return user;
  }

  async function loadPlayerProfile() {
    if (!state.user) {
      state.profile = null;
      updateAccountUI();
      return null;
    }

    const version = state.accountVersion;
    const { data, error } = await supabaseClient.from("profiles")
      .select("id, display_name, account_number").eq("id", state.user.id).maybeSingle();

    if (state.accountVersion !== version) return null;
    if (error) {
      throw error;
    }

    state.profile = data ?? null;
    if (state.profile && !state.user.is_anonymous) {
      const started = ++identityRead;
      void readOptionalRpc("get_my_discord_identity").then(identity => {
        if (state.accountVersion !== version || identityRead !== started || identity.error) return;
        state.discordIdentity = identity.data;
        renderAccountDiscordName();
      });
    }

    if (state.profile?.display_name) {
      localStorage.setItem(
        "triviaRushPlayerName",
        state.profile.display_name
      );
    }

    updateAccountUI();
    return state.profile;
  }
  async function ensurePlayerProfile() {
    if (state.profile) {
      return true;
    }

    if (!state.user) {
      alert(
        "The player account is not ready. Reload the page and try again."
      );
      return false;
    }

    return requestPlayerName(false);
  }

  // Reuse profile creation for the Discord alias prompt. Never prefill a
  // Discord handle, change its sharing setting or copy another player's name.
  function requestPlayerName(aliasPrompt) {
    const version = state.accountVersion;
    const dialog = elements.playerNameDialog;
    const input = elements.playerNameInput;
    const confirm = elements.playerNameConfirmButton;
    const cancel = elements.playerNameCancelButton;
    const error = elements.playerNameError;
    elements.playerNameTitle.textContent = aliasPrompt ? "What should friends call you?" : "Choose your name";
    elements.playerNameHint.textContent = aliasPrompt
      ? "Pick a public nickname for matches and leaderboards (3–24 characters). Your Discord sharing settings stay the same."
      : "Pick a public leaderboard name (3–24 characters).";
    input.value = aliasPrompt ? "" : localStorage.getItem("triviaRushPlayerName") || "";
    input.placeholder = aliasPrompt ? state.profile.display_name : "";
    confirm.textContent = aliasPrompt ? "Save nickname" : "Confirm";
    cancel.textContent = aliasPrompt ? "Keep " + state.profile.display_name : "Cancel";
    error.hidden = true;
    input.disabled = confirm.disabled = cancel.disabled = false;

    return new Promise(resolve => {
      let saved = false;
      const showError = message => {
        error.textContent = message;
        error.hidden = false;
        input.focus();
      };
      const onConfirm = async () => {
        if (!dialog.open || confirm.disabled || version !== state.accountVersion) return;
        const name = input.value.trim();
        if (name.length < 3 || name.length > 24) {
          showError("Use a name between 3 and 24 characters.");
          return;
        }
        input.disabled = confirm.disabled = cancel.disabled = true;
        try {
          await saveProfileUsername(name);
          if (version !== state.accountVersion) return;
          saved = true;
          dialog.close();
        } catch (e) {
          if (version !== state.accountVersion) return;
          input.disabled = confirm.disabled = cancel.disabled = false;
          showError(e.message?.includes("already being used")
            ? "That name is taken. Try another." : "Couldn’t save your name. Please try again.");
        }
      };
      const onCancel = async () => {
        if (confirm.disabled || version !== state.accountVersion) return;
        if (aliasPrompt) {
          input.disabled = confirm.disabled = cancel.disabled = true;
          const result = await readOptionalRpc("keep_game_alias");
          if (version !== state.accountVersion) return;
          if (result.error) setStartStatus("You kept your alias. We’ll ask again when you’re connected.");
        }
        dialog.close();
      };
      const onKey = event => { if (event.key === "Enter") void onConfirm(); };
      const escape = event => {
        if (confirm.disabled) event.preventDefault();
      };
      dialog.addEventListener("close", () => {
        confirm.removeEventListener("click", onConfirm);
        cancel.removeEventListener("click", onCancel);
        input.removeEventListener("keydown", onKey);
        dialog.removeEventListener("cancel", escape);
        resolve(saved && version === state.accountVersion);
      }, { once: true });
      confirm.addEventListener("click", onConfirm);
      cancel.addEventListener("click", onCancel);
      input.addEventListener("keydown", onKey);
      dialog.addEventListener("cancel", escape);
      dialog.showModal();
      input.focus();
    });
  }

  function openAccountDialog(
    clearStatus = true
  ) {
    if (!elements.accountDialog) {
      console.error(
        "The #accountDialog element is missing."
      );
      alert(
        "The account window could not be opened."
      );
      return;
    }

    if (clearStatus) {
      setAccountStatus("");
    }

    updateAccountUI();

    if (!elements.accountDialog.open) {
      elements.accountDialog.showModal();
    }
  }

  function closeAccountDialog() {
    if (elements.accountDialog?.open && !webDiscord?.working) {
      elements.accountDialog.close();
    }
  }

  function setAccountMode(mode) {
    state.accountMode =
      mode === "signin"
        ? "signin"
        : "create";
    setAccountStatus("");
    updateAccountUI();
  }

  function formatAccountIdentifier(
    accountNumber
  ) {
    const parsedNumber =
      Number(accountNumber);

    if (
      !Number.isInteger(parsedNumber) ||
      parsedNumber < 1
    ) {
      return "#----";
    }

    return `#${String(parsedNumber)
      .padStart(4, "0")}`;
  }

  function hasCompletedPasswordSetup() {
    return (
      state.user?.user_metadata
        ?.password_setup_complete === true
    );
  }

  function isPasswordSetupPending() {
    return Boolean(
      state.user?.email &&
      !state.user?.is_anonymous &&
      !hasCompletedPasswordSetup() &&
      state.user?.user_metadata
        ?.account_setup_stage ===
        "awaiting_password"
    );
  }

  function discordName(identity) {
    if (identity?.username) return `Discord @${identity.username}`;
    return identity?.display_name ? `Discord · ${identity.display_name}` : "";
  }

  function renderAccountDiscordName() {
    const label = discordName(state.discordIdentity);
    elements.accountDiscordName.textContent = label;
    elements.accountDiscordName.hidden = !label;

    const email = state.user?.email || "";
    const isDiscord = /@triviarush\.internal$/i.test(email) || (isDiscordActivity() && Boolean(label));
    const name = state.discordIdentity?.username
      ? `@${state.discordIdentity.username}`
      : state.discordIdentity?.display_name || "";
    elements.manageEmailLabel.textContent = isDiscord ? "Discord username" : "Email address";
    elements.manageEmail.value = isDiscord ? name || "Discord account" : email;
    webDiscord?.sync();
    if (elements.accountStatus.dataset.signedIn === "true") {
      elements.accountStatus.textContent = isDiscord && !name
        ? "Signed in with Discord."
        : `Signed in as ${isDiscord ? name : email}.`;
    }
  }

  function appendDiscordName(parent, identity) {
    const label = discordName(identity);
    if (!label) return;
    const name = document.createElement("small");
    name.className = "discord-identity";
    name.textContent = label;
    name.title = label;
    parent.append(name);
  }

  function updateAccountUI() {
    party?.refreshEntries?.();
    dailyServer?.refreshEntries?.();
    dailyHub?.refreshEntries?.();
    const isPermanentAccount = Boolean(
      state.user?.email &&
      !state.user?.is_anonymous
    );
    const setupPending =
      isPasswordSetupPending();
    const isRecovery =
      state.recoveryMode === true;
    const playerName =
      state.profile?.display_name ||
      "Guest player";

    if (elements.accountButtonText) {
      elements.accountButtonText.textContent =
        state.profile?.display_name ||
        "Account";
    }

    if (elements.notificationButton) {
      elements.notificationButton.hidden = !isPermanentAccount;
    }

    if (elements.accountPlayerName) {
      elements.accountPlayerName.textContent =
        playerName;
    }

    if (elements.accountIdentifier) {
      elements.accountIdentifier.textContent =
        formatAccountIdentifier(
          state.profile?.account_number
        );
    }

    if (
      elements.createUsername &&
      !elements.createUsername.value
    ) {
      elements.createUsername.value =
        state.profile?.display_name || "";
    }

    if (elements.manageUsername) {
      elements.manageUsername.value =
        state.profile?.display_name || "";
    }

    renderAccountDiscordName();

    const showGuestAuth =
      !isPermanentAccount && !isRecovery;
    const showCreate =
      showGuestAuth &&
      state.accountMode === "create";
    const showSignIn =
      showGuestAuth &&
      state.accountMode === "signin";
    const showSetup =
      setupPending && !isRecovery;
    const showManage =
      isPermanentAccount &&
      !setupPending &&
      !isRecovery;
    const canManageRewards = showManage && state.profile?.id === state.user.id;
    if (showProfile) showProfile.hidden = !canManageRewards || !profiles;
    if (showAwards) showAwards.hidden = !canManageRewards || !profiles;
    if (showLook) showLook.hidden = !canManageRewards || !shop || !window.rushWardrobe;
    if (!canManageRewards) profiles?.close();
    else profiles?.sync();
    shop?.setPlayer(canManageRewards ? state.user.id : null, playerName);
    identity?.setPlayer(canManageRewards ? state.user.id : null, playerName, state.profile?.account_number);
    wallet?.setAvailable(canManageRewards);
    mastery?.setAvailable(canManageRewards, state.user?.id);

    if (elements.accountAuthTabs) {
      elements.accountAuthTabs.hidden =
        !showGuestAuth;
    }
    if (elements.createAccountForm) {
      elements.createAccountForm.hidden =
        !showCreate;
    }
    if (elements.signInForm) {
      elements.signInForm.hidden =
        !showSignIn;
    }
    if (elements.accountSetupForm) {
      elements.accountSetupForm.hidden =
        !showSetup;
    }
    if (elements.manageAccountForm) {
      elements.manageAccountForm.hidden =
        !showManage;
    }
    if (elements.passwordRecoveryForm) {
      elements.passwordRecoveryForm.hidden =
        !isRecovery;
    }

    webDiscord?.sync();
    if (elements.showCreateAccountButton) {
      const active =
        state.accountMode === "create";
      elements.showCreateAccountButton
        .classList.toggle("active", active);
      elements.showCreateAccountButton
        .setAttribute(
          "aria-selected",
          String(active)
        );
    }

    if (elements.showSignInButton) {
      const active =
        state.accountMode === "signin";
      elements.showSignInButton
        .classList.toggle("active", active);
      elements.showSignInButton
        .setAttribute(
          "aria-selected",
          String(active)
        );
    }

    if (!elements.accountDescription) {
      return;
    }

    if (isRecovery) {
      elements.accountDescription.textContent =
        "Set a new password for your account.";
    } else if (setupPending) {
      elements.accountDescription.textContent =
        "Your email is verified. Finish creating your account by choosing a password.";
    } else if (showManage) {
      elements.accountDescription.textContent =
        "Manage your public username, password and session.";
    } else if (showSignIn) {
      elements.accountDescription.textContent =
        "Sign in to restore your player profile and leaderboard progress.";
    } else {
      elements.accountDescription.textContent =
        "Create an account to protect your leaderboard progress.";
    }

    if (
      elements.accountStatus &&
      !elements.accountStatus.textContent
    ) {
      if (setupPending) {
        setAccountStatus(
          "Email verified. Choose your password to complete setup."
        );
      } else if (showManage) {
        setAccountStatus("");
        elements.accountStatus.dataset.signedIn = "true";
        renderAccountDiscordName();
      } else if (showGuestAuth) {
        setAccountStatus(
          "You are currently playing as a guest."
        );
      }
    }

    if (state.user && presenceUser !== state.user.id) void refreshPresence();
    if (elements.socialScreen?.classList.contains("active")) {
      const permanentForDuels = state.user?.is_anonymous === false && Boolean(state.profile);
      elements.duelAccountGate.hidden = permanentForDuels;
      elements.socialContent.hidden = !permanentForDuels;
      if (permanentForDuels) {
        void loadSocialData();
      }
    }
  }

  function getCurrentPageUrl() {
    const redirectUrl =
      new URL(window.location.href);
    redirectUrl.search = "";
    redirectUrl.hash = "";
    return redirectUrl.toString();
  }

  function getGameLinkBase() {
    // Only live entry points share a destination. Keep local and preview rooms isolated.
    const host = window.location.hostname;
    const publicHost = new URL(PUBLIC_GAME_URL).hostname;
    if (runtimeConfig.environment === "production" && (
      isDiscordActivity() || host === publicHost || host === `www.${publicHost}` ||
      host === "triviarush.cameron-brown00.workers.dev"
    )) return PUBLIC_GAME_URL;
    return getCurrentPageUrl();
  }

  async function saveProfileUsername(
    username
  ) {
    if (!state.user) {
      throw new Error(
        "No authenticated player is available."
      );
    }

    const version = state.accountVersion;
    let result;

    if (state.profile) {
      result = await supabaseClient
        .from("profiles")
        .update({
          display_name: username
        })
        .eq("id", state.user.id)
        .select(
          "id, display_name, account_number"
        )
        .single();
    } else {
      result = await supabaseClient
        .from("profiles")
        .insert({
          id: state.user.id,
          display_name: username
        })
        .select(
          "id, display_name, account_number"
        )
        .single();
    }

    if (state.accountVersion !== version) throw new Error("The player account changed.");
    if (result.error) {
      if (result.error.code === "23505") {
        throw new Error(
          "That username is already being used."
        );
      }
      throw result.error;
    }

    state.profile = result.data;
    localStorage.setItem(
      "triviaRushPlayerName",
      username
    );
    updateAccountUI();
    return state.profile;
  }

  function setAccountStatus(
    message,
    isError = false
  ) {
    if (!elements.accountStatus) {
      if (message) {
        console[isError ? "error" : "log"](
          message
        );
      }
      return;
    }

    delete elements.accountStatus.dataset.signedIn;
    elements.accountStatus.textContent =
      message;
    elements.accountStatus.className =
      isError
        ? "account-status error"
        : "account-status";
  }

  function readUsernameInput(element) {
    const username =
      element?.value.trim() || "";

    if (
      username.length < 3 ||
      username.length > 24
    ) {
      setAccountStatus(
        "Username must contain between 3 and 24 characters.",
        true
      );
      return null;
    }

    return username;
  }

  function readEmailInput(element) {
    const email =
      element?.value.trim().toLowerCase() ||
      "";

    if (element) {
      element.value = email;
    }

    if (
      !email ||
      !element?.checkValidity()
    ) {
      setAccountStatus(
        "Enter a valid email address.",
        true
      );
      return null;
    }

    return email;
  }

  function readPasswordInput(element) {
    const password =
      element?.value || "";

    if (password.length < 8) {
      setAccountStatus(
        "Password must contain at least 8 characters.",
        true
      );
      return null;
    }

    return password;
  }

  function readPasswordPair(
    passwordElement,
    confirmationElement
  ) {
    const password =
      readPasswordInput(passwordElement);

    if (!password) {
      return null;
    }

    if (
      password !==
      (confirmationElement?.value || "")
    ) {
      setAccountStatus(
        "The two passwords do not match.",
        true
      );
      return null;
    }

    return password;
  }

  function clearPasswordFields() {
    [
      elements.signInPassword,
      elements.setupPassword,
      elements.setupPasswordConfirm,
      elements.newPassword,
      elements.newPasswordConfirm,
      elements.recoveryPassword,
      elements.recoveryPasswordConfirm
    ].forEach((element) => {
      if (element) {
        element.value = "";
      }
    });
  }

  function setAccountBusy(isBusy) {
    elements.accountDialog
      ?.querySelectorAll(
        "[data-account-control]"
      )
      .forEach((element) => {
        element.disabled = isBusy;
      });
  }

  function isNetworkLoadError(error) {
    const message = String(
      error?.message || error || ""
    ).toLowerCase();

    return (
      error instanceof TypeError ||
      message.includes("load failed") ||
      message.includes("failed to fetch") ||
      message.includes(
        "network request failed"
      ) ||
      message.includes("networkerror")
    );
  }

  function getFriendlyAuthError(
    error,
    fallback
  ) {
    if (isNetworkLoadError(error)) {
      return "Trivia Rush could not contact Supabase. Open the game directly in Safari or Chrome rather than an in-app browser, then try again.";
    }

    return error?.message || fallback;
  }

  async function runAuthRequest(operation) {
    let lastError = null;

    for (
      let attempt = 1;
      attempt <= 2;
      attempt += 1
    ) {
      try {
        return await operation();
      } catch (error) {
        lastError = error;

        if (
          !isNetworkLoadError(error) ||
          attempt === 2
        ) {
          throw error;
        }

        await wait(1200);
      }
    }

    throw lastError;
  }

  async function createAccount() {
    if (!state.user) {
      setAccountStatus(
        "The player account is not ready. Reload the page and try again.",
        true
      );
      return;
    }

    const username =
      readUsernameInput(
        elements.createUsername
      );
    const email =
      readEmailInput(elements.createEmail);

    if (!username || !email) {
      return;
    }

    setAccountBusy(true);
    setAccountStatus(
      "Creating your account…"
    );

    try {
      await saveProfileUsername(username);

      const currentMetadata =
        state.user.user_metadata || {};
      const { data, error } =
        await runAuthRequest(() =>
          supabaseClient.auth.updateUser(
            {
              email,
              data: {
                ...currentMetadata,
                display_name: username,
                account_setup_stage:
                  "awaiting_password",
                password_setup_complete:
                  false
              }
            },
            {
              emailRedirectTo:
                getCurrentPageUrl()
            }
          )
        );

      if (error) {
        throw error;
      }

      if (!updateCurrentUser(data.user)) return;
      setAccountStatus(
        "Verification email sent. Open the link, return to Trivia Rush and choose your password."
      );
    } catch (error) {
      console.error(
        "Could not create account:",
        error
      );
      const message =
        getFriendlyAuthError(
          error,
          "Account creation failed."
        );
      setAccountStatus(
        message.toLowerCase().includes(
          "already"
        )
          ? "That email or username is already in use. Try signing in instead."
          : message,
        true
      );
    } finally {
      setAccountBusy(false);
      updateAccountUI();
    }
  }

  async function finishAccountSetup() {
    const password = readPasswordPair(
      elements.setupPassword,
      elements.setupPasswordConfirm
    );

    if (!password) {
      return;
    }

    setAccountBusy(true);
    setAccountStatus(
      "Finishing account setup…"
    );

    try {
      const currentMetadata =
        state.user?.user_metadata || {};
      const { data, error } =
        await runAuthRequest(() =>
          supabaseClient.auth.updateUser({
            password,
            data: {
              ...currentMetadata,
              account_setup_stage:
                "complete",
              password_setup_complete: true
            }
          })
        );

      if (error) {
        throw error;
      }

      if (!updateCurrentUser(data.user)) return;
      clearPasswordFields();
      setAccountStatus(
        "Account created successfully. Your scores are protected."
      );
      updateAccountUI();
    } catch (error) {
      console.error(
        "Could not finish account setup:",
        error
      );
      setAccountStatus(
        getFriendlyAuthError(
          error,
          "Account setup failed."
        ),
        true
      );
    } finally {
      setAccountBusy(false);
    }
  }

  async function signInToAccount() {
    const email =
      readEmailInput(elements.signInEmail);
    const password =
      readPasswordInput(
        elements.signInPassword
      );

    if (!email || !password) {
      return;
    }

    setAccountBusy(true);
    setAccountStatus("Signing in…");
    const version = state.accountVersion;

    try {
      const { data, error } =
        await runAuthRequest(() =>
          supabaseClient.auth
            .signInWithPassword({
              email,
              password
            })
        );

      if (error) {
        throw error;
      }

      if (state.accountVersion !== version && data.user.id !== state.user?.id) return;
      setPlayer(data.user);
      state.profile = null;
      state.recoveryMode = false;

      if (
        !hasCompletedPasswordSetup()
      ) {
        const currentMetadata =
          state.user.user_metadata || {};
        const {
          data: updatedData,
          error: metadataError
        } = await supabaseClient.auth
          .updateUser({
            data: {
              ...currentMetadata,
              account_setup_stage:
                "complete",
              password_setup_complete: true
            }
          });

        if (
          !metadataError &&
          updatedData.user
        ) {
          if (!updateCurrentUser(updatedData.user)) return;
        }
      }

      await loadPlayerProfile();
      clearPasswordFields();
      setAccountStatus(
        "Signed in successfully. Your saved progress has been restored."
      );
      updateAccountUI();
    } catch (error) {
      console.error(
        "Could not sign in:",
        error
      );
      setAccountStatus(
        isNetworkLoadError(error)
          ? getFriendlyAuthError(error)
          : "Sign-in failed. Check your email address and password.",
        true
      );
    } finally {
      setAccountBusy(false);
    }
  }

  async function saveUsername() {
    const username =
      readUsernameInput(
        elements.manageUsername
      );

    if (!username) {
      return;
    }

    setAccountBusy(true);
    setAccountStatus(
      "Saving username…"
    );

    try {
      await saveProfileUsername(username);

      const currentMetadata =
        state.user?.user_metadata || {};
      const { data, error } =
        await supabaseClient.auth
          .updateUser({
            data: {
              ...currentMetadata,
              display_name: username
            }
          });

      if (error) {
        console.warn(
          "Username metadata was not updated:",
          error
        );
      } else if (!updateCurrentUser(data.user)) {
        return;
      }

      setAccountStatus(
        "Username updated. Your player number and scores are unchanged."
      );
      updateAccountUI();
    } catch (error) {
      console.error(
        "Could not save username:",
        error
      );
      setAccountStatus(
        error?.message ||
          "Username could not be saved.",
        true
      );
    } finally {
      setAccountBusy(false);
    }
  }

  async function changePassword() {
    const password = readPasswordPair(
      elements.newPassword,
      elements.newPasswordConfirm
    );

    if (!password) {
      return;
    }

    setAccountBusy(true);
    setAccountStatus(
      "Changing password…"
    );

    try {
      const currentMetadata =
        state.user?.user_metadata || {};
      const { data, error } =
        await runAuthRequest(() =>
          supabaseClient.auth.updateUser({
            password,
            data: {
              ...currentMetadata,
              account_setup_stage:
                "complete",
              password_setup_complete: true
            }
          })
        );

      if (error) {
        throw error;
      }

      if (!updateCurrentUser(data.user)) return;
      clearPasswordFields();
      setAccountStatus(
        "Password changed successfully."
      );
    } catch (error) {
      console.error(
        "Could not change password:",
        error
      );
      setAccountStatus(
        getFriendlyAuthError(
          error,
          "Password could not be changed."
        ),
        true
      );
    } finally {
      setAccountBusy(false);
    }
  }

  async function sendPasswordResetEmail() {
    const email =
      readEmailInput(elements.signInEmail);

    if (!email) {
      return;
    }

    setAccountBusy(true);
    setAccountStatus(
      "Sending password-reset email…"
    );

    try {
      const { error } =
        await runAuthRequest(() =>
          supabaseClient.auth
            .resetPasswordForEmail(
              email,
              {
                redirectTo:
                  getGameLinkBase()
              }
            )
        );

      if (error) {
        throw error;
      }

      setAccountStatus(
        "Check your email for a password-reset link."
      );
    } catch (error) {
      console.error(
        "Could not send reset email:",
        error
      );
      setAccountStatus(
        getFriendlyAuthError(
          error,
          "The reset email could not be sent."
        ),
        true
      );
    } finally {
      setAccountBusy(false);
    }
  }

  async function completePasswordRecovery() {
    const password = readPasswordPair(
      elements.recoveryPassword,
      elements.recoveryPasswordConfirm
    );

    if (!password) {
      return;
    }

    setAccountBusy(true);
    setAccountStatus(
      "Saving new password…"
    );

    try {
      const currentMetadata =
        state.user?.user_metadata || {};
      const { data, error } =
        await runAuthRequest(() =>
          supabaseClient.auth.updateUser({
            password,
            data: {
              ...currentMetadata,
              account_setup_stage:
                "complete",
              password_setup_complete: true
            }
          })
        );

      if (error) {
        throw error;
      }

      if (!updateCurrentUser(data.user)) return;
      state.recoveryMode = false;
      clearPasswordFields();
      setAccountStatus(
        "Password reset successfully."
      );
      updateAccountUI();
    } catch (error) {
      console.error(
        "Could not reset password:",
        error
      );
      setAccountStatus(
        getFriendlyAuthError(
          error,
          "Password could not be reset."
        ),
        true
      );
    } finally {
      setAccountBusy(false);
    }
  }

  async function signOutAccount() {
    setAccountBusy(true);
    setAccountStatus("Signing out…");

    try {
      await withTimeout(setPresence(false), 1200).catch(() => {});
      const { error: signOutError } =
        await supabaseClient.auth.signOut(isDiscordActivity() ? undefined : { scope:"local" });

      if (signOutError) {
        throw signOutError;
      }

      const { data, error } =
        await supabaseClient.auth
          .signInAnonymously();

      if (error) {
        throw error;
      }

      setPlayer(data.user);
      state.profile = null;
      state.recoveryMode = false;
      state.accountMode = "create";
      localStorage.removeItem(
        "triviaRushPlayerName"
      );

      await loadPlayerProfile();
      clearPasswordFields();
      setAccountStatus(
        "Signed out. You are now playing as a guest."
      );
      updateAccountUI();
    } catch (error) {
      console.error(
        "Could not sign out:",
        error
      );
      setAccountStatus(
        getFriendlyAuthError(
          error,
          "Could not sign out."
        ),
        true
      );
    } finally {
      setAccountBusy(false);
    }
  }

  async function loadQuestionCategories() {
    elements.startButton.disabled = true;
    setStartStatus("Loading the question bank…");

    const { data, error } = await readOptionalRpc("get_question_categories", {});

    if (error) {
      console.error("Could not load question categories:", error);
      offerQuestionRetry("We couldn’t load the questions. Check your connection.");
      return;
    }

    const categories = (Array.isArray(data) ? data : [])
      .map((category) => ({
        id: String(category.category_id || "").trim().toLowerCase(),
        label: String(category.label || "").trim(),
        questionCount: Number(category.question_count || 0),
        iconKey: String(category.icon_key || "").trim().toLowerCase(),
        color: String(category.color || "").trim().toUpperCase(),
        sortOrder: Number(category.sort_order || 0)
      }))
      .filter((category) =>
        category.id &&
        category.label &&
        category.questionCount >= 80
      );

    if (categories.length === 0) {
      console.warn("No active category met the 80-question minimum.");
      offerQuestionRetry("No categories are available yet. Try again in a moment.");
      return;
    }

    state.categories = categories;
    populateCategories();
    buildLeaderboardCategoryFilters();
    elements.startButton.disabled = false;
    setStartStatus("");
    void loadHomeRankings();
  }

  function offerQuestionRetry(message) {
    setStartStatus(message, true);
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "secondary-button";
    retry.textContent = "Retry questions";
    retry.addEventListener("click", () => void loadQuestionCategories(), { once: true });
    elements.startStatus.append(" ", retry);
  }

  function setStartStatus(message, isError = false) {
    if (!elements.startStatus) {
      return;
    }

    elements.startStatus.textContent = message;
    elements.startStatus.classList.toggle("error", isError);
  }

  function populateCategories() {
    const options = [
      { id: "mixed", label: "All categories", iconKey: "brain", color: "#FFD335" },
      ...state.categories
    ];

    elements.categorySelect.replaceChildren();
    options.forEach((category) => {
      const option = document.createElement("option");
      option.value = category.id;
      option.textContent = category.label;
      option.dataset.iconKey = category.iconKey || "brain";
      option.dataset.color = category.color || "#7C83FF";
      elements.categorySelect.appendChild(option);
    });

    if (elements.duelCategorySelect) {
      elements.duelCategorySelect.replaceChildren();
      options.forEach((category) => {
        const option = document.createElement("option");
        option.value = category.id;
        option.textContent = category.label;
        elements.duelCategorySelect.appendChild(option);
      });
    }
  }

  // Category IDs and labels come from the same controlled database RPC used
  // by the game selector. This keeps question delivery, stored sessions and
  // leaderboard filters on one taxonomy.
  function buildLeaderboardCategoryFilters() {
    if (!elements.leaderboardCategorySelect) {
      return;
    }

    const categories = [
      { id: "overall", label: "Overall" },
      { id: "mixed", label: "Mixed" },
      ...state.categories.map(({ id, label }) => ({ id, label }))
    ];

    state.leaderboardCategories = categories;

    if (
      !categories.some(
        (category) =>
          category.id ===
          state.leaderboardCategory
      )
    ) {
      state.leaderboardCategory = "overall";
    }

    elements.leaderboardCategorySelect
      .replaceChildren();
    elements.leaderboardCategoryMenu
      ?.replaceChildren();

    categories.forEach((category) => {
      const option =
        document.createElement("option");

      option.value = category.id;
      option.textContent = category.label;

      elements.leaderboardCategorySelect
        .appendChild(option);

      if (elements.leaderboardCategoryMenu) {
        const menuOption =
          document.createElement("button");
        const optionLabel =
          document.createElement("span");
        const optionCheck =
          document.createElement("span");

        menuOption.type = "button";
        menuOption.className =
          "leaderboard-category-option";
        menuOption.dataset.leaderboardCategory =
          category.id;
        menuOption.setAttribute("role", "option");

        optionLabel.textContent = category.label;
        optionCheck.className =
          "leaderboard-category-option-check";
        optionCheck.textContent = "✓";
        optionCheck.setAttribute("aria-hidden", "true");

        menuOption.append(optionLabel, optionCheck);
        elements.leaderboardCategoryMenu
          .appendChild(menuOption);
      }
    });

    elements.leaderboardCategorySelect.value =
      state.leaderboardCategory;
    updateLeaderboardCategoryControl();
  }


  function getLeaderboardCategoryOptions() {
    return [
      ...elements.leaderboardCategoryMenu
        ?.querySelectorAll(
          "[data-leaderboard-category]"
        ) || []
    ];
  }


  function updateLeaderboardCategoryControl() {
    const selectedCategory =
      state.leaderboardCategories.find(
        (category) =>
          category.id ===
          state.leaderboardCategory
      );

    if (elements.leaderboardCategoryButtonText) {
      elements.leaderboardCategoryButtonText.textContent =
        selectedCategory?.label || "Overall";
    }

    getLeaderboardCategoryOptions()
      .forEach((option) => {
        const selected =
          option.dataset.leaderboardCategory ===
          state.leaderboardCategory;

        option.classList.toggle("selected", selected);
        option.setAttribute(
          "aria-selected",
          String(selected)
        );
      });
  }


  function closeLeaderboardCategoryMenu(
    restoreFocus = false
  ) {
    if (
      !elements.leaderboardCategoryButton ||
      !elements.leaderboardCategoryMenu
    ) {
      return;
    }

    elements.leaderboardCategoryMenu.hidden = true;
    elements.leaderboardCategoryButton.classList
      .remove("open");
    elements.leaderboardCategoryButton.setAttribute(
      "aria-expanded",
      "false"
    );

    if (restoreFocus) {
      elements.leaderboardCategoryButton.focus();
    }
  }


  function openLeaderboardCategoryMenu(
    focusTarget = "selected"
  ) {
    if (
      !elements.leaderboardCategoryButton ||
      !elements.leaderboardCategoryMenu
    ) {
      return;
    }

    elements.leaderboardCategoryMenu.hidden = false;
    elements.leaderboardCategoryButton.classList
      .add("open");
    elements.leaderboardCategoryButton.setAttribute(
      "aria-expanded",
      "true"
    );

    const options = getLeaderboardCategoryOptions();
    const selectedIndex = Math.max(
      0,
      options.findIndex(
        (option) =>
          option.dataset.leaderboardCategory ===
          state.leaderboardCategory
      )
    );
    const targetIndex =
      focusTarget === "first"
        ? 0
        : focusTarget === "last"
          ? options.length - 1
          : selectedIndex;

    options[targetIndex]?.focus();
  }


  function selectLeaderboardCategoryFromMenu(
    category
  ) {
    if (elements.leaderboardCategorySelect) {
      elements.leaderboardCategorySelect.value = category;
    }

    closeLeaderboardCategoryMenu(true);
    setLeaderboardCategory(category);
    updateLeaderboardCategoryControl();
  }
  function bindEvents() {
    elements.categorySelect.addEventListener("change", loadHomeRankings);
    document.querySelector(".brand")?.addEventListener("click", (event) => {
      event.preventDefault();
      showHome();
    });
    document.addEventListener("trivia-rush:navigate-home", showHome);
    elements.notificationButton?.addEventListener("click", () => friends ? void friends.open() : openNotifications());
    elements.duelButton?.addEventListener("click", openSocialScreen);
    elements.closeSocialButton?.addEventListener("click", closeSocialScreen);
    elements.openAccountForDuelButton?.addEventListener("click", () => openAccountDialog(true));
    elements.duelFormatSelect?.addEventListener("change", updateDuelFormatUI);
    elements.createDuelButton?.addEventListener("click", createDuel);
    elements.joinDuelButton?.addEventListener("click", () => joinDuel(elements.duelRoomCode.value));
    elements.copyDuelLinkButton?.addEventListener("click", copyDuelInviteLink);
    elements.startTurnChallengeButton?.addEventListener("click", () => startTurnChallenge());
    elements.declineTurnChallengeButton?.addEventListener("click", () => declineTurnChallenge());
    elements.cancelDuelButton?.addEventListener("click", cancelWaitingDuel);
    elements.backFromDuelWaitingButton?.addEventListener("click", openSocialScreen);
    elements.addFriendButton?.addEventListener("click", addFriend);
    elements.historyOpponentFilter?.addEventListener("change", () => void loadDuelHistory());
    window.addEventListener("trivia-rush:history-request", event => void loadDuelHistory(event.detail));
    elements.leaveDuelButton.addEventListener("click", () => confirmDuelExit());
    elements.stayDuelButton.addEventListener("click", () => elements.leaveDuelDialog.close());
    elements.confirmLeaveDuel.addEventListener("click", leaveLiveDuel);
    elements.leaveDuelDialog.addEventListener("cancel", event => {
      if (elements.confirmLeaveDuel.disabled) event.preventDefault();
    });
    elements.duelPassButton?.addEventListener("click", () => submitDuelAnswer(null));
    elements.duelRematchButton?.addEventListener("click", createRematch);
    elements.duelResultsHomeButton?.addEventListener("click", openSocialScreen);
    elements.duelLeaderboardFormatButtons.forEach((button) => {
      button.addEventListener("click", () => {
        setDuelLeaderboardFormat(button.dataset.duelLeaderboardFormat);
      });
    });
    elements.markNotificationsReadButton?.addEventListener("click", markAllNotificationsRead);
    elements.pushNotificationsButton?.addEventListener("click", togglePushNotifications);
    [
      elements.challengeNotificationsToggle,
      elements.friendNotificationsToggle,
      elements.emailNotificationsToggle
    ].forEach((control) => control?.addEventListener("change", saveNotificationPreferences));
    elements.startButton?.addEventListener(
      "click",
      beginCountdown
    );
    document.querySelector("#changeCategory").addEventListener("click", showHome);
    document.querySelector("#resultLeaderboard").addEventListener("click", () =>
      openLeaderboard({ mode: "solo", category: soloRankingCategory(state.selectedCategory), id: state.completedSessionId }));
    document.querySelector("#duelViewRankings")?.addEventListener("click", () =>
      openLeaderboard({ mode: "duels", format: state.duelState?.match_format || "live", id: state.duelState?.match_id }));
    elements.playAgainButton?.addEventListener(
      "click",
      beginCountdown
    );
    elements.homeButton?.addEventListener(
      "click",
      showHome
    );
    elements.passButton?.addEventListener(
      "click",
      passQuestion
    );
    elements.voiceButton?.addEventListener(
      "click",
      toggleVoiceRecognition
    );
    document.querySelector("#repeatQuestion")?.addEventListener("click", () => {
      if (!state.locked && state.currentQuestion && state.hostEnabled) {
        stopRecognition();
        speakQuestion();
      }
    });
    elements.hostToggle?.addEventListener(
      "click",
      toggleHost
    );

    elements.leaderboardButton
      ?.addEventListener(
        "click",
        openLeaderboard
      );
    elements.closeLeaderboardButton
      ?.addEventListener(
        "click",
        closeLeaderboard
      );
    elements.leaderboardRetryButton
      ?.addEventListener(
        "click",
        loadLeaderboard
      );

    elements.leaderboardPeriodButtons
      .forEach((button) => {
        button.addEventListener(
          "click",
          () => {
            setLeaderboardPeriod(
              button.dataset
                .leaderboardPeriod
            );
          }
        );
      });

    elements.leaderboardCategorySelect
      ?.addEventListener(
        "change",
        () => {
          setLeaderboardCategory(
            elements.leaderboardCategorySelect.value
          );
        }
      );

    elements.leaderboardCategoryButton
      ?.addEventListener(
        "click",
        () => {
          if (elements.leaderboardCategoryMenu?.hidden) {
            openLeaderboardCategoryMenu();
          } else {
            closeLeaderboardCategoryMenu();
          }
        }
      );

    elements.leaderboardCategoryButton
      ?.addEventListener(
        "keydown",
        (event) => {
          if (
            ![
              "ArrowDown",
              "ArrowUp",
              "Home",
              "End"
            ].includes(event.key)
          ) {
            return;
          }

          event.preventDefault();
          openLeaderboardCategoryMenu(
            event.key === "Home"
              ? "first"
              : event.key === "End"
                ? "last"
                : "selected"
          );
        }
      );

    elements.leaderboardCategoryMenu
      ?.addEventListener(
        "click",
        (event) => {
          const option = event.target.closest(
            "[data-leaderboard-category]"
          );

          if (!option) {
            return;
          }

          selectLeaderboardCategoryFromMenu(
            option.dataset.leaderboardCategory
          );
        }
      );

    elements.leaderboardCategoryMenu
      ?.addEventListener(
        "keydown",
        (event) => {
          const options =
            getLeaderboardCategoryOptions();
          const currentIndex =
            options.indexOf(document.activeElement);

          if (event.key === "Escape") {
            event.preventDefault();
            closeLeaderboardCategoryMenu(true);
            return;
          }

          if (event.key === "Tab") {
            closeLeaderboardCategoryMenu();
            return;
          }

          if (
            event.key === "Enter" ||
            event.key === " "
          ) {
            const selectedOption =
              options[currentIndex];

            if (selectedOption) {
              event.preventDefault();
              selectLeaderboardCategoryFromMenu(
                selectedOption.dataset
                  .leaderboardCategory
              );
            }
            return;
          }

          if (
            ![
              "ArrowDown",
              "ArrowUp",
              "Home",
              "End"
            ].includes(event.key) ||
            options.length === 0
          ) {
            return;
          }

          event.preventDefault();
          let nextIndex = currentIndex;

          if (event.key === "Home") {
            nextIndex = 0;
          } else if (event.key === "End") {
            nextIndex = options.length - 1;
          } else if (event.key === "ArrowDown") {
            nextIndex =
              (Math.max(currentIndex, -1) + 1) %
              options.length;
          } else {
            nextIndex =
              (currentIndex - 1 + options.length) %
              options.length;
          }

          options[nextIndex]?.focus();
        }
      );

    document.addEventListener(
      "click",
      (event) => {
        if (
          !elements.leaderboardCategoryMenu?.hidden &&
          !event.target.closest(
            ".leaderboard-category-select-wrap"
          )
        ) {
          closeLeaderboardCategoryMenu();
        }
      }
    );

    elements.retrySaveButton
      ?.addEventListener(
        "click",
        () => {
          void saveGameResult();
        }
      );

    elements.accountButton?.addEventListener(
      "click",
      () => openAccountDialog(true)
    );
    elements.closeAccountDialogButton
      ?.addEventListener(
        "click",
        closeAccountDialog
      );
    elements.showCreateAccountButton
      ?.addEventListener(
        "click",
        () => setAccountMode("create")
      );
    elements.showSignInButton
      ?.addEventListener(
        "click",
        () => setAccountMode("signin")
      );
    elements.createAccountButton
      ?.addEventListener(
        "click",
        createAccount
      );
    elements.signInButton
      ?.addEventListener(
        "click",
        signInToAccount
      );
    elements.forgotPasswordButton
      ?.addEventListener(
        "click",
        sendPasswordResetEmail
      );
    elements.finishAccountSetupButton
      ?.addEventListener(
        "click",
        finishAccountSetup
      );
    elements.saveUsernameButton
      ?.addEventListener(
        "click",
        saveUsername
      );
    elements.changePasswordButton
      ?.addEventListener(
        "click",
        changePassword
      );
    elements.completeRecoveryButton
      ?.addEventListener(
        "click",
        completePasswordRecovery
      );
    elements.signOutButton
      ?.addEventListener(
        "click",
        signOutAccount
      );

    elements.accountDialog?.addEventListener(
      "click",
      (event) => {
        if (
          event.target ===
          elements.accountDialog
        ) {
          closeAccountDialog();
        }
      }
    );

    elements.howToButton?.addEventListener(
      "click",
      () => {
        elements.howToDialog?.showModal();
      }
    );
    elements.closeDialogButton
      ?.addEventListener(
        "click",
        () => {
          elements.howToDialog?.close();
        }
      );
    elements.howToDialog?.addEventListener(
      "click",
      (event) => {
        if (
          event.target ===
          elements.howToDialog
        ) {
          elements.howToDialog.close();
        }
      }
    );

    document.addEventListener(
      "keydown",
      handleKeyboard
    );
  }

  function showScreen(screen) {
    profiles?.close();
    if (screen !== elements.leaderboardScreen) rankings?.leave();
    if (screen === elements.startScreen || !screen.classList.contains("active")) {
      document.querySelector(".app-shell")?.scrollTo?.({ top: 0, behavior: "instant" });
      for (const panel of screen.querySelectorAll?.(".result-card, .result-details") || []) {
        panel.scrollTop = 0;
      }
    }
    if (screen !== elements.gameScreen) window.TriviaRushVoice?.stop("solo");
    if (screen !== elements.duelGameScreen) window.TriviaRushVoice?.stop("duel");
    if (reviewDialog.open && !screen.classList.contains("active")) reviewDialog.close();
    if (screen === elements.startScreen && !screen.classList.contains("active") && state.user) {
      void window.TriviaRushCategoryProgressionUI?.refresh();
    }
    elements.screens.forEach((item) => {
      item.classList.toggle(
        "active",
        item === screen
      );
    });

    dailyHub?.screenChanged?.(screen);
    friends?.screenChanged(screen);
    const gameIsRunning =
      screen === elements.gameScreen ||
      screen === elements.countdownScreen ||
      screen === elements.duelWaitingScreen ||
      screen === elements.duelGameScreen;

    identity?.sync();
    window.TriviaRushAudio?.screen();

    if (screen === elements.startScreen) void loadHomeRankings();

    document.querySelector(".brand")?.setAttribute("aria-disabled", String(gameIsRunning));
    if (elements.homeButton) elements.homeButton.hidden = gameIsRunning;

    if (elements.leaderboardButton) {
      elements.leaderboardButton.disabled =
        gameIsRunning;
    }

    if (elements.accountButton) {
      elements.accountButton.disabled =
        gameIsRunning;
    }

    if (elements.duelButton) {
      elements.duelButton.disabled = gameIsRunning;
    }

    if (elements.notificationButton) {
      elements.notificationButton.disabled = gameIsRunning;
    }
  }

  async function beginCountdown() {
    if (state.starting || document.documentElement.dataset.discordLayout === "pip") {
      return;
    }

    const account = state.accountVersion;
    state.starting = true;
    const profileReady =
      await ensurePlayerProfile();

    if (account !== state.accountVersion) return;
    if (!profileReady) {
      state.starting = false;
      return;
    }

    state.selectedCategory =
      elements.categorySelect.value;

    resetGame();
    void captureRoundBest();

    showScreen(
      elements.countdownScreen
    );

    stopSpeaking();

    if (state.hostEnabled) {
      speak("Get ready.");
    }

    const values = [
      "3",
      "2",
      "1",
      "GO!"
    ];

    for (const value of values) {
      if (account !== state.accountVersion) return;
      elements.countdownNumber.textContent =
        value;

      if (value !== "GO!") window.TriviaRushAudio?.cue("countdown", .78);

      await wait(
        value === "GO!" ? 450 : 650
      );
    }

    if (account === state.accountVersion) await startGame();
  }

  function resetGame() {
    state.soloStep = null;
    state.currentQuestion = null;
    state.questionIndex = 0;
    state.score = 0;
    state.streak = 0;
    state.bestStreak = 0;
    state.correct = 0;
    state.answered = 0;
    state.soloMisses.clear();
    state.remainingMs = 60 * 1000;
    state.durationSeconds = 60;
    state.runId = null;
    state.completedSessionId = null;
    state.serverEndsAtMs = 0;
    state.serverClockOffsetMs = 0;
    state.locked = false;
    state.gameEnded = false;
    state.scoreSaved = false;
    state.savingRunId = null;
    state.saveFailed = false;
    window.dispatchEvent(new Event("trivia-rush:solo-reset"));
    window.renderRushReward?.(document.querySelector("#soloReward"));
    mastery?.renderResult?.(document.querySelector("#soloAchievements"));
    state.responseTimes = [];

    if (state.pendingQuestionTimer !== null) {
      window.clearTimeout(
        state.pendingQuestionTimer
      );
      state.pendingQuestionTimer = null;
    }

    if (elements.retrySaveButton) {
      elements.retrySaveButton.hidden = true;
    }

    updateHud();

    elements.feedback.textContent = "";
    elements.roundDetails.open = false;
  }

  async function startGame() {
    elements.countdownNumber.textContent = "STARTING…";

    const version = state.accountVersion;
    const { data, error } = await readOptionalRpc(
      "start_solo_game",
      {
        p_game_mode: "rush_60",
        p_category: state.selectedCategory
      }
    );

    if (version !== state.accountVersion) return;
    if (error || !data?.run_id || !data?.question) {
      // Another tab may have started a round or the response may have been lost.
      const recovery = await readRecovery();
      if (version !== state.accountVersion) return;
      if (recovery?.solo) return resumeSolo(recovery);
      console.error("Could not start the game:", error);
      showScreen(elements.startScreen);
      setStartStatus(
        "Couldn’t start or resume a round. Check your connection and try again.",
        true
      );
      state.starting = false;
      return;
    }

    setStartStatus("");
    state.starting = false;
    state.runId = data.run_id;
    state.durationSeconds = Number(data.duration_seconds) || 60;
    syncServerClock(data.server_now);
    state.serverEndsAtMs = Date.parse(data.ends_at);
    applyAuthoritativeStats(data);
    setCurrentQuestion(data.question);

    showScreen(elements.gameScreen);
    renderQuestion();
    timerLoop();
  }

  function timerLoop() {
    state.remainingMs = Math.max(
      0,
      state.serverEndsAtMs - serverNowMs()
    );

    const seconds = Math.ceil(state.remainingMs / 1000);
    const ratio = state.remainingMs / (state.durationSeconds * 1000);

    elements.timerValue.textContent = String(seconds);
    elements.timerProgress.style.strokeDashoffset = String(TIMER_CIRCUMFERENCE * (1 - ratio));

    if (seconds <= 10) {
      elements.timerProgress.style.stroke = "var(--red)";
    } else if (seconds <= 20) {
      elements.timerProgress.style.stroke = "var(--yellow)";
    } else {
      elements.timerProgress.style.stroke = "var(--green)";
    }

    if (state.remainingMs <= 0) {
      void endGame();
      return;
    }

    state.timerFrame = requestAnimationFrame(timerLoop);
  }

  // A step owns every write, read and delayed callback for one Solo position.
  // The server's request ID and position guard cover both retries and other tabs.
  function soloStep(request = null) {
    const step = { account: state.accountVersion, run: state.runId, request };
    state.soloStep = step;
    return step;
  }

  function currentStep(step) {
    return state.soloStep === step && step.account === state.accountVersion &&
      step.run === state.runId && !state.gameEnded;
  }

  function scheduleQuestion(step, delay) {
    if (!currentStep(step)) return;
    clearTimeout(state.pendingQuestionTimer);
    state.pendingQuestionTimer = window.setTimeout(() => {
      if (currentStep(step)) void nextQuestion(step);
    }, Math.max(40, delay));
  }

  function offerSoloRetry(step, repeatWrite) {
    if (!currentStep(step)) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary-button";
    button.textContent = repeatWrite ? "Retry " + (step.request.p_selected_index == null ? "Pass" : "answer") : "Check round";
    button.onclick = () => {
      if (!currentStep(step) || button.disabled) return;
      button.disabled = true;
      if (repeatWrite) void sendSoloStep(step);
      else void nextQuestion(step);
    };
    elements.feedback.className = "feedback wrong";
    elements.feedback.replaceChildren("Connection interrupted. ", button);
  }

  async function nextQuestion(step = soloStep(), retry = true) {
    if (!currentStep(step)) return;
    state.pendingQuestionTimer = null;
    if (state.remainingMs <= 0 || serverNowMs() >= state.serverEndsAtMs) {
      void endGame();
      return;
    }
    stopRecognition();
    elements.feedback.textContent = "";
    elements.feedback.className = "feedback";
    let data;
    try {
      const result = await withTimeout(supabaseClient.rpc("get_current_solo_question",
        { p_run_id: step.run }), 2200);
      if (!result.error) data = result.data;
    } catch { /* A lost read can be repeated without submitting another choice. */ }
    if (!currentStep(step)) return;
    if (data?.run_id && data.run_id !== step.run) data = null;
    if (data?.status === "completed" || data?.status === "expired") {
      void endGame(data);
      return;
    }
    if (data?.status === "waiting" && Number.isFinite(Date.parse(data.available_at))) {
      syncSoloClock(data);
      elements.feedback.textContent = "Answer saved. Next question coming up…";
      scheduleQuestion(step, Date.parse(data.available_at) - serverNowMs());
      return;
    }
    if (data?.status !== "active" || !data.question ||
        (step.request && Number(data.question.position) < step.request.p_position)) {
      if (!retry) return offerSoloRetry(step, false);
      elements.feedback.textContent = "Checking your round…";
      state.pendingQuestionTimer = window.setTimeout(() => {
        if (currentStep(step)) void nextQuestion(step, false);
      }, 700);
      return;
    }
    syncSoloClock(data);
    if (serverNowMs() >= state.serverEndsAtMs) return void endGame(data);
    applyAuthoritativeStats(data);
    if (step.uncertain && Number(data.question.position) === step.request.p_position) {
      // A timed-out write may still be travelling. Only that exact choice
      // may be resent until a later position or an authoritative failure.
      return offerSoloRetry(step, true);
    }
    state.soloStep = null;
    setCurrentQuestion(data.question);
    state.locked = false;
    renderQuestion();
  }

  function syncSoloClock(data) {
    // A delayed reply cannot add time back to this run.
    const now = serverNowMs();
    if (Date.parse(data.server_now) > now) syncServerClock(data.server_now);
    const end = Date.parse(data.ends_at);
    if (Number.isFinite(end)) state.serverEndsAtMs = Math.min(state.serverEndsAtMs, end);
  }

  function renderQuestion() {
    const question = state.currentQuestion;
    const category = state.categories.find((item) => item.id === question.categoryId);
    elements.categoryBadge.textContent = question.categoryLabel;
    if (elements.categoryIcon) {
      elements.categoryIcon.dataset.categoryIcon = category?.iconKey || "brain";
    }
    elements.questionNumber.textContent = String(state.questionIndex);
    elements.questionText.textContent = question.question;
    elements.questionText.closest?.(".question-card")?.scrollTo?.({ top: 0, behavior: "instant" });
    elements.answerGrid.innerHTML = "";

    question.answers.forEach((answer, index) => {
      const button = document.createElement("button");
      button.className = "answer-button";
      button.type = "button";
      button.dataset.index = String(index);
      button.innerHTML = `<span class="answer-key">${String.fromCharCode(65 + index)}</span><span>${escapeHtml(answer)}</span>`;
      button.addEventListener("click", () => selectAnswer(index));
      elements.answerGrid.appendChild(button);
    });
    window.TriviaRushAudio?.cue("question", .6);
    if (window.TriviaRushVoice) {
      window.TriviaRushVoice.show("solo", question.position, question.question, question.answers);
    } else if (state.hostEnabled) speakQuestion();
  }

  function passQuestion() {
    return selectAnswer(null);
  }

  async function selectAnswer(index) {
    if (state.locked || !state.currentQuestion || state.gameEnded || state.remainingMs <= 0) return;
    state.locked = true;
    stopRecognition();
    stopSpeaking();
    if (index !== null) window.TriviaRushAudio?.cue("lock", .75);
    for (const button of elements.answerGrid.querySelectorAll(".answer-button")) button.disabled = true;
    const request = Object.freeze({
      p_run_id: state.runId,
      p_position: state.currentQuestion.position,
      p_selected_index: index,
      p_request_id: createRequestId()
    });
    await sendSoloStep(soloStep(request));
  }

  async function sendSoloStep(step) {
    if (!currentStep(step)) return;
    const index = step.request.p_selected_index;
    elements.feedback.textContent = "Checking your answer…";
    let response;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!currentStep(step)) return;
      if (serverNowMs() >= state.serverEndsAtMs) return void endGame();
      try {
        const result = await withTimeout(supabaseClient.rpc("submit_solo_answer", step.request), 1800);
        if (!currentStep(step)) return;
        if (!result.error && result.data) {
          response = result.data;
          break;
        }
      } catch {
        if (!currentStep(step)) return;
        step.uncertain = true;
      }
      if (attempt === 0 && state.remainingMs > 500) await wait(250);
      else break;
    }
    if (!currentStep(step)) return;
    if (response?.run_id && response.run_id !== step.run) response = null;
    if (response?.status === "completed" || response?.status === "expired") {
      void endGame(response);
      return;
    }
    if (response?.status === "accepted" && response.is_correct === false &&
        Number(response.position) === step.request.p_position) {
      state.soloMisses.set(step.request.p_position, index === null);
    }
    // A replay describes the earlier grade even after a second tab has
    // advanced or finished. Resolve the live position before rendering it.
    if (response?.status !== "accepted" || response.idempotent_replay ||
        (response.position != null && Number(response.position) !== step.request.p_position)) {
      return nextQuestion(step);
    }
    syncSoloClock(response);
    if (serverNowMs() >= state.serverEndsAtMs) return void endGame(response);
    applyAuthoritativeStats(response);
    const buttons = [...elements.answerGrid.querySelectorAll(".answer-button")];
    revealChoices(buttons, state.currentQuestion.answers, index, response);
    if (index === null) {
      elements.feedback.textContent = `Passed — the answer was ${response.correct_answer}.`;
      elements.feedback.className = "feedback";
      window.TriviaRushAudio?.cue("lock", .55);
    } else {
      showSoloGrade(response);
    }
    scheduleQuestion(step, getNextQuestionDelay(response.next_question_at));
  }

  function showSoloGrade(response) {
    const isCorrect = response.is_correct === true;

    if (isCorrect) {
      elements.feedback.textContent =
        `Correct! +${response.points_awarded}`;

      elements.feedback.className =
        "feedback correct";

      window.TriviaRushAudio?.result(true, state.streak);

      if (state.hostEnabled) {
        speak(
          randomItem([
            "Correct.",
            "That's right.",
            "Nice one.",
            "You got it."
          ])
        );
      }
    } else {

      elements.feedback.textContent =
        `The answer was ${response.correct_answer}.`;

      elements.feedback.className =
        "feedback wrong";

      window.TriviaRushAudio?.result(false);

      if (state.hostEnabled) {
        speak(
          `Not this time. The answer was ${
            response.correct_answer
          }.`
        );
      }
    }
  }

  function setCurrentQuestion(question) {
    state.currentQuestion = {
      position: Number(question.position),
      questionId: Number(question.question_id),
      categoryId: question.category_id,
      categoryLabel: question.category_label,
      difficulty: question.difficulty,
      recordings: question.recordings,
      question: question.question,
      answers: Array.isArray(question.answers) ? question.answers : []
    };
    state.questionIndex = state.currentQuestion.position;
  }

  function applyAuthoritativeStats(payload) {
    state.score = Number(payload.score ?? state.score);
    state.streak = Number(payload.streak ?? state.streak);
    state.bestStreak = Number(payload.best_streak ?? state.bestStreak);
    state.answered = Number(payload.questions_answered ?? state.answered);
    state.correct = Number(payload.correct_answers ?? state.correct);
    updateHud();
  }

  function syncServerClock(serverNow) {
    const parsed = Date.parse(serverNow);
    if (Number.isFinite(parsed)) {
      state.serverClockOffsetMs = parsed - Date.now();
    }
  }

  function serverNowMs() {
    return Date.now() + state.serverClockOffsetMs;
  }

  function getNextQuestionDelay(nextQuestionAt) {
    const parsed = Date.parse(nextQuestionAt);
    return Number.isFinite(parsed)
      ? Math.max(40, parsed - serverNowMs())
      : QUESTION_DELAY_MS;
  }

  function createRequestId() {
    if (window.crypto?.randomUUID) {
      return window.crypto.randomUUID();
    }

    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (character) => {
      const value = Math.floor(Math.random() * 16);
      const nibble = character === "x" ? value : (value & 0x3) | 0x8;
      return nibble.toString(16);
    });
  }

  function updateHud() {
    elements.scoreValue.textContent = state.score.toLocaleString();
    elements.streakValue.textContent = String(state.streak);
    showMultiplier("soloMultiplier", state.streak);
  }

  async function endGame(serverPayload = null) {
    if (state.gameEnded) {
      return;
    }

    state.gameEnded = true;
    state.soloStep = null;

    if (state.pendingQuestionTimer !== null) {
      window.clearTimeout(
        state.pendingQuestionTimer
      );
      state.pendingQuestionTimer = null;
    }

    cancelAnimationFrame(state.timerFrame);

    state.timerFrame = null;
    state.remainingMs = 0;
    state.locked = true;

    stopRecognition();
    stopSpeaking();

    if (serverPayload?.server_now) {
      syncServerClock(serverPayload.server_now);
    }

    if (serverPayload) applyAuthoritativeStats(serverPayload);
    renderSoloResults();
    showScreen(elements.resultsScreen);
    window.TriviaRushAudio?.cue("round-win", .8);
    state.leaderboardRows = [];
    if (state.hostEnabled) {
      speak(`Time. You scored ${state.score} points with ${state.correct} correct answers.`);
    }
    void saveGameResult();
  }

  function renderSoloResults() {
    const accuracy =
      state.answered === 0
        ? 0
        : Math.round(
            (state.correct /
              state.answered) *
              100
          );

    elements.finalScore.textContent =
      state.score.toLocaleString();

    elements.correctTotal.textContent =
      String(state.correct);

    // A pass counts towards the server's answered total. After an unresolved
    // step or another tab advancing the run we only know the combined total.
    const passes = [...state.soloMisses.values()].filter(Boolean).length;
    const missed = state.answered - state.correct;
    const complete = state.soloMisses.size === missed;
    document.querySelector("#incorrectLabel").textContent = complete ? "Incorrect answers" : "Incorrect or passed";
    elements.incorrectTotal.textContent = String(complete ? missed - passes : missed);
    elements.passedTotal.parentElement.hidden = !complete;
    elements.passedTotal.textContent = String(passes);

    elements.accuracyTotal.textContent =
      `${accuracy}%`;

    elements.bestStreakTotal.textContent =
      String(state.bestStreak);

    const topic = state.categories.find(category => category.id === state.selectedCategory)?.label;
    elements.resultTopic.textContent = (topic || "All categories") + " · Solo Rush";
    elements.playAgainButton.textContent = topic ? `Play ${topic} again` : "Play mixed again";
    const best = state.roundBest?.score;
    const saved = state.scoreSaved && Boolean(state.completedSessionId);
    rankings?.impact("solo", saved ? state.completedSessionId : null, soloRankingCategory(state.selectedCategory));
    document.getElementById("resultLeaderboard").textContent = topic ? "View " + topic + " rankings" : "View Solo rankings";
    document.querySelector("#soloReview").hidden = !saved || !state.answered;
    elements.resultComparison.classList.toggle("record", saved && state.answered > 0 &&
      best !== undefined && (best === null || state.score > best));
    elements.resultComparison.textContent = state.scoreSaved && !state.answered ? "No answers this round"
      : saved ? soloComparison(state.score, best, topic || "Solo") : "";
    const target = Math.max(best ?? 0, saved ? state.score : 0);
    elements.replayTarget.textContent = !state.scoreSaved || best === undefined ? ""
      : target ? `Target: beat ${target.toLocaleString()} points` : "Target: get your first correct answer";

    let status = "";
    if (state.saveFailed) status = "Score couldn’t be saved. Try again below.";
    else if (!state.scoreSaved) status = "Saving your result…";
    elements.resultMessage.textContent = status;

  }

  async function saveGameResult() {
    const runId = state.runId;
    if (!runId || state.scoreSaved || state.savingRunId === runId) return;
    state.savingRunId = runId;
    state.saveFailed = false;
    if (elements.retrySaveButton) elements.retrySaveButton.hidden = true;
    renderSoloResults();
    try {
      const finalPayload = await finishGameRun(runId);
      if (state.runId !== runId) return;
      state.scoreSaved = Boolean(finalPayload);
      state.saveFailed = !finalPayload;
      if (finalPayload) {
        state.completedSessionId = finalPayload.session_id || null;
        window.renderRushReward?.(document.querySelector("#soloReward"), finalPayload.reward);
        mastery?.renderResult?.(document.querySelector("#soloAchievements"), finalPayload.achievements, runId);
        applyAuthoritativeStats(finalPayload);
        state.leaderboardRows = [];
        void loadHomeRankings();
      }
    } catch (error) {
      if (state.runId !== runId) return;
      console.error("Could not finalise game result:", error);
      state.saveFailed = true;
    } finally {
      if (state.runId === runId) {
        state.savingRunId = null;
        if (elements.retrySaveButton) elements.retrySaveButton.hidden = !state.saveFailed;
        renderSoloResults();
      }
    }
  }

  async function finishGameRun(runId) {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const { data, error } = await withTimeout(supabaseClient.rpc(
        "finish_solo_game",
        { p_run_id: runId }
      ), 8000);

      if (state.runId !== runId) return null;

      if (!error && data) {
        return data;
      }

      const timerNotExpired = String(error?.message || "")
        .toLowerCase()
        .includes("timer has not expired");

      if (timerNotExpired && attempt < 3) {
        await wait(250);
        continue;
      }

      console.error("Could not finalise game result:", error);
      return null;
    }

    return null;
  }

  function readOptionalRpc(name, params) {
    return withTimeout(supabaseClient.rpc(name, params), 8000)
      .catch(error => ({ data: null, error }));
  }

  function fetchSoloRankings(period, category, limit) {
    const filters = { p_period: period, p_category: category };
    return Promise.all([
      readOptionalRpc("get_leaderboard_v2", { ...filters, p_limit: limit }),
      readOptionalRpc("get_my_leaderboard_rank_v2", filters)
    ]);
  }

  function soloRankingCategory(selection) {
    return selection === "mixed" ? "overall" : selection;
  }

  async function captureRoundBest() {
    const category = soloRankingCategory(state.selectedCategory);
    const userId = state.user?.id;
    const home = state.homeBest;
    state.homeBest = null;
    ++state.homeRanksRequestId;
    const snapshot = { score: undefined };
    state.roundBest = snapshot;
    if (home && home.category === category && home.userId === userId) {
      snapshot.score = home.score;
      return;
    }
    // Replays bypass Home. Read during the countdown so Play never waits on rankings.
    const { data, error } = await readOptionalRpc("get_my_leaderboard_rank_v2", { p_period: "all", p_category: category });
    if (error || state.gameEnded || state.roundBest !== snapshot || state.user?.id !== userId) return;
    const row = Array.isArray(data) ? data[0] : data;
    snapshot.score = row ? Number(row.high_score) : null;
  }

  // Clear the last score synchronously, even when auth changes away from Home.
  function clearHomeScores() {
    ++state.homeRanksRequestId;
    state.homeBest = null;
    elements.mobileSoloGoal.textContent = "Solo challenge";
    elements.homeSoloStats.hidden = true;
    elements.startHighScore.textContent = "";
    elements.startAccuracy.textContent = "";
    elements.startBestStreak.textContent = "";
    elements.homeRankList.replaceChildren();
    elements.homeStatsStatus.removeAttribute("data-first-score");
    elements.homeStatsStatus.textContent = "";
    elements.homeRanksStatus.textContent = "";
  }

  async function loadHomeRankings() {
    const option = elements.categorySelect.selectedOptions[0];
    if (!option || !elements.startScreen.classList.contains("active")) return;
    clearHomeScores();
    const requestId = state.homeRanksRequestId;
    const userId = state.user?.id;
    const category = soloRankingCategory(option.value);
    const overall = option.value === "mixed";
    const topic = option.textContent;
    elements.homeRanksTitle.textContent = overall ? "Top Solo players" : `Top ${topic} players`;
    elements.homeStatsStatus.textContent = "Loading your stats…";
    elements.homeRanksStatus.textContent = "Loading rankings…";

    const [leaders, personal] = await fetchSoloRankings("all", category, 3);
    if (requestId !== state.homeRanksRequestId || userId !== state.user?.id ||
        elements.categorySelect.value !== option.value) return;
    const rows = (leaders.data || []).slice(0, 3);
    const featuredPlayer = rows.find(row => row.is_current_player);
    const player = featuredPlayer || (Array.isArray(personal.data) ? personal.data[0] : personal.data);
    if (player || !personal.error) {
      state.homeBest = { category, userId, score: player ? Number(player.high_score) : null };
    }
    if (player) {
      elements.startHighScore.textContent = formatLeaderboardInteger(player.high_score);
      const target = document.createElement("strong");
      target.textContent = elements.startHighScore.textContent;
      elements.mobileSoloGoal.replaceChildren("Beat your best of ", target);
      elements.startAccuracy.textContent = formatLeaderboardPercent(player.accuracy_percent);
      elements.startBestStreak.textContent = formatLeaderboardInteger(player.best_streak);
      elements.homeStatsStatus.textContent = "";
      elements.homeSoloStats.hidden = false;
    } else {
      if (!personal.error) {
        elements.mobileSoloGoal.textContent = "Set your first score";
        elements.homeStatsStatus.setAttribute("data-first-score", "");
      }
      elements.homeStatsStatus.textContent = personal.error ? "Your stats are unavailable."
        : `Play your first ${overall ? "Solo" : topic} round to set a score.`;
    }
    elements.homeRanksStatus.textContent = leaders.error ? "Rankings are unavailable."
      : rows.length ? "" : "Be the first to post a score.";
    for (const row of rows) appendHomeRank(row, row.is_current_player);
    if (player && !featuredPlayer && !leaders.error) appendHomeRank(player, true);
  }

  function decorateRankName(node, row, origin = "solo") {
    node.classList.add("rank-name");
    node.dataset.initial = Array.from(row.display_name?.trim() || "?")[0].toUpperCase();
    identity?.decorate(node, node.textContent, row.account_number);
    const options = {origin, account:row.account_number, name:row.display_name,
      contextual: origin === "duels" ? {wins:row.wins,rate:row.win_rate,score:row.total_duel_score}
        : {score:row.high_score,accuracy:row.accuracy_percent,streak:row.best_streak}};
    profiles?.bind(node,options);
    if (node.nextElementSibling?.classList.contains("rush-player-decoration")) profiles?.bind(node.nextElementSibling,options);
  }

  function appendHomeRank(row, isPlayer) {
    const item = document.createElement("li");
    const rank = document.createElement("span");
    const name = document.createElement("span");
    const score = document.createElement("strong");
    item.classList.toggle("is-player", Boolean(isPlayer));
    rank.textContent = "#" + formatLeaderboardInteger(row.leaderboard_rank);
    const nameText = document.createElement("span");
    nameText.textContent = isPlayer ? "You" : row.display_name;
    name.append(nameText);
    appendDiscordName(name, row.discord_identity);
    score.textContent = formatLeaderboardInteger(row.high_score);
    item.append(rank, name, score);
    elements.homeRankList.append(item);
    decorateRankName(nameText, row);
  }

  async function loadLeaderboard() {
    if (rankings) return rankings.filters(state.leaderboardPeriod, state.leaderboardCategory);
    if (
      !elements.leaderboardList ||
      !elements.leaderboardStatus
    ) {
      return [];
    }

    const requestId =
      state.leaderboardRequestId + 1;

    state.leaderboardRequestId =
      requestId;

    setLeaderboardLoadingState();
    updateLeaderboardFilterButtons();

    try {
      const [
        leaderboardResponse,
        playerRankResponse
      ] = await fetchSoloRankings(state.leaderboardPeriod, state.leaderboardCategory, 20);

      if (
        requestId !==
        state.leaderboardRequestId
      ) {
        return [];
      }

      if (leaderboardResponse.error) {
        throw leaderboardResponse.error;
      }

      const rows =
        Array.isArray(
          leaderboardResponse.data
        )
          ? leaderboardResponse.data
          : [];

      state.leaderboardRows =
        rows;

      renderLeaderboard(rows);

      if (playerRankResponse.error) {
        console.warn(
          "Could not load the current player's rank:",
          playerRankResponse.error
        );

        renderCurrentPlayerRank(null);
      } else {
        const playerRank =
          Array.isArray(
            playerRankResponse.data
          )
            ? playerRankResponse.data[0] ||
              null
            : playerRankResponse.data ||
              null;

        renderCurrentPlayerRank(
          playerRank
        );
      }

      return rows;
    } catch (error) {
      if (
        requestId !==
        state.leaderboardRequestId
      ) {
        return [];
      }

      console.error(
        "Could not load the global leaderboard:",
        error
      );

      setLeaderboardErrorState(
        getLeaderboardErrorMessage(
          error
        )
      );

      return [];
    }
  }


  function openLeaderboard(source) {
    if (!elements.leaderboardScreen) {
      return;
    }

    const activeScreen =
      elements.screens.find(
        (screen) =>
          screen.classList.contains(
            "active"
          )
      );

    if (
      activeScreen ===
        elements.gameScreen ||
      activeScreen ===
        elements.countdownScreen
    ) {
      return;
    }

    if (
      activeScreen &&
      activeScreen !==
        elements.leaderboardScreen
    ) {
      state.leaderboardReturnScreen =
        activeScreen;
    }

    showScreen(
      elements.leaderboardScreen
    );

    window.scrollTo({
      top: 0,
      behavior: "smooth"
    });

    if (rankings) rankings.open(source?.mode ? source : null);
    else void loadLeaderboard();
  }


  function closeLeaderboard() {
    closeLeaderboardCategoryMenu();

    const returnScreen =
      state.leaderboardReturnScreen &&
      document.body.contains(
        state.leaderboardReturnScreen
      )
        ? state.leaderboardReturnScreen
        : elements.startScreen;

    state.leaderboardReturnScreen =
      null;

    showScreen(returnScreen);
  }


  function setLeaderboardPeriod(period) {
    const allowedPeriods =
      new Set([
        "all",
        "week",
        "today"
      ]);

    const nextPeriod =
      allowedPeriods.has(period)
        ? period
        : "all";

    if (
      state.leaderboardPeriod ===
      nextPeriod
    ) {
      return;
    }

    state.leaderboardPeriod =
      nextPeriod;

    updateLeaderboardFilterButtons();
    void loadLeaderboard();
  }


  function setLeaderboardCategory(
    category
  ) {
    const allowedCategories = new Set(
      state.leaderboardCategories.map(
        (item) => item.id
      )
    );

    const nextCategory =
      allowedCategories.has(category)
        ? category
        : "overall";

    if (
      state.leaderboardCategory ===
      nextCategory
    ) {
      return;
    }

    state.leaderboardCategory =
      nextCategory;

    updateLeaderboardFilterButtons();
    void loadLeaderboard();
  }


  function updateLeaderboardFilterButtons() {
    elements.leaderboardPeriodButtons
      .forEach((button) => {
        const active =
          button.dataset
            .leaderboardPeriod ===
          state.leaderboardPeriod;

        button.classList.toggle(
          "active",
          active
        );

        button.setAttribute(
          "aria-pressed",
          String(active)
        );
      });

    if (elements.leaderboardCategorySelect) {
      elements.leaderboardCategorySelect.value =
        state.leaderboardCategory;
    }

    updateLeaderboardCategoryControl();

    if (
      elements.leaderboardFilterSummary
    ) {
      elements.leaderboardFilterSummary
        .textContent =
          getLeaderboardFilterSummary();
    }
  }


  function getLeaderboardFilterSummary() {
    const periodLabels = {
      all: "All-time",
      week: "This week's",
      today: "Today's"
    };

    const category =
      state.leaderboardCategories.find(
        (item) =>
          item.id ===
          state.leaderboardCategory
      );

    const categoryLabel =
      state.leaderboardCategory ===
      "overall"
        ? "overall"
        : category?.label ??
          state.leaderboardCategory;

    return `${
      periodLabels[
        state.leaderboardPeriod
      ]
    } ${categoryLabel} rankings`;
  }


  function setLeaderboardLoadingState() {
    elements.leaderboardList
      .replaceChildren();

    elements.leaderboardStatus
      .textContent =
        "Loading leaderboard…";

    elements.leaderboardStatus
      .className =
        "leaderboard-status loading";

    if (
      elements.leaderboardRetryButton
    ) {
      elements.leaderboardRetryButton
        .hidden = true;
    }

    if (elements.currentPlayerRank) {
      elements.currentPlayerRank.hidden =
        true;
    }
  }


  function setLeaderboardErrorState(
    message
  ) {
    elements.leaderboardList
      .replaceChildren();

    elements.leaderboardStatus
      .textContent = message;

    elements.leaderboardStatus
      .className =
        "leaderboard-status error";

    if (
      elements.leaderboardRetryButton
    ) {
      elements.leaderboardRetryButton
        .hidden = false;
    }

    if (elements.currentPlayerRank) {
      elements.currentPlayerRank.hidden =
        true;
    }
  }


  function renderLeaderboard(rows) {
    elements.leaderboardList
      .replaceChildren();

    if (rows.length === 0) {
      elements.leaderboardStatus
        .textContent =
          "No scores have been recorded for these filters yet.";

      elements.leaderboardStatus
        .className =
          "leaderboard-status empty";

      return;
    }

    const fragment =
      document.createDocumentFragment();

    rows.forEach((row) => {
      fragment.appendChild(
        createLeaderboardRow(row)
      );
    });

    elements.leaderboardList
      .appendChild(fragment);

    elements.leaderboardStatus
      .textContent =
        `${
          rows.length
        } ranked player${
          rows.length === 1 ? "" : "s"
        }`;

    elements.leaderboardStatus
      .className =
        "leaderboard-status success";

    if (
      elements.leaderboardRetryButton
    ) {
      elements.leaderboardRetryButton
        .hidden = true;
    }
  }


  function isLeaderboardCurrentPlayer(row) {
    return (
      row.is_current_player === true ||
      Number(row.account_number) ===
        Number(state.profile?.account_number)
    );
  }


  function createLeaderboardRow(row) {
    const article =
      document.createElement("article");

    const isCurrentPlayer =
      isLeaderboardCurrentPlayer(row);

    const medal = ["🥇", "🥈", "🥉"][Number(row.leaderboard_rank) - 1];
    article.className = "leaderboard-row";
    article.classList.toggle("current-player", isCurrentPlayer);

    if (isCurrentPlayer) {
      article.setAttribute(
        "aria-current",
        "true"
      );
    }

    const rank =
      formatLeaderboardInteger(
        row.leaderboard_rank
      );

    const playerName =
      escapeHtml(
        row.display_name ||
        "Unknown player"
      );

    const identifier =
      escapeHtml(
        formatAccountIdentifier(
          row.account_number
        )
      );

    const highScore =
      formatLeaderboardInteger(
        row.high_score
      );

    const accuracy =
      formatLeaderboardPercent(
        row.accuracy_percent
      );

    const streak =
      formatLeaderboardInteger(
        row.best_streak
      );

    const gamesPlayed =
      formatLeaderboardInteger(
        row.games_played
      );

    article.innerHTML = `
      <span class="leaderboard-rank">
        #${rank}
        ${medal ? `<span class="leaderboard-medal" aria-hidden="true">${medal}</span>` : ""}
      </span>
      <span class="leaderboard-player">
        <span class="leaderboard-player-line">
          <strong>${playerName}</strong>
          ${isCurrentPlayer ? '<span class="leaderboard-you-badge">YOU</span>' : ""}
          <small class="leaderboard-account">${identifier}</small>
        </span>
      </span>
      <span class="leaderboard-score"><span class="leaderboard-label">High score </span>${highScore}</span>
      <span class="leaderboard-metrics">
        <span class="leaderboard-games">${gamesPlayed}<span class="leaderboard-label"> game${Number(row.games_played) === 1 ? "" : "s"}</span></span>
        <span class="leaderboard-accuracy">${accuracy}<span class="leaderboard-label"> accuracy</span></span>
        <span class="leaderboard-streak">${streak}<span class="leaderboard-label"> streak</span></span>
      </span>
    `;

    appendDiscordName(article.querySelector(".leaderboard-player"), row.discord_identity);
    decorateRankName(article.querySelector(".leaderboard-player-line strong"), row);
    return article;
  }


  function renderCurrentPlayerRank(row) {
    if (!elements.currentPlayerRank) {
      return;
    }

    if (!state.profile) {
      elements.currentPlayerRank.hidden =
        true;
      elements.currentPlayerRank
        .replaceChildren();
      return;
    }

    elements.currentPlayerRank.hidden =
      false;

    const identifier =
      escapeHtml(
        formatAccountIdentifier(
          state.profile.account_number
        )
      );

    const playerName =
      escapeHtml(
        state.profile.display_name ||
        "Current player"
      );

    if (!row) {
      elements.currentPlayerRank
        .innerHTML = `
          <div class="current-player-stat current-player-position">
            <span>Your rank</span>
            <strong>Unranked</strong>
          </div>

          <p class="current-player-empty">
            ${playerName} ${identifier} has no score for the selected filters yet.
          </p>
        `;

      appendDiscordName(elements.currentPlayerRank.querySelector(".current-player-empty"), state.discordIdentity);
      return;
    }

    elements.currentPlayerRank
      .innerHTML = `
        <div class="current-player-stat current-player-position">
          <span>Your rank</span>
          <strong>#${formatLeaderboardInteger(row.leaderboard_rank)}</strong>
        </div>

        <div class="current-player-stat">
          <span>High score</span>
          <strong>${formatLeaderboardInteger(row.high_score)}</strong>
        </div>

        <div class="current-player-stat">
          <span>Accuracy</span>
          <strong>${formatLeaderboardPercent(row.accuracy_percent)}</strong>
        </div>

        <div class="current-player-stat">
          <span>Streak</span>
          <strong>${formatLeaderboardInteger(row.best_streak)}</strong>
        </div>
      `;
    appendDiscordName(elements.currentPlayerRank.querySelector(".current-player-position"), row.discord_identity || state.discordIdentity);
  }


  function formatLeaderboardInteger(
    value
  ) {
    const number =
      Number(value);

    return Number.isFinite(number)
      ? Math.round(number)
          .toLocaleString()
      : "0";
  }


  function formatLeaderboardPercent(
    value
  ) {
    const number =
      Number(value);

    return Number.isFinite(number)
      ? `${number.toFixed(1)}%`
      : "0.0%";
  }


  function isMissingRpcError(
    error,
    functionName
  ) {
    const message =
      String(
        error?.message ||
        error?.details ||
        error ||
        ""
      ).toLowerCase();

    return (
      error?.code === "PGRST202" ||
      error?.code === "42883" ||
      (
        message.includes(
          functionName.toLowerCase()
        ) &&
        (
          message.includes(
            "not find"
          ) ||
          message.includes(
            "does not exist"
          ) ||
          message.includes(
            "schema cache"
          )
        )
      )
    );
  }


  function getLeaderboardErrorMessage(
    error
  ) {
    if (
      isMissingRpcError(
        error,
        "get_leaderboard_v2"
      )
    ) {
      return "Rankings are temporarily unavailable. Try again in a moment.";
    }

    if (isNetworkLoadError(error)) {
      return "We couldn’t reach the leaderboard. Check your connection and try again.";
    }

    return "The leaderboard could not be loaded. Try again in a moment.";
  }

  function isPermanentAccount() {
    return Boolean(state.user && state.profile && state.user.is_anonymous === false);
  }

  function readRecovery() {
    if (!state.profile) return null;
    const id = readSavedDuel()?.matchId;
    const saved = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id) ? id : null;
    return readOptionalRpc("get_game_recovery", { p_saved_match: saved })
      .then(({ data, error }) => error ? null : data);
  }

  function resumeSolo({ solo, server_now }) {
    resetGame();
    state.durationSeconds = Number(solo.duration_seconds) || 60;
    state.starting = false;
    state.selectedCategory = solo.category_id;
    elements.categorySelect.value = solo.category_id;
    void captureRoundBest();
    state.runId = solo.run_id;
    state.locked = true;
    state.serverEndsAtMs = Date.parse(solo.ends_at);
    syncServerClock(server_now);
    applyAuthoritativeStats(solo);
    elements.answerGrid.replaceChildren();
    elements.questionText.textContent = "Resuming your round…";
    showScreen(elements.gameScreen);
    timerLoop();
    if (!state.gameEnded) void nextQuestion();
  }

  async function handleDuelLink(recovery) {
    const url = new URL(window.location.href);
    const challengeId = url.searchParams.get("challenge")?.trim();
    if (challengeId) {
      if (isPermanentAccount()) {
        await openTurnChallenge(challengeId);
      } else {
        openSocialScreen();
        setSocialStatus("Sign in or create a permanent account to open this turn-based challenge.");
      }
      return;
    }

    if (!url.searchParams.has("duel") && !recovery?.duel && !recovery?.solo && friends?.linkIntent()) return;
    const socialView = url.searchParams.get("social")?.trim();
    if (friends && isPermanentAccount() && ["friends", "notifications"].includes(socialView)) {
      await friends.open(socialView === "friends" ? "list" : "notices");
      return;
    }
    if (socialView) {
      openSocialScreen();
      window.setTimeout(() => {
        const target = socialView === "friends"
          ? elements.friendRequests
          : elements.notificationCard;
        target?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 120);
      return;
    }

    const roomCode = url.searchParams.get("duel")?.trim().toUpperCase();

    if (!roomCode) {
      // A direct invitation wins over recovery. A completed match in old
      // local storage is never enough to reopen yesterday’s results.
      const duel = recovery?.duel;
      if (recovery && !duel) localStorage.removeItem("triviaRushActiveDuel");
      if (recovery?.solo && (!duel || duel.status === "waiting")) {
        resumeSolo(recovery);
      } else if (duel && isPermanentAccount()) {
        enterDuelRoom(duel.match_id, duel.room_code, duel.is_host, duel.match_format);
      } else if (recovery?.choose_nickname && state.profile && isPermanentAccount()) {
        if (await requestPlayerName(true)) void loadHomeRankings();
      }
      return;
    }

    elements.duelRoomCode.value = roomCode;
    if (isPermanentAccount()) {
      await joinDuel(roomCode);
    } else {
      openSocialScreen();
      setSocialStatus("Sign in or create a permanent account, then join the pre-filled room.");
    }
  }

  function readSavedDuel() {
    try {
      const value = JSON.parse(localStorage.getItem("triviaRushActiveDuel") || "null");
      return value?.matchId ? value : null;
    } catch {
      return null;
    }
  }

  function openSocialScreen() {
    const activeScreen = elements.screens.find((screen) => screen.classList.contains("active"));
    if (activeScreen && ![
      elements.socialScreen,
      elements.duelWaitingScreen,
      elements.duelGameScreen,
      elements.duelResultsScreen
    ].includes(activeScreen)) {
      state.socialReturnScreen = activeScreen;
    }

    stopDuelRuntime();
    showScreen(elements.socialScreen);
    const permanent = isPermanentAccount();
    elements.duelAccountGate.hidden = permanent;
    elements.socialContent.hidden = !permanent;
    if (permanent) {
      void loadSocialData();
    }
  }

  function closeSocialScreen() {
    duelNavigation++;
    const returnScreen = state.socialReturnScreen || elements.startScreen;
    state.socialReturnScreen = null;
    showScreen(returnScreen);
  }

  function setSocialStatus(message, isError = false) {
    if (!elements.socialStatus) {
      return;
    }
    elements.socialStatus.textContent = message;
    elements.socialStatus.classList.toggle("error", isError);
  }

  async function loadSocialData() {
    if (!isPermanentAccount()) {
      return;
    }

    const version = state.accountVersion;
    setSocialStatus("Loading friends, challenges and match history…");
    // Keep the history request independent so its own retry never hides friends.
    void loadDuelHistory();
    const [
      social,
      invitations,
      turnChallenges,
      leaderboard,
      notifications,
      notificationPreferences
    ] = await Promise.all([
      supabaseClient.rpc("get_social_dashboard"),
      supabaseClient.rpc("get_duel_invitations"),
      supabaseClient.rpc("get_turn_challenges", { p_limit: 30 }),
      rankings ? { data: [] } : supabaseClient.rpc("get_duel_leaderboard_v2", {
        p_match_format: state.duelLeaderboardFormat,
        p_limit: 20
      }),
      supabaseClient.rpc("get_notifications", { p_limit: 30 }),
      supabaseClient.rpc("get_notification_preferences")
    ]);

    if (state.accountVersion !== version) return;
    const failed = [
      social,
      invitations,
      turnChallenges,
      leaderboard,
      notifications,
      notificationPreferences
    ].find((response) => response.error);
    if (failed) {
      console.error("Could not load social data:", failed.error);
      setSocialStatus(failed.error.message || "Friends and duels could not be loaded.", true);
      return;
    }

    renderSocialDashboard(social.data || {});
    renderDuelInvitations(Array.isArray(invitations.data) ? invitations.data : []);
    renderTurnChallenges(turnChallenges.data || {});
    if (!rankings) renderDuelLeaderboard(Array.isArray(leaderboard.data) ? leaderboard.data : []);
    renderNotifications(Array.isArray(notifications.data) ? notifications.data : []);
    renderNotificationPreferences(
      Array.isArray(notificationPreferences.data)
        ? notificationPreferences.data[0]
        : notificationPreferences.data
    );
    await updateUnreadNotificationCount();
    if (state.accountVersion === version) setSocialStatus("");
  }

  function parseOptionalAccount(value) {
    const trimmed = String(value || "").trim();
    return /^\d+$/.test(trimmed) ? Number(trimmed) : null;
  }

  function createSocialRow(primary, secondary, actions = []) {
    const row = document.createElement("div");
    row.className = "social-row";
    const copy = document.createElement("div");
    copy.className = "social-row-copy";
    const strong = document.createElement("strong");
    strong.textContent = primary;
    const small = document.createElement("small");
    small.textContent = secondary;
    copy.append(strong, small);
    row.appendChild(copy);

    if (actions.length) {
      const controls = document.createElement("div");
      controls.className = "row-actions";
      actions.forEach(({ label, handler }) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "row-action";
        button.textContent = label;
        button.addEventListener("click", handler);
        controls.appendChild(button);
      });
      row.appendChild(controls);
    }

    return row;
  }

  function renderEmpty(container, message) {
    container.replaceChildren();
    const empty = document.createElement("p");
    empty.className = "social-empty";
    empty.textContent = message;
    container.appendChild(empty);
  }

  function renderSocialDashboard(data) {
    const friends = Array.isArray(data.friends) ? data.friends : [];
    const incoming = Array.isArray(data.incoming) ? data.incoming : [];
    const outgoing = Array.isArray(data.outgoing) ? data.outgoing : [];

    elements.friendRequests.replaceChildren();
    incoming.forEach((request) => {
      elements.friendRequests.appendChild(createSocialRow(
        request.display_name,
        `Account #${request.account_number}`,
        [
          { label: "Accept", handler: () => respondFriendRequest(request.friendship_id, true) },
          { label: "Decline", handler: () => respondFriendRequest(request.friendship_id, false) }
        ]
      ));
    });
    outgoing.forEach((request) => {
      elements.friendRequests.appendChild(createSocialRow(
        request.display_name,
        `Request sent · #${request.account_number}`
      ));
    });
    if (!incoming.length && !outgoing.length) {
      renderEmpty(elements.friendRequests, "No pending requests.");
    }

    elements.friendsList.replaceChildren();
    friends.forEach((friend) => {
      elements.friendsList.appendChild(createSocialRow(
        friend.display_name,
        `Account #${friend.account_number}`,
        [
          { label: "Live", handler: () => prepareFriendChallenge(friend.account_number, "live") },
          { label: "Take turns", handler: () => prepareFriendChallenge(friend.account_number, "turn_based") },
          { label: "Remove", handler: () => removeFriend(friend.player_id) }
        ]
      ));
    });
    if (!friends.length) {
      renderEmpty(elements.friendsList, "Add friends by their account number.");
    }
  }

  function renderDuelInvitations(rows) {
    elements.duelInvitations.replaceChildren();
    rows.forEach((invite) => {
      elements.duelInvitations.appendChild(createSocialRow(
        invite.host_display_name,
        `${invite.duration_seconds}s · ${formatCategory(invite.category_id)} · #${invite.host_account_number}`,
        [{ label: "Accept", handler: () => joinDuel(invite.room_code) }]
      ));
    });
    if (!rows.length) {
      renderEmpty(elements.duelInvitations, "No direct challenges.");
    }
  }

  function renderTurnChallenges(data) {
    const active = Array.isArray(data.active) ? data.active : [];
    const recentClosed = Array.isArray(data.recent_closed) ? data.recent_closed : [];

    elements.turnChallenges.replaceChildren();
    active.forEach((challenge) => {
      const statusCopy = getTurnChallengeStatusCopy(challenge);
      const actions = [];
      if (challenge.can_start) {
        actions.push({ label: "Play", handler: () => openTurnChallenge(challenge.match_id) });
      } else if (["host_turn", "guest_turn"].includes(challenge.status) && challenge.self_round_status !== "completed") {
        actions.push({ label: "Resume", handler: () => openTurnChallenge(challenge.match_id) });
      } else {
        actions.push({ label: "View", handler: () => openTurnChallenge(challenge.match_id) });
      }
      if (challenge.can_decline) {
        actions.push({ label: "Decline", handler: () => declineTurnChallenge(challenge.match_id) });
      }
      if (challenge.can_cancel) {
        actions.push({ label: "Cancel", handler: () => cancelTurnChallenge(challenge.match_id) });
      }

      elements.turnChallenges.appendChild(createSocialRow(
        challenge.opponent_display_name,
        `${statusCopy} · ${challenge.duration_seconds}s ${formatCategory(challenge.category_id)} · #${challenge.opponent_account_number}`,
        actions
      ));
    });
    if (!active.length) {
      renderEmpty(elements.turnChallenges, "No active turn-based challenges.");
    }

    elements.turnChallengeActivity.replaceChildren();
    recentClosed.forEach((challenge) => {
      const reason = challenge.closed_reason === "declined"
        ? "Declined"
        : challenge.closed_reason === "expired"
          ? "Expired"
          : "Cancelled";
      elements.turnChallengeActivity.appendChild(createSocialRow(
        `${reason} · ${challenge.opponent_display_name}`,
        `${challenge.duration_seconds}s ${formatCategory(challenge.category_id)} · ${formatRelativeTime(challenge.closed_at)}`
      ));
    });
    if (!recentClosed.length) {
      renderEmpty(elements.turnChallengeActivity, "No recently closed challenges.");
    }
  }

  function getTurnChallengeStatusCopy(challenge) {
    if (challenge.can_start) {
      return `Your turn · expires ${formatRelativeTime(challenge.response_expires_at)}`;
    }
    if (challenge.status === "host_turn") {
      return "Your round is in progress";
    }
    if (challenge.status === "guest_turn") {
      return challenge.self_round_status === "completed"
        ? "Opponent is playing"
        : "Your round is in progress";
    }
    return `Awaiting response · expires ${formatRelativeTime(challenge.response_expires_at)}`;
  }

  function renderDuelHistory(rows) {
    elements.duelHistory.replaceChildren();
    rows.forEach((match) => {
      const outcome = match.outcome === "forfeit" ? "FORFEIT" : String(match.outcome || "").toUpperCase();
      elements.duelHistory.appendChild(createSocialRow(
        `${outcome} vs ${match.opponent_display_name}`,
        `${match.player_score}–${match.opponent_score} · ${formatDuelFormat(match.match_format)} · ${match.duration_seconds}s ${formatCategory(match.category_id)}${match.opponent_account_number ? " · #" + match.opponent_account_number : ""}`
      ));
    });
    if (!rows.length) {
      renderEmpty(elements.duelHistory, "No completed matches for this filter.");
    }
  }

  function renderDuelLeaderboard(rows) {
    elements.duelLeaderboard.replaceChildren();
    rows.forEach((player) => {
      const rate = player.is_provisional ? "Provisional" : `${player.win_rate}% wins`;
      const row = createSocialRow(
        player.display_name,
        `${formatAccountIdentifier(player.account_number)} · ${player.wins}W ${player.draws}D ${player.losses}L · ${rate} · ${Number(player.total_duel_score).toLocaleString()} pts`
      );
      const rank = document.createElement("span");
      row.classList.toggle("current-player", isLeaderboardCurrentPlayer(player));
      rank.className = "duel-rank";
      rank.textContent = "#" + player.leaderboard_rank;
      row.prepend(rank);
      appendDiscordName(row.querySelector(".social-row-copy"), player.discord_identity);
      elements.duelLeaderboard.appendChild(row);
      decorateRankName(row.querySelector(".social-row-copy strong"), player, "duels");
    });
    if (!rows.length) {
      renderEmpty(elements.duelLeaderboard, "No completed duels yet.");
    }
  }

  async function setDuelLeaderboardFormat(format) {
    const normalised = ["all", "live", "turn_based"].includes(format)
      ? format
      : "all";
    state.duelLeaderboardFormat = normalised;
    elements.duelLeaderboardFormatButtons.forEach((button) => {
      const active = button.dataset.duelLeaderboardFormat === normalised;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    renderEmpty(elements.duelLeaderboard, "Loading multiplayer rankings…");
    const version = state.accountVersion;
    const { data, error } = await supabaseClient.rpc("get_duel_leaderboard_v2", {
      p_match_format: normalised,
      p_limit: 20
    });
    if (state.accountVersion !== version) return;
    if (error) {
      setSocialStatus(error.message || "The multiplayer leaderboard could not be loaded.", true);
      return;
    }
    renderDuelLeaderboard(Array.isArray(data) ? data : []);
  }

  function renderNotifications(rows) {
    elements.notificationList.replaceChildren();
    rows.forEach((notification) => {
      const actions = [];
      if (notification.data?.challenge) {
        actions.push({
          label: "Open",
          handler: () => openNotification(notification, () => openTurnChallenge(notification.data.challenge))
        });
      } else if (notification.data?.duel) {
        actions.push({
          label: "Join",
          handler: () => openNotification(notification, () => joinDuel(notification.data.duel))
        });
      } else if (notification.notification_type === "friend_request") {
        actions.push({
          label: "View",
          handler: () => openNotification(notification)
        });
      }

      const row = createSocialRow(
        notification.title,
        `${notification.body} · ${formatRelativeTime(notification.created_at)}`,
        actions
      );
      row.classList.toggle("unread", !notification.read_at);
      elements.notificationList.appendChild(row);
    });
    if (!rows.length) {
      renderEmpty(elements.notificationList, "No notifications yet.");
    }
  }

  async function openNotification(notification, action = null) {
    const version = state.accountVersion;
    if (!notification.read_at) {
      await supabaseClient.rpc("mark_notification_read", {
        p_notification_id: notification.notification_id
      });
      await updateUnreadNotificationCount();
    }
    if (state.accountVersion !== version) return;
    if (action) {
      await action();
    } else {
      await loadSocialData();
      elements.friendRequests?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  async function openNotifications() {
    openSocialScreen();
    window.setTimeout(() => {
      elements.notificationCard?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
  }

  async function markAllNotificationsRead() {
    const { error } = await supabaseClient.rpc("mark_notification_read", {
      p_notification_id: null
    });
    if (error) {
      setNotificationStatus(error.message || "Notifications could not be updated.", true);
      return;
    }
    await Promise.all([loadSocialData(), updateUnreadNotificationCount()]);
  }

  async function updateUnreadNotificationCount() {
    if (!isPermanentAccount()) {
      setUnreadNotificationCount(0);
      return;
    }
    const version = state.accountVersion;
    const { data, error } = await supabaseClient.rpc("get_unread_notification_count");
    if (state.accountVersion !== version) return;
    if (error) {
      console.warn("Could not load notification count:", error);
      return;
    }
    setUnreadNotificationCount(Number(data || 0));
  }

  function setUnreadNotificationCount(count) {
    const safeCount = Math.max(0, Number.isFinite(count) ? Math.round(count) : 0);
    if (elements.notificationBadge) {
      elements.notificationBadge.hidden = safeCount === 0;
      elements.notificationBadge.textContent = safeCount > 99 ? "99+" : String(safeCount);
    }
    elements.notificationButton?.setAttribute(
      "aria-label",
      safeCount ? `Friends · ${safeCount} unread notifications` : "Friends and notifications"
    );
    if ("setAppBadge" in navigator && safeCount) {
      void Promise.resolve(navigator.setAppBadge(safeCount)).catch(() => {});
    } else if ("clearAppBadge" in navigator && safeCount === 0) {
      void Promise.resolve(navigator.clearAppBadge()).catch(() => {});
    }
  }

  async function refreshNotificationRuntime() {
    stopNotificationRuntime();
    if (!isPermanentAccount()) {
      setUnreadNotificationCount(0);
      return;
    }

    const version = state.accountVersion;
    await updateUnreadNotificationCount();
    if (state.accountVersion !== version) return;
    if ("serviceWorker" in navigator && !isDiscordActivity()) {
      void navigator.serviceWorker.register("./sw.js").catch((error) => {
        console.warn("Service worker registration failed:", error);
      });
    }
    if (typeof supabaseClient.channel !== "function") {
      return;
    }
    state.notificationSubscription = supabaseClient
      .channel(`notifications:${state.user.id}`)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "notifications",
        filter: `recipient_id=eq.${state.user.id}`
      }, () => {
        void updateUnreadNotificationCount();
        void friends?.refresh();
        if (elements.socialScreen?.classList.contains("active")) {
          void loadSocialData();
        }
      })
      .subscribe();
  }

  function stopNotificationRuntime() {
    if (state.notificationSubscription && typeof supabaseClient.removeChannel === "function") {
      void supabaseClient.removeChannel(state.notificationSubscription);
    }
    state.notificationSubscription = null;
  }

  function renderNotificationPreferences(preferences) {
    const current = preferences || {
      push_enabled: false,
      email_enabled: false,
      challenge_notifications: true,
      friend_request_notifications: true,
      active_push_subscriptions: 0
    };
    state.notificationPreferences = current;
    elements.challengeNotificationsToggle.checked = current.challenge_notifications !== false;
    elements.friendNotificationsToggle.checked = current.friend_request_notifications !== false;
    const internal = /@triviarush\.internal$/i.test(state.user?.email || "");
    elements.emailNotificationsToggle.closest("label").hidden = internal;
    elements.emailNotificationsToggle.disabled = internal;
    elements.emailNotificationsToggle.checked = !internal && current.email_enabled === true;
    elements.pushNotificationsButton.textContent = current.push_enabled
      ? "Disable phone push"
      : "Enable phone push";
  }

  async function saveNotificationPreferences() {
    if (!state.notificationPreferences) {
      return;
    }
    const version = state.accountVersion;
    const { error } = await supabaseClient.rpc("update_notification_preferences", {
      p_push_enabled: state.notificationPreferences.push_enabled === true,
      p_email_enabled: elements.emailNotificationsToggle.checked,
      p_challenge_notifications: elements.challengeNotificationsToggle.checked,
      p_friend_request_notifications: elements.friendNotificationsToggle.checked
    });
    if (state.accountVersion !== version) return;
    if (error) {
      setNotificationStatus(error.message || "Notification settings could not be saved.", true);
      return;
    }
    state.notificationPreferences = {
      ...state.notificationPreferences,
      email_enabled: elements.emailNotificationsToggle.checked,
      challenge_notifications: elements.challengeNotificationsToggle.checked,
      friend_request_notifications: elements.friendNotificationsToggle.checked
    };
    setNotificationStatus("Notification settings saved.");
  }

  async function togglePushNotifications() {
    if (state.notificationPreferences?.push_enabled) {
      await disablePushNotifications();
    } else {
      await enablePushNotifications();
    }
  }

  async function enablePushNotifications() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setNotificationStatus("Phone push is not supported by this browser. Email alerts can still be enabled.", true);
      return;
    }

    const isiPhoneOrIPad = /iPad|iPhone|iPod/.test(navigator.userAgent);
    const isStandalone = window.matchMedia?.("(display-mode: standalone)").matches
      || window.navigator.standalone === true;
    if (isiPhoneOrIPad && !isStandalone) {
      setNotificationStatus("On iPhone or iPad, add Trivia Rush to your Home Screen, open it there, then enable push.", true);
      return;
    }

    elements.pushNotificationsButton.disabled = true;
    try {
      setNotificationStatus("Requesting notification permission…");
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setNotificationStatus("Notification permission was not granted.", true);
        return;
      }

      const registration = await navigator.serviceWorker.register("./sw.js");
      let config = null;
      try {
        const { data: { session } } = await supabaseClient.auth.getSession();
        const response = await fetch(`${SUPABASE_URL}/functions/v1/dispatch-notifications`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${session?.access_token || ""}`,
            apikey: SUPABASE_PUBLISHABLE_KEY
          }
        });
        if (!response.ok) {
          throw new Error(`Server responded ${response.status}`);
        }
        config = await response.json();
      } catch (fetchError) {
        console.error("Push config fetch failed:", fetchError);
        setNotificationStatus(`Push config error: ${fetchError.message}`, true);
        return;
      }
      if (!config?.vapid_public_key) {
        setNotificationStatus("Push delivery is not configured on the server yet.", true);
        return;
      }

      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(config.vapid_public_key)
        });
      }
      const serialised = subscription.toJSON();
      const { error: registerError } = await supabaseClient.rpc("register_push_subscription", {
        p_endpoint: subscription.endpoint,
        p_p256dh: serialised.keys?.p256dh,
        p_auth_secret: serialised.keys?.auth,
        p_user_agent: navigator.userAgent
      });
      if (registerError) {
        setNotificationStatus(registerError.message || "This device could not be registered.", true);
        return;
      }

      const { error: preferenceError } = await supabaseClient.rpc("update_notification_preferences", {
        p_push_enabled: true,
        p_email_enabled: elements.emailNotificationsToggle.checked,
        p_challenge_notifications: elements.challengeNotificationsToggle.checked,
        p_friend_request_notifications: elements.friendNotificationsToggle.checked
      });
      if (preferenceError) {
        setNotificationStatus(preferenceError.message || "Push preference could not be saved.", true);
        return;
      }
      state.notificationPreferences = {
        ...(state.notificationPreferences || {}),
        push_enabled: true
      };
      elements.pushNotificationsButton.textContent = "Disable phone push";
      setNotificationStatus("Phone push is enabled on this device.");
    } catch (error) {
      setNotificationStatus(
        error instanceof Error ? error.message : "Phone push could not be enabled on this device.",
        true
      );
    } finally {
      elements.pushNotificationsButton.disabled = false;
    }
  }

  async function disablePushNotifications() {
    const registration = "serviceWorker" in navigator
      ? await navigator.serviceWorker.getRegistration("./")
      : null;
    const subscription = await registration?.pushManager?.getSubscription();
    if (subscription) {
      await supabaseClient.rpc("remove_push_subscription", {
        p_endpoint: subscription.endpoint
      });
      await subscription.unsubscribe();
    }
    const { error } = await supabaseClient.rpc("update_notification_preferences", {
      p_push_enabled: false,
      p_email_enabled: elements.emailNotificationsToggle.checked,
      p_challenge_notifications: elements.challengeNotificationsToggle.checked,
      p_friend_request_notifications: elements.friendNotificationsToggle.checked
    });
    if (error) {
      setNotificationStatus(error.message || "Push could not be disabled.", true);
      return;
    }
    state.notificationPreferences = {
      ...(state.notificationPreferences || {}),
      push_enabled: false
    };
    elements.pushNotificationsButton.textContent = "Enable phone push";
    setNotificationStatus("Phone push is disabled.");
  }

  function setNotificationStatus(message, isError = false) {
    if (!elements.notificationStatus) {
      return;
    }
    elements.notificationStatus.textContent = message;
    elements.notificationStatus.classList.toggle("error", isError);
  }

  function urlBase64ToUint8Array(value) {
    const padding = "=".repeat((4 - value.length % 4) % 4);
    const base64 = (value + padding).replaceAll("-", "+").replaceAll("_", "/");
    const raw = window.atob(base64);
    return Uint8Array.from([...raw].map((character) => character.charCodeAt(0)));
  }

  async function requestNotificationDispatch(key) {
    if (!isPermanentAccount() || state.notificationDispatchKey === key) {
      return;
    }
    state.notificationDispatchKey = key;
    try {
      const { error } = await supabaseClient.functions.invoke("dispatch-notifications", {
        method: "POST",
        body: {}
      });
      if (error) {
        throw error;
      }
    } catch (error) {
      console.warn("Notification dispatch will be retried later:", error);
      state.notificationDispatchKey = null;
    }
  }

  function formatCategory(categoryId) {
    if (categoryId === "mixed") {
      return "Mixed";
    }
    return state.categories.find((category) => category.id === categoryId)?.label || categoryId;
  }

  function formatDuelFormat(matchFormat) {
    return matchFormat === "turn_based" ? "Turn-based" : "Live";
  }

  function formatRelativeTime(value) {
    const timestamp = Date.parse(value);
    if (!Number.isFinite(timestamp)) {
      return "recently";
    }
    const difference = timestamp - Date.now();
    const absolute = Math.abs(difference);
    if (absolute < 60_000) {
      return difference >= 0 ? "in under a minute" : "just now";
    }
    const units = absolute < 3_600_000
      ? [60_000, "minute"]
      : absolute < 86_400_000
        ? [3_600_000, "hour"]
        : [86_400_000, "day"];
    const amount = Math.max(1, Math.round(absolute / units[0]));
    return difference >= 0
      ? `in ${amount} ${units[1]}${amount === 1 ? "" : "s"}`
      : `${amount} ${units[1]}${amount === 1 ? "" : "s"} ago`;
  }

  async function addFriend() {
    const accountNumber = parseOptionalAccount(elements.friendAccountNumber.value);
    if (!accountNumber) {
      setSocialStatus("Enter a valid account number.", true);
      return;
    }

    const { error } = await supabaseClient.rpc("send_friend_request", {
      p_account_number: accountNumber
    });
    if (error) {
      setSocialStatus(error.message, true);
      return;
    }
    elements.friendAccountNumber.value = "";
    setSocialStatus("Friend request updated.");
    void requestNotificationDispatch("friend-request");
    await loadSocialData();
  }

  async function respondFriendRequest(friendshipId, accept) {
    const { error } = await supabaseClient.rpc("respond_friend_request", {
      p_friendship_id: friendshipId,
      p_accept: accept
    });
    if (error) {
      setSocialStatus(error.message, true);
      return;
    }
    await loadSocialData();
  }

  async function removeFriend(playerId) {
    const { error } = await supabaseClient.rpc("remove_friend", { p_friend_id: playerId });
    if (error) {
      setSocialStatus(error.message, true);
      return;
    }
    await loadSocialData();
  }

  function prepareFriendChallenge(accountNumber, format = "live") {
    elements.duelFormatSelect.value = format;
    updateDuelFormatUI();
    elements.duelInviteAccount.value = String(accountNumber);
    elements.duelInviteAccount.focus();
    setSocialStatus(
      `${format === "turn_based" ? "Turn-based challenge" : "Live duel"} prepared for account #${accountNumber}. Choose the settings and create it.`
    );
  }

  function updateDuelFormatUI() {
    if (!elements.duelFormatSelect) {
      return;
    }
    const turnBased = elements.duelFormatSelect.value === "turn_based";
    elements.duelInviteAccount.required = turnBased;
    elements.duelInviteAccountLabel.textContent = turnBased
      ? "Opponent account number"
      : "Optional account number";
    elements.duelInviteAccount.placeholder = turnBased
      ? "Required for turn-based play"
      : "Leave blank for an open room";
    elements.duelFormatNote.textContent = turnBased
      ? "You play first. Your opponent then has 72 hours to complete the same round."
      : "Live rooms start when both players arrive.";
    elements.createDuelButton.textContent = turnBased
      ? "Play & send challenge"
      : "Create live duel";
  }

  async function loadDuelHistory({ format = historyFormat, more = false } = {}) {
    if (!isPermanentAccount() || !["all", "live", "turn_based"].includes(format)) return;
    const serial = ++historySerial;
    const value = elements.historyOpponentFilter.value.trim();
    const opponent = parseOptionalAccount(value);
    const previous = more && historyPage?.more && historyFormat === format &&
      historyPage.opponent === opponent ? historyPage : null;
    historyFormat = format;
    historyPage = previous;
    const publish = (busy, error = "") => window.dispatchEvent(new CustomEvent("trivia-rush:history-page", {
      detail: { page: historyPage, format, busy, error }
    }));
    if (!previous) elements.duelHistory.replaceChildren();
    if (value && (!Number.isSafeInteger(opponent) || opponent < 1)) {
      historyPage = null;
      elements.duelHistory.replaceChildren();
      publish(false, "Enter a valid opponent account number or clear the filter.");
      return;
    }
    publish(true);
    const last = previous?.matches.at(-1);
    const { data, error } = await readOptionalRpc("get_duel_history_page", {
      p_opponent_account_number: opponent, p_match_format: format,
      p_before_time: last?.played_at ?? null, p_before_id: last?.match_id ?? null
    });
    // An account switch, new filter or refresh invalidates every earlier page.
    if (serial !== historySerial) return;
    if (error || !Array.isArray(data?.matches)) {
      publish(false, "Couldn’t load match history. Try again.");
      return;
    }
    historyPage = { ...data, opponent, matches: [...(previous?.matches || []), ...data.matches] };
    renderDuelHistory(historyPage.matches);
    publish(false);
  }

  // A request may have started on the challenges list, or before the same
  // match was reopened. Only the latest navigation may replace the screen.
  let duelNavigation = 0;
  function beginDuelNavigation() {
    const request = ++duelNavigation;
    const account = state.accountVersion;
    const active = state.activeDuelId;
    return () => request === duelNavigation && state.accountVersion === account && state.activeDuelId === active;
  }

  // A room can be starting while the player still sees the Duels menu.
  let pendingDuelRequests = 0;
  async function requestDuelEntry(name, params) {
    pendingDuelRequests++;
    try { return await supabaseClient.rpc(name, params); }
    finally { pendingDuelRequests--; }
  }

  async function createDuel() {
    if (!isPermanentAccount()) {
      openSocialScreen();
      return;
    }

    const invitedAccount = parseOptionalAccount(elements.duelInviteAccount.value);
    const matchFormat = elements.duelFormatSelect.value === "turn_based"
      ? "turn_based"
      : "live";
    if (matchFormat === "turn_based" && !invitedAccount) {
      setSocialStatus("Enter the permanent account number of the player you want to challenge.", true);
      return;
    }

    setSocialStatus(matchFormat === "turn_based" ? "Preparing your turn…" : "Creating live duel…");
    const rpcName = matchFormat === "turn_based"
      ? "create_turn_challenge"
      : "create_duel";
    const current = beginDuelNavigation();
    const { data, error } = await requestDuelEntry(rpcName, {
      p_category: elements.duelCategorySelect.value,
      p_duration_seconds: Number(elements.duelDurationSelect.value),
      p_invited_account_number: invitedAccount
    });

    if (!current()) return;
    if (error) {
      setSocialStatus(error.message || "The duel could not be created.", true);
      return;
    }

    state.rematchSettings = {
      category: data.category_id,
      duration: Number(data.duration_seconds),
      opponentAccount: invitedAccount,
      matchFormat
    };
    if (matchFormat === "live" && invitedAccount) {
      void requestNotificationDispatch(`live:${data.match_id}`);
    }
    enterDuelRoom(data.match_id, data.room_code || "", true, matchFormat);
  }

  async function joinDuel(roomCode) {
    if (!isPermanentAccount()) {
      openSocialScreen();
      setSocialStatus("A permanent account is required to join this duel.", true);
      return;
    }

    const code = String(roomCode || "").trim().toUpperCase();
    if (!/^[A-Z0-9]{8}$/.test(code)) {
      setSocialStatus("Enter the complete eight-character room code.", true);
      return;
    }

    setSocialStatus("Joining duel…");
    const current = beginDuelNavigation();
    const { data, error } = await requestDuelEntry("join_duel", {
      p_room_code: code
    });
    if (!current()) return;
    if (error) {
      setSocialStatus(error.message || "The duel could not be joined.", true);
      return;
    }

    enterDuelRoom(data.match_id, code, false);
  }

  async function openTurnChallenge(matchId) {
    if (!isPermanentAccount()) {
      openSocialScreen();
      setSocialStatus("A permanent account is required to play turn-based challenges.", true);
      return;
    }
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete("challenge");
    window.history.replaceState({}, "", cleanUrl);
    enterDuelRoom(matchId, "", false, "turn_based");
  }

  async function startTurnChallenge(matchId = state.activeDuelId) {
    if (!matchId) {
      return;
    }
    elements.duelWaitingStatus.textContent = "Preparing your private round…";
    const current = beginDuelNavigation();
    const { data, error } = await requestDuelEntry("start_turn_challenge", {
      p_match_id: matchId
    });
    if (!current()) return;
    if (error) {
      elements.duelWaitingStatus.textContent = error.message || "This challenge could not be started.";
      return;
    }
    enterDuelRoom(data.match_id, "", false, "turn_based");
  }

  function declineTurnChallenge(matchId = state.activeDuelId) {
    return finishTurnChallenge(matchId, "decline");
  }

  function cancelTurnChallenge(matchId = state.activeDuelId) {
    return finishTurnChallenge(matchId, "cancel");
  }

  async function finishTurnChallenge(matchId, action) {
    if (!matchId || (state.activeDuelId && state.activeDuelId !== matchId)) return;
    const current = beginDuelNavigation();
    const declining = action === "decline";
    const { error } = await readOptionalRpc(declining ? "decline_turn_challenge" : "cancel_turn_challenge", {
      p_match_id: matchId
    });
    if (!current()) return;
    if (error) {
      setSocialStatus(error.message || (declining ? "This challenge could not be declined." : "This challenge could not be cancelled."), true);
      return;
    }
    openSocialScreen();
    setSocialStatus(declining ? "Challenge declined." : "Turn-based challenge cancelled.");
  }

  function resetDuelWaitingUI() {
    document.querySelector("#turnReview").hidden = true;
    showMultiplier("duelMultiplier");
    elements.duelWaitingEyebrow.textContent = "DUEL ROOM";
    elements.duelWaitingTitle.textContent = "Waiting for an opponent";
    elements.duelWaitingDescription.textContent = "Share this code or link. The match starts automatically when both players arrive.";
    elements.duelWaitingCode.hidden = false;
    elements.copyDuelLinkButton.hidden = false;
    elements.cancelDuelButton.textContent = "Cancel room";
    elements.startTurnChallengeButton.hidden = true;
    elements.declineTurnChallengeButton.hidden = true;
    elements.backFromDuelWaitingButton.hidden = true;
  }

  function renderTurnWaitingState(data) {
    document.querySelector("#turnReview").hidden = data.self?.round_status !== "completed" || !data.self.questions_answered;
    showScreen(elements.duelWaitingScreen);
    elements.duelWaitingEyebrow.textContent = "TURN-BASED CHALLENGE";
    elements.duelWaitingCode.hidden = true;
    elements.copyDuelLinkButton.hidden = true;
    elements.startTurnChallengeButton.hidden = !data.can_start;
    elements.declineTurnChallengeButton.hidden = !data.can_decline;
    elements.cancelDuelButton.hidden = !data.can_cancel;
    elements.backFromDuelWaitingButton.hidden = false;
    void requestNotificationDispatch(`turn-waiting:${data.match_id}:${data.status}`);

    const opponent = data.opponent || {};
    if (data.can_start) {
      elements.duelWaitingTitle.textContent = `Your turn against ${opponent.display_name || "an opponent"}`;
      elements.duelWaitingDescription.textContent = `${formatCategory(data.category_id)} · ${getDuelDuration(data)} seconds. Once started, the server timer cannot be paused.`;
      elements.duelWaitingStatus.textContent = `The challenge expires ${formatRelativeTime(data.response_expires_at)}. Their score stays hidden until you finish.`;
      return;
    }

    elements.duelWaitingTitle.textContent = `Waiting for ${opponent.display_name || "your opponent"}`;
    elements.duelWaitingDescription.textContent = data.status === "guest_turn"
      ? "Your opponent is playing now. Your score stays private until their timer finishes."
      : "Your score is saved privately. The result will be revealed after your opponent completes the same round.";
    elements.duelWaitingStatus.textContent = `You scored ${Number(data.self?.score || 0).toLocaleString()} · response window ends ${formatRelativeTime(data.response_expires_at)}.`;
  }

  function getDuelDuration(data) {
    const fromMode = Number(String(data.game_mode || "").split("_")[1]);
    if (Number.isFinite(fromMode)) {
      return fromMode;
    }
    const start = Date.parse(data.starts_at);
    const end = Date.parse(data.ends_at);
    return Number.isFinite(start) && Number.isFinite(end)
      ? Math.round((end - start) / 1000)
      : 60;
  }

  function enterDuelRoom(matchId, roomCode, isHost, matchFormat = "live") {
    stopDuelRuntime();
    state.activeDuelId = matchId;
    state.duelState = null;
    elements.duelAnswerGrid.replaceChildren();
    elements.duelQuestionText.textContent = "Waiting for the match…";
    elements.duelCategoryBadge.textContent = "";
    elements.duelQuestionNumber.textContent = "1";
    elements.duelFeedback.textContent = "";
    elements.leaveDuelButton.hidden = matchFormat !== "live";
    state.activeDuelCode = roomCode;
    state.activeDuelFormat = matchFormat;
    state.duelQuestion = null;
    state.duelLocked = true;
    localStorage.setItem("triviaRushActiveDuel", JSON.stringify({
      matchId,
      roomCode,
      isHost,
      matchFormat
    }));
    const cleanUrl = new URL(window.location.href);
    if (cleanUrl.searchParams.has("duel")) {
      cleanUrl.searchParams.delete("duel");
      window.history.replaceState({}, "", cleanUrl);
    }
    resetDuelWaitingUI();
    elements.duelWaitingCode.textContent = roomCode || "";
    elements.cancelDuelButton.hidden = !isHost;
    elements.backFromDuelWaitingButton.hidden = isHost || matchFormat !== "live";
    elements.backFromDuelWaitingButton.textContent = matchFormat === "live" ? "Back to friends" : "Back to challenges";
    elements.duelWaitingStatus.textContent = matchFormat === "turn_based"
      ? "Loading challenge…"
      : isHost
        ? "Waiting for an opponent…"
        : "Opponent found. Preparing the match…";
    showScreen(elements.duelWaitingScreen);
    subscribeToDuel(matchId);
    state.duelPollTimer = window.setInterval(() => void refreshDuelState(), 1000);
    void refreshDuelState();
  }

  function subscribeToDuel(matchId) {
    if (typeof supabaseClient.channel !== "function") {
      return;
    }

    state.duelSubscription = supabaseClient
      .channel(`duel:${matchId}`)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "duel_matches",
        filter: `id=eq.${matchId}`
      }, () => void refreshDuelState());
    if (state.activeDuelFormat === "live") {
      state.duelSubscription.on("postgres_changes", {
          event: "*",
          schema: "public",
          table: "duel_live_progress",
          filter: `match_id=eq.${matchId}`
        }, () => void refreshDuelState());
    }
    state.duelSubscription.subscribe();
  }

  async function refreshDuelState() {
    if (!state.activeDuelId || state.duelRefreshPending) {
      return;
    }

    const version = state.accountVersion;
    const matchId = state.activeDuelId;
    state.duelRefreshPending = true;
    const rpcName = state.activeDuelFormat === "turn_based"
      ? "get_turn_challenge_state"
      : "get_duel_state";
    const { data, error } = await readOptionalRpc(rpcName, {
      p_match_id: matchId
    });
    if (state.accountVersion !== version || state.activeDuelId !== matchId) return;
    state.duelRefreshPending = false;

    if (error || !data) {
      console.warn("Could not refresh duel:", error);
      const target = elements.duelGameScreen.classList.contains("active")
        ? elements.duelFeedback
        : elements.duelWaitingStatus;
      target.textContent = "Connection interrupted — reconnecting…";
      return;
    }

    state.duelState = data;
    state.activeDuelFormat = data.match_format || state.activeDuelFormat;
    syncDuelClock(data.server_now);
    updateDuelScoreboard(data);

    const turnWaiting = state.activeDuelFormat === "turn_based"
      && (
        data.status === "awaiting_response"
        || (data.status === "guest_turn" && data.self?.round_status === "completed")
      );
    if (state.activeDuelFormat === "turn_based" && (turnWaiting || data.status === "cancelled")) {
      if (data.status === "cancelled") {
        stopDuelRuntime();
        openSocialScreen();
        setSocialStatus(`That challenge was ${data.closed_reason || "closed"}.`);
      } else {
        renderTurnWaitingState(data);
      }
      return;
    }

    if (data.status === "waiting") {
      showScreen(elements.duelWaitingScreen);
      elements.duelWaitingCode.textContent = data.room_code;
      elements.cancelDuelButton.hidden = !data.is_host && !data.can_accept;
      elements.cancelDuelButton.textContent = data.can_accept ? "Decline" : "Cancel room";
      elements.backFromDuelWaitingButton.hidden = !!data.is_host;
      elements.duelWaitingStatus.textContent = data.can_accept
        ? "Accept this direct challenge from the Friends & duels screen."
        : "Waiting for an opponent…";
      return;
    }

    if (data.status === "cancelled") {
      stopDuelRuntime();
      openSocialScreen();
      setSocialStatus("That duel room was cancelled or expired.", true);
      return;
    }

    if (data.status === "completed") {
      showDuelResults(data);
      return;
    }

    const timedRound = state.activeDuelFormat === "turn_based"
      ? ["host_turn", "guest_turn"].includes(data.status)
        && ["countdown", "active"].includes(data.self?.round_status)
      : data.status === "countdown" || data.status === "active";
    if (timedRound) {
      elements.leaveDuelButton.textContent = data.status === "countdown" ? "Leave room" : "Leave duel";
      showScreen(elements.duelGameScreen);
      startDuelTimer();
    }

    const questionReady = state.activeDuelFormat === "turn_based"
      ? data.self?.round_status === "active"
      : data.status === "active";
    if (questionReady && data.question) {
      const position = Number(data.question.position);
      if (!state.duelQuestion || state.duelQuestion.position !== position) {
        state.duelQuestion = {
          position,
          question: data.question.question,
          answers: Array.isArray(data.question.answers) ? data.question.answers : [],
          categoryLabel: data.question.category_label
        };
        state.duelLocked = false;
        renderDuelQuestion();
      }
    }
  }

  function updateDuelScoreboard(data) {
    const self = data.self || {};
    const opponent = data.opponent || {};
    const hideOpponentProgress = data.match_format === "turn_based"
      && data.status !== "completed";
    showMultiplier("duelMultiplier", self.streak);
    elements.duelSelfScore.textContent = Number(self.score || 0).toLocaleString();
    elements.duelSelfProgress.textContent = String(self.questions_answered || 0);
    elements.duelOpponentName.textContent = opponent.display_name || "Opponent";
    elements.duelOpponentScore.textContent = hideOpponentProgress
      ? "—"
      : Number(opponent.score || 0).toLocaleString();
    elements.duelOpponentProgressText.textContent = hideOpponentProgress
      ? "Hidden until finish"
      : `${opponent.questions_answered || 0} answered`;
  }

  function renderDuelQuestion() {
    const question = state.duelQuestion;
    elements.duelCategoryBadge.textContent = question.categoryLabel;
    elements.duelQuestionNumber.textContent = String(question.position);
    elements.duelQuestionText.textContent = question.question;
    elements.duelQuestionText.closest?.(".question-card")?.scrollTo?.({ top: 0, behavior: "instant" });
    elements.duelFeedback.textContent = "";
    elements.duelFeedback.className = "feedback";
    elements.duelAnswerGrid.replaceChildren();
    question.answers.forEach((answer, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "answer-button";
      const key = document.createElement("span");
      key.className = "answer-key";
      key.textContent = String.fromCharCode(65 + index);
      const label = document.createElement("span");
      label.textContent = answer;
      button.append(key, label);
      button.addEventListener("click", () => submitDuelAnswer(index));
      elements.duelAnswerGrid.appendChild(button);
    });
    window.TriviaRushAudio?.cue("question", .6);
    window.TriviaRushVoice?.show("duel", question.position, question.question, question.answers);
  }

  async function submitDuelAnswer(selectedIndex) {
    const roundIsActive = state.activeDuelFormat === "turn_based"
      ? state.duelState?.self?.round_status === "active"
      : state.duelState?.status === "active";
    if (elements.leaveDuelDialog.open || state.duelLocked || !state.duelQuestion || !roundIsActive) {
      return;
    }

    state.duelLocked = true;
    window.TriviaRushVoice?.stop("duel");
    window.TriviaRushAudio?.cue("lock", .75);
    const question = state.duelQuestion;
    const buttons = [...elements.duelAnswerGrid.querySelectorAll(".answer-button")];
    buttons.forEach((button) => { button.disabled = true; });
    const parameters = {
      p_match_id: state.activeDuelId,
      p_position: state.duelQuestion.position,
      p_selected_index: selectedIndex,
      p_request_id: createRequestId()
    };

    const version = state.accountVersion;
    let response = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (version !== state.accountVersion || parameters.p_match_id !== state.activeDuelId) return;
      const rpcName = state.activeDuelFormat === "turn_based"
        ? "submit_turn_challenge_answer"
        : "submit_duel_answer";
      const { data, error } = await readOptionalRpc(rpcName, parameters);
      if (version !== state.accountVersion || parameters.p_match_id !== state.activeDuelId) return;
      if (!error) {
        response = data;
        break;
      }
      console.warn("Could not submit duel answer:", error);
      if (attempt === 0) {
        await wait(250);
      }
    }

    if (!response) {
      state.duelLocked = false;
      buttons.forEach((button) => { button.disabled = false; });
      elements.duelFeedback.textContent = "Answer not sent — please try again.";
      elements.duelFeedback.className = "feedback wrong";
      return;
    }

    if (response.status === "round_completed" || response.status === "completed") {
      state.duelQuestion = null;
      await refreshDuelState();
      return;
    }

    syncDuelClock(response.server_now);
    if (state.duelQuestion !== question) return;
    revealChoices(buttons, question.answers, selectedIndex, response);
    if (selectedIndex != null) window.TriviaRushAudio?.result(response.is_correct, response.streak);
    showMultiplier("duelMultiplier", response.streak);
    elements.duelFeedback.textContent = response.is_correct
      ? `Correct! +${response.points_awarded}`
      : `${selectedIndex === null ? "Passed" : "Incorrect"} — the answer was ${response.correct_answer}.`;
    elements.duelFeedback.className = response.is_correct ? "feedback correct" : "feedback wrong";
    elements.duelSelfScore.textContent = Number(response.score || 0).toLocaleString();
    elements.duelSelfProgress.textContent = String(response.questions_answered || 0);
    state.duelQuestion = null;
    window.setTimeout(() => void refreshDuelState(), getDuelDelay(response.next_question_at));
  }

  function syncDuelClock(serverNow) {
    const parsed = Date.parse(serverNow);
    if (Number.isFinite(parsed)) {
      state.duelServerOffsetMs = parsed - Date.now();
    }
  }

  function duelNowMs() {
    return Date.now() + state.duelServerOffsetMs;
  }

  function getDuelDelay(availableAt) {
    const parsed = Date.parse(availableAt);
    return Number.isFinite(parsed) ? Math.max(40, parsed - duelNowMs()) : QUESTION_DELAY_MS;
  }

  function startDuelTimer() {
    if (state.duelTimerFrame !== null) {
      return;
    }

    const draw = () => {
      const duel = state.duelState;
      const roundStatus = state.activeDuelFormat === "turn_based"
        ? duel?.self?.round_status
        : duel?.status;
      if (!duel || !["countdown", "active"].includes(roundStatus)) {
        state.duelTimerFrame = null;
        return;
      }
      const now = duelNowMs();
      if (roundStatus === "countdown") {
        const count = Math.max(0, Math.ceil((Date.parse(duel.starts_at) - now) / 1000));
        elements.duelTimerValue.textContent = String(count);
        elements.duelPhaseLabel.textContent = "GET READY";
        window.TriviaRushAudio?.countdown(state.activeDuelId, count);
      } else {
        const remaining = Math.max(0, Math.ceil((Date.parse(duel.ends_at) - now) / 1000));
        if (!remaining) window.TriviaRushVoice?.stop("duel");
        elements.duelTimerValue.textContent = String(remaining);
        elements.duelPhaseLabel.textContent = "SECONDS";
      }
      state.duelTimerFrame = requestAnimationFrame(draw);
    };

    state.duelTimerFrame = requestAnimationFrame(draw);
  }

  async function copyDuelInviteLink() {
    // Discord launch parameters and recovery tokens belong to this tab only.
    const url = new URL(getGameLinkBase());
    url.searchParams.set("duel", state.activeDuelCode);
    try {
      await navigator.clipboard.writeText(url.toString());
      elements.duelWaitingStatus.textContent = "Invite link copied.";
    } catch {
      elements.duelWaitingStatus.textContent = `${state.activeDuelCode} — share this room code.`;
    }
  }

  async function cancelWaitingDuel() {
    if (state.activeDuelFormat === "turn_based") {
      await cancelTurnChallenge();
      return;
    }
    if (state.duelState?.can_accept) {
      confirmDuelExit();
      return;
    }
    const matchId = state.activeDuelId;
    const { error } = await readOptionalRpc("cancel_duel", { p_match_id: matchId });
    if (matchId !== state.activeDuelId) return;
    if (error) {
      elements.duelWaitingStatus.textContent = error.message;
      return;
    }
    stopDuelRuntime();
    openSocialScreen();
  }

  function confirmDuelExit(forfeit = state.duelState?.status === "active") {
    if (state.activeDuelFormat !== "live" || !state.activeDuelId) return;
    elements.leaveDuelError.hidden = true;
    elements.leaveDuelHint.textContent = forfeit
      ? "Leaving now counts as a loss, even if you’re ahead. The timer is still running."
      : "Leave before the round starts and neither player gets a loss.";
    elements.confirmLeaveDuel.dataset.forfeit = String(forfeit);
    elements.confirmLeaveDuel.textContent = forfeit ? "Forfeit duel" : "Leave room";
    elements.confirmLeaveDuel.disabled = elements.stayDuelButton.disabled = false;
    if (!elements.leaveDuelDialog.open) elements.leaveDuelDialog.showModal();
    elements.stayDuelButton.focus();
  }

  async function leaveLiveDuel() {
    const matchId = state.activeDuelId;
    if (!matchId || state.activeDuelFormat !== "live" || !elements.leaveDuelDialog.open) return;
    elements.confirmLeaveDuel.disabled = elements.stayDuelButton.disabled = true;
    const { data, error } = await readOptionalRpc("leave_live_duel", {
      p_match_id: matchId, p_forfeit: elements.confirmLeaveDuel.dataset.forfeit === "true"
    });
    if (matchId !== state.activeDuelId) return;
    elements.confirmLeaveDuel.disabled = elements.stayDuelButton.disabled = false;
    if (error || !data) {
      elements.leaveDuelError.hidden = false;
      elements.leaveDuelError.textContent = "Couldn’t confirm the result. Check your connection and retry.";
      return;
    }
    if (data.status === "confirm_forfeit") {
      confirmDuelExit(true);
      return;
    }
    elements.leaveDuelDialog.close();
    if (data.status === "cancelled") {
      openSocialScreen();
      setSocialStatus("You left the room. No result was recorded.");
    } else {
      await refreshDuelState();
    }
  }

  function showDuelResults(data) {
    stopDuelRuntime();
    state.duelState = data;
    const self = data.self || {};
    const opponent = data.opponent || {};
    const outcome = self.outcome;
    if (data.match_format === "turn_based") {
      void requestNotificationDispatch(`turn-result:${data.match_id}`);
    }
    elements.duelResultBadge.textContent = data.match_format === "turn_based"
      ? "CHALLENGE COMPLETE"
      : "DUEL COMPLETE";
    elements.duelResultTitle.textContent = outcome === "win"
      ? "You win!"
      : outcome === "draw"
        ? "It's a draw"
        : outcome === "forfeit"
          ? "You forfeited"
          : "Opponent wins";
    elements.duelResultMessage.textContent = data.result_reason === "forfeit"
      ? (outcome === "forfeit" ? "You left the duel. This counts as a loss." : "Your opponent forfeited the duel.")
      : data.match_format === "turn_based"
        ? "Both private rounds used the same questions, order and server-validated scoring."
        : "Final scores were validated by the server.";
    elements.duelFinalSelfScore.textContent = Number(self.score || 0).toLocaleString();
    elements.duelFinalOpponentName.textContent = opponent.display_name || "Opponent";
    elements.duelFinalOpponentScore.textContent = Number(opponent.score || 0).toLocaleString();
    identity?.decorate(elements.duelFinalOpponentName, opponent.display_name || "Opponent", opponent.account_number);
    state.rematchSettings = {
      category: data.category_id,
      duration: Number(String(data.game_mode || "duel_60").split("_")[1]),
      opponentAccount: opponent.account_number || null,
      matchFormat: data.match_format || "live"
    };
    document.querySelector("#duelReview").hidden = !self.questions_answered;
    window.renderRushReward?.(document.querySelector("#duelReward"), data.reward);
    mastery?.renderResult?.(document.querySelector("#duelAchievements"), data.achievements, data.match_id);
    showScreen(elements.duelResultsScreen);
    rankings?.impact("duels", data.match_id, data.match_format || "live");
    if (outcome === "win") window.TriviaRushAudio?.cue("round-win");
  }

  function stopDuelRuntime() {
    duelNavigation++;
    window.TriviaRushVoice?.stop("duel");
    if (elements.leaveDuelDialog.open) elements.leaveDuelDialog.close();
    if (state.duelPollTimer !== null) {
      window.clearInterval(state.duelPollTimer);
      state.duelPollTimer = null;
    }
    if (state.duelTimerFrame !== null) {
      cancelAnimationFrame(state.duelTimerFrame);
      state.duelTimerFrame = null;
    }
    if (state.duelSubscription) {
      if (typeof supabaseClient.removeChannel === "function") {
        void supabaseClient.removeChannel(state.duelSubscription);
      }
      state.duelSubscription = null;
    }
    state.duelRefreshPending = false;
    state.duelLocked = true;
    state.activeDuelId = null;
    state.activeDuelCode = null;
    state.activeDuelFormat = "live";
    state.duelQuestion = null;
    state.notificationDispatchKey = null;
    localStorage.removeItem("triviaRushActiveDuel");
  }

  async function createRematch() {
    const settings = state.rematchSettings;
    if (!settings) {
      openSocialScreen();
      return;
    }
    openSocialScreen();
    elements.duelCategorySelect.value = settings.category;
    elements.duelDurationSelect.value = String(settings.duration);
    elements.duelFormatSelect.value = settings.matchFormat || "live";
    updateDuelFormatUI();
    elements.duelInviteAccount.value = settings.opponentAccount ? String(settings.opponentAccount) : "";
    await createDuel();
  }

  function showHome() {
    const active = elements.screens.find((screen) => screen.classList.contains("active"));
    if ([elements.countdownScreen, elements.gameScreen, elements.duelWaitingScreen, elements.duelGameScreen].includes(active)) return;
    state.leaderboardReturnScreen = null;
    state.socialReturnScreen = null;
    closeLeaderboardCategoryMenu();
    cancelAnimationFrame(state.timerFrame);
    state.timerFrame = null;
    stopRecognition();
    stopSpeaking();
    showScreen(elements.startScreen);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function handleKeyboard(event) {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
        document.querySelector("dialog[open]")) return;
    const key = event.key.toLowerCase();
    const position = ["1", "2", "3", "a", "b", "c"].indexOf(key);
    if (elements.duelGameScreen.classList.contains("active")) {
      if (position >= 0) void submitDuelAnswer(position % 3);
      else if (key === "p") void submitDuelAnswer(null);
      return;
    }
    if (!elements.gameScreen.classList.contains("active")) return;
    if (position >= 0) void selectAnswer(position % 3);
    else if (key === "p") void passQuestion();
    else if (key === "v") toggleVoiceRecognition();
  }

  function toggleHost() {
    state.hostEnabled = !state.hostEnabled;
    window.TriviaRushAudio?.setChannel("voice", state.hostEnabled);
    elements.hostToggle.setAttribute("aria-pressed", String(state.hostEnabled));
    try { localStorage.setItem("triviaRushHost", String(state.hostEnabled)); }
    catch { /* A storage restriction must not stop the player from muting Leda. */ }

    if (window.TriviaRushVoice) return window.TriviaRushVoice.setEnabled(state.hostEnabled);
    if (!state.hostEnabled) {
      stopSpeaking();
    } else if (window.TriviaRushSoloHost && state.currentQuestion && !state.locked && !state.listening) {
      speakQuestion();
    } else {
      speak("Spoken host enabled.");
    }
  }

  function loadPreferences() {
    // The mixer restores the device preference before the first question.
    state.hostEnabled = window.TriviaRushAudio?.enabled?.voice ??
      (localStorage.getItem("triviaRushHost") !== "false");
    window.TriviaRushAudio?.setChannel("voice", state.hostEnabled);
    window.TriviaRushVoice?.setEnabled(state.hostEnabled);

    elements.hostToggle.setAttribute("aria-pressed", String(state.hostEnabled));
  }

  function speakQuestion() {
    const question = state.currentQuestion;
    const answerText = question.answers
      .map((answer, index) => `${index + 1}, ${answer}`)
      .join(". ");

    const text = `${question.question}. ${answerText}.`;
    // The private preview can replay its own ten-card pack.
    if (window.TriviaRushSoloHost) {
      stopSpeaking();
      window.TriviaRushSoloHost.play(question, () => speak(text, true));
    } else {
      speak(text);
    }
  }

  function speak(text, fallback = false) {
    if ((window.TriviaRushVoice || window.TriviaRushSoloHost) && !fallback) return;
    if (!state.hostEnabled || !("speechSynthesis" in window)) {
      return;
    }

    stopSpeaking();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.08;
    utterance.pitch = 1.02;
    utterance.volume = 0.95;
    window.speechSynthesis.speak(utterance);
  }

  function stopSpeaking() {
    window.TriviaRushVoice?.stop("solo");
    window.TriviaRushSoloHost?.stop();
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }

  function configureSpeechRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition || !window.matchTriviaVoiceAnswer) {
      elements.voiceButton.disabled = true;
      elements.voiceButtonText.textContent = "Voice input unavailable";
      return;
    }

    state.recognition = new SpeechRecognition();
    state.recognition.lang = "en-GB";
    state.recognition.interimResults = false;
    state.recognition.maxAlternatives = 1;

    state.recognition.addEventListener("start", () => {
      state.listening = true;
      window.TriviaRushAudio?.microphone(true);
      elements.voiceButton.classList.add("listening");
      elements.voiceButtonText.textContent = "Listening…";
    });

    state.recognition.addEventListener("end", () => {
      state.listening = false;
      window.TriviaRushAudio?.microphone(false);
      elements.voiceButton.classList.remove("listening");
      elements.voiceButtonText.textContent = "Answer by voice";
    });

    state.recognition.addEventListener("error", (event) => {
      console.warn("Speech recognition error:", event.error);
      elements.feedback.textContent = event.error === "not-allowed"
        ? "Microphone permission was not granted."
        : "I did not catch that. Try a button or number key.";
    });

    state.recognition.addEventListener("result", (event) => {
      if (state.voiceQuestion !== state.currentQuestion) return;
      const result = event.results[event.resultIndex || 0];
      processVoiceAnswer(result?.[0]?.transcript || "");
    });
  }

  function toggleVoiceRecognition() {
    if (!state.recognition || state.locked || state.remainingMs <= 0) {
      return;
    }

    if (state.listening) {
      state.recognition.stop();
      return;
    }

    stopSpeaking();
    try {
      state.voiceQuestion = state.currentQuestion;
      state.recognition.start();
    } catch (error) {
      console.warn("Speech recognition could not start:", error);
    }
  }

  function stopRecognition() {
    window.TriviaRushAudio?.microphone(false);
    state.voiceQuestion = null;
    if (state.recognition && state.listening) {
      state.recognition.stop();
    }
  }

  function processVoiceAnswer(transcript) {
    if (!state.currentQuestion || state.locked || state.gameEnded) return;
    const index = window.matchTriviaVoiceAnswer(transcript, state.currentQuestion.answers);
    if (index !== null) {
      void selectAnswer(index);
      return;
    }
    elements.feedback.textContent = "Try the full answer or say “option A”, “option B” or “option C”.";
  }

  function soloComparison(score, best, label) {
    if (best === undefined) return "";
    if (best === null) return `First ${label} score · ${score.toLocaleString()}`;
    if (score === best) return `Matched your ${label} best`;
    const gap = Math.abs(score - best).toLocaleString();
    return score > best ? `New ${label} best · up ${gap}` : `${gap} off your ${label} best`;
  }

  function randomItem(items) {
    return items[Math.floor(Math.random() * items.length)];
  }

  function wait(milliseconds) {
    return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
  }

  async function withTimeout(promise, milliseconds) {
    let timer;
    try {
      return await Promise.race([
        promise,
        new Promise((_, reject) => {
          timer = window.setTimeout(() => reject(new Error("The request timed out. Please try again.")), milliseconds);
        })
      ]);
    } finally {
      window.clearTimeout(timer);
    }
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  init().catch((error) => {
    console.error("Trivia Rush startup failed:", error);
    document.documentElement.dataset.startupFailed = "true";
    elements.startButton.disabled = true;
    setStartStatus(isDiscordActivity()
      ? "Discord could not connect to this Activity. Close Trivia Rush and launch it again from Discord."
      : "Trivia Rush could not start. Refresh the page to try again.", true);
  });
})();
