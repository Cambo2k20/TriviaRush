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

    if (SOLO_SCREENS.has(activeId)) {
      state.selectedMode = "solo";
    } else if (ONLINE_SCREENS.has(activeId)) {
      state.selectedMode = "online";
    }

    const locked = LOCKED_SCREENS.has(activeId);
    const current = activeId === "startScreen" ? "homeButton" :
      activeId === "leaderboardScreen" ? "leaderboardButton" : null;
    for (const button of state.headerActions.querySelectorAll(".mobile-utility-button")) {
      if (button.id === current && state.mobileQuery.matches) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }

    [
      [state.soloButton, "solo"],
      [state.onlineButton, "online"]
    ].forEach(([button, mode]) => {
      if (!button) return;
      const selected = state.selectedMode === mode;
      button.classList.toggle("is-selected", selected);
      button.setAttribute("aria-pressed", String(selected));
      if (selected) {
        button.setAttribute("aria-current", "page");
      } else {
        button.removeAttribute("aria-current");
      }
    });

    if (state.soloButton) {
      state.soloButton.disabled = locked;
    }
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
      <span class="mode-nav-icon" aria-hidden="true">⚡</span>
      <span>Solo</span>
    `;
    button.addEventListener("click", navigateToSolo);
    return button;
  }

  function configureOnlineButton(button) {
    button.classList.add("mode-nav-button", "online-mode-button");
    button.style.setProperty("--mode-accent", "#25e7d1");
    button.setAttribute("aria-label", "Open Online mode");
    button.setAttribute("aria-pressed", "false");

    const icon = button.querySelector("span:first-child");
    if (icon) {
      icon.classList.add("mode-nav-icon");
      icon.textContent = "◉";
    }

    const label = document.querySelector("#duelButtonText");
    if (label) label.textContent = "Online";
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

  function placeUtilityDock() {
    if (!state.topbar || !state.headerActions || !state.mobileQuery) return;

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

    configureOnlineButton(onlineButton);

    const navigation = document.createElement("nav");
    navigation.id = "modeNavigation";
    navigation.className = "mode-navigation";
    navigation.append(state.soloButton, onlineButton);
    topbar.appendChild(createModeNavigationBar(navigation));

    configureUtility(document.querySelector("#homeButton"), "Home");
    configureUtility(document.querySelector("#notificationButton"), "Alerts", "Notifications");
    configureUtility(document.querySelector("#leaderboardButton"), "Rankings", "Leaderboard");
    configureUtility(document.querySelector("#accountButton"), "Account");
    configureUtility(document.querySelector("#soundToggle"), "Sound");
    if (state.mobileQuery.addEventListener) state.mobileQuery.addEventListener("change", placeUtilityDock);
    else state.mobileQuery.addListener?.(placeUtilityDock);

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
