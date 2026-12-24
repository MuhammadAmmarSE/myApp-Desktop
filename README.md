# Redline for the desktop

The desktop app of Redline: your day, to-dos, lists, notes, saved text, money, people and their
dates, your car, your things, your work, your interests and the assistant, on Windows, Linux and macOS, in sync with the
phone app (repo `myApp`) through your own Redline server (repo `myapp-backend`).

Built with Electron, React and Tailwind. It works offline: everything is kept on this computer
and sent to the server when it can reach it.

## What's in it

| Page | What it does |
|---|---|
| **Nudges** | Redline brings things up when they matter: a to-do past its day, the evening before a plan, a birthday a few days off, an open hisaab, a loan past its day, spending well ahead of last month. The most pressing one sits on Today with Done, 1 hour, Tomorrow, Dismiss and Open (the record it's about); the Nudges page has the rest, what's coming later and a history you can clear. Ask the assistant to remind you and it sets one (on a card, or by itself if you allow it); its own are listed on its page. They ring as notifications, never in quiet hours and never more than four a day (Settings → Nudges). Nothing is made twice, even with Redline on your phone too, and no nudge holds a password or a key. It all works offline |
| **About you** | Settings → About you: what to call you, a little about you, your city and languages, short or detailed answers, when your day starts and ends, and your working hours. The assistant reads it in every conversation; morning nudges wait for your day to start and quiet hours can follow it (Settings → Nudges). One record, the same on every device |
| **Today** | Greeting and the time, the next thing coming up, today's to-dos with a progress ring, your day as a timeline, what's coming up in 30 days, heads-ups (late to-dos, car papers, warranties, domains and servers to renew, words to go over, spending), Held for others (each open hisaab, one click to open it, + to start one) |
| **Brief me** | On Today, or Ctrl/⌘ K → Brief me: your day in one dialog, made only from your records. Today's plans, reminders, to-dos and what to buy, what's late or waiting on you, renewals, bills and loans, what's coming this week, work near its day, practice. Click a line to open it, Read aloud to hear it, Choose what's in it to leave parts out on every device. "Brief me", "what's my day" or "aaj ka din batao" in Capture opens it too, offline and without the AI; the assistant answers the same words from the same briefing. A clear day says so |
| **Capture** | Write (or say: the microphone) what someone told you in plain words, in any language. The AI sorts it into to-dos, list items, events, reminders, money, notes, saved text, dates and money someone gave you to spend; you check each card, edit or untick it, and only what you keep is saved. It changes or deletes what you already saved too: "the 1500 top-up for Claude I just added, make that 2000" shows a Change card (Amount Rs 1,500 → Rs 2,000), "delete the dentist on Friday" a Delete card, and Undo puts it back. It adds people, things to remember, practice, and time or a payment on a project too, and reads your words knowing your day, the memories they touch, your projects and interests; someone or something you already have is changed, not added twice. Ctrl/⌘ Enter sorts it out and saves |
| **Quick capture** | The same in a small window over any app: Ctrl/⌘ ⇧ Space from anywhere (you can change the shortcut), with a microphone too; it changes and deletes what you saved as well |
| **Calendar** | Month, week, day and agenda. Events, reminders, dated to-dos, birthdays and anniversaries, car papers and services, warranties. Drag to another day or time, double-click to add |
| **To-dos** | Smart lists (Today, Upcoming, Anytime, Late, High priority, Done) and tags. One line adds a to-do with its day, time, tags and priority ("call mum tomorrow 6pm #family !"). List or board (drag between days), multi-select with Ctrl/⇧-click and act on all of them. Today's and the no-day ones go in your own order: drag a row by its grip (or its arrow keys), and the phone shows the same order. A tick lands before the row leaves |
| **Lists** | Buy today, Order online, Later, side by side; commas add several; drag between columns; regulars; copy today's list; what you bought this week. **One price for several**: five vegetables for 1,000? Pick them (or "N bought without a price"), type 1,000: it's saved once in Money (or on a hisaab, or out of a pot) and each shows "5 for Rs 1,000 together"; opening the entry lists every one of them by name, each with Not bought (back on its list) and delete; what you paid stays for the rest. Unticking one asks: only that one, or none of them. Pick several and "One price for these" from the bar. **Add to a purchase**: something still on the list that was bought with a purchase already noted joins it (from its Bought drawer or right-click menu, or "Something else from the list was bought in it?" in the purchase); what you paid stays as it is |
| **Notes** | Markdown with a toolbar and shortcuts, Write / Both / Read, lists that carry on as you type, checkboxes you tick in the preview, tags, pinned notes. Saves itself. Open, drop or save .md files |
| **Saved** | Text you copy often: one click copies it. Paste a new one straight from the clipboard |
| **Money** | A new entry asks what it was for first and fills in the category you gave it before; the six categories you use most are up front, the rest behind More. The month or the year: left over, spent against last month, the pace, a chart against last month, where it went, every entry. **Monthly bills** wait on top with their day: Note it once it's paid, click one to note a different amount, "Not monthly any more" when it has ended; they ring the day before and on the day. Export CSV. Money held for others: each hisaab, with what's left or owed |
| **Pots** | Your own money given jobs (envelope budgeting): Personal, Bills, a loan, savings. Split what you earn into them (by hand or by each pot's rule: a share, a set amount, or what it still needs), spend out of them, move money between them, and see where each month's money went. A pot keeps what's in it from month to month; starters and a 50/30/20 split to begin. In Capture: "got 300000 salary, 100000 for personal and 100000 for the loan" |
| **Hisaab** | Money someone gave you to spend for them ("Ammi gave me 5000 for groceries: doodh, anday" in Capture, or Money → Someone gave me money to spend). Its items are on your list marked as theirs; ticking one asks its price, which comes off their money and never counts as your spending. Its page: what they gave, what you bought, what's still to buy, and settling it (give back what's left, keep it as income, they pay you back, or cover the extra as your spending). Copy the hisaab to send it to them. Bought something with their money but noted it as yours? "Put what you already bought on it" (P) ticks it onto the hisaab, saying what will be left; or right-click entries in Money → Put on their hisaab. "Make it my own spending" (right-click a purchase) moves one back. Several of theirs bought for one price: "One price for several" on the hisaab; one still on their list that was bought with them: right-click it → Add to a purchase. A thing still to buy has its own delete (hover, or right-click) |
| **Your money with others** | Your own money that someone else has: kept for you ("Abu has 150,000 of mine", take from it whenever you need) or lent ("Ali borrowed 20,000"). Money → Someone has my money / I lent money, or say it in Capture. Never spending: what's left over stays the same, with "Rs 150,000 of your money is with Abu" under it, and on top **With you now** (left over less what went to others, plus what came back). Each one's page: what's still with them, Took some back / Paid back (B), Gave more / Lent more (M), every step (hover or right-click to take one back), Copy to send them, and for a loan Let the rest go (that part becomes spending, as a gift) |
| **People & dates** | People with their phone, notes and things to remember (sizes, likes); birthdays and anniversaries counting down. A person's card has everything about them: what matters now, their days, plans, money between you (theirs with you, yours with them), the to-dos that name them and what the assistant remembers. Search, Today, nudges and notifications open it |
| **My car** | Fill-ups, services and papers; km per litre fill by fill, cost per km, monthly cost; what needs doing (papers to renew, services due) |
| **My things** | What you own with its warranty and receipt; warranties ending; the price can go into Money |
| **Work** | Projects (for clients or your own) with the hours this week and in all, what's owed and what's been paid; a project's own page with a timer (S starts and stops it; stopping opens "Log time" with the minutes; a running timer is also in the title bar on every page and in the tray's menu, to stop from there, and closing "Log time" without saving offers to keep it going), its hours week by week, its log, who it's for, the domains and servers it runs on, links to its code and the Claude session that works on it, the to-dos that name it and what the assistant remembers. Clients (with what's still to be paid), servers (one click copies the ssh command; which projects run on it) and domains; renewals coming up with a one-click "Renewed". A payment can go into Money as income. T logs time anywhere on the page |
| **Interests** | What you practise, against a weekly goal (what's left and whether it's falling behind; set the time you like to practise and it's brought up then, once a week at most), with the days in a row and 16 weeks as a heat map; +15 / +30 in a click. Words as flashcards (type "word = meaning"; R goes over the due ones: Space shows, → knew it, ← didn't), games, books and shows, and a wishlist whose "Got it" can save it in Money and My things |
| **Assistant** | It knows what you keep here and every feature of the app (and what's coming next), and remembers what you tell it about yourself (Memory in the sidebar: grouped by kind (preferences, facts, routines, goals, decisions, and things true only for now, with an end date); pinned ones and preferences go with every conversation, the rest when they matter; saying something it already remembers changes that one instead of keeping two). Ask it about anything you keep here and it looks it up; ask it to add, change or delete something and the changes come as a card to Save or Skip (Undo right after). Or ask it to do things on your server and accounts, or to send coding work to one of your Claude Code sessions on claude.ai (give each once in Settings → Assistant → Claude sessions; Open in Claude shows its answer, and Claude reports back in the chat, with a notification, when it finishes or needs you; when it asks something, the assistant shows you its question with a drafted answer, and once you approve, the answer goes back and Claude carries on, round after round). Every risky step waits for you: your password (or Touch ID on a Mac). Merging a pull request is one: the question shows what's in it and how its checks went, and only that is merged. Ask "what runs where" and it checks your projects against what is really on your server. Chats are kept, starred, archived. Photos can be sent, and files (a PDF, a Word, Excel or PowerPoint file, CSV, code, a zip; up to 4, 10 MB each) with the paperclip or by dropping them on the box: it reads them and keeps them on your server to use; Save puts a sent one back on this computer. It sends you files too (your spending as a spreadsheet, a chart, a zip of a project's folder): they arrive in the chat with Open and Save, a picture shows by itself, a file that was already on your server waits for your yes first, and one that holds passwords or keys never goes. Click a photo before sending to see it large and edit it (crop, turn, draw on it; Undo goes back a step); a sent photo opens large too. What you've written and attached but not sent waits in each chat's box when you go to another page (the words even after a restart). **Talk to it**: click the microphone, or press Alt/⌥ Space in any app (it brings Redline up listening). It stops a second after you stop talking and what you said goes straight to the assistant (English or Urdu; Urdu in English letters or Urdu script; Settings can keep it in the box for you to check first). Answers to what you said are read aloud sentence by sentence while they're still being written (a short "One moment" when it has to look something up), then it listens for your reply; right after a card, saying "yes" (or "haan") saves it and "no" skips it. In Capture too: what you said is read back in your words ("Doodh aur anday, aaj ki list mein. Save kar doon?"), then a yes saves it, a no leaves it, and anything else ("aur chai bhi", "not the bread") is a change the AI makes and reads back. Replies can be read aloud always, when you talk, or never, in the ElevenLabs voice you pick in Settings → Assistant (this computer's voice otherwise). Talking needs an ElevenLabs key on your server |
| **Settings** | Six themes (the phone's), the Aurora background or a 3D wallpaper, motion, density, text size; reminders and quiet hours; start at login, start in the tray, close to the tray, the Quick capture shortcut; the assistant and talking to it (the talk shortcut, the language you speak, how Urdu is written, sending by itself, listening for your reply, reading aloud, a microphone test); your account and devices; sync, export and import |

Choose several rows on any list (Ctrl/⌘- or ⇧-click, Ctrl/⌘ A for all) and a bar does one thing to
all of them: tick or move to-dos, put money in a category or on a hisaab, pin, copy or delete notes
and saved text, copy phone numbers, put things away, delete. One Undo puts all of it back.

**Nudges** (what the app and the assistant bring up) has its own page in the sidebar, with how many
are waiting.

Everywhere: **Ctrl/⌘ K** searches everything (records, pages and actions), **?** lists the
keyboard shortcuts, the tray keeps reminders ringing when the window is closed, and
`redline://capture?text=…` / `redline://open/todos` links open the app.

## Running it

```bash
npm install
npm run dev          # the app, with hot reload
npm run typecheck
npm test             # unit tests (vitest)
npm run build        # into out/
npm run e2e          # real-app scenarios, see below
npm run perf         # CPU, React renders, page opening and memory, see below
```

It talks to the server set at sign-in (`REDLINE_API_URL` sets the default). The server's address
can be changed on the sign-in screen under "Use a different server".

## Tests

- `npm test`: the pure parts (quick-add parsing, markdown editing, calendar, money, car,
  shortcuts, the record store and sync with a stand-in server, the files on disk).
- `npm run e2e`: the built app in real Electron, driven like a person would, against the real
  server on a test database with a stand-in for DeepSeek. Each scenario checks the server's
  database afterwards. Needs MariaDB/MySQL (`TEST_DB_USER`, `TEST_DB_PASSWORD`, a
  `TEST_DB_NAME` containing "test"; it is emptied) and `myapp-backend` next to this folder (or
  `REDLINE_BACKEND_DIR`). Without a display, run it under `xvfb-run -a`.

  `test/e2e/server.js [port] --seed` on its own starts that server with sample data, for trying
  the app by hand.
- `npm run perf`: the built app on the same setup, measured. CPU of every process sitting still
  and with the pointer moving (per background, and on the orb pages), React commits and what
  rendered (idle, pointer, typing in a note and in quick-add, opening every page), how long each
  page takes to open, and memory over several rounds of every page (heap, DOM nodes, listeners
  after garbage collection). It fails over its limits: React drawing while nothing happens,
  memory that keeps growing. `REDLINE_PROFILE=1 npm run build` first keeps component names
  readable; `PERF_EFFECTS=full|light` measures one of the effects; `PERF_ONLY=cpu,react,pages,memory`
  some parts; `PERF_OUT=file.json` writes the report. `test/perf/animations.js` lists what keeps
  moving on a quiet page, and `test/perf/endless.js` which components carry an endless animation.

## Installers

```bash
npm run icons        # draws the icons into build/ and resources/ (needs Playwright's Chromium)
npm run dist:win     # on Windows: release/Redline-Setup-<version>.exe and Redline-<version>-portable.exe
npm run dist:win:portable  # anywhere: the portable .exe and a .zip (no installer)
npm run dist:linux   # release/Redline-<version>-linux-x86_64.AppImage and the .deb
npm run dist:mac     # on a Mac: .dmg and .zip
```

The Windows installer (Setup .exe) needs Windows or Wine to build; the portable .exe and the .zip
build anywhere (`scripts/afterPack.js` writes the exe's icon and details without Wine). The
**Installers** workflow (`.github/workflows/installers.yml`, run it from the Actions tab or push a
`v*` tag) builds all of them on Windows, macOS and Linux machines and attaches them to the run.
Nothing is code-signed, so Windows SmartScreen and macOS Gatekeeper ask before the first start.

## Where things are

```
src/main/        the app's life: windows, tray, menu, global shortcut, reminders, the session
                 (kept encrypted by the system where it can), files on disk, calls to the server
src/preload/     window.redline: the only bridge between the screens and the main process
src/shared/      the bridge's types and channels
src/renderer/    the screens (React): pages/, components/, store/ (records, sync, settings),
                 lib/ (pure helpers, tested)
core/            a copy of the phone app's packages/core: record kinds, themes, AI actions,
                 formats (npm run sync-core updates it)
test/            unit tests and the end-to-end scenarios
build/, resources/  icons; src/renderer/src/assets/wallpapers/ the 3D wallpapers
```

More in [docs/DESKTOP.md](docs/DESKTOP.md); the working rules are in [CLAUDE.md](CLAUDE.md).
