(() => {
  "use strict";

  const CATEGORY_PROGRESSION_EVENT = "trivia-rush:category-progression";

  function categoryIcon(key) {
    const icon = document.createElement("span");
    icon.dataset.categoryIcon = key;
    icon.setAttribute("aria-hidden", "true");
    return icon;
  }

  function presentationForOption(option) {
    return {
      accent: /^#[0-9A-F]{6}$/i.test(option?.dataset?.color || "")
        ? option.dataset.color
        : "#7C83FF",
      icon: option?.dataset?.iconKey || "brain",
      label: option?.textContent?.trim() || "Choose a category"
    };
  }

  const elements = {};
  const categoryProgression = new Map();
  let optionObserver = null;
  let screenObserver = null;
  let hostObserver = null;
  let levelObserver = null;
  let mobileCategoryQuery = null;

  function initialise() {
    elements.startScreen = document.querySelector("#startScreen");
    elements.categorySelect = document.querySelector("#categorySelect");
    elements.heroTitle = document.querySelector("#startTitle");
    elements.startLabel = document.querySelector("#startButton span");
    elements.categoryGrid = document.querySelector("#categoryCardGrid");
    elements.categoryBrowser = document.querySelector(".home-category-browser");
    elements.categoryHeadingLevel = document.querySelector("#homeCategoryLevel");
    elements.categoryProgress = document.querySelector("#homeCategoryProgress");
    elements.questionCoverage = document.querySelector("#homeQuestionCoverage");
    elements.mobileCategoryToggle = document.querySelector("#mobileCategoryToggle");
    elements.mobileCategoryToggleIcon = document.querySelector("#mobileCategoryToggleIcon");
    elements.mobileCategoryToggleLabel = document.querySelector("#mobileCategoryToggleLabel");
    elements.homeHostToggle = document.querySelector("#homeHostToggle");
    elements.hostToggle = document.querySelector("#hostToggle");
    elements.progressionLevel = document.querySelector("#globalProgressionChipLevel");

    if (!elements.startScreen || !elements.categorySelect || !elements.categoryGrid) {
      return;
    }

    bindShortcuts();
    bindCategorySelect();
    bindCategoryProgression();
    bindMobileCategoryToggle();
    bindHostToggle();
    observeActiveScreen();
    observeProgressionLevel();
    renderCategoryCards();
  }

  function bindCategorySelect() {
    elements.categorySelect.addEventListener("change", syncSelectedCategory);
    optionObserver = new MutationObserver(() => renderCategoryCards());
    optionObserver.observe(elements.categorySelect, { childList: true, subtree: true });
  }

  function renderCategoryCards() {
    const options = [...elements.categorySelect.options]
      .filter((option) => option.value && option.textContent.trim());

    if (options.length === 0) {
      return;
    }

    const fragment = document.createDocumentFragment();
    options.forEach((option) => {
      const presentation = presentationForOption(option);
      const button = document.createElement("button");
      const icon = document.createElement("span");
      const copy = document.createElement("span");
      const label = document.createElement("strong");
      const level = document.createElement("span");
      const track = document.createElement("span");
      const fill = document.createElement("span");

      button.type = "button";
      button.className = "home-category-card";
      button.dataset.categoryId = option.value;
      button.style.setProperty("--category-accent", presentation.accent);
      button.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-label", `Choose ${presentation.label || option.textContent.trim()}`);

      icon.className = "home-category-icon";
      icon.append(categoryIcon(presentation.icon));
      copy.className = "home-category-card-copy";
      label.textContent = presentation.label || option.textContent.trim();
      level.className = "home-category-card-level";
      level.textContent = "Level loading";
      track.className = "home-category-card-progress";
      track.setAttribute("aria-hidden", "true");
      fill.className = "home-category-card-progress-fill";
      track.appendChild(fill);
      copy.append(label, level, track);
      button.append(icon, copy);

      button.addEventListener("click", () => {
        elements.categorySelect.value = option.value;
        elements.categorySelect.dispatchEvent(new Event("change", { bubbles: true }));
        closeMobileCategoryBrowser();
      });

      fragment.appendChild(button);
    });

    elements.categoryGrid.replaceChildren(fragment);
    elements.startScreen.classList.add("home-redesign-ready");
    syncCategoryCardProgression();
    syncSelectedCategory();
  }

  function syncSelectedCategory() {
    const selectedOption = elements.categorySelect.selectedOptions[0];
    const selectedId = elements.categorySelect.value;
    const selectedLabel = selectedOption?.textContent?.trim() || "Choose a category";

    if (elements.mobileCategoryToggleLabel) {
      elements.mobileCategoryToggleLabel.textContent = selectedLabel;
    }

    syncCategoryHeading(selectedId, selectedLabel);
    syncMobileCategoryToggle(selectedOption);

    elements.categoryGrid
      .querySelectorAll("[data-category-id]")
      .forEach((button) => {
        const active = button.dataset.categoryId === selectedId;
        button.setAttribute("aria-pressed", String(active));
      });
  }

  function bindCategoryProgression() {
    window.addEventListener(CATEGORY_PROGRESSION_EVENT, (event) => {
      const categories = Array.isArray(event.detail?.categories)
        ? event.detail.categories
        : [];

      categoryProgression.clear();
      categories.forEach((category) => {
        const id = String(category?.id || "");
        const level = Number.parseInt(category?.level, 10);
        if (id && Number.isFinite(level)) {
          categoryProgression.set(id, {
            distinctAnswered: category.distinctAnswered,
            availableQuestions: category.availableQuestions,
            level: Math.max(1, level),
            progressPercent: Math.min(100, Math.max(0, Number(category?.progressPercent) || 0))
          });
        }
      });

      syncCategoryCardProgression();
      syncSelectedCategory();
    });
  }

  function syncCategoryCardProgression() {
    elements.categoryGrid
      ?.querySelectorAll("[data-category-id]")
      .forEach((button) => {
        const id = button.dataset.categoryId;
        const progression = categoryProgression.get(id);
        const isMixed = id === "mixed";
        const level = isMixed
          ? elements.progressionLevel?.textContent?.trim() || "1"
          : progression?.level || 1;
        const progressPercent = isMixed ? 0 : progression?.progressPercent || 0;

        const levelLabel = button.querySelector(".home-category-card-level");
        const fill = button.querySelector(".home-category-card-progress-fill");
        if (levelLabel) {
          levelLabel.textContent = `${isMixed ? "Global" : "Category"} LV ${level}`;
        }
        if (fill) {
          fill.style.width = `${progressPercent}%`;
        }
      });
  }

  function bindMobileCategoryToggle() {
    if (!elements.mobileCategoryToggle || !elements.categoryBrowser) {
      return;
    }

    mobileCategoryQuery = window.matchMedia?.("(max-width: 759px)") || { matches: false };
    elements.mobileCategoryToggle.addEventListener("click", () => {
      const open = !elements.categoryBrowser.classList.contains("mobile-category-browser-open");
      setMobileCategoryBrowserOpen(open);
    });

    const syncViewport = () => {
      const mobile = mobileCategoryQuery.matches;
      const goal = document.querySelector("#mobileSoloGoal");
      if (goal) {
        goal.hidden = !mobile;
        elements.heroTitle.hidden = mobile;
        elements.startScreen.setAttribute("aria-labelledby", mobile ? goal.id : elements.heroTitle.id);
      }
      if (!mobile) setMobileCategoryBrowserOpen(false);
      syncStartLabel();
    };
    if (mobileCategoryQuery.addEventListener) mobileCategoryQuery.addEventListener("change", syncViewport);
    else mobileCategoryQuery.addListener?.(syncViewport);
    syncViewport();
    elements.categoryBrowser.addEventListener("keydown", event => {
      if (event.key === "Escape" && elements.mobileCategoryToggle.getAttribute("aria-expanded") === "true") {
        event.preventDefault();
        closeMobileCategoryBrowser();
      }
    });
  }

  function syncStartLabel() {
    if (!elements.startLabel) return;
    const topic = elements.categorySelect.selectedOptions[0];
    elements.startLabel.textContent = !mobileCategoryQuery?.matches && topic && topic.value !== "mixed"
      ? `Play ${topic.textContent.trim()} · 60 seconds` : "Start 60-second round";
  }

  function setMobileCategoryBrowserOpen(open) {
    elements.categoryBrowser?.classList.toggle("mobile-category-browser-open", open);
    elements.mobileCategoryToggle?.setAttribute("aria-expanded", String(open));
  }

  function closeMobileCategoryBrowser() {
    if (mobileCategoryQuery?.matches) {
      setMobileCategoryBrowserOpen(false);
      elements.mobileCategoryToggle.focus({ preventScroll: true });
      elements.startScreen.closest(".app-shell")?.scrollTo?.({ top: 0, behavior: "instant" });
    }
  }

  function syncMobileCategoryToggle(selectedOption) {
    if (!elements.mobileCategoryToggleIcon) {
      return;
    }

    const presentation = presentationForOption(selectedOption);
    elements.mobileCategoryToggleIcon.replaceChildren(categoryIcon(presentation.icon));
    elements.mobileCategoryToggle?.style.setProperty("--category-accent", presentation.accent);
  }

  function syncCategoryHeading(selectedId, selectedLabel) {
    const selectedOption = [...elements.categorySelect.options]
      .find((option) => option.value === selectedId);
    const presentation = presentationForOption(selectedOption);
    const hasTopic = Boolean(selectedId && selectedId !== "mixed");
    const title = elements.heroTitle;
    if (title && title.dataset.topic !== (selectedId || "")) {
      title.dataset.topic = selectedId || "";
      title.classList.toggle("topic-title", hasTopic);
      title.style.setProperty("--topic-accent", presentation.accent);
      const highlight = document.createElement("span");
      if (hasTopic) {
        highlight.append(categoryIcon(presentation.icon), "Rush");
        title.replaceChildren(selectedLabel + " ", highlight);
      } else {
        highlight.textContent = "get right?";
        title.replaceChildren("How many can you", document.createElement("br"), highlight);
      }
      syncStartLabel();
    }

    elements.startScreen.style.setProperty("--topic-accent", presentation.accent);

    if (!elements.categoryHeadingLevel) {
      return;
    }

    const progression = categoryProgression.get(selectedId);
    const showCoverage = Number.isInteger(progression?.distinctAnswered) && Number.isInteger(progression?.availableQuestions);
    elements.questionCoverage.hidden = !showCoverage;
    elements.questionCoverage.textContent = showCoverage
      ? `${progression.distinctAnswered} of ${progression.availableQuestions} unique questions answered` : "";
    elements.categoryProgress.hidden = !hasTopic || !progression;
    if (progression) elements.categoryProgress.value = progression.progressPercent;
    if (!hasTopic) {
      elements.categoryHeadingLevel.textContent = "";
      return;
    }

    elements.categoryHeadingLevel.textContent = progression
      ? `Category level ${progression.level}`
      : "Category level loading";
  }

  function bindHostToggle() {
    if (!elements.homeHostToggle || !elements.hostToggle) {
      return;
    }

    elements.homeHostToggle.addEventListener("click", () => {
      elements.hostToggle.click();
      window.setTimeout(syncHostToggle, 0);
    });

    hostObserver = new MutationObserver(syncHostToggle);
    hostObserver.observe(elements.hostToggle, {
      attributes: true,
      attributeFilter: ["aria-pressed"]
    });
    syncHostToggle();
  }

  function syncHostToggle() {
    const enabled = elements.hostToggle?.getAttribute("aria-pressed") === "true";
    elements.homeHostToggle?.setAttribute("aria-pressed", String(enabled));
  }

  function bindShortcuts() {
    document.querySelector("#homeChallengeShortcut")?.addEventListener("click", () => {
      elements.categoryGrid.querySelector("[aria-pressed='true']")?.focus();
      elements.categoryGrid.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    document.querySelector("#homeFriendsShortcut")?.addEventListener("click", () => {
      const friends = document.querySelector("#notificationButton:not([hidden])");
      (friends || document.querySelector("#duelButton"))?.click();
    });
    document.querySelector("#homeLeaderboardShortcut")?.addEventListener("click", () => {
      document.querySelector("#leaderboardButton")?.click();
    });
  }

  function observeActiveScreen() {
    const sync = () => {
      const active = elements.startScreen.classList.contains("active");
      document.body.classList.toggle("home-redesign-active", active);
      if (active) syncSelectedCategory();
      else setMobileCategoryBrowserOpen(false);
    };

    screenObserver = new MutationObserver(sync);
    screenObserver.observe(elements.startScreen, {
      attributes: true,
      attributeFilter: ["class"]
    });
    sync();
  }

  function observeProgressionLevel() {
    const findAndObserve = () => {
      elements.progressionLevel = document.querySelector("#globalProgressionChipLevel");
      if (!elements.progressionLevel) {
        window.setTimeout(findAndObserve, 75);
        return;
      }

      const sync = () => {
        syncCategoryCardProgression();
        syncSelectedCategory();
      };

      levelObserver = new MutationObserver(sync);
      levelObserver.observe(elements.progressionLevel, {
        childList: true,
        characterData: true,
        subtree: true
      });
      sync();
    };

    findAndObserve();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialise, { once: true });
  } else {
    initialise();
  }
})();
