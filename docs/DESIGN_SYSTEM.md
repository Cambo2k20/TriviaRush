# Trivia Rush design system

## Friends

Friends uses the same desktop page edges and icon-only header as Solo and Rankings. Keep the lobby open behind the Friends panel when entered from Party. On wide screens, align the roster to the left even when there are no requests or invitations. In that case the right column links to profile sharing, recent players and the name search setting. Invitations and requests take priority there. On phones keep those shortcuts inside Add friend and stack any invitations above the roster. Show presence in words. Give each action an accessible name and return focus when closing the panel. Keep invitation banners out of gameplay and open dialogs.

## Champion arena

Show Pangaea with the Geography globe and Medusa with the Mythology helmet. Give each champion one card and one challenge control. Show up to three cards per row on wide screens, two on tablets and one on phones. Start with the base portrait unless the variant is equipped. Reuse each arena behind its card. Pair Folio with the library, Cyber Ronin with the rooftop, Dr Flint with the ruins and Plague Doctor with the laboratory. Pair DJ Capybara with the waterfront stage, The Highlander with the Highland games field, The Mimic with the crystal vault and Chip Thief with the harbour. On Solo, keep the gold round button primary. Place the two smaller portrait buttons below it, with text labels and visible XP requirements when locked. Keep Caldera’s lava fissure and volcanic crest visible against the Geography landscape. Use the same silhouette in the selector, arena and equipped portrait. Use the stronger gold fracture on compact Marble Oracle portraits up to 64px and the fine seam on large portraits. Label each selector with its challenge and level. Keep the pressed state visible. Show health and hearts in a battle, score and target in the variant quiz. Keep the server countdown visible during play. Pair colour with checks, crosses and text. Respect reduced motion. Use the same transparent portrait in My Look and public player rows.

## Player appearance

Use the equipped banner and [nameplate accent](../nameplates.css) on the [shared profile](../global-player.css), quick card, Showcase and paired Rivalry header. Keep list entries compact. Opening a card preserves its source and returning from a full profile restores the card. Collection can preview these items in My Look and Discover. The website and Discord use the same rule on desktop, tablet and phone.

Public rows in rankings, Party, friends and Duel results show the portrait, frame, name colour and smaller title when available. Use a plain initial for ranking entries without a portrait. Never draw a banner or nameplate behind an alias in a row. Keep the rank, score and other statistics separate. Use a single subtle teal highlight across the player's row. Check that the Best in Show thistle clears the text.

Below 22rem of phone header space, move the level, XP and progress bar below the profile and wallet. Keep both tap targets at least 44px high. Allow long names to wrap and check Start above the dock with enlarged text and Discord insets. Run `npm run build:cloudflare` and `node scripts/web-lobby-layout.mjs` to compare the header, My Look and Solo rankings after changing or removing a plate. Check the Party seats and shop with `node scripts/shop-layout-test.mjs`.

## Solo controls and rankings

Keep global level in the player header. Show category level, progress and question coverage only after selecting a topic. Pair Lounge music and Leda host in one row with matching switches. Shorten the labels when space is tight. Keep each button at least 44px tall. On short, narrow phones and in short landscape windows put the pair after Start so the dock leaves Start clear.

Use equal-height rows for the top three and the player's separate rank when needed. Align the portraits and initials, keep scores right-aligned and retain the teal highlight on the player's row.

Align Rankings with the edges of the lobby. Keep the board filters and scope visible above the podium and five-player list. Show the current player in teal and the next place in gold. Use the equipped portrait, frame and title. Keep banners in the comparison panel and off list rows. Select the score to compare players side by side, with the gap and the figures that decide the order.

Stack the podium, personal rank and list when the container is narrower than 45rem. Keep the filters above the podium, scores right-aligned and touch controls at least 44px tall. On short landscape screens keep the first result visible. Use arrows and accessible labels alongside colour for movement. Keep a game’s effect separate from changes since the last visit.

## Desktop lobbies

Show the loaded patch as muted, non-interactive text immediately after Privacy Policy. Let the number wrap as one unit on narrow phones and centre it with the legal links. Keep the existing game and picture-in-picture footer visibility rules.

[Desktop lobby styles](../desktop-lobby.css) centre the header, content and footer of Solo, Dailies, Duels, Friends and Rankings within the same width. Use Solo’s maximum of 1,140px on the website and 1,220px in the Discord Activity. The Party voting lobby follows the same desktop width. Terms and Privacy use the website maximum and retain a 70ch reading column.

Apply page widths from 760 × 501 CSS pixels, including on tablets. Keep the desktop lobby controls and scrolling rules for fine pointers with hover. Use these same edges for Solo play and results. During play keep the logo, Leda and Sound above the question and reserve the bottom row for Pass and voice input. Restore the shared navigation and profile on results. Stack the score and replay above the breakdown on phones, keeping delayed rewards below replay. Only separate incorrect answers and passes when all misses have been confirmed. Preserve picture in picture and the mobile dock.

Place the logo on the left and the Collection, Friends, Rankings, Account, Sound and Leda icons on the right. Put modes below the logo and the player card below the icons. Give the profile a separate line if space is tight. Keep Account accessible from the profile and preserve the full alias, title, level, XP and coins. Keep accessible names on icon buttons.

Share one scrolling area between Solo controls, rankings, categories and the footer. Keep **All categories** above the topics. Reduce the column count before a word such as **Entertainment** breaks. Test with both enlarged text and a short browser window, a decorated player, a six-digit balance and a full Party. Check touch in both orientations.

## Velocity utility navigation

Keep one editable [SVG per utility](../icons/navigation/) with a transparent 24 × 24 viewBox. Use a forward lean, a solid white silhouette and one short turquoise stroke in the lower-left cut. Keep the subject recognisable with that stroke hidden. The gold stopwatch remains the logo.

Use 24px utility symbols on desktop and 21px in the phone dock. The current dock page has a gold symbol, label and short underline. Preserve the original focus rings, accessible names, notification count and touch targets.

Each file exposes its drawing as `#mark`. Set `--nav-ink` and `--nav-streak` on the owning control for state changes. Bump all references to a changed file together.

## Arcade game modes

The four [mode tabs](../icons/navigation/) use a calendar for Dailies, a lightning stopwatch for Solo, two players for Party and crossed swords for Duels. Keep the transparent 24 × 24 viewBox and `#mark` reference. Most symbols render at 21px on desktop, 19px on phones and 17px in the narrowest layout. Dailies uses 24px or 23px to fit the live UTC day on its light page. Keep the day and ranked count as text.

Build the [game illustrations](../icons/modes/) on a 100 × 100 canvas. Use a strong silhouette, rounded navy edges, an upper-left highlight and a darker lower rim. Keep colour on selected tabs and use the existing button fill and label to show selection. Desaturate disabled tab icons. Keep artwork decorative and leave keyboard focus on the button.

Party Rush uses the rocket and The Climb uses the summit flag. Reuse them in Party history and bring the mountain back on Climb results. Give or Take uses the same target on the vote, Daily card, game header and solo result. Daily Trivia uses the question mark and buzzer. Keep the vote art at 42px on desktop and 30px in the compact lobby. The larger Daily illustrations scale up to 104px.

Check the icons against both navy backgrounds at 20, 24, 32, 48, 64 and 128px. Run `node scripts/web-lobby-layout.mjs` against a fresh build, `node scripts/party-lobby-layout-test.mjs` and the mobile and Dailies tests. Check the narrow tab bar with large text, a two-digit day and partial progress.

## Podium achievement badges

Use [one transparent 128 × 128 SVG](../icons/achievements/) per achievement. The filename matches its catalogue ID. Keep the short gold and navy plinth centred at x=64 with the rim at y=96. The turquoise inlay faces forward. Light the enamel subject from the upper left and give each trophy its own outline. Keep the yellow eye openings on the mask wide and the helmet horns above the brow so they stay distinct in greyscale.

In **Awards**, lead with one suggested or tracked goal. Keep three shortcuts and three gold plinths together on phones. Use a star for featured trophies and text for earned, locked and tracked states. Give each trophy at least a 44px target. Keep personal progress and tracking off visitor cards.

Check the artwork at 20, 24, 32, 48, 64 and 128px on navy. The usual phone and desktop sizes are 40 and 60px in the group, 58 and 82px in the preview, and 46 and 54px on results. Keep a text label alongside result artwork. Check long titles, narrow screens and keyboard selection with `node scripts/achievement-ui-test.mjs --browser`.

## Enamel category icons

Use one transparent [48 × 48 SVG](../icons/categories/) per catalogue `icon_key`. Draw a single object around 40 units across with a clear silhouette, rounded edges, a light upper-left face and a deeper lower-right shade. Keep the strongest highlight short. Preserve the subject at 23px on the phone picker, 32px on the selected phone control and around 30px on a typical desktop card. Check the smaller Solo question and mastery views too.

The key stays stable when the drawing changes. Sport uses `trophy.svg` for the football, Mythology uses `thunderbolt.svg` for the plumed helmet and All categories uses `brain.svg` for the question cards. Keep the category colour for progress and selection. Pair decorative artwork with a visible label.

Map the key with `data-category-icon` and [category-icons.css](../category-icons.css). Unknown keys show the question cards. Bump the asset URL and stylesheet version when replacing a drawing. Studio embeds the same local files for offline use. Check a fresh build with `node scripts/web-lobby-layout.mjs` and run `npm run test:studio`.

## Timepiece mastery badges

In Awards, layer the category's Enamel icon over one of [five transparent 128 × 128 frames](../icons/mastery/). Use the category accent lightly inside the navy dial. Keep the bevel lit from the upper left. Centre the subject on the dial, allowing for the speed lines on the left. Check optical size when adding a new subject.

| Level | Frame |
| --- | --- |
| 2 | Round bronze medal with one inset mark |
| 3 | Silver case with a top button and two marks |
| 5 | Gold stopwatch with a side button and three marks |
| 7 | Turquoise case, two swept speed lines and a pointed gold base |
| 10 | Gold case with three rounded speed lines, turquoise rails and a faceted gem |

Keep plain icons in the 24px picker and before the first milestone. Use 36px badges on Subject levels, 36–44px beside titles and 58–76px in the preview. Keep the level, title, lock and equipped state readable without the artwork. Dim locked rows and show the selected badge in full colour. Achievements have no category frame.

Keep the frames and subjects separate so all 80 combinations reuse the same artwork. Bump the frame URL and stylesheet version when editing a frame. Run `node scripts/mastery-ui-test.mjs --browser` to verify the catalogue, assets and responsive title picker.

## Website account actions

Place the indigo Discord action above the email tabs in Account. Keep the current player and account number visible during confirmation. Show the verified Discord username and a clear cancel option. Keep the standalone controls out of the Activity, account setup and password recovery.

## R7E · Account progress

Use **Global Level** in the shared header and **Global Lv** in compact lobby rows. Allow XP to wrap below the level on a phone. Keep the category level, XP remaining and next title together under Mastery. The account reward guide opens inline, is keyboard accessible and leaves existing wallet and title controls in place. Group goals name both eligible modes in the account and result views.

## Dailies · 30 December 2026

Show Dailies before Solo, Party and Duels. The numbered calendar uses the UTC date. A short date gives way to 1/2 after one ranked finish and a green tick after two. On narrow screens keep the day number and hide the extra short date. Keep the full date below the heading. The selected tab retains its usual highlight independently of progress.

Dailies uses the shared header, selected gold mode tab and normal page scrolling. Two challenge cards sit beside a leaderboard on wide screens. On phones the cards stack above progress, the Monday-to-Sunday streak and the board. Preserve the mobile dock's own row. Keep the ranked date fixed to server UTC. Keep demo resets and fictional players out of the game. Use a labelled action and text status on each card so readiness never depends on colour alone.

On wider screens, group the profile, XP and coin balance beside the mode tabs. Keep the weekly strip and Past dailies calendar consistent. Show a teal tick for a ranked finish, a purple loop for practice and a gold outline for today. Preserve both marks on the same date. Include text labels for assistive technology and show ranked and practice status separately for each mode.

## Private parties · Phase 1 · 29 December 2026

Keep Party between Solo and Duels. The web dialog offers sign-in or private room controls. In a Discord lobby, place **Party code** beside Leave party. Use the same code form and explain that a successful switch leaves the server lobby. Show **Server lobby** in a private Discord room. Keep these switches out of active play. Show the weekly eligibility note immediately below the lobby controls. Keep rematch actions in place while standings expand. After entry keep the site header, Party tab and profile in place. Group the three games and Start on the left and players, invitations and audio on the right. On phones put Start above the compact roster. Show a selectable code and Copy code for private rooms, with Invite when sharing is available. Keep Discord invitations and server standings in the Activity. Keep Start, all three votes and the first four seats easy to reach.

[Project overview](PROJECT_OVERVIEW.md) · [Game rules](GAME_DESIGN.md) · [Layout issues](KNOWN_ISSUES.md)

Design for a player who is listening to friends while a clock runs. During a question, the prompt, available answers and time left should be easier to find than the player's rank. During a reveal, give the group a reason to look at the roster.

## R6 · 27 December 2026

R6 uses three choices in the existing lobby. The estimate screen keeps the slider stable between server polls. Collection uses a separate same-origin view for My Look, Discover, goals and purchases. Keep the equipped profile in the header while the editor previews changes. Leave the draft untouched when inspecting an item in Discover. Keep prices and the final balance visible at confirmation. Load it on demand and close it on account change or match start. In Discord picture-in-picture, [Collection](../shop.js) closes and refuses to open. Return to the expanded view to browse or buy.

Show unlocked characters before locked ones in Characters, character search and My Look. All keeps catalogue order within each group. A–Z sorts each group by name. Closest ranks locked characters by progress and keeps unlocked ones in featured order. A new character gets an unlock card with an optional equip action. On phones, expand character search for the family filter.

## App branding

Use the existing gold stopwatch, white question mark and turquoise speed lines across Discord and web. [Discord's published application icon](../icons/trivia-rush-discord-original.png) is the unmodified 256 × 256 master (application 1527828246291550268, icon hash `ed3f83a2699fc12689f08a483afe54a9`). The transparent [in-game header logo](../icons/trivia-rush-header-logo.png) remains unchanged.

Use full artwork for standard 192/512 px PWA icons, the 180 px Apple Touch Icon and 16/32/48 px favicon. The maskable icons use the same artwork with extra navy padding so platform masks do not clip the symbol. Do not reintroduce the lightning-bolt artwork. When the master changes, regenerate all sizes, update the cache versions and run the Cloudflare distribution check. Existing iOS Home Screen installations may need to be removed and re-added to refresh the OS-cached icon.

## Visual language

Use the existing CSS variables. The party dialog has its own palette scoped to `#partyDialog`. [Base styles](../styles.css) and [party styles](../party-rush.css) define these values.

| Use | Base token | Party equivalent |
| --- | --- | --- |
| Page and solid panel | `--bg` `#0b1025`, `--panel-solid` `#151d42` | Dialog background `#101b3b` |
| Primary text | `--text` `#f8f9ff` | `#f6f8ff` |
| Supporting text | `--muted` `#aab2d4` | `--pr-dim` `#bac7e3` |
| Primary action or prize | `--yellow` `#ffd54a` | `--pr-gold` `#ffdd57` |
| Active accent | `--cyan` `#3ee7db` | `--pr-mint` `#66efd6` |
| Correct answer | `--green` `#41e28c` | `.pr-option.right` with a tick |
| Miss | `--red` `#ff6577` | `.pr-option.wrong` with a cross |

- Use **Baloo 2** for display headings, scores and prizes. Use **Inter** for prompts, controls and supporting text. Both fonts ship from [local assets](../vendor/fonts/). Use tabular numerals for changing figures.
- Keep one clear primary action in the current decision area. Pair yellow with dark text. Use quieter controls for secondary actions such as **Sit out**.
- Use category icon and colour metadata from the [manifest](../data/questions.json). Keep a readable text label alongside the icon. Long names such as *Marvel Cinematic Universe* must wrap.
- Base radius tokens are 16, 24 and 34 px. Party answer cards use 14 px and the regular party dialog uses 28 px. Reuse the nearest component before adding a new size.

## Interaction states

In Dailies keep Leda and Sound beside Leave, outside the question content that changes each turn. Use the same entry and grade feedback as Solo. Give or Take uses its shared spotlight on a fresh answer even in a one-player run. Reduced motion keeps the final values, checks and crosses immediately legible. A compact keyboard layout keeps the mixer available.

**Give or Take** keeps the desktop question, controls and score row on an 848px board. Use the available height for the prompt. Keep the estimate and its unit together and stack long units on narrow screens. Preserve the input and button touch areas when the keyboard opens. Use the player's badge in Daily and practice, each seat's match appearance in Party and the Trivia Rush symbol when no portrait is equipped.

**Leda** uses a pressed button with an outlined dot when off and a filled mint dot when on. A glow indicates playback and gold identifies a fallback. The home switch and game buttons reflect the same preference. Keep microphone input and music distinct.

| Surface | What the player should see |
| --- | --- |
| Match rewards | Show one private receipt by the result with the confirmed amount and reasons. Keep Play again available immediately. Explain a zero award or show Rewards pending. Suppress the receipt if the server omits it. Keep it out of roster rows, standings and share text. |
| Climb coins | Below the game values, show coins for the current question, banking now and the protected amount. Show the same per-player bank quote at confirmation. The server supplies the figures. Keep all three lifelines reachable. |
| Account | Signed-in players can expand **Rush Coins** in their own player card. Show the confirmed balance, pending rewards and recent signed amounts. Keep the balance blank during loading or an error. Clear the display when closed or on an account change. |
| Shop and collection | Show the private coin balance in the lobby. Keep the current alias preview and confirmation controls visible while browsing. Label price, ownership, equipped styles and shortfalls in words. Retain the default look when an asset is missing. Close on match start and keep answer colours unchanged. |
| Achievements and goals | In **Profile → Awards**, show progress as text and a bar. Preserve the server's preview, pending and paid states. Keep Play again above the first unlock. Preserve expanded details and quick equip across rematch votes, withdrawals and retries. Never move focus into a result celebration automatically. |
| Mastery titles | Show all five tiers for a subject. Highlight the exact level opened from Collection, name the next trackable title and show the XP needed. Preserve the selected slot, draft and filter on return. |
| Lobby | All three mode cards, votes, their own selection, the host and the ready count. State why Start is unavailable. |
| Party Rush question | Round number, question within the round, difficulty, A/B/C options, countdown and connected answer count. Show **Locking in…** while saving and **Locked in** after acceptance. Hide choices from other players. |
| Reveal | Mark the correct answer with a tick. Identify the player's own pick and mark a wrong pick with a cross. Show times and awards only when the server releases them. |
| The Climb | Keep **Playing for**, **Team** and **Safe** distinct. Teammates suggest. The captain locks in, uses a lifeline or banks. Label captain-only controls and strike through spent lifelines. |
| Roster | Distinguish **Watching**, **Reconnecting** and **Left** in text. Keep initials when an avatar is unavailable. Show social actions only in the lobby, under the other player's name. During a match show round wins and points for this round. The final shows total points. |
| Server standings | Keep the last winner below the start controls. Mark the player's row with **(you)** and personal stats with **Only you**. Keep the roster live and return to play when a game starts. |
| Party history | Preserve the expanded game while browsing **Rivalries** and **Awards**. Label recent results with W, D and L. Give each award a name, a rule and a tally or a **Locked** label. |
| Duel history | Keep lifetime totals in view above the filtered list. Retain loaded matches on a failed page and offer a retry. Hide the paging control after the last match. |
| Results | Lead with the outcome. Let participants copy a spoiler-free party summary. Offer selectable text if the clipboard is unavailable. Keep XP, personal-best feedback and review within reach in eligible modes. |
| Party rematch | Keep **Play again** and the ready count together. Offer **Cancel rematch** while waiting. Preserve a host's **Back to lobby** action. Keep the session table collapsed until opened and preserve it across polls. |
| Failure | State what happened and give a safe next action. A failed save needs a way to check server state. A forfeit needs an explicit warning and a safe way to stay. |

Keep keyboard focus visible. Use native buttons and dialogs, announce meaningful changes through a status region and respect reduced motion. Do not move the player's focus on each poll. Never rely on colour alone.

**The Climb · keyboard focus (QA04).** When a teammate changes their suggestion, keep focus on the same enabled answer, Lock in, Bank, lifeline, confirmation or Cancel. A refresh must never activate a control. If the captain changes, time runs out or the question changes, return focus from the old control to the game stage. A swapped question counts as a new turn even at the same prize. Leave focus outside the question alone during tally updates.

Run the [keyboard checks](../scripts/climb-focus-checks.mjs) through `npm run test:lobby`. In Discord, ask a teammate to change their pick while the captain tabs from a bank or lifeline confirmation to Cancel. Check that Enter cancels once and returns focus to the original button. Repeat across a handover and at zero to check that Enter cannot submit the old decision.

**Sound** opens from the speaker icon at home and during play. Give Music, Sound effects and Leda voice separate labelled sliders with a percentage and a pressed on/off button. Zero mutes the channel. Switching it back on restores its last non-zero level. Use the same compact dialog in the party and daily overlays, with a visible keyboard focus ring and a reminder that time keeps running. Put the reading and speed selectors together under Leda's volume. Show **Replay question** only with a current card and narration enabled.

## Layout ownership

[The page](../index.html) loads several CSS layers. Check the final computed rule before raising selector specificity.

| Area | Files |
| --- | --- |
| Shared shell and navigation | [unified-shell.css](../unified-shell.css), [mode-navigation.css](../mode-navigation.css) |
| Achievement progress, goal board and unlocks | [achievement-ui.js](../achievement-ui.js), [achievement-ui.css](../achievement-ui.css), [mastery-ui.js](../mastery-ui.js) |
| Cosmetic previews, collection and lobby styles | [shop.js](../shop.js), [shop.css](../shop.css), [cosmetics.js](../cosmetics.js), [cosmetics.css](../cosmetics.css) |
| Private wallet in Account | [wallet-ui.js](../wallet-ui.js), [wallet-ui.css](../wallet-ui.css) |
| Home and friends | [home-redesign.css](../home-redesign.css), [mobile-solo.css](../mobile-solo.css), [social-redesign.css](../social-redesign.css) |
| Questions, streak and review | [styles.css](../styles.css), [round-feedback.css](../round-feedback.css) |
| Party and Daily | [party-rush.css](../party-rush.css), [party-competition.css](../party-competition.css), [party-collection.css](../party-collection.css), [daily-server.css](../daily-server.css) |
| Mobile play and results | [mobile-play.css](../mobile-play.css), [mode-navigation.js](../mode-navigation.js) |
| Mobile lobby | [party-lobby.css](../party-lobby.css), [party-rush.js](../party-rush.js), [party-social.js](../party-social.js) |
| Discord layout and final overrides | [discord-layout.js](../discord-layout.js), [discord-responsive.css](../discord-responsive.css) |

At 980 px and wider, Home uses a full-width All categories button above four rows of four topics. Stack each topic icon above its label. Family Guy uses a mint retro television with a question mark. On phones, keep the two-column picker, level and progress bar. Star Wars uses gold crossed sabres. At 760 px and wider, the ranking list and footer share one scroll area. The party dialog compacts at 820 px wide or 680 px high and stacks the in-game standings below the stage at 710 px wide or less. Respect safe-area insets. Picture-in-picture asks the player to expand while existing timers continue.

### Mobile frame · M0 and M1

Below 760 px, reserve Discord’s reported insets once. Keep the compact header, one-tap **Leda** and **Sound** above the scrolling page. Put **Lounge** inside Sound. Keep the microphone for answering separate. The bottom row contains **Home**, **Rankings**, **Alerts** and **Account**. Use the actual row height, including the bottom inset, and keep 44 × 44 px targets. Hide zero counts, guest alerts and the dock during play. Preserve the wide layout on rotation.

The scroll area must end at the top of the dock from the first usable frame. Apply its dimensions immediately when the controls move out of the header. Even a short reduced-motion transition can leave the footer intercepting taps until the next frame.

See the [mobile baseline and device checks](MOBILE_FRAME.md) for the three portrait sizes, the short landscape case and the procedure for comparing the latest rewards build.

### Mobile party lobby · M2

At 710 px and below, put the three vote cards, one line of rules, ready count and up to four seats above Start or the waiting message. Place the last winner and score, history, personal stats and full rules below the action. Keep the existing Shop control beside the heading and show Invite when Discord offers it.

Use one roster and one set of social controls. Keep seats in their original order within the preview. Let a player open their row in one tap, or expand the entire party. Preserve the open menu, focus and scroll during vote updates. Return the roster to its normal position for wider windows, detail panels and active play. Leave match standings and answer visibility to their existing renderers.

### Mobile Solo home · M3

Use **Solo**, **Party** and **Duels** at every width when a party is available. Keep the fallback Discord party cards until the shared navigation can open that room. Keep daily games in Dailies and omit unavailable server actions.

Show the category, any topic level, personal goal, accuracy and streak above **Start 60-second round**. Allow long category labels to wrap. Keep two columns in the picker and return focus to its toggle after selection or Escape. Show one score for the selected category. Clear it immediately on account or topic changes. Keep the heading neutral while loading or after a failed read. Show **Set your first score** only after a successful read without a record.

### Mobile play and results · M4

Keep the clock visible when a long card scrolls. Wrap the question and all choices. Reserve space for answer keys, player picks and the Climb coin preview. Give answers, lifelines, bank and lock controls at least 44 CSS pixels of height. Show only information relevant to the live decision. The shop and player titles stay outside the timed question.

Show the outcome and next action before private rewards. Keep the score save warning and retry beside the Solo replay action. Preserve the server's rematch count and the host's return control. Use one set of controls in the same visual and keyboard order. See the [mobile checks](MOBILE_FRAME.md#m4--play-and-results).

## Visual regression checks

| Viewport | Check manually |
| --- | --- |
| 1280 × 800 desktop | Reach all categories. Scroll a long leaderboard through its last row to the footer. |
| 1024 × 576 Discord landscape | Try a long prompt, four players, a six-player roster, three lifelines and the final awards. Verify that every action is reachable. |
| 390 × 844 phone | Open the category picker, vote, answer, bank and dismiss a confirmation. Check the order of controls and roster. |
| 320 × 640 narrow phone | Test long aliases and answers, text wrapping, scrolling and safe exits without horizontal overflow. |

Run `npm run test:frontend` for behaviour and layout assertions. Follow with a rendered check at the affected sizes. A DOM assertion cannot show whether the footer covers a row.

### Shared player identity (IDEA-002)

Signed-in players see their equipped appearance, global XP/level and private Rush Coin balance in a compact shared header. Collection opens without joining Party. The wallet opens Account. Hide the header and Collection during timed play and picture-in-picture. Rankings, friends and duel results render only equipped public appearance, with a plain-name fallback. Party retains its existing lobby card, entry point and server-authoritative receipts.
