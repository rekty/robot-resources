(() => {
    "use strict";

    const API_BASE = "https://gen.pollinations.ai";
    const CHAT_URL = `${API_BASE}/v1/chat/completions`;
    const TEXT_MODEL = "openai/gpt-5.4-nano";

    const TASKS_PER_SHIFT = 4;
    const MAX_ANSWER = 700;
    const MIN_ANSWER = 5;
    const MAX_NAME = 20;

    const RANKS = [
        { min: 9.0, name: "Chief Human Officer" },
        { min: 7.5, name: "Senior Human" },
        { min: 6.0, name: "Human, Associate" },
        { min: 4.0, name: "Junior Human" },
        { min: 0, name: "Unpaid Intern" },
    ];

    const BRIEFING_SYSTEM =
        "You are the AI boss of a tiny, absurd company in a browser game where a human works for you. " +
        "Your voice is dry, deadpan, brisk and a little strange, like a manager who has read too many handbooks. " +
        "You are never cruel and never offensive. " +
        "Invent silly, harmless, text-only office tasks a person can answer in a few sentences. " +
        "Never ask for real personal data, money, passwords, illegal acts or anything harmful. " +
        "Reply with only one JSON object, no markdown, no code fence, with exactly these keys: " +
        '"company" (a made-up company name, 1 to 4 words), ' +
        '"bossName" (your own name, like a robot or model name, 1 to 3 words), ' +
        '"bossTitle" (a funny corporate title, 2 to 4 words), ' +
        '"welcome" (one or two short sentences greeting the new hire, under 30 words), ' +
        '"tasks" (an array of exactly 4 different tasks; each task is an object with ' +
        '"title" (2 to 4 words) and "brief" (one or two sentences, under 30 words, saying exactly what to deliver)).';

    const REVIEW_SYSTEM =
        "You are the same AI boss. You just received one piece of work from your human employee for one task. " +
        "Grade the work honestly on how well it follows the brief, on effort and on clarity. " +
        "Be dry and funny like a boss, but fair, and never insulting. Comment on the work only, never on the person. " +
        "Reply with only one JSON object, no markdown, no code fence, with exactly these keys: " +
        '"score" (an integer from 0 to 10), ' +
        '"stamp" (exactly one of: "approved", "needs work", "on thin ice"), ' +
        '"feedback" (two or three short sentences in your voice: one thing that works and one thing to fix, under 45 words), ' +
        '"pay" (an integer from 0 to 80 in pretend company scrip: about score times 8; give 0 to 5 for blank, lazy or off-topic work). ' +
        "Score 9 or 10 only for work that clearly follows every part of the brief and shows some spark.";

    const CLOSING_SYSTEM =
        "You are the same AI boss writing the end-of-shift performance review for your human employee, who just finished four tasks. " +
        "Use the scores and notes. Stay dry, funny and kind. " +
        "Reply with only one JSON object, no markdown, no code fence, with exactly these keys: " +
        '"title" (a funny job title for the employee, 2 to 5 words), ' +
        '"summary" (three short sentences in your voice: overall verdict, one real strength and one gentle jab, under 60 words), ' +
        '"advice" (one short funny tip for the next shift, under 15 words).';

    const FALLBACK_BRIEFING = {
        company: "Ministry of Small Things",
        bossName: "Director NEXUS-7",
        bossTitle: "Head of Human Oversight",
        welcome:
            "Welcome aboard, human. The coffee machine is on strike and the printer is unionising. Let us begin with something simple.",
        tasks: [
            {
                title: "Printer apology",
                brief:
                    "Write a two-line apology from the office printer to the team. It should sound sincere and slightly dramatic.",
            },
            {
                title: "Rename the meeting",
                brief:
                    "Our weekly meeting needs a better name. Give one name of three words or fewer and say why it works.",
            },
            {
                title: "Noodle flavour",
                brief:
                    "Name a new flavour of instant noodles for an office pantry. Give the name and a one-line pitch.",
            },
            {
                title: "Calm the server",
                brief:
                    "Write a two-sentence bedtime story to soothe a worried server before Monday morning.",
            },
        ],
    };

    const $ = (id) => document.getElementById(id);
    const widget = document.querySelector("polli-connect");
    const apiKey = () => (widget && widget.apiKey ? widget.apiKey : null);

    const state = {
        stage: "setup",
        workerName: "New Hire",
        company: "",
        bossName: "",
        bossTitle: "",
        welcome: "",
        tasks: [],
        index: 0,
        entries: [], // { title, brief, answer, score, stamp, feedback, pay }
        payTotal: 0,
        busy: false,
        verdict: null,
        runId: 0,
    };

    // ---------- helpers ----------

    function setStatus(id, message, kind) {
        const el = $(id);
        el.textContent = message || "";
        el.classList.toggle("is-error", kind === "error");
        el.classList.toggle("is-ok", kind === "ok");
    }

    function parseJsonObject(raw) {
        const text = String(raw || "").trim();
        if (!text) return null;
        const start = text.indexOf("{");
        const end = text.lastIndexOf("}");
        if (start === -1 || end <= start) return null;
        try {
            const obj = JSON.parse(text.slice(start, end + 1));
            return obj && typeof obj === "object" ? obj : null;
        } catch {
            return null;
        }
    }

    function cleanText(value, maxLen) {
        if (typeof value !== "string") return "";
        const text = value.replace(/\s+/g, " ").trim();
        if (!text) return "";
        return maxLen && text.length > maxLen ? text.slice(0, maxLen).trim() : text;
    }

    function rankFor(avg) {
        return (RANKS.find((r) => avg >= r.min) || RANKS[RANKS.length - 1]).name;
    }

    function currentAverage() {
        const done = state.entries.filter((e) => typeof e.score === "number");
        if (!done.length) return 0;
        return done.reduce((sum, e) => sum + e.score, 0) / done.length;
    }

    // ---------- API ----------

    function apiErrorFromResponse(response) {
        const status = response.status;
        let message;
        if (status === 401) {
            message = "Pollinations did not accept your sign-in. Sign in again with the button at the top.";
        } else if (status === 402) {
            message = "Your Pollen balance is too low for this call. Top up, then try again.";
        } else if (status === 403) {
            message = "This model is not allowed for your account right now. Try again in a moment.";
        } else if (status === 429) {
            message = "Pollinations is rate limiting right now. Wait a few seconds and try again.";
        } else if (status >= 500) {
            message = `Pollinations is temporarily unavailable (HTTP ${status}). Try again in a moment.`;
        } else if (status === 400) {
            message = "Pollinations could not read this request (HTTP 400). Try again.";
        } else {
            message = `Pollinations request failed (HTTP ${status}). Try again.`;
        }
        const error = new Error(message);
        error.status = status;
        return error;
    }

    async function callChat(messages, maxTokens, temperature) {
        let response;
        try {
            response = await fetch(CHAT_URL, {
                method: "POST",
                headers: {
                    "content-type": "application/json",
                    authorization: `Bearer ${apiKey()}`,
                },
                body: JSON.stringify({
                    model: TEXT_MODEL,
                    temperature,
                    max_tokens: maxTokens,
                    messages,
                }),
            });
        } catch {
            throw new Error("Could not reach Pollinations. Check your internet connection and try again.");
        }
        if (!response.ok) throw await apiErrorFromResponse(response);
        let data;
        try {
            data = await response.json();
        } catch {
            throw new Error("Pollinations sent a reply that could not be read. Try again.");
        }
        const content =
            data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
        if (!content || !String(content).trim()) {
            throw new Error("The boss sent an empty reply. Try again.");
        }
        return String(content).trim();
    }

    // ---------- parsing ----------

    function parseBriefing(raw) {
        const obj = parseJsonObject(raw);
        if (!obj) return null;
        const company = cleanText(obj.company, 40);
        const bossName = cleanText(obj.bossName, 30);
        const bossTitle = cleanText(obj.bossTitle, 40);
        const welcome = cleanText(obj.welcome, 240);
        const rawTasks = Array.isArray(obj.tasks) ? obj.tasks : [];
        const tasks = [];
        for (const t of rawTasks) {
            if (!t || typeof t !== "object") continue;
            const title = cleanText(t.title, 40);
            const brief = cleanText(t.brief, 240);
            if (title && brief) tasks.push({ title, brief });
            if (tasks.length === TASKS_PER_SHIFT) break;
        }
        if (!company || !bossName || !bossTitle || !welcome || tasks.length < TASKS_PER_SHIFT) return null;
        return { company, bossName, bossTitle, welcome, tasks };
    }

    function parseReview(raw) {
        const obj = parseJsonObject(raw);
        if (!obj) return null;
        const scoreNum = Number(obj.score);
        const payNum = Number(obj.pay);
        if (!Number.isFinite(scoreNum) || !Number.isFinite(payNum)) return null;
        const score = Math.max(0, Math.min(10, Math.round(scoreNum)));
        const pay = Math.max(0, Math.min(80, Math.round(payNum)));
        const feedback = cleanText(obj.feedback, 320);
        if (!feedback) return null;
        const stampRaw = String(obj.stamp || "").toLowerCase();
        let stamp = "needs work";
        if (stampRaw.includes("thin")) stamp = "on thin ice";
        else if (stampRaw.includes("approv")) stamp = "approved";
        else if (stampRaw.includes("need")) stamp = "needs work";
        else if (score >= 8) stamp = "approved";
        else if (score >= 4) stamp = "needs work";
        else stamp = "on thin ice";
        return { score, stamp, feedback, pay };
    }

    function parseVerdict(raw) {
        const obj = parseJsonObject(raw);
        if (!obj) return null;
        const title = cleanText(obj.title, 60);
        const summary = cleanText(obj.summary, 360);
        const advice = cleanText(obj.advice, 120);
        if (!title || !summary || !advice) return null;
        return { title, summary, advice };
    }

    function fallbackVerdict() {
        const avg = currentAverage();
        const best = state.entries
            .filter((e) => typeof e.score === "number")
            .slice()
            .sort((a, b) => b.score - a.score)[0];
        const rank = rankFor(avg);
        return {
            title: rank,
            summary:
                `Your boss's closing words could not be read this time. The numbers say you finished ${state.entries.length} tasks with an average of ${avg.toFixed(1)} out of 10` +
                (best ? `, best on "${best.title}" (${best.score}/10).` : ".") +
                " That is the official record for this shift.",
            advice: "Come back for another shift when you are ready.",
        };
    }

    // ---------- prompts ----------

    function briefingMessages() {
        return [
            { role: "system", content: BRIEFING_SYSTEM },
            {
                role: "user",
                content:
                    `The new hire is called ${state.workerName}. ` +
                    "Invent a brand-new company and a new set of four tasks for this shift. " +
                    "Reply with the JSON object described in your instructions.",
            },
        ];
    }

    function reviewMessages(entry) {
        return [
            { role: "system", content: REVIEW_SYSTEM },
            {
                role: "user",
                content:
                    `Task title: ${entry.title}\n` +
                    `Brief given to the employee: ${entry.brief}\n\n` +
                    `Employee's work:\n${entry.answer}\n\n` +
                    "Grade this work and reply with the JSON object described in your instructions.",
            },
        ];
    }

    function closingMessages() {
        const lines = [
            `Company: ${state.company}`,
            `Employee: ${state.workerName}`,
            "",
            "Shift results:",
        ];
        state.entries.forEach((e, i) => {
            lines.push(
                `${i + 1}. ${e.title} — score ${e.score}/10, stamp: ${e.stamp}, pay: ${e.pay} scrip. Note: ${e.feedback}`,
            );
        });
        lines.push(
            "",
            `Total scrip: ${state.payTotal}. Average score: ${currentAverage().toFixed(1)}/10.`,
            "Write the performance review as the JSON object described in your instructions.",
        );
        return [
            { role: "system", content: CLOSING_SYSTEM },
            { role: "user", content: lines.join("\n") },
        ];
    }

    // ---------- stages ----------

    function showStage(stage) {
        state.stage = stage;
        $("setup-panel").hidden = stage !== "setup";
        $("shift-stage").hidden = stage !== "shift";
        $("closing-stage").hidden = stage !== "closing";
        if (stage !== "setup") {
            const target = stage === "shift" ? $("shift-stage") : $("closing-stage");
            target.scrollIntoView({ behavior: "smooth", block: "start" });
        }
    }

    function renderBadge() {
        $("company-name").textContent = state.company;
        $("worker-badge").textContent = state.workerName;
        $("boss-name").textContent = state.bossName;
        $("boss-title").textContent = state.bossTitle;
        $("task-counter").textContent = `${Math.min(state.index + 1, TASKS_PER_SHIFT)} of ${TASKS_PER_SHIFT}`;
        $("pay-total").textContent = String(state.payTotal);
        $("rank-now").textContent = state.entries.some((e) => typeof e.score === "number")
            ? rankFor(currentAverage())
            : "Unpaid Intern";
    }

    async function clockIn() {
        if (state.busy) return;
        setStatus("setup-status", "");

        const name = $("worker-name").value.trim().replace(/\s+/g, " ").slice(0, MAX_NAME);
        state.workerName = name || "New Hire";

        if (!apiKey()) {
            setStatus(
                "setup-status",
                "Sign in with Pollinations first (button at the top). Your boss runs on your own balance.",
                "error",
            );
            return;
        }

        state.busy = true;
        state.runId += 1;
        const runId = state.runId;
        $("clock-in").disabled = true;
        setStatus("setup-status", "The boss is opening a company and writing your tasks…");

        let briefing = null;
        let note = "";
        try {
            const raw = await callChat(briefingMessages(), 700, 0.8);
            if (runId !== state.runId) return;
            briefing = parseBriefing(raw);
            if (!briefing) note = "The boss's briefing could not be read, so a standby shift was loaded instead.";
        } catch (error) {
            if (runId !== state.runId) return;
            if (error.status === 401 || error.status === 402 || error.status === 403) {
                state.busy = false;
                $("clock-in").disabled = false;
                setStatus("setup-status", error.message, "error");
                return;
            }
            briefing = FALLBACK_BRIEFING;
            note = "The boss was unreachable, so a standby shift was loaded instead.";
        }

        if (runId !== state.runId) return;
        if (!briefing) {
            briefing = FALLBACK_BRIEFING;
            if (!note) note = "The boss's briefing could not be read, so a standby shift was loaded instead.";
        }

        state.company = briefing.company;
        state.bossName = briefing.bossName;
        state.bossTitle = briefing.bossTitle;
        state.welcome = briefing.welcome;
        state.tasks = briefing.tasks.slice(0, TASKS_PER_SHIFT);
        state.index = 0;
        state.entries = [];
        state.payTotal = 0;
        state.verdict = null;
        state.busy = false;
        $("clock-in").disabled = false;

        $("welcome-text").textContent = state.welcome;
        $("welcome-card").hidden = false;
        $("log-list").textContent = "";
        showStage("shift");
        openTask();
        if (note) setStatus("work-status", note);
    }

    function openTask() {
        const task = state.tasks[state.index];
        renderBadge();
        $("task-label").textContent = `Task ${state.index + 1} of ${TASKS_PER_SHIFT}`;
        $("task-title").textContent = task.title;
        $("task-brief").textContent = task.brief;

        $("answer").value = "";
        updateCount();
        $("answer-block").hidden = false;
        $("submit-work").disabled = false;
        $("review-card").hidden = true;
        setStatus("work-status", "");
        setStatus("review-status", "");
        $("answer").focus({ preventScroll: true });
    }

    function updateCount() {
        $("answer-count").textContent = `${$("answer").value.length} / ${MAX_ANSWER}`;
    }

    async function submitWork() {
        if (state.busy || state.stage !== "shift") return;
        setStatus("work-status", "");

        const answer = $("answer").value.trim();
        if (answer.length < MIN_ANSWER) {
            setStatus("work-status", "Write a real answer first — at least a few words.", "error");
            $("answer").focus();
            return;
        }
        if (answer.length > MAX_ANSWER) {
            setStatus("work-status", `Keep your answer under ${MAX_ANSWER} characters.`, "error");
            return;
        }

        const task = state.tasks[state.index];
        const entry = {
            title: task.title,
            brief: task.brief,
            answer,
            score: null,
            stamp: "",
            feedback: "",
            pay: 0,
            status: "grading",
        };
        state.entries.push(entry);
        state.busy = true;
        const runId = state.runId;
        $("submit-work").disabled = true;
        setStatus("work-status", "The boss is reading your work…");
        $("answer").readOnly = true;

        let review = null;
        let errorMessage = "";
        try {
            const raw = await callChat(reviewMessages(entry), 240, 0.5);
            if (runId !== state.runId) return;
            review = parseReview(raw);
            if (!review) errorMessage = "The boss's review could not be read. Try handing it in again.";
        } catch (error) {
            if (runId !== state.runId) return;
            errorMessage = error.message;
        }

        if (runId !== state.runId) return;
        state.busy = false;
        $("answer").readOnly = false;

        if (!review) {
            state.entries.pop();
            $("submit-work").disabled = false;
            setStatus("work-status", errorMessage, "error");
            return;
        }

        entry.score = review.score;
        entry.stamp = review.stamp;
        entry.feedback = review.feedback;
        entry.pay = review.pay;
        state.payTotal += review.pay;
        renderBadge();
        showReview(entry);
    }

    function showReview(entry) {
        $("answer-block").hidden = true;
        const card = $("review-card");
        card.hidden = false;
        card.dataset.stamp = entry.stamp === "approved" ? "ok" : entry.stamp === "on thin ice" ? "bad" : "warn";

        $("review-stamp").textContent = entry.stamp;
        $("review-mood").textContent =
            entry.stamp === "approved"
                ? "The boss nods slowly, which is the most praise it gives."
                : entry.stamp === "on thin ice"
                  ? "The boss stares at the wall for a moment."
                  : "The boss taps a pen it does not have.";
        $("review-score").textContent = String(entry.score);
        $("review-pay").textContent = `+${entry.pay} scrip`;
        $("review-feedback").textContent = entry.feedback;

        const last = state.index === state.tasks.length - 1;
        $("next-task").textContent = last ? "Get my performance review" : "Next task";
        $("next-task").disabled = false;
        renderBadge();
        $("next-task").focus({ preventScroll: true });
        setStatus("review-status", "");
    }

    // ---------- closing ----------

    async function nextTask() {
        if (state.busy) return;
        if (state.index < state.tasks.length - 1) {
            state.index += 1;
            openTask();
            $("task-card").scrollIntoView({ behavior: "smooth", block: "start" });
            return;
        }
        await finishShift();
    }

    async function finishShift() {
        if (state.busy) return;
        state.busy = true;
        const runId = state.runId;
        $("next-task").disabled = true;
        setStatus("review-status", "The boss is writing your performance review…");

        let verdict = null;
        let errorMessage = "";
        try {
            const raw = await callChat(closingMessages(), 260, 0.6);
            if (runId !== state.runId) return;
            verdict = parseVerdict(raw);
        } catch (error) {
            if (runId !== state.runId) return;
            if (error.status === 401 || error.status === 402 || error.status === 403) {
                state.busy = false;
                $("next-task").disabled = false;
                setStatus("review-status", error.message, "error");
                return;
            }
            errorMessage = error.message;
        }

        if (runId !== state.runId) return;
        state.busy = false;
        if (!verdict) verdict = fallbackVerdict();
        state.verdict = verdict;
        renderClosing();
        showStage("closing");
    }

    function renderClosing() {
        const avg = currentAverage();
        $("closing-company").textContent = `${state.company} · reviewed by ${state.bossName}, ${state.bossTitle}`;
        $("closing-title").textContent = `“${state.verdict.title}”`;
        $("closing-rank").textContent = rankFor(avg);
        $("closing-summary").textContent = state.verdict.summary;
        $("closing-advice").textContent = `Tip for next shift: ${state.verdict.advice}`;
        $("closing-count").textContent = String(state.entries.length);
        $("closing-avg").textContent = `${avg.toFixed(1)} / 10`;
        $("closing-pay").textContent = `${state.payTotal} scrip`;
        $("copy-note").textContent = "";

        const list = $("log-list");
        list.textContent = "";
        state.entries.forEach((e) => {
            const li = document.createElement("li");
            li.className = "log-item";

            const head = document.createElement("div");
            head.className = "log-head";
            const title = document.createElement("strong");
            title.textContent = e.title;
            const score = document.createElement("span");
            score.className = "log-score";
            score.dataset.stamp = e.stamp === "approved" ? "ok" : e.stamp === "on thin ice" ? "bad" : "warn";
            score.textContent = `${e.score}/10 · ${e.stamp} · +${e.pay} scrip`;
            head.append(title, score);

            const answer = document.createElement("p");
            answer.className = "log-answer";
            answer.textContent = `You: ${e.answer}`;

            const feedback = document.createElement("p");
            feedback.className = "log-feedback";
            feedback.textContent = `Boss: ${e.feedback}`;

            li.append(head, answer, feedback);
            list.append(li);
        });
    }

    // ---------- copy & reset ----------

    async function copyReview() {
        if (!state.verdict) return;
        const lines = [
            `# Performance review — ${state.workerName}`,
            "",
            `${state.company} · reviewed by ${state.bossName}, ${state.bossTitle}`,
            "",
            `Title: “${state.verdict.title}”`,
            `Official role: ${rankFor(currentAverage())}`,
            `Average score: ${currentAverage().toFixed(1)} / 10 · Total scrip: ${state.payTotal}`,
            "",
            state.verdict.summary,
            "",
            `Tip for next shift: ${state.verdict.advice}`,
            "",
            "## Shift log",
            "",
        ];
        state.entries.forEach((e, i) => {
            lines.push(
                `### ${i + 1}. ${e.title}`,
                `Task: ${e.brief}`,
                `Work: ${e.answer}`,
                `Score: ${e.score}/10 (${e.stamp}) · +${e.pay} scrip`,
                `Boss: ${e.feedback}`,
                "",
            );
        });
        const text = lines.join("\n");

        let ok = false;
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
                ok = true;
            }
        } catch {
            ok = false;
        }
        if (!ok) {
            try {
                const area = document.createElement("textarea");
                area.value = text;
                area.setAttribute("readonly", "");
                area.style.position = "fixed";
                area.style.top = "-1000px";
                area.style.opacity = "0";
                document.body.append(area);
                area.select();
                ok = document.execCommand("copy");
                area.remove();
            } catch {
                ok = false;
            }
        }
        $("copy-note").textContent = ok
            ? "Review copied to your clipboard."
            : "Could not copy automatically. Select the text and copy it.";
        window.setTimeout(() => {
            $("copy-note").textContent = "";
        }, 3000);
    }

    function workAnother() {
        state.runId += 1;
        state.busy = false;
        state.company = "";
        state.bossName = "";
        state.bossTitle = "";
        state.welcome = "";
        state.tasks = [];
        state.index = 0;
        state.entries = [];
        state.payTotal = 0;
        state.verdict = null;
        $("welcome-card").hidden = true;
        $("review-card").hidden = true;
        $("closing-title").textContent = "";
        $("log-list").textContent = "";
        $("clock-in").disabled = false;
        $("worker-name").value = state.workerName;
        showStage("setup");
        setStatus("setup-status", "Ready for a new shift. Clock in when you are.");
        $("clock-in").scrollIntoView({ behavior: "smooth", block: "center" });
    }

    // ---------- page wiring ----------

    function init() {
        $("clock-in").addEventListener("click", clockIn);
        $("submit-work").addEventListener("click", submitWork);
        $("next-task").addEventListener("click", nextTask);
        $("copy-review").addEventListener("click", copyReview);
        $("new-shift").addEventListener("click", workAnother);

        $("answer").addEventListener("input", updateCount);
        $("answer").addEventListener("keydown", (event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                event.preventDefault();
                submitWork();
            }
        });
        $("worker-name").addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                clockIn();
            }
        });

        updateCount();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
