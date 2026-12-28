[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

# Robot Resources

**The AI is your boss. You are the new hire.**

A role-reversal office game. An AI boss opens a tiny, strange company, hands you four tasks for your shift, grades each piece of work with a score, a stamp and a short note, and pays you in pretend company scrip. At the end of the shift the boss writes your performance review and gives you a funny job title.

Built for [Pollinations quest #23938](https://github.com/pollinations/pollinations/issues/23938).

**Live app:** <https://rekty.github.io/robot-resources/>

![Robot Resources screenshot](screenshot.png)

## How it plays

1. **Clock in.** Type a name for your badge and press **Clock in for a shift**.
2. **The boss opens a company.** One call to `openai/gpt-5.4-nano` (`paid_only: false`, so quest credit works) on `POST https://gen.pollinations.ai/v1/chat/completions` returns JSON with a made-up company, the boss's name and title, a welcome line and four tasks (`title` + `brief`). If that reply cannot be read, the app loads a built-in standby shift so the game still works.
3. **Do the work.** Read one task at a time and type your answer (up to 700 characters). `Ctrl+Enter` hands it in.
4. **The boss grades it.** One short call sends the task and your answer back. It returns JSON: `score` (0–10), `stamp` (`approved`, `needs work`, `on thin ice`), `feedback` (two or three sentences: one thing that works, one thing to fix) and `pay` (0–80 scrip). A review card shows the score, stamp, note and pay; your scrip total and standing update at the top.
5. **Performance review.** After four tasks, one closing call reads the whole shift and returns JSON: `title` (funny job title), `summary` (verdict, a real strength, a gentle jab) and `advice`. The app also shows your official role from the average score (Unpaid Intern up to Chief Human Officer), the totals and the full shift log. If the closing reply cannot be read, the app builds the review from your scores.
6. **Work another shift.** This starts a brand-new company and new tasks.

## Cost, errors and privacy

- About six short calls per shift (one briefing, four reviews, one closing note), 240–700 output tokens each, so a shift usually costs well under a cent on the user's own balance. The app says this on the setup panel.
- 400, 401, 402, 403, 429 and 5xx replies become short plain messages that say what to do next. If a review fails, the task goes back to you with the same answer still in the box so you can hand it in again.
- Scrip is pretend money and has no value.
- Nothing is stored on a server. No account, task or answer is saved; the shift lives in page memory only.
- **Copy review** puts the whole shift in Markdown on your clipboard.

## Sign in and pay from your own balance

The official [Pollinations Connect](https://github.com/pollinations/pollinations/blob/main/BRING_YOUR_OWN_POLLEN.md) drop-in (`@pollinations/ui` `connect.js`):

```html
<polli-connect budget="5" expiry="7" models="text" permissions="profile,usage" label="Sign in with Pollinations"></polli-connect>
```

The app reads `apiKey` from the element and never asks for, shows or stores a key.

## Run locally

Static files. Serve the folder:

```bash
python3 -m http.server 8080
```

Then open `http://127.0.0.1:8080` (use `127.0.0.1` for local Pollinations Connect sign-in).

## Files

```
index.html    layout: clock-in panel, shift stage, review card, closing review, how it works
style.css     office-intranet styling, badge, boss bubble, stamp, responsive layout
app.js        prompts, API calls, JSON parsing, scoring, ranks, copy, reset
screenshot.png
```
