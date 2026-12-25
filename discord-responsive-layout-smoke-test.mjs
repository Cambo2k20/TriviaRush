import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const html = readFileSync("./index.html", "utf8");
const styles = readFileSync("./discord-responsive.css", "utf8");
const homeStyles = readFileSync("./home-redesign.css", "utf8");
const script = readFileSync("./discord-layout.js", "utf8");
const appScript = readFileSync("./app.js", "utf8");

const results = [];
const assert = (name, condition) => {
  results.push(`${condition ? "PASS" : "FAIL"}  ${name}`);
  if (!condition) process.exitCode = 1;
};

const cssLinks = [...html.matchAll(/<link[^>]+href="([^"]+\.css[^\"]*)"/g)]
  .map((match) => match[1]);
const responsiveIndex = cssLinks.findIndex((href) => href.startsWith("discord-responsive.css"));
const modeIndex = cssLinks.findIndex((href) => href.startsWith("mode-navigation.css"));

assert("responsive stylesheet exists and is linked", styles.length > 0 && responsiveIndex >= 0);
assert("responsive stylesheet loads after mode navigation", responsiveIndex > modeIndex);
assert("responsive stylesheet is the final CSS layer", responsiveIndex === cssLinks.length - 1);
assert("Discord layout runtime is loaded", html.includes('src="discord-layout.js?v=3"'));
assert("desktop Home layout only displays while active", /#startScreen\.home-screen-v2\.active\s*\{[^}]*display:\s*grid/s.test(styles));
assert("mobile Home layout only displays while active", /max-width:\s*759px[\s\S]*?#startScreen\.home-screen-v2\.active\s*\{[^}]*display:\s*flex/s.test(styles));
assert("inactive Home screen is never forced visible", !/#startScreen\.home-screen-v2(?!\.active)\s*\{[^}]*display:/s.test(styles));
assert("hero title can wrap", /\.home-hero-v2 h1\s*\{[^}]*white-space:\s*normal/s.test(homeStyles));
assert("rigid 540px home column minimum is removed", !homeStyles.includes("minmax(540px"));
assert("compact width breakpoint exists", styles.includes("max-width: 1279px"));
assert("short-height breakpoint exists", styles.includes("max-height: 619px"));
assert("category panel uses min-height zero", /\.home-category-browser\s*\{[^}]*min-height:\s*0/s.test(styles));
assert("header actions never wrap", /\.header-actions\s*\{[^}]*flex-wrap:\s*nowrap/s.test(styles));
assert("grid layout selector exists", styles.includes('data-discord-layout="grid"'));
assert("PIP layout selector exists", styles.includes('data-discord-layout="pip"'));
assert("Discord safe-area variables exist", styles.includes("--discord-safe-area-inset-bottom"));
assert("short focused layout hides the footer", /max-height:\s*620px[\s\S]*?footer\s*\{\s*display:\s*none/s.test(styles));
assert("very short landscape compacts the header", /max-height:\s*440px[\s\S]*?\.topbar\s*\{[^}]*padding-block:\s*0/s.test(styles));
assert("very short landscape removes the optional voice toggle", /max-height:\s*440px[\s\S]*?\.home-host-toggle\s*\{\s*display:\s*none/s.test(styles));
assert("mobile removes the nested category scrollbar", /max-width:\s*759px[\s\S]*?\.home-category-grid\s*\{[^}]*overflow:\s*visible/s.test(styles));
assert("mobile Home reorders stats before voice and start", /#startScreen \.home-stats-v2\s*\{[^}]*order:\s*4/s.test(styles) && /#startScreen \.home-selection-row\s*\{[^}]*order:\s*5/s.test(styles) && /#startScreen \.home-start-button\s*\{[^}]*order:\s*6/s.test(styles));
assert("mobile Global Level value inherits the full stat size", /#startScreen #homeGlobalLevel\s*\{[^}]*display:\s*inline;[^}]*font:\s*inherit/s.test(styles));
assert("mobile hero overrides the legacy block layout and uses the full width", /#startScreen\.home-screen-v2 \.home-hero-v2\s*\{[^}]*width:\s*100%;[^}]*display:\s*flex\s*!important/s.test(styles) && /#startScreen \.home-hero-v2 > h1\s*\{[^}]*max-width:\s*none/s.test(styles));
assert("mobile hero description is centred under the title", /#startScreen \.home-hero-copy\s*\{[^}]*width:\s*100%;[^}]*text-align:\s*center/s.test(styles));
assert("mobile category selector reveals a two-column card grid", html.includes('id="mobileCategoryToggle"') && /mobile-category-browser-open \.home-category-grid\s*\{[^}]*display:\s*grid/s.test(styles) && /#startScreen \.home-category-grid\s*\{[^}]*repeat\(2,/s.test(styles));
assert("mobile category cards stack icon, level and progress vertically", /#startScreen \.home-category-card,[\s\S]*?flex-direction:\s*column/s.test(styles) && styles.includes(".home-category-card-progress-fill"));
assert("mobile pages reserve the measured header when scrolling", styles.includes("scroll-padding-block: var(--topbar-space") && !styles.includes("calc(104px + var(--safe-bottom))"));
assert("solo HUD is inside the question card", /<article class="question-card">\s*<div class="game-header">/s.test(html));
assert("wrapped questions and answer rows retain their content height", /#gameScreen \.question-card > \*\s*\{[^}]*flex-shrink:\s*0/s.test(styles));
assert("solo answers stack in one column", /#gameScreen \.answer-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/s.test(styles));
assert("solo actions use two equal columns", /#gameScreen \.game-actions\s*\{[^}]*repeat\(2,/s.test(styles));
assert("answer choices use letter markers", appScript.includes("String.fromCharCode(65 + index)"));
assert("timer uses a full track and progress ring", html.includes('class="timer-track"') && html.includes('class="timer-progress"'));
assert("timer starts green before warning states", appScript.includes('elements.timerProgress.style.stroke = "var(--green)"'));
assert("post-match summary has a dedicated overview", html.includes('class="result-overview"'));
assert("post-match card uses the compact reference width", /#resultsScreen \.result-card\s*\{[^}]*width:\s*min\(720px,/s.test(styles));
assert("post-match card keeps actions outside scrolling details", /#resultsScreen \.result-card\s*\{[^}]*flex-direction:\s*column/s.test(styles) && html.includes('class="result-details"'));
assert("hidden retry control cannot be forced visible", /#resultsScreen \.retry-save-button\[hidden\]\s*\{[^}]*display:\s*none\s*!important/s.test(styles));
const soloResults = html.split('id="resultsScreen"')[1].split("</section>")[0];
const replayActions = soloResults.split('class="result-actions"')[1].split("</div>")[0];
assert("solo result actions offer only replay", (replayActions.match(/<button\b/g) || []).length === 1 && replayActions.includes('id="playAgainButton"'));
assert("result details can scroll without moving the actions", /#resultsScreen \.result-details\s*\{[^}]*overflow-y:\s*auto/s.test(styles));
assert("leaderboard uses a themed category menu backed by its native select", html.includes('id="leaderboardCategorySelect"') && html.includes('id="leaderboardCategoryButton"') && html.includes('id="leaderboardCategoryMenu"') && !html.includes('id="leaderboardCategoryFilters"'));
assert("leaderboard filters and personal rank share a dashboard row", /leaderboard-dashboard-row[\s\S]*?leaderboard-filter-panel[\s\S]*?currentPlayerRank/s.test(html));
assert("leaderboard includes a top-three podium", html.includes('id="leaderboardPodium"') && styles.includes(".leaderboard-podium-card"));
assert("leaderboard category menu has an internal themed scrollbar", /\.leaderboard-category-menu\)::-webkit-scrollbar-thumb[\s\S]*?linear-gradient/s.test(styles));
assert("first place has a dedicated gold surface", /\.leaderboard-podium-card\.podium-rank-1\s*\{[^}]*border-color:\s*rgba\(255, 213, 74, 0\.9\);[^}]*radial-gradient/s.test(styles));
assert("leaderboard desktop table removes the ID column", /leaderboard-table-header[\s\S]*?<span>Player<\/span>\s*<span>High score<\/span>/s.test(html));
assert("leaderboard table uses five readable columns", /\.leaderboard-table-header,[\s\S]*?\.leaderboard-row\s*\{[^}]*grid-template-columns:[^}]*minmax\(78px,/s.test(styles));
assert("mobile leaderboard entries use a two-row card layout", /max-width:\s*850px[\s\S]*?grid-template-areas:\s*"rank player score"\s*"rank accuracy streak"/s.test(styles));
assert("mobile podium cards retain three balanced content columns", /max-width:\s*580px[\s\S]*?\.leaderboard-podium-card\s*\{[^}]*grid-template-columns:\s*46px minmax\(0, 1fr\) minmax\(82px, auto\)/s.test(styles));

const dom = new JSDOM(html, {
  url: "https://triviarush.discordsays.com/?frame_id=test&instance_id=test&platform=desktop",
  runScripts: "outside-only",
  pretendToBeVisual: true
});
const { window } = dom;
const visualViewport = new window.EventTarget();
visualViewport.width = 1024;
visualViewport.height = 600;
window.visualViewport = visualViewport;

let layoutHandler = null;
let interactivePipEnabled = false;
window.DiscordEmbeddedApp = {
  Common: {
    LayoutModeTypeObject: { FOCUSED: 0, PIP: 1, GRID: 2 }
  },
  Events: {
    ACTIVITY_LAYOUT_MODE_UPDATE: "ACTIVITY_LAYOUT_MODE_UPDATE"
  }
};
window.__discordSdk = {
  async subscribeToLayoutModeUpdatesCompat(handler) {
    layoutHandler = handler;
  },
  commands: {
    async setConfig(config) {
      interactivePipEnabled = config.use_interactive_pip === true;
    }
  }
};

window.eval(script);
await new Promise((resolve) => window.setTimeout(resolve, 0));

const root = window.document.documentElement;
assert("viewport density initialises from actual dimensions", root.dataset.viewportDensity === "tight");
assert("screen orientation is exposed", root.dataset.screenOrientation === "landscape");
assert("Discord host is detected", root.dataset.discordHost === "activity");
assert("layout compatibility subscription is registered", typeof layoutHandler === "function");
assert("interactive PIP is enabled", interactivePipEnabled);

layoutHandler?.({ layout_mode: 2 });
assert("grid layout updates the root attribute", root.dataset.discordLayout === "grid");
layoutHandler?.({ layout_mode: 1 });
assert("PIP layout updates the root attribute", root.dataset.discordLayout === "pip");

visualViewport.width = 390;
visualViewport.height = 844;
visualViewport.dispatchEvent(new window.Event("resize"));
assert("visual viewport resize updates density", root.dataset.viewportDensity === "mobile");
assert("visual viewport resize updates orientation", root.dataset.screenOrientation === "portrait");
window.innerHeight = 928;
Object.defineProperty(root, "clientHeight", { value: 844 });
visualViewport.dispatchEvent(new window.Event("resize"));
assert("temporary document overflow is not a keyboard", root.style.getPropertyValue("--keyboard-space") === "0px");
visualViewport.height = 400;
visualViewport.dispatchEvent(new window.Event("resize"));
assert("keyboard constrains the frame", root.style.getPropertyValue("--frame-height") === "400px");
visualViewport.scale = 2;
visualViewport.dispatchEvent(new window.Event("resize"));
assert("pinch zoom leaves the layout viewport alone", root.style.getPropertyValue("--keyboard-space") === "0px");
assert("window resize listener exists", script.includes('window.addEventListener("resize"'));
assert("layout mode updates are integrated", script.includes("subscribeToLayoutModeUpdatesCompat"));

console.log(results.join("\n"));
window.close();
