# Recap

Session notes helper. Log the day as it happens (bathroom, meals, quick notes), paste the ABA
session summary at the end, and copy a short, warm note for parents.

It drafts a note; read it before you send it. It is not affiliated with any ABA data platform and gives no clinical advice.
Behaviors, scores, prompting jargon, programs not run, and names or initials are kept out of the note by design.

Everything runs in the browser on the device. No server, no accounts, no network calls
(the page's Content-Security-Policy blocks them). Plain HTML, CSS and JavaScript, no build step.

## Run it

```bash
npm start        # serves this folder at http://localhost:5173
npm test         # reader, writer, classifier and tool tests (node, no dependencies)
```

Training tools (all optional, all local, see "Training from your own summaries"):

```bash
npm run draft    # the 8B model drafts labels for summaries in data/raw
npm run review   # correct the drafts in a browser at http://127.0.0.1:5174
npm run train    # learn from corrected labels, check honestly, install only if it beats the rules
npm run eval     # compare models and rules on the invented fixtures
```

## Live site

The app was called Wrap-Up until 2026-12-19. The repository and address keep the old name so saved links and Home Screen icons keep working.

**https://ragekage.github.io/wrap-up/** (GitHub Pages). On an iPad or iPhone, open it in Safari and use Share, then Add to Home Screen.

Every push to `main` runs `.github/workflows/deploy.yml`:

1. `npm test` runs. If anything fails, nothing is published.
2. A `_site` folder is built from `index.html`, `manifest.webmanifest`, `css/`, `js/` and `icons/` only. Tests, tools, docs and data are not part of the site (they return 404).
3. `tools/stamp.js` adds a content hash to every script and stylesheet URL, so a phone that cached the old files fetches all the new ones
   together and never runs a new `app.js` with an old `reader.js`.
4. The folder is deployed to GitHub Pages. The whole run takes about 20 seconds. Pages caches pages for up to 10 minutes.

The site is static files. It has no server, no database and no analytics, and the page's Content-Security-Policy forbids any network request,
so what you paste or type stays in that browser's `localStorage` on that device. Note that `localStorage` belongs to the whole
`ragekage.github.io` address, so any other page hosted there could read it; a custom domain would separate it. Opening `index.html` straight from
disk should also work, but that path hasn't been tested.

Real session summaries, labels and any trained model derived from them stay on the developer's computer and are never committed
(see `.gitignore`).

## How it works

| File | Job |
| --- | --- |
| `js/reader.js` | Pasted ABA summary in, `{ items, left }` out. `items` are programs worth telling parents about. `left` is everything kept out, with a reason. |
| `js/classifier.js` | Tiny learned line labeler (logistic regression on hashed text features). Runs in the browser and in node, so training and the app share one definition. |
| `js/model.js` | The trained weights, or a placeholder (`null`) so the app uses the rules. Written by `tools/train.js --install`. |
| `js/writer.js` | Logged entries + checked programs in, parent note out. Written templates, no AI and no network. "Reword" picks different pre-written phrasings (see below). |
| `tools/` | Label drafting (`draft-labels.js`, `ollama-labeler.js`), the review screen (`review-server.js`, `review.html`), and training (`train.js`). |
| `eval/` | `compare.js` and `gold.json`: rules vs local models on the invented fixtures. |
| `data/` | Your real summaries and labels. Private, git-ignored, never loaded by the app. |
| `js/app.js` | The screen, state, and on-device storage. |
| `js/sample.js` | Made-up summary for the "Use sample text" button. |
| `test/` | Fixtures (invented, noisy summaries) and tests. |

## Using it (rebuilt 2026-12-16 for iPad and iPhone Safari)

- **Log in two taps.** Tap Bathroom, Meal or Highlight; the sheet opens set to now with the usual answers already picked, so Save is the
  second tap. **Now, 5m ago, 15m ago, 30m ago** set the time in one tap, and tapping the time itself opens the iPad's own time wheel for
  anything else. No stepping through minutes.
- **Fix anything later.** Tap an entry in Today to change it or delete it. A delete can be undone for a few seconds.
- **Highlights** are the good moments: tap what they enjoyed (Play-Doh, swings, tickles, pickups, puzzles and more, plus your own,
  which are remembered on the device), something new, and anything else.
- **iPad (800 px and wider, portrait or landscape):** the log is on the left and the note on the right writes itself as you log.
  **iPhone and narrow Split View:** a tab bar at the bottom with Log, Programs and Note.
- **Touch:** no double-tap zoom, no zoom when a field is tapped, sheets slide up and can be swiped down, and dark mode follows the device.
  On iPad or iPhone, Share then Add to Home Screen gives it an icon and a full-screen window.

### What the parent note says

It reads like a text from the therapist, not a form:

> Sam had a great session today! He did awesome with requesting and following directions, and he’s getting better at turn-taking.
> We’re still practicing waiting.
>
> Sam really enjoyed playing with Play-Doh and the swings today. He gave a high five!
>
> He went potty at 10:15 and tried again at 1:30. He followed all the steps and washed his hands on his own each time.
> For lunch around 12, he ate most of his pizza and all of his apple slices.

- In, in this order: what went well (each program named once), what they enjoyed and anything new, bathroom times and meals in plain
  sentences, then your own words exactly as typed.
- Out: behaviors, raw scores, prompting and technique notes, programs not run, names and initials, and stock closing lines
  ("Thank you for your support", "See you next time"). Bathroom reminders are not mentioned; help with hand washing is.
- Program with data but 0%: kept, as **Practicing** ("We’re still practicing ..."). Program with no data or not run: left out.
- Great is 80% and up, Progress is 50 to 79, Practicing is under 50. Every program can be changed with the buttons or left out.

### How Reword works

There is no model behind it. `js/writer.js` holds about 80 phrasings, written to sound like a person: openers (with and without a name),
"did awesome with", "getting better at", "still practicing", "really enjoyed", the bathroom and meal sentences. Each Reword click adds 1 to a
counter and every list steps to a different phrasing at its own pace. The list sizes share no factor (openers 7, great 6, progress 5,
practicing 4, enjoyed 9), so a full session's note takes over a thousand clicks to repeat. Counter 0 is the first phrasing everywhere.
Rules that keep it smooth: the same praise word is never used twice in a row, the opener and "something new" are the only places with "!",
several bathroom trips share one sentence, and food bites ("a few bites of his peas") are not mistaken for biting.

`test/reword.test.js` builds the note for 300 clicks in seven kinds of session, three pronouns, with and without a name, short and full, and fails
if any click repeats the last note, contains a behavior word, jargon or a number, has a lowercase sentence start or a pronoun mismatch.
`test/writer.test.js` fails if any note contains a closing line. The stress test (`npm run stress -- --seeds 12`) also checks every generated
summary's note at 12 clicks.

### Reader kept-out reasons

`behavior`, `held` (calming skills, see below), `mastered`, `notrun`, `details` (prompting, fading, time delay, narrative,
initials, anything unrecognised). Everything kept out is listed on the Programs tab with a **Put back** button, so a
wrong guess is one tap to fix. A held-back program keeps its score when put back.

## Summary layouts the reader understands

The reader was built from invented summaries and then adjusted against real summaries from two ABA data platforms.
**The real summaries are kept private on the developer's machine and are not in this repo** (`.gitignore` excludes them). This
repo has invented summaries in the same layouts instead: `test/fixtures/report-style.txt`, `test/fixtures/generated-1.txt` to
`generated-6.txt` (written by another language model), and the generator in `eval/synth.js`.

### Layout 1: a sectioned report, heavy on prose

Headings ("Session Overview", "Skill Acquisition Programs", "Behavior Reduction & ...", "Reinforcement & Prompting Summary",
"Caregiver Involvement & Plan"), then each program as a numbered title followed by `Target:`, `Prompting Strategy:` and
`Data/Progress:` bullets. The score lives inside the story: `Data/Progress: 85% independent (17/20 opportunities). The client needed a model ...`.

- **Sections decide what a line can be.** Only skill sections (or no heading) produce programs. Everything under a
  behavior heading is kept out as a behavior. Overview, reinforcement and caregiver sections never produce a program.
- **A `Data/Progress` line is both a score and a story.** The score goes to the program, and the whole line also
  appears in the kept-out panel.
- **"Behavior" is not always a behavior.** Billing codes ("Adaptive Behavior Treatment") and praise
  ("behavior-specific praise") don't count. Whining, protest and the rest do.
- **The note uses plain words.** "Manding (Requesting)..." becomes "requesting", "Intraverbal Fill-Ins" becomes
  "answering questions", "Functional Play & Turn-Taking" becomes "play and turn-taking".

Before the section rules, a behavior in this layout came out as a program rated Great. That is why behavior safety never depends on a
model: the rules always have the last word.

Decision: mastered or maintained skills stay **out** of the parent note. The note is about what was worked on today. A test keeps it that way.

### Layout 2: nested lessons ("IN PROGRESS: name")

Skill areas as `ADAPTIVE SKILLS LESSONS`, each program as `IN PROGRESS: Handwashing` with `SD:` / `Response:` / `Targets:` nested under it,
one `Progress: 100% of opportunities` per target, then a `PROBLEM BEHAVIORS` section with `Replacement Behaviors` inside it, and sometimes a
`MAINTENANCE ... LESSONS` section.

- **Status prefixes.** `IN PROGRESS:` (also `ACTIVE`, `BASELINE`) is stripped from the name. `MASTERED`, `MAINTENANCE`,
  `COMPLETED` keep the program out (reason `mastered`). `ON HOLD`, `PAUSED`, `DISCONTINUED`, `NOT STARTED`, `ARCHIVED` count as not run.
  Multi-word prefixes survive tabs and odd spaces.
- **Several targets, one score.** Each `Target:` is followed by its own `Progress:`. The program's score is the average of its
  targets (five targets at 0% is "0% across 5 targets", Practicing). A target with no data does not make the whole program "not run".
- **Maintenance sections.** Headings that start with maintenance or mastered and end with lessons, programs, skills, targets or goals open a
  *mastered* section. Programs there (with or without a status prefix) are still read, so their own lines stay with them, then listed under
  **Mastered or maintained** with a Put back button. Lessons that come after such a section are found again.
- **Calming skills are held back.** A skill like `Self-Regulation` only comes up when the client is escalated, so a score on it tells a
  parent something happened. Programs named like regulation, calming, coping, de-escalation or frustration, and any program
  whose SD says the client is escalated, go to the **Held back** group. One tap on Put back adds it with its score.
- **`LESSONS` headings** open a skills section, so lessons that follow a behavior section are still found.
- **Replacement behaviors** (`Functional Communication Training (Function: Tangible)`) sit under a behavior, so they stay out
  with it. Frequency units (`times per hour`, `per minute`, `average duration per episode`), `(Function: Escape)` and
  `self-stimulation` count as behavior words.
- **Note wording.** Sentence-style and instruction-style names become -ing words ("Responds to Name" is "responding to name",
  "Match Non-Identical Pictures" is "matching non-identical pictures"), jargon like "in Discrimination" is dropped, and
  "Activities/Actions" reads "activities and actions".
- **Pasted from Word or Docs:** `o` and `§` bullets and `◦ ‣ ■` are removed.

Bugs found along the way (each is a test in `test/reader-regressions.test.js`): `maladaptive behaviors` was never flagged (the exemption for
"adaptive behavior" billing codes matched inside it); a standalone `Baseline: 40% | Current: 80%` line became a program named "40%"; a
program named "Following a Visual Schedule" was dropped because "schedule" was treated as teaching jargon (reinforcement schedules
such as `Schedule: FR3` still are); tabs inside a phrase ("Not⇥targeted⇥today") hid it, so a later score landed on a program that was
not run (every multi-word pattern now matches across tabs and odd spaces); and a page marker between a program title and its data hid the title.

### Six summaries written by another model (not real data)

`test/fixtures/generated-1.txt` to `generated-6.txt` are six invented summaries in layout 2 (street crossing, folding laundry, haircut
clippers, letters and counting, peer play, brushing teeth; each with problem behaviors and replacement behaviors). They are useful
because someone else imagined the program names, goals and behaviors. `test/generated-format.test.js` checks them against an answer
key parsed by a plain script, separate from the reader: every program found, the average over targets, calming skills held back,
every behavior line kept out, and none of the behavior words in the note.

## Stress test with generated summaries

Because real summaries are scarce (and private), `eval/synth.js` generates many more: 18 layouts, built from how public ABA note
templates and examples describe real notes, including the two layouts above. It knows what every line is, so each document comes with the right answer.

- **Layouts:** sectioned reports (plain, markdown, ALL CAPS and ruled headings; numbered or not), flat lists, RBT
  shorthand (`Mand 8/10 ind (2 PP)`, `ELP x2`), platform-style key-value blocks, tables (pipe, tab, CSV), SOAP, DAP, BIRP,
  prose-only narratives, the nested "IN PROGRESS: name" lessons layout (with and without indentation and bullets, programs with
  1 to 5 targets, MASTERED / ON HOLD programs, a held-back Self-Regulation, replacement behaviors), and noisy copy-paste (page
  numbers, signatures, confidentiality banners, odd spaces and tabs).
- **Content variety:** 2 to 7 programs per summary, scores written 7 different ways (`8/10`, `80%`, `8 of 10 trials correct (80%)`,
  `Baseline: 40% | Current: 80%`, `Trials: 10 Correct: 8`), programs not run, 0% programs, 0 to 3 behaviors written as definitions,
  ABC entries, interval percentages, rates and abbreviations, client initials and names, family members, and teaching jargon.
- **"Wild" mode** (`--wild`) swaps in program and behavior names the reader's vocabulary was never built around
  ("Stacking Cups", "Spinning Objects", "Climbing Furniture").

What it checks, per document, on the parent note:

| Check | Meaning |
| --- | --- |
| **LEAK** (must be zero) | A behavior, the client's name or initials, a family member, teaching technique (prompts, fading, tokens, DTT...), any number or score, or a program that was not run appears in the note. |
| **MISS** | A program that was run, with data, is not found, or has the wrong Great / Progress / Practicing status. |
| **NOISE** | An item that isn't a real program. |

```bash
npm run stress          # 18 layouts, 60 documents each
npm run stress:wild     # the same with unfamiliar program and behavior names
npm run stress:model    # does the tiny learned classifier transfer to layouts it never saw?
node eval/synth.js --show sectioned 2     # look at generated examples (any layout name)
node eval/synth-eval.js --explain flat:1014   # one document: text, what was found, what was kept out, the note (add --wild for unfamiliar names)
```

Results on 3,200 documents per mode, using seeds that were not looked at while fixing things (`npm test` also runs a fixed corpus):

| | Programs found | Status right | Documents with a leak |
| --- | --- | --- | --- |
| Structured layouts, familiar names | 100% (noisy paste 99 to 100%) | 100% | **0** |
| Structured layouts, unfamiliar names | 96 to 100% (noisy sectioned 90%) | 100% | **0** |
| Prose-only (narrative, BIRP) | **0%**, by design | n/a | **0** |

After adding the second real layout and its fixes, the whole run (18 layouts, 3,600 fresh documents per mode) had **0 leaks in
both modes**. The two `lessons` layouts: 100% of programs found and 100% status right, normal and unfamiliar names. The only
miss that run found (a tab inside "IN PROGRESS") was fixed.

Before the first round of fixes, the first run had 142 leaking documents out of 960 and found 51% of programs.
What it found and fixed: goal and target sentences read as program names (sentences leaked into the note), a
`"20 trials"` score read as `"0 trials"` (not run), `Money Skills` read as a Monday date, a "not run" line wrongly flagging the
previous program, a stray score in a sentence attaching to the last program (it made a behavior look "Great"),
behaviors reported in intervals, episodes or per-hour units, headings broken by doubled spaces or tabs, page breaks read as
programs, markdown and table borders, baseline-versus-current numbers, and therapist shorthand (`Rec ID`, `Follow Dir`) leaking into
note wording. Each has a test in `test/reader-regressions.test.js` that fails without its fix.

**Honest limits.** The generator and the reader were written by the same hand, so "fresh seeds" means fresh random
draws from the same imagination, not real summaries. It tests robustness to formatting noise and to unfamiliar words, which
is where it found its bugs. It cannot say how the reader does on a layout nobody has thought of. Prose-only notes yield
no programs (the Programs tab has a **Missing one?** box, and **Add programs by hand**, for that and for any miss).

The learned model on generated data: trained on 17 layouts and tested on the 18th, line labels were 98% right vs 95% for the
rules (earlier run on 16 layouts: 98% vs 94%). End to end on unseen layouts it found 96% of programs with 0 leaks in 400 documents,
against 100% for the rules.
Trained only on generated data, it labeled a real summary 97% right (the rules score 100% there, but were tuned on it) and
the "hard" fixture 100% (rules 87%). Promising, not proven: the model's inputs include the rules' own opinions, and the
real test is more real summaries (see "Training from your own summaries").

## Privacy model

- Session and settings are stored in this browser's `localStorage` only.
- Not stored: the first name, hand-edited note text, the pasted summary, and the text of kept-out lines.
- A session older than 16 hours is dropped when the page opens. "Done" clears the session. "Erase everything" clears the device.
- Remembered foods (for search suggestions) are stored on the device. They can be forgotten in setup.
- The CSP in `index.html` only allows this site's own files, so typed text cannot be sent anywhere.

## Status and honest limits

- The reader is **rule-based**. It was first written against invented summaries, then adjusted after each real
  summary arrived (three so far, in two layouts; the second and third come from the same platform). Everything it
  handles about those formats was learned from **three** summaries, so expect misses on the fourth. More real summaries are the main open item.
- Every fixture in this repo is invented (`generated-1` to `6` were written by another language model). The real summaries used during
  development are private and are not published.
- Unknown: what the second platform prints for a program that was **not run today**. If it prints `0% of opportunities`
  instead of "no data", the reader can't tell it from a real 0% and would write "still building toward ...". The hand-made answer key (`eval/gold.json`) was written by the developer.
- Checked by hand in the Claude app's built-in browser at desktop width and a 375px phone width, plus automated tests
  (`npm test`, including a seeded corpus of generated summaries). Not tested on a real iPad or iPhone.
- Not built yet: offline support (service worker). The Home Screen icon and dark mode were added in the rebuild.
- Checked in a desktop browser emulating iPhone (320 to 390 wide), iPad portrait (820) and landscape (1180), light and dark. Not yet on a real iPad: the time wheel, the keyboard and swipe-to-close are Safari's own and need a real device to confirm.

## Training from your own summaries

The rules were written without seeing a real summary. This pipeline learns from real ones with little typing:
the 8B model drafts a label for every line, you only fix the lines where it and the rules disagree, and a tiny
classifier learns from your corrected labels.

1. **Collect.** Put 5 to 10 real summaries in `data/raw/` as `.txt`. **Change client names and initials first.**
2. **Draft.** `npm run draft` (needs `ollama serve` and `qwen3-vl:8b-instruct`; about 1 second per line).
   Writes `data/labeled/<name>.json`. It never overwrites a summary you already reviewed.
3. **Review.** `npm run review`, open http://127.0.0.1:5174. Lines where the model and rules disagree come first.
   Keys: 1 to 7 set the label, Enter accepts, J and K move. Click "Mark summary reviewed" when done. Saves as you go.
4. **Train.** `npm run train`. Each summary is read by a model trained on all the *others*, and the result is compared
   with the rules on the same lines. Add `--install` to make the app use the model.
5. **Use.** The app uses the model when `js/model.js` has one (`session.readBy` records which reader was used) and the rules otherwise. The screen no longer says which.

Safeguards:

- **Install gate.** `--install` refuses if the model is less accurate than the rules on your data, if it misses any
  behavior line, or (with `--force` to override) if it was trained on the invented demo fixtures.
- **Behaviors never depend on the model.** A line the behavior rules catch is always a behavior.
- **Unsure falls back to the rules.** Below a confidence threshold picked by the check, the rules decide.
- **Everything is local.** Ollama, training, and the review screen all run on this computer.
  `js/model.js` contains weights only (hashed word and character features), no text from your summaries.
  It is still derived from your data, so don't publish it if the summaries are sensitive.

Tried on the invented fixtures only (`npm run train:demo`): the pipeline runs end to end, but with 2 to 4 tiny
summaries the model is less accurate than the rules and the gate correctly refuses to install it. It needs real data
to say anything. The review screen's autosave bug (a save landing on the wrong summary when you switched quickly)
was found and fixed during that test.

## Other ways to read a summary

The seam is small, so the reader can change without touching the screens. `Reader.assemble(lines, classifyFn)` pairs
program lines with their scores, and `classifyFn` only has to say which of the labels
(`program | result | notrun | technique | narrative | behavior | meta`) each line is. Rules, the trained classifier and
a language model all plug in the same way (`Reader.fromLabel` turns a label into the details `assemble` needs).

If the tiny classifier isn't enough once it has real data behind it, the next step up is fine-tuning a small language
model (Gemma 3 270M or Qwen3 0.6B) on the same labeled lines, and testing it on the actual iPad before committing.
A cloud model is not recommended: it would send the summary off the device.

### Model experiment (2026-11-15)

`node eval/compare.js <ollama-model>` labels every line of the fixtures with a local model (through Ollama, on this
computer only), then compares it to the rules and to a hand-made answer key (`eval/gold.json`). The "hybrid" column is
the model with the behavior rules forced on top, because a behavior must never reach parents.

| Model | Size | Lines right (65) | Hard set (15) | Speed |
| --- | --- | --- | --- | --- |
| rules (today) | tiny | 97% | 87% | instant |
| qwen3:0.6b | 0.5 GB | 51 to 62% | 33 to 47% | 0.13 s/line |
| qwen3-vl:4b-instruct | 3.3 GB | 83 to 89% | 73 to 80% | 0.4 s/line |
| qwen3-vl:8b-instruct | 6.2 GB | 80 to 92% | 60 to 93% | 0.75 s/line |

Ranges are two runs with different instruction wording. Read these cautiously:

- The data is **invented** and the answer key was written by the developer. The rules were written while looking at
  three of the four files, so their 97% flatters them. The "hard" file was written to trip up the rules.
- The prompt was reworded once after seeing mistakes, so the second run is partly tuned to this data.
- Only 65 lines. A few lines swing a percentage by 2 to 3 points.
- What it does show: models under about 1B can't do this from instructions alone. A 4B model is close and a 8B model
  beat the rules on the hard set, but neither fits a browser. The most common model mistake was calling
  "skill name - 80%" a bare result.

Next step is real summaries: see "Training from your own summaries" above.

Idea for later: learn from corrections. Every Put back and Leave out is a free training label, stored on the device.
