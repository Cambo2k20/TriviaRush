(() => {
  "use strict";

  const SOLO_SCREENS = new Set([
    "startScreen",
    "countdownScreen",
    "gameScreen",
    "resultsScreen"
  ]);

  const ONLINE_SCREENS = new Set([
    "socialScreen",
    "duelWaitingScreen",
    "duelGameScreen",
    "duelResultsScreen"
  ]);

  const LOCKED_SCREENS = new Set([
    "countdownScreen",
    "gameScreen",
    "duelWaitingScreen",
    "duelGameScreen"
  ]);

  const state = {
    selectedMode: "solo",
    observer: null,
    screens: [],
    soloButton: null,
    partyButton: null,
    onlineButton: null,
    topbar: null,
    headerActions: null,
    mobileQuery: null
  };

  function getActiveScreen() {
    return state.screens.find((screen) => screen.classList.contains("active")) || null;
  }

  function setSelectedMode(mode) {
    if (mode !== "solo" && mode !== "online") return;
    state.selectedMode = mode;
    syncControls();
  }

  function syncControls() {
    const activeScreen = getActiveScreen();
    const activeId = activeScreen?.id || "";

    if (document.body.classList.contains("party-page-active")) {
      state.selectedMode = "party";
    } else if (activeId === "dailyHubScreen") {
      state.selectedMode = "dailies";
    } else if (SOLO_SCREENS.has(activeId)) {
      state.selectedMode = "solo";
    } else if (ONLINE_SCREENS.has(activeId)) {
      state.selectedMode = "online";
    } else if (["party", "dailies"].includes(state.selectedMode)) {
      state.selectedMode = "solo";
    }

    const locked = LOCKED_SCREENS.has(activeId);
    const current = state.selectedMode === "party" ? null : activeId === "startScreen" ? "homeButton" :
      activeId === "leaderboardScreen" ? "leaderboardButton" : activeId === "friendsScreen" ? "notificationButton" : null;
    for (const button of state.headerActions.querySelectorAll(".mobile-utility-button")) {
      if (button.id === current && state.mobileQuery.matches) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }

    [
      [state.soloButton, "solo"],
      [state.partyButton, "party"],
      [state.onlineButton, "online"],
      [document.getElementById("dailyHubModeButton"), "dailies"]
    ].forEach(([button, mode]) => {
      if (!button) return;
      const selected = activeId !== "friendsScreen" && state.selectedMode === mode;
      button.classList.toggle("is-selected", selected);
      button.setAttribute("aria-pressed", String(selected));
      if (selected) {
        button.setAttribute("aria-current", "page");
      } else {
        button.removeAttribute("aria-current");
      }
    });

    state.soloButton.disabled = locked;
    const daily = document.getElementById("dailyHubModeButton");
    if (daily) daily.disabled = locked;
    if (state.partyButton) state.partyButton.disabled = locked;
  }

  function navigateToSolo() {
    if (LOCKED_SCREENS.has(getActiveScreen()?.id)) return;
    document.dispatchEvent(new Event("trivia-rush:navigate-home"));
    syncControls();
  }

  function createSoloButton() {
    const button = document.createElement("button");
    button.id = "soloModeButton";
    button.className = "mode-nav-button solo-mode-button";
    button.type = "button";
    button.setAttribute("aria-label", "Open Solo mode");
    button.setAttribute("aria-pressed", "true");
    button.innerHTML = `
      <svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="icons/navigation/solo.svg?v=2#mark"/></svg>
      <span>Solo</span>
    `;
    button.addEventListener("click", navigateToSolo);
    return button;
  }

  function configureOnlineButton(button) {
    button.classList.add("mode-nav-button", "online-mode-button");
    button.style.setProperty("--mode-accent", "#25e7d1");
    button.setAttribute("aria-label", "Duels and friends");
    button.setAttribute("aria-pressed", "false");

    const label = document.querySelector("#duelButtonText");
    if (label) label.textContent = "Duels";
  }

  function ensureDesktopLabel(button, label) {
    if (!button || button.querySelector(".header-action-label")) return;

    const labelElement = document.createElement("span");
    labelElement.className = "header-action-label header-action-generated-label";
    labelElement.textContent = label;
    button.appendChild(labelElement);
  }

  function configureUtility(button, mobileLabel, desktopLabel = mobileLabel) {
    if (!button) return;
    button.classList.add("mobile-utility-button");
    button.dataset.mobileLabel = mobileLabel;
    button.dataset.desktopLabel = desktopLabel;
    ensureDesktopLabel(button, desktopLabel);
  }

  // Move the original controls with their listeners and status text. Reading
  // and tab order then follow the screen, even after a change of orientation.
  function placeResultActions(mobile) {
    const focused = document.activeElement;
    const solo = document.querySelector("#resultsScreen .result-card");
    const duel = document.querySelector("#duelResultsScreen .result-card");
    if (solo) {
      const overview = solo.querySelector(".result-overview");
      const xp = solo.querySelector("#resultXp");
      const actions = [solo.querySelector("#resultMessage"), solo.querySelector("#retrySaveButton"),
        solo.querySelector(".result-actions")];
      if (mobile) overview.after(...actions, xp);
      else {
        overview.append(xp);
        solo.querySelector(".solo-summary").append(...actions);
      }
    }
    if (duel) {
      const actions = duel.querySelector(".result-actions");
      if (mobile) duel.querySelector(".duel-final-scores").after(actions);
      else duel.append(actions);
    }
    if (focused !== document.activeElement) focused?.focus({ preventScroll: true });
  }

  function placeUtilityDock() {
    if (!state.topbar || !state.headerActions || !state.mobileQuery) return;
    configureOnlineButton(state.onlineButton);

    // Move the original speaker so that dialogs, preferences and focus keep one owner.
    const sound = document.getElementById("soundToggle");
    const audio = state.topbar.querySelector(".mobile-audio");
    const focused = document.activeElement;
    const alerts = state.headerActions.querySelector("#notificationButton");
    const rankings = state.headerActions.querySelector("#leaderboardButton");
    if (state.mobileQuery.matches) {
      if (audio && sound) audio.append(sound);
      // Keep keyboard order equal to the visible order on each surface.
      if (alerts && rankings) rankings.after(alerts);
      const shop = state.headerActions.querySelector("#globalShopButton");
      if (rankings && shop) rankings.after(shop);
      document.body.appendChild(state.headerActions);
    } else if (state.headerActions.parentElement === document.body) {
      if (alerts && rankings) rankings.before(alerts);
      if (sound) state.headerActions.insertBefore(sound, state.headerActions.querySelector("#hostToggle"));
      state.topbar.insertBefore(state.headerActions, audio);
    }
    if (focused !== document.activeElement) focused?.focus({ preventScroll: true });
    syncControls();
  }

  function createModeNavigationBar(navigation) {
    const bar = document.createElement("div");
    const label = document.createElement("span");

    bar.id = "modeNavigationBar";
    bar.className = "mode-navigation-bar";
    label.id = "modeNavigationLabel";
    label.className = "mode-navigation-label";
    label.textContent = "Select Mode";

    navigation.setAttribute("aria-labelledby", label.id);
    navigation.removeAttribute("aria-label");
    bar.append(label, navigation);
    return bar;
  }

  function initialise() {
    const topbar = document.querySelector(".topbar");
    const brand = topbar?.querySelector(".brand");
    const headerActions = topbar?.querySelector(".header-actions");
    const onlineButton = document.querySelector("#duelButton");

    if (
      !topbar ||
      !brand ||
      !headerActions ||
      !onlineButton ||
      document.querySelector("#modeNavigation") ||
      document.querySelector("#modeNavigationBar")
    ) {
      return;
    }

    state.screens = [...document.querySelectorAll(".screen")];
    state.soloButton = createSoloButton();
    state.onlineButton = onlineButton;
    state.topbar = topbar;
    state.headerActions = headerActions;
    state.mobileQuery = window.matchMedia?.("(max-width: 759px)") || {
      matches: false,
      addEventListener() {}
    };

    state.partyButton = document.getElementById("partyModeButton");
    const navigation = document.createElement("nav");
    navigation.id = "modeNavigation";
    navigation.className = "mode-navigation";
    if (window.TriviaRushDailyHub?.enabled()) {
      const daily = document.createElement("button");
      navigation.classList.add("has-dailies");
      daily.id = "dailyHubModeButton";
      daily.type = "button";
      daily.className = "mode-nav-button";
      daily.setAttribute("aria-controls", "dailyHubScreen");
      daily.innerHTML = `
        <span class="dh-nav-date" aria-hidden="true">
          <svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="icons/navigation/dailies.svg?v=2#mark"/></svg>
          <time class="dh-nav-calendar"></time>
        </span>
        <span>Dailies</span><b class="dh-nav-status" aria-hidden="true"></b>
      `;
      daily.addEventListener("click", () => document.dispatchEvent(new Event("trivia-rush:open-dailies")));
      navigation.append(daily);
    }
    navigation.append(state.soloButton);
    if (state.partyButton) navigation.append(state.partyButton);
    navigation.append(onlineButton);
    topbar.appendChild(createModeNavigationBar(navigation));
    if (navigation.classList.contains("has-dailies")) {
      document.dispatchEvent(new Event("trivia-rush:daily-tab-ready"));
    }

    configureUtility(document.querySelector("#homeButton"), "Home");
    if (document.getElementById("friendsScreen")) configureUtility(document.querySelector("#notificationButton"), "Friends");
    else configureUtility(document.querySelector("#notificationButton"), "Alerts", "Notifications");
    configureUtility(document.querySelector("#leaderboardButton"), "Rankings", "Leaderboard");
    configureUtility(document.querySelector("#globalShopButton"), "Collection");
    configureUtility(document.querySelector("#accountButton"), "Account");
    configureUtility(document.querySelector("#soundToggle"), "Sound");
    // The dock follows width alone. Keep the mobile replay order when a
    // short touch display rotates past the desktop navigation breakpoint.
    const compact = window.matchMedia?.("(max-width: 759px), (max-height: 500px) and (pointer: coarse)") || state.mobileQuery;
    const placeResults = () => placeResultActions(compact.matches);
    if (compact.addEventListener) compact.addEventListener("change", placeResults);
    else compact.addListener?.(placeResults);
    if (compact.matches) placeResults();
    if (state.mobileQuery.addEventListener) state.mobileQuery.addEventListener("change", placeUtilityDock);
    else state.mobileQuery.addListener?.(placeUtilityDock);

    document.addEventListener("trivia-rush:party-page", syncControls);
    state.observer = new MutationObserver(syncControls);
    state.screens.forEach((screen) => {
      state.observer.observe(screen, {
        attributes: true,
        attributeFilter: ["class"]
      });
    });

    document.body.classList.add("shared-mode-navigation-ready");
    placeUtilityDock();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialise, { once: true });
  } else {
    initialise();
  }
})();
