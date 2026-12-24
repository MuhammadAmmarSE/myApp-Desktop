# How the desktop app works

## Processes

```
main process (Node)                       screens (Chromium, sandboxed)
  windows.ts   main window, Quick window    pages/        one file per page
  tray.ts      tray icon, menu, timers     components/   ui kit, shell, editors, charts, orb
  menu.ts      the app menu                store/        records, sync, auth, settings, ui
  shortcuts.ts the global shortcut         lib/          pure helpers (tested) and the bridge
  reminders.ts notifications, quiet hours
  session.ts   the session token           ── window.redline (preload) ──
  http.ts      every call to the server      api.request, db.*, auth.*, prefs.*, win.*,
  records.ts   records.json                  quick.*, clipboard.*, files.*, on(event)
  prefs.ts     preferences.json
```

- **The screens never see the session token.** `api.request(method, path, body)` goes to the
  main process, which adds the token and calls the server with Electron's `net`. A dead session
  (401 `SIGNED_OUT`) clears the token and sends the screens to sign-in. The token is kept with
  `safeStorage` (the system's keychain or keyring) where it is available, otherwise in a file only
  this user can read; Settings → Account says which.
- **Offline first.** Every change goes through `store/records.ts` (`create`, `update`,
  `remove`, `restore`): it changes memory, marks the record dirty and writes it to
  `records.json` through the main process (atomic, batched). `store/sync.ts` pushes dirty
  records and pulls changes since the cursor: a moment after each change, when the window comes
  to the front (if the last sync was more than 15 s ago), and every minute; after a failure it
  waits longer each time (15 s up to 5 minutes) before trying by itself, while Sync now and coming
  back online try at once. A newer copy from the server wins; an unsent newer edit here stays. A
  record the server turns down is never marked as sent: it stays to send and Sync says so (a kind
  the server doesn't know yet is tried again after 10 minutes; one it can't take as it is, too
  large say, once it's changed here). Records are one shape (`core/src/kinds.ts`).
- **Signing out** empties the store and its facts (the sync cursor with them, so signing in again
  reads everything; this computer's settings stay), and the drafts and assistant decisions held
  for that account. A sync on its way when you sign out keeps nothing it brings back
  (`sessionGeneration` in `store/records.ts`).
- **Reminders** are worked out by the screens from the records (reminders, events with a
  reminder, dated to-dos, birthdays, car papers, warranties, domains expiring, servers' bills, monthly
  bills until they're noted, loans due back) and handed to the main process,
  which rings them even with the window closed (the tray keeps the app running), holds them in
  quiet hours and shows missed ones when the computer wakes.
- **Quick capture** is a second, frameless window, created at start and shown by the global
  shortcut. It keeps no records: what you save is sent to the main window to create, so it syncs
  like everything else. A command that reaches the main window while it's still loading your
  records waits for the shell (`lib/commands.ts`) instead of being lost; signed out, what waited
  goes, and Quick capture asks you to sign in first. To change or delete something you have
  ("make that 2000"), it asks the main window which records the words may be about
  (`quick.records(text)`: the main process passes the question on and waits up to 2.5 s; only the
  quick window may ask and only the main window answer, with core's `captureRecords`), sends them
  with the words, and saves a change as an
  `update` draft (`{ id, kind, set }`) or a `remove` draft that the main window checks again
  (`lib/proposals.ts` `applyChange`) and makes, with Undo on the toast. Capture does the same
  with the records it has. The answer to that question (`lib/captureWorld.ts` `worldFor`) also
  carries what else helps read the words (core's `captureKnows`: About you, the memories they
  touch, projects, interests) and the people and memories already there, so core's `settleCapture`
  can turn a repeat into a change before a card shows. If the main window doesn't answer in time
  the words still go, without them (`NO_WORLD`). New people are saved first and the rest of the
  same capture can be about them; time and payments on a project are `work_log` drafts the main
  window saves as the Work page does (`logWork`).
- **The assistant** (`/api/operator/*`) streams a run's events with a long poll. A step that
  needs approval shows in the chat and in a banner on every page; approving calls
  `confirmIdentity()`: Touch ID on a Mac that has it, otherwise your account password, which the
  server checks (`/auth/confirm`). There is no way to approve without it. The password box
  (`components/shell/IdentityHost.tsx`) starts empty for each new question before it's drawn,
  and forgets the password once it's used or closed (it used to keep the last one and clear it a
  moment after showing, wiping anything typed in that moment).
- **Files in the assistant** (`lib/attachments.ts`, `components/assistant/Files.tsx`): the
  paperclip picks files through the main process (`bridge.files.pickFiles`: any kind, up to 4,
  10 MB each, 20 MB together; too-big ones are named), and dropping files on the box reads them in
  the window (pictures still go as photos). They're offered only when the server's
  `/operator/status` lists `"files"` in `features`. They go with the message as
  `files: [{ name, data }]`; the server saves and reads them (myapp-backend docs/OPERATOR.md →
  Files). A sent one's Save fetches it from `/runs/:id/files/:fileId` and the main process writes
  it where you choose (`bridge.files.saveFile`, a save dialog; the window never touches the disk).
- **Files the assistant sends** (`ReceivedFile` in `components/assistant/Files.tsx`): a `file` event
  puts `step.file` on its `send_file` step (`core.buildTimeline`). The card shows the name, size and
  pages, and a picture up to 6 MB by itself. Save is the same as above. Open
  (`bridge.files.openFile`, `src/main/openfile.ts`) writes a copy to a private temporary folder and
  hands it to the computer's own app for it, only for kinds that can't run anything (`opensHere` in
  `src/shared/files.ts`: documents, pictures, sound, video, text, a zip; never a program, a script or
  a web page, which only save). Those copies go at sign-out and when Redline starts. The window says it
  can do this with `files: true` in the message's `context`; without it the server doesn't offer
  the tool.
- **Photos, large and edited** (`components/assistant/PhotoEditor.tsx`, `lib/photoEdit.ts`): a
  photo in the box opens to edit (crop with a box you drag, move and pull by its corners; turn
  left or right; draw in the theme's colours; Undo goes back a step); a sent one opens to look
  at. The box's arithmetic is pure and unit-tested; each step is drawn on a canvas in the window,
  and Save shrinks the result like any photo.
- **Drafts** (`store/drafts.ts`): what's written in a chat's box and not sent, per chat (`"new"`
  for the assistant's home, `"chat:<id>"` for each conversation), with its photos and files. The
  words are also kept in the records' meta (debounced), so they survive a restart; photos and
  files only while Redline is open. Sending clears that chat's draft.
- **Nudges** (`lib/nudges.ts`, `components/NudgeCard.tsx`, `pages/Nudges.tsx`,
  `components/NudgeSettings.tsx`, core's `nudges.ts`): the same as on the phone (myApp
  docs/ARCHITECTURE.md → Nudges). The app's own check (core's `planNudges`) runs when Redline
  starts, when the window comes to the front, every ten minutes and a moment after the records it
  reads change (not notes, clips, memories or words); it waits until the store holds a whole
  picture (`storeSettled` in `store/sync.ts`: a pull went through since Redline started, or this
  computer has synced before and is offline) and isn't mid-sync, so it never ends the phone's
  nudges from an empty or half-pulled store;
  new ones go through `createOnce` with core's id (the same on every device), and the ones whose
  reason has gone are marked done. Today shows the most pressing; the assistant's page lists the
  reminders it set; the Nudges page has the rest, what's coming and the history. A card marks its
  nudge seen only when you can see it (the window in front and most of the card on screen): a
  seen nudge doesn't ring, so one "seen" by a hidden window would never have been told to you.
  What rings (`lib/alerts.ts` → `nudgeAlertList`, core's `nudgeAlerts`) is handed to the main
  process with the other reminders: at its time or when quiet hours end, at most the day's limit,
  each once (`nudge_sent` in the records' meta). Settings → Nudges is per computer. The assistant's own
  reminders save themselves from an `auto` card when that setting is on (`Proposal.tsx`, checked
  again here, a repeat skipped). Unit-tested in `test/unit/nudges.test.ts`, end to end in the
  "nudges" scenario.
- **About you** (`lib/profile.ts`, Settings → About you, core's `profile.ts`): one `profile` record
  for the account (id `profile_me`): what to call you, a little about you, city, languages, how
  long you like answers, when your day starts and ends, working hours and days. Saved with
  `createOnce`, then changed in place; a card from the assistant that makes one adds to the one
  there is (`applyChange`). Today greets by its name (`useDisplayName`); the nudge check moves its
  morning times with your day (`dayStart`) and, unless "Quiet hours follow your day" is off in
  Settings → Nudges, keeps quiet from the end of your day to its start (`nudgeSettingsNow`, used by
  the check, the Today card, snoozing and ringing; alerts are scheduled again when it changes).
  The currency stays on this computer. Unit-tested in `test/unit/proposals.test.ts`, end to end in
  the "about you" scenario.
- **What it remembers** (`pages/Memory.tsx`, `components/forms/MemoryEditor.tsx`, core's
  `memory.ts`): Memory in the sidebar (the old Settings → What it remembers link lands there).
  The memories grouped by core's `memoryGroups`: Pinned, then each kind (preferences, facts,
  routines, goals, decisions, for now), then "No longer applies" for ones past their end date
  (the assistant leaves those out; "Still true" brings one back). Search covers the words,
  topic, kind and who they're about. Keyboard and several at once (`useListNav`, `BulkBar`):
  Space pins or unpins, Delete forgets (with Undo). The editor (in the drawer, `edit("memory")`)
  has the kind, "True until", the pin, a topic and from when; as you type it says when a memory
  already says that (`memoryDuplicate`), and saving a near repeat changes that one instead
  (`memoryMerged`, with Undo). Search and nudges open the page. End to end in
  `test/e2e/run.js` ("memory: kinds, an end date and a pin…").
- **The small orb** (`components/orb/Orb.tsx`): drawn beside "Working on it" at about 30 px, its
  ring, streak and moons keep a width you can see (at least a pixel or so on screen), and the
  streak is the planet's colour with a light core, so it shows on a light page too. After a save
  the moons slow to a stop under the tick.
- **Claude sessions** (`components/assistant/ClaudeSessions.tsx`, Settings → Assistant): your
  Claude Code sessions on claude.ai, added once (a claude.ai/code link, checked with core's
  `parseClaudeSession`, and a name), renamed and forgotten (with Undo) through
  `/api/operator/claude-sessions`; shown when the server's status lists `claude_sessions`. The
  assistant sends them work by name; a sent step has Open in Claude, which opens the session in
  your browser through the main process (`bridge.app.openExternal`). Claude's answer and anything
  it asks you to approve are in the session, not here.
- **A long chat opens at its end** (`pages/Assistant.tsx`, `Conversation`): its newest page
  first (`/runs/:id/events?tail=1`: the last three of your messages and everything after), then
  followed with `after` as before. Scrolled near the top, the page before it comes in above
  (`?before=<first>`, put in front with core's `withOlder`) and what you're reading stays where
  it is: the message at the top of the view is put back where it was, in a layout effect, before
  the page paints (`anchorOf` / `holdAnchor`). It's held as the reading-back placeholder goes in
  too (taller than the "Earlier messages" button it replaces), so nothing jumps while it loads. Keeping the distance from the bottom instead
  counted anything that grew below meanwhile, a summary opening or a reply arriving. A page too short to scroll reads back by itself; one that can't be read offers to
  try again. A server from before pages ignores the tail and answers from the start, 500 events
  at a time: the chat reads the rest quietly (a skeleton meanwhile, nothing drawn or scrolled),
  opens on the newest page (core `newestPage`, the server's own split) and keeps the older pages
  to put in front as you scroll up, without asking the server. It used to append each 500 and
  scroll down to it, so a long chat scrolled through itself page by page as it opened.
  Every event builds the timeline again, and core `keepSame` keeps each item that didn't change
  as the same object, so a row (`Row`, memo) is drawn again only when its own item changes: a new
  message, or scrolling away from the end and back, no longer redraws the whole chat (2,460
  events: 10 new messages 40 → 15 ms of script, scrolling up and down 287 → 81 ms).
  At the end it follows what comes; you leave the end only by scrolling up yourself. Further up,
  the way back counts what came meanwhile ("2 new"). What was there when it opened, or is read
  back, is simply there (`Arrive`: `AnimatePresence initial={false}`); what arrives while you
  watch rises in. The time shows between messages where the chat pauses (core's `timeMarks`).
  When the server keeps a long chat short for the AI (a `compacted` event), a quiet line says so
  and opens to the summary it works from (`components/assistant/Compacted.tsx`).
- **Claude reports back** (`components/assistant/ClaudeReport.tsx`): when the server's status
  lists `claude_reports` (it has `REDLINE_PUBLIC_URL`), each message asks Claude to post a short
  status when it finishes or needs you. The report is an event in the chat that sent the work
  (core's `buildTimeline` makes it a `claude_report` item: Claude's words, the status, Open in
  Claude and the pull request), and the questions long-poll (`watchApprovals`, with
  `reports_after`; the first request doesn't wait, to learn which reports are old) brings it to
  `reportNews`. `components/shell/ApprovalsHost.tsx` announces a new one with a toast you can open
  (not on that chat, which shows it) and a notification when the window isn't in front. Settings
  shows each session's last report.
- **The to and fro**: a report that Claude finished, needs you or couldn't do it wakes its chat on
  the server, and the assistant answers. When Claude asks something, the server gates any send to
  that session (it is waiting on a question), so the assistant's drafted answer arrives as an
  ordinary approval: the corner card and the notification, and in the chat `AskBox`
  (`components/assistant/Steps.tsx`; for a merge it shows the pull request, `MergeCard` from core's
  `pullRequestCard`) shows Claude's question and "Your answer, if you approve"
  (`detail.claude_question` / `claude_message`), with Why. Approve needs Touch ID or your password,
  as always; No asks "What should Claude be told instead?", which the assistant drafts as a new
  answer. An answer Claude moved on from shows "Not sent: Claude moved on before you answered"
  (state `superseded`); core's `describeStep` titles the step "Answer for “shop”", "Answered
  “shop” on Claude" or "…, not sent". When the open chat's status moves (it finished, or a report
  woke it) the chat list reloads.
- **Your records in the assistant**: the server reads its copy of your records to answer and
  never changes one. A look is one quiet line; changes it proposes come as a card
  (`components/assistant/Proposal.tsx`). Save runs `lib/proposals.ts`: cleaned again against this
  computer's records (core's `cleanChange`), saved through `store/records.ts`, Undo in the toast.
  A car's cost, a thing and a work payment go through their pages' own helpers (`saveCarLog`,
  `saveThing`, `saveWorkLog`), so Money has their expense or income as when added by hand (a thing
  only when bought within a month); deleting one takes its Money entry too; a wish marked got is
  filed in Money and My things (`gotWish`). Undo puts every record back as it was.
  What you decided goes to `/operator/runs/:id/proposals/:callId` and is kept in the records
  store's `meta` until the server has it, so a card can't be saved twice; then in memory until the
  chat hears back, so the card never goes back to asking in between.

- **Today's heads-up** (`pages/Today.tsx`, `lib/attention.ts`) is core's `attention()`: one ranked
  list from every part of the app (late to-dos, bills due this week or gone by un-noted, domains and server bills, car
  papers, warranties, dates within a week, projects, a timer left running, loans, idle hisaabs,
  practice, words, notes waiting for the AI, spending pace), the same list the phone's Today and the
  assistant's briefing read. Six rows, then "Show N more"; practice waits on a busy day; what the
  nudge card shows isn't listed again.

- **One person, one project** (`pages/People.tsx` `PersonCard`, `pages/WorkProject.tsx`,
  `lib/about.ts`) are core's `personView` and `projectView`, the same as the phone's pages: nothing
  new is stored, to-dos and memories are found by name. `/people?id=` picks a person; Search, Today,
  nudges and notifications about someone (or their birthday) go there. Adding from the card starts
  with them: `edit("fund", null, { from })`, `edit("owed", null, { type, who })`,
  `edit("memory", null, { about, name })`. The palette puts the group of the best match first, so
  Enter on someone's name opens them. A project's form has the server it runs on and its Claude
  session (kept as the claude.ai/code link, an ID will do); its page links to the session and the
  code (core's `repoLink`), and a server's card in Work has the projects on it (core's `onServer`).

- **Monthly bills** (`components/money/Bills.tsx`, core's `bills.ts`): entries marked "every month"
  stand for the bills. The card is first in Money's right column once there are any (Today and nudges
  lead there), by day, late ones in the warning colour. Note it, a different amount (the money form
  takes a whole entry as its preset), and "Not monthly any more" (`endBill`: the mark comes off every
  entry of it, with Undo).

- **Brief me** (`components/shell/BriefHost.tsx`, `lib/brief.ts`) is core's `brief()`: today, late
  and waiting, renewals, money, coming up, work, practice, from the records on this computer, with
  no AI. One dialog for the whole app (`openBrief()`): from Today, the palette, and Capture or Quick
  capture when that's all you asked (`wantsBrief`; Quick capture hands it to the main window, which
  has the records). Asked by voice it's read aloud at once, and closing it stops the reading. A line
  about one plan, to-do or reminder opens its editor, the rest their page. The parts left out are
  `brief_skip` in About you. End to end in the "brief" scenario.

## Look and motion

- Colours only from the theme (`--c-*` variables from core's themes; six themes, one light).
  Charts use `--viz-*`, the orb `--orb-*`.
- Backgrounds: the live Aurora, a 3D wallpaper (two layers that drift with the pointer; drawn by
  `myApp/tools/wallpapers/render.js --desktop`) or plain.
- Motion is eased (`theme/motion.ts`), never springy; "Calm" in Settings (or the system's
  reduced motion) takes out what isn't needed: CSS transitions shrink to a blink and
  `<MotionConfig reducedMotion>` (in `App.tsx`) keeps motion's fades but drops its slides, scales
  and rolls.
- The details that make it feel finished, each a token in `theme/motion.ts`:
  - **Sink, then spring.** Buttons, chips, checkboxes and clickable cards carry the `press` class
    (`styles/app.css`): pressed, they dip to `--sink` (95%, smaller for small things) in 90 ms;
    let go, they come back a touch past their size on a back-out curve (420 ms). The one
    overshoot allowed, and it's a timed curve, not a spring.
  - **Roll, don't jump.** `CountUp` / `Rolling` (`components/ui/Motion.tsx`): each digit that
    changes rolls on a strip of 0–9, 70 ms after the one before; a new digit rolls up from 0. The
    real number is in the page (copy and screen readers read it); the strips are CSS (`.roll`).
  - **Lift, then make room.** To-dos for today and those with no day can be dragged by their grip
    into your own order (`OwnOrder` in `pages/Todos.tsx`, motion's `Reorder`): the row grows to
    103% with a shadow, the others slide out of its way in 200 ms, and past the ends of the list
    it moves a third as far (`DRAG_ELASTIC`). The grip's up and down keys do the same. The order
    is saved as `rank` on each to-do (core's `reorderRanks`, only for rows whose place changed)
    and core's `sortTodos` reads it, so the phone shows the same order.
  - **Fast, then slow.** Anything that opens (the Done section, previews, settings that appear,
    the category list's More) uses `opens`: 350 ms, ease-out.
  - **Draw the win.** A ticked box pops and draws its tick; with `finish` (to-dos, list items) the
    tick lands before the row leaves and the change is saved 470 ms later (saved at once if the
    page closes first). Success toasts draw a circle, then a tick (`DrawnCheck`).
  - A wrong password gives the sign-in fields a small "no" shake (`useShake`).
- The UX rules the pages follow:
  - **Figure-ground.** Behind a dialog the page dims to 70% black (`--scrim`; 45% in the light
    theme); behind a drawer or the search less (`--scrim-soft`), since the page stays of use.
  - **Choice overload and Parkinson's law.** A money entry shows the six categories you use most
    (core's `rankCategories`, last four months) and More for the rest; "What for" comes first, and
    the category you gave that note before is filled in, saying so (core's `suggestCategory`,
    `components/forms/CategoryPicker.tsx`).
  - **Connectedness.** The steps of money with someone ("What happened") are joined by a line
    through their icons, one story read top to bottom.
  - **Goal gradient.** A savings pot at 75% or more reads "Almost there", a debt nearly paid
    "Nearly paid off" (core's `potStanding`).
- Effects (Settings > Appearance): Full blurs a wallpaper behind the glass and moves it with the
  pointer; Light does neither. Auto is Light when Chromium draws without the graphics card (a
  blocked driver, a remote desktop, a virtual machine; the main process reads it from
  `app.getGPUFeatureStatus()` and passes it as `AppInfo.gpu`), Full otherwise
  (`lib/effects.ts`).
- Every form field's label belongs to its control (`Field` gives the first control inside it an
  id), so screen readers read it and clicking it focuses the control.

## Staying light

What made the app slow on Windows, and the rules that keep it fast. `npm run perf` measures all of
it and fails when a rule is broken.

- **Nothing moves forever.** No endless animation in the chrome: the brand mark wobbles on
  hover, status pulses beat a few times and stop, the orb only moves while it listens or thinks.
  Each endless animation kept the page painting 60 times a second.
- **Looks move only while you use the window.** `lib/activity.ts` says whether the window is in
  front (visible and focused; `<html data-active>`) and whether it may move for looks
  (`<html data-ambient>`, `useAmbient()`): in front, a pointer move or a key in the last minute,
  not on battery or locked (the main process says which: `main/power.ts`), and motion not calm.
  Otherwise the Aurora stops redrawing (its own clock stops with it, so it carries on from where it
  was, no jump), the wallpaper's depth and the orb hold still, and the start-up mark stops turning.
  A pointer move or a key brings them back at once. Signs that something is working (spinners,
  the working dots, the loading sweep, pulses) are not looks: they keep going while the window is
  in front, mouse or no mouse, so a wait you're watching never looks frozen, and pause where they
  are only when the window is hidden, unfocused or the screen is locked (`<html data-locked>`,
  `app.css`). The window is throttled
  when hidden (`backgroundThrottling`): reminders fire from the main process, and the assistant
  listens over the network.
- **One clock, and none while hidden.** Every screen's `useNow()` shares one timer
  (`lib/clock.ts`), woken for the soonest step asked for, and a screen redraws only when its own
  step turns over (Today, the Calendar and the lists follow the minute). Hidden, it doesn't tick;
  shown again, it catches up at once. The taskbar's late count wakes once at midnight.
- **Ask the server only what's needed.** The assistant's page reads its status once and the chats
  once as it opens (the chat list's first page is the first screen's "Recent" too); the list is
  read again when something changes it (a chat started, starred, deleted, or a chat's status
  moving), every 25 s only while a chat is working and the window is in front, and when the
  window comes back after a while. Its refresh reads as many as are shown, so "Show older chats"
  stays. A finished chat's long poll waits while the window is hidden. The questions' long poll
  asks no more than every 3 s, waits longer after each failure (8 s up to 2 minutes) and keeps
  the questions it knew. Sync backs off after failures and skips a focus within 15 s of the last.
- **Write only what changed.** The records' facts (the sync cursor, the last sync, drafts) are
  written only when they change (`last_sync` when something moved, or every 5 minutes); a record
  reaching the server changes only its own "to send" mark (nothing redraws), and the main process
  writes `records.json` only for real changes. What rings is worked out when the records it's
  made from change, and handed over (and `reminders.json` written, the tray menu rebuilt) only
  when it differs.
- **Blur only what needs it.** A backdrop filter redraws what's behind every card each time
  anything near it changes. Only a wallpaper is blurred (it has edges); the Aurora is soft light
  already and plain glass is solid, so neither is (`--glass-filter` in `theme/index.ts`). The
  Aurora is a small canvas painted 8 times a second, not CSS blurs moving every frame.
- **Draw only what changed.** The shell's work (sync, badges, the Quick window's context) lives
  in `ShellEffects`, which draws nothing, so a record changing doesn't redraw every page. A change
  costs what it touches: the lists of its own kinds, the count of changes to send moved by what
  changed. The badges are counted once (`store/badges.ts`) for the sidebar and the taskbar; the one
  beside Nudges counts what's waiting now and wakes once, when the next nudge comes due.
  Rows are `memo` with stable handlers; the quick-add line owns its own text; a note's preview
  follows the typing a beat behind (`useDeferredValue`); polled data is only set when it
  changed (a chat's run too). Stores are read with narrow selectors: the assistant's screens pick
  what they show, a change card the records it's about, and search follows the records only
  while it's open. An answer already in a chat isn't read as markdown again (`Reply` is `memo`).
  The minute's sync redraws nothing when it's quick and leaves the words the same: "Syncing…"
  shows only once a sync has taken 0.4 s, and the sync line under your name is picked as words.
- **Keep memory bounded.** Photos you sent are cached for the last 24; a microphone that fails to
  start lets its audio context go; the Quick window adds its listeners once. Money's entries table
  draws 200 at a time with "Show 200 more" (a year of 1,500 entries took 0.65 s to draw whole,
  0.1 s now); the count, the total and the export are of every entry.
- **Pages open at once.** The new page fades in without waiting for the old one to fade out.

## Keyboard

Ctrl/⌘ K search, ? shortcuts, Ctrl/⌘ 1–9 pages, N new on any page, J/K or arrows to move through a
list, Enter to open, Space or X to tick, Delete to remove (with Undo), Ctrl/Shift-click to choose
several, Ctrl/⌘ A for every row (in a text box it still selects the text), Esc to let go of them. Calendar: T today, M/W/D/A views, ←/→. Money: ←/→ months, T this month. Work: T logs
time, S starts or stops the chosen project's timer (on a project's page: T, P got paid, E edit, S
timer, Esc back). Interests: R goes over the words that are due (Space shows the meaning, → knew
it, ← didn't). Editors save with Ctrl/⌘ Enter. A list or menu that closes hands the keyboard back
to what opened it at once (`Popover` in `components/ui/Overlay.tsx`): it stays on the page while it
fades, and a key pressed then would choose from it again.

## Several at once (`components/BulkBar.tsx`, `lib/bulk.ts`)

Every page with a list uses `useListNav` for choosing and `BulkBar` for what's chosen: how many, what
they come to (`note`, on Money, My car and My things), "All N" (`total`, `onAll`), the page's own
actions, and Esc. An action goes through `changeAll` (one patch, or one worked out per record) or
`removeAll`, or the module's own remover where a record has money in step with it (`undoAll` joins
those). Each gives a single way back: Undo restores only the fields that were changed, so an edit
made meanwhile to another field stays. The bar says its height in `--bulk-h`, so messages show above
it, and it goes on to a second line rather than past the window's edges.

## The work timer outside Work (`components/shell/TimerPill.tsx`, `lib/work.ts`, `main/timers.ts`)

`runningTimers()` lists the projects with a `timer_from`. The title bar shows the one started last
(its name from 1320 px, then only how long) with Stop; when several run, its menu has them all. It
draws again when a timer starts, stops or is renamed, and once a minute with the app's one clock.
The same list goes to the main process over `timers` only when it changes; it's checked there
(`cleanTimers`: from the main window only, at most three, tidy names) and put in the tray's menu and
its tooltip as "Timer on … since 10:24", which stays true without a rebuild every minute. The tray's
"Stop and log the time" shows the window and sends the `timer-stop` command. Both go through
`stopAndLog`: the timer stops, "Log time" opens with the minutes, and if it's closed without a time
entry being saved, a message offers "Keep the timer going", which puts `timer_from` back.

The title bar is a grid of three parts (where you are, the search box, the rest), so nothing in it
can cover anything else whatever the window's size or the text's.

## Editors

Every record is added and changed in the drawer (`components/forms/Editors.tsx`). The plain ones
(Work and Interests) are a list of fields for `FieldsForm` (text, number, chips, a pick from a
list, a day, a time, a duration typed as "1h 30" or picked, stars, a yes/no, reminder days), the same list
the phone's `FormSheet` takes; a field can sit two to a row and show only when another says so.
Saving and removing that touches other records goes through `lib/` with Undo: a payment saved as
income in Money (`lib/work.ts`), a wish got into Money and My things (`lib/interests.ts`), a
project removed with its log.

## Money given to you to spend (`pages/Fund.tsx`, `lib/funds.ts`, core's `funds.ts`)

The same as the phone's (myApp's docs/ARCHITECTURE.md has the whole of it): a `fund` record, what
you buy with it as money with `paid_from`, list items with `fund_id`, and the steps that settle it.
Money lists only your own entries (`ownMoney`) and the hisaabs apart; the item editor asks the
price when one on a hisaab is ticked (`preset.buying`) and has "Whose money"; the money editor, opened
with `paid_from`, is a purchase on the hisaab. Capture and Quick capture send the open hisaabs to
the server; Quick capture's window doesn't keep records, so it sends drafts with stand-in ids
(`ref`) that the main window swaps for the real ones as it makes them, and "they gave more" as a
`fund_more` draft (App.tsx `handleCommand`).

Something bought with their money but noted as your own: the page's "Put what you already bought
on it" (P) opens `components/forms/FundAttach.tsx` (core's `fundCandidates` and `fundAfter`; the
recent ones ticked in one click) and `moveOntoFund` moves the ticked ones. Money's row context
menu offers each open hisaab for that row, or for every picked row when it's one of them; a
purchase's context menu on the page has "Make it my own spending" (`takeOffFund`).

## One price for several (`components/forms/Purchase.tsx`, `lib/purchase.ts`, core's `purchase.ts`)

The same model as the phone's (myApp's docs/ARCHITECTURE.md → One price for several): one money
expense for the total, every item it covers pointing at it (`money_id`, no `price`). The editor
`purchase` (`edit("purchase", null, { picked, fundId })`) is opened from Lists' header, the
"N bought without a price" prompt, the bulk bar's "One price for these", an item's editor, and a
hisaab's page (only its items). `lib/purchase.ts` has `buyTogether`, `unbuyOne`, `unbuyAll` and
`setPurchaseFund`, each undoable; unticking one of several in Lists asks "Only X" or "None of the
N". `test/unit/purchase.test.ts` checks every figure (month, hisaab, pot) after each step.

## Your money with others (`pages/Owed.tsx`, `lib/owed.ts`, `components/forms/OwedEditors.tsx`, core's `owed.ts`)

An `owed` record is your own money someone else has: `type` keeping (kept for you) or loan (lent),
`who`, `amount`, `date`, `account`, `due` (a loan's day), and `moves` (back / more / forgave, each
with its date). Core's `owedSummary` works out what's left; `owedWithMove` caps a step back at what
they have and settles it when nothing is left. It's never money: Money's totals don't change, and
the hero says how much of your money is with others (`owedTotals`). Once some of the period's
money went to others (or came back), the hero leads with **With you now** (`inHand(net,
owedFlow(owed, month or year))`: left over − given + back + let go), with the sum under it. Letting a loan's rest go
(`forgave`) is the one step that touches Money: an expense (category Gifts) with the step's
`money_id`, removed again when the step is taken back or the record deleted. `lib/owed.ts` has
`createOwed`, `owedStep`, `takeStepBack`, `removeOwed` (each returns its undo) and `useOwed`. The
editors are `edit("owed", rec?, { type })` and `edit("owed_step", null, { id, step })`. Capture and
Quick capture send the open ones (`owed: [{ id, who, type, left }]`); an `owed_move` action is a
step on one (Quick capture sends it to the main window as an `owed_move` draft). The assistant's
`step` change (`{ op: "step", id, step, amount }`) is applied with `owedStep`.
`test/unit/owed.test.ts` checks every figure after each step.

## Pots (`pages/Pot.tsx`, `lib/pots.ts`, `components/forms/PotEditors.tsx`, core's `pots.ts`)

Envelope budgeting, the same as the phone's (myApp's docs/ARCHITECTURE.md → Pots): a `pot` record
is part of your own money with a job (spending, bills, saving up, paying off). An income's `split`
gives some of it to pots, an expense's `pot_id` takes it out of one, and moves between pots (or
from money not in a pot) are kept on a pot's `moves`. Balances roll over; your totals in Money
don't change. The sums are core's (`potSummary`, `ruleSplit`, `monthJobs`, `suggestPot`).

- Money: a Pots card (each pot's balance, meter and where it stands; starters and a 50/30/20
  split to begin; "Add:" for the starters not made yet; pots put away), "Where {month}'s money
  went" (a bar by pot), and each entry says which pot it came from or went into. `?add=pot`
  opens a new pot (Search: "New pot").
- The money editor: "Comes out of" for spending (the pot you used before for the same thing is
  suggested until you pick; it warns when it takes a pot over) and "Give it jobs" for income
  (split by your pots' rules as you type the amount, until you change it).
- A pot's page (`/pots/:id`): Cover it, Add money (A), Move out (M), Spend from it (S), and every
  entry in and out; a move can be taken back (hover, or right-click).
- Pot colours are `--pot-0` … `--pot-7` (and `-soft`), set from core's `POT_COLORS` for the
  theme's mode. Light mode's are below 3:1 against the page, so a pot is always named beside its
  colour.
- Capture and Quick capture send the pots to the server and show "pot" / "pot_move" cards; a
  pot made in the same capture is "new". An income saved from Capture without its own split is
  split by your rules.
- Sync: a record the server rejects (as "unknown kind": a server older than this app) stays to be
  sent again, and Sync says so, instead of being marked as sent and lost.

## Talking (`lib/listen.ts`, `lib/voiceActivity.ts`, `lib/talk.ts`)

The microphone button (the assistant's message box, Capture, the Quick capture window, and
Settings → Assistant → Talking to it as a test) records with `getUserMedia` + `MediaRecorder`
(webm/opus, 32 kbps). The main process allows the page sound only, never the camera or the screen,
and only for Redline's own pages (`index.ts`, the permission handler); a Mac asks you first
(`bridge.mic.access`, with the words in electron-builder.yml, and the audio-input entitlement in
build/entitlements.mac.plist), Windows has its own privacy switch. An `AnalyserNode` gives the
loudness ten times a second to `voiceActivity.ts`, which learns the room's noise and says when
you've spoken and gone quiet for 1 s (or said nothing for 7 s, or talked for 90 s); the meter
reads the same number. The recording goes to `/api/voice/transcribe` through the main process
with the language and how Urdu is written (Settings), and ElevenLabs Scribe on your server writes
it down. Without an ElevenLabs key on the server there is no listening: this computer has no
recogniser of its own, and the button says so. One microphone at a time (`listen.ts` `owner`);
the Quick window lets go of it when it hides.

In the assistant, what you said goes out as soon as you stop talking (Settings: or it waits in the
box). With a server that takes recordings (`features` include `voice_in`), it isn't written down
here first: `useListen`'s `send` hands the recording to the page, which posts it to
`/operator/runs/voice` or `/operator/runs/:id/voice` (`sendSpoken` in `lib/assistant.ts`) and the
assistant starts on it at once (not when a card waits for a spoken yes or no). A chat started by
voice opens with `?spoken=1`; answers to spoken requests are read aloud
(Settings → Read answers aloud: when I talk / always / never, plus the speaker button in the chat),
and once one has been read to its end (`useSpeaking.finished`) the box listens again, quietly, for
your reply (Settings: or stop there). Esc stops listening without sending.

The talk shortcut (Alt+Space by default, a global shortcut like Quick capture's, in `main/shortcuts.ts`;
Settings → Assistant, the menu and the tray) sends a `talk` command: the assistant's message box on
screen starts listening, or stops if it is (`talk.ts` keeps the newest box that answers it);
with none on screen the assistant opens a new chat already listening (`/assistant?voice=1`). The
two global shortcuts can't share keys.

Recording either shortcut in Settings (`ShortcutButton`): the main process catches the keys itself
(`recordKeys` in `main/shortcuts.ts`, the window's `before-input-event`), so the menu's own keys,
Alt focusing the menu on Windows, and Redline's global shortcuts can't take them first; Redline's
global shortcuts let go meanwhile (a key combo is checked by registering it and letting go) and
come back when it stops: on a shortcut, Esc, the window losing focus, or after a minute. The
button shows what's held ("Ctrl + …") and says why a key can't be used (no Ctrl or Alt with it).
The page's own key events are the fallback. In the e2e test the keys are sent through the window
(`sendInputEvent`): Playwright's keys go straight into the page and never reach `before-input-event`.

## Saying yes, no, or what to change

The same spoken loop as the phone's (myApp's docs/ARCHITECTURE.md → The spoken loop). Something
said in Capture goes out with `context.spoken: true`; the answer's `speak` is read aloud and,
once read to its end, Capture listens for your answer (`data-testid="answer-listening"`): core's
`spokenAnswer` makes "yes" / "haan ji" a save and "no" / "nahi" a no, and anything else goes back
to the server as a change (`revise`), made by the AI and read back (at most three in a row). The
microphone beside Save takes a change by voice on any capture. In the assistant, a spoken yes or
no right after a card saves or skips its open changes (`lib/proposals.ts` `decide`, as a click
would; a deletion still needs a click) and isn't sent as a message.

## Reading aloud (`lib/speech.ts`)

When an answer is to be read (see Talking), it is read in your ElevenLabs voice when your server has an
ElevenLabs key (`/api/voice/status`, checked every ten minutes) and Settings → Assistant → Natural
voice is on: the words go to `/api/voice/speak` through the main process like every other call,
and the mp3 that comes back plays from a data URL (`media-src data:`). The page fetches nothing
itself, so trying a voice in Settings reads a line in it through the server rather than playing
ElevenLabs' sample URL. Otherwise the computer's own voices (`speechSynthesis`) read it. The key
never leaves the server.

Live (the server's `features` include `speech`): a spoken request's context carries `speech: true`
and your voice, so the server streams the answer and makes each sentence's audio as soon as it's
written ("speech" events, `{ n, clip, text }`). `speakLine` fetches the clip playing and the next
(`/api/voice/clip/:id`) and plays them in order; the reply says `voiced` and `linesDone()` ends it,
so it isn't read again. A short "One moment" comes before a lookup.

## The assistant's guide

Every page in `App.tsx`'s `ROUTES` must be in core's `guide.ts` (the feature it belongs to), and
every page the guide names must exist: `test/unit/guide.test.ts` fails otherwise. That's how the
assistant knows the whole app, including what's added later.

## Files on this computer

In the app's data folder (`%APPDATA%/Redline`, `~/.config/Redline`,
`~/Library/Application Support/Redline`; `REDLINE_DATA_DIR` moves it): `records.json`,
`session.json`, `preferences.json`, `reminders.json`. Sign-out empties `records.json` but keeps
this computer's settings. A file the assistant sent that you opened is copied to the system's
temporary folder (`redline-opened`), emptied at sign-out and at the next start.

## Testing

`npm test` (unit), `npm run e2e` (real Electron against the real server on a test database, with
a fake microphone that "says" something: test/e2e/speech.js writes it, and the ElevenLabs stand-in
writes it down as "Read me something short"; GitHub is the backend's stand-in,
`test/fixtures/github.js`) and
`npm run perf` (how hard the app works); see the README. The e2e scenarios check the server's database after each step, so a pass means
the change was made, kept and synced. `E2E_APP=release/linux-unpacked/redline npm run e2e`
runs them against a packaged app instead of `out/`: do it before handing out a build.
