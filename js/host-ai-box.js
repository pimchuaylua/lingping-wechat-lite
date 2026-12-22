/**
 * host-ai-box.js: "What are you curious about?" on host-claim.html and add-event.html.
 *
 *   const box = HostAiBox.mount(el, {
 *       page: "claim" | "add",
 *       category,                    // "discussion" | "language" | undefined (sent to the AI)
 *       language,                    // optional () => "Spanish" | undefined: the draft's language
 *       levels,                      // optional () => ["beginner", …]: that language's levels (simple language for beginners)
 *                                    // (none: the language of the idea)
 *       title, desc,                 // starting values of the box's own Title / Description
 *       descMax,                     // optional: Description maxlength (default 300)
 *       saved,                       // claim: box.snapshot() from sessionStorage, if any
 *                                    // add (Duplicate): { mode: "B", copied: true, title, desc, qs }
 *       questionsOnly,               // edit-event, a session that already has a topic: the box only
 *                                    // handles the questions; the page keeps its own Title / Description
 *       ideaSeed,                    // questionsOnly: () => the session's title + description. Help me prepare
 *                                    // sends it straight away (no idea step); empty → the idea step
 *       onDraft,                     // questionsOnly: (title, description) from the AI, for the page's own fields
 *       onChange                     // called after anything the host types or gets back
 *   });
 *   box.questions()   → string[] to send, or undefined (A; C / D unless they wrote their own on claim)
 *   box.title(), box.desc()          what's in the box's Title / Description
 *   box.requireTitle(message)        state A without a title → state C + inline error
 *   box.requireDesc(message)         same for the description (required)
 *
 * The page hides its own Title / Description while the box is there: they live in the box
 * (B, C, D), so nothing shows twice.
 *   box.snapshot()                   claim: what to keep while they move between dates
 *
 * States: A idea · B questions · C their own (also the start in HK / China / Macau) · D unused.
 * GET /host-topics → { aiStatus: on | off | region, topics[] } picks the first state.
 * POST /ai/session-draft is called at most once per form, never retried on its own.
 * AI text only ever goes in with .value / .textContent.
 */
(function () {
    // Two-language drafts: title "thai (english)", description in two paragraphs,
    // questions up to three lines (session language, pronunciation, English). Same limits as the server.
    const IDEA_MIN = 2, IDEA_MAX = 1000, TITLE_MAX = 200, DESC_MAX = 700, Q_MAX = 700;
    const COOLDOWN_MS = 5000;
    const SLOW_MS = 8000; // then "Still preparing…"
    const TIMEOUT_MS = 30000;

    function tr(key, en, vars) {
        let s = typeof t === "function" && typeof TRANSLATIONS !== "undefined" && TRANSLATIONS[key] ? t(key) : "";
        if (!s || s === key) s = en;
        return String(s).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? vars[k] : m));
    }
    function esc(v) {
        return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }
    const ERR = {
        AI_UNAVAILABLE: () => tr("habErrUnavailable", "We couldn't prepare this right now. Try again, or prepare your own."),
        AI_BUSY: () => tr("habErrBusy", "Still preparing. Please wait a moment."),
        AI_LIMIT: () => tr("habErrLimit", "AI help has reached today's limit. You can still prepare your own."),
        IDEA_BLOCKED: () => tr("habErrBlocked", "This topic isn't a fit for Lingping. Try another one?")
    };
    const SWAP = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 12a9 9 0 0 0-15-6.7L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 15 6.7l3-2.7"/><path d="M16 16h5v5"/></svg>`;
    const INFO = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>`;

    // Testing only: ?aiRegion=hk (or cn, mo) on localhost acts as if the server said
    // "region", so you can see what Hong Kong / China / Macau hosts get. Ignored anywhere else.
    function testRegionOverride() {
        try {
            if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return false;
            return ["hk", "cn", "mo"].includes(String(new URLSearchParams(location.search).get("aiRegion") || "").toLowerCase());
        } catch (e) { return false; }
    }

    async function getTopics() {
        const { BASE_URL, API_KEY } = window.CONFIG;
        const res = await fetch(`${BASE_URL}/host-topics`, { headers: { "X-API-KEY": API_KEY }, cache: "no-store" });
        if (!res.ok) throw new Error(`host-topics ${res.status}`);
        const data = (await res.json())?.data || {};
        const aiStatus = testRegionOverride() && data.aiStatus === "on" ? "region" : (data.aiStatus || "off");
        if (aiStatus !== data.aiStatus) console.info("[host-ai-box] ?aiRegion test switch: acting as region");
        return { aiStatus, topics: Array.isArray(data.topics) ? data.topics.slice(0, 6) : [] };
    }

    // `language` (e.g. "Spanish") is what the draft is written in; without it, the idea's language.
    // levels: the session language's levels (codes); Beginner / Upper Beginner → simple language (A1–A2).
    async function getDraft(idea, category, language, levels) {
        const { BASE_URL, API_KEY } = window.CONFIG;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
        try {
            const res = await fetch(`${BASE_URL}/ai/session-draft`, {
                method: "POST",
                headers: { "Content-Type": "application/json", "X-API-KEY": API_KEY },
                body: JSON.stringify({ userId: localStorage.getItem("userId"), idea, ...(category ? { category } : {}), ...(language ? { language: String(language).slice(0, 40) } : {}), ...(Array.isArray(levels) && levels.length ? { levels } : {}) }),
                signal: ctrl.signal
            });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw { code: body.code || body.result?.error || "AI_UNAVAILABLE" };
            const d = body.data || {};
            if (!Array.isArray(d.questions) || !d.questions.length) throw { code: "AI_UNAVAILABLE" };
            return d;
        } catch (e) {
            throw { code: e && typeof e.code === "string" ? e.code : "AI_UNAVAILABLE" };
        } finally {
            clearTimeout(timer);
        }
    }

    function autoGrow(el) {
        el.style.height = "auto";
        el.style.height = `${el.scrollHeight}px`;
    }

    // The idea box: tall enough for the whole placeholder, and grows with longer text.
    function fitIdea(ta) {
        if (!ta || !ta.offsetWidth) return;
        if (ta._phW !== ta.offsetWidth) { // measure the placeholder once per width
            const v = ta.value;
            ta.value = ta.placeholder;
            ta.style.height = "auto";
            ta._phH = ta.scrollHeight;
            ta.value = v;
            ta._phW = ta.offsetWidth;
        }
        ta.style.height = "auto";
        const border = ta.offsetHeight - ta.clientHeight; // height includes the border
        ta.style.height = `${Math.max(ta._phH, ta.scrollHeight) + border}px`;
    }

    window.addEventListener("resize", () => document.querySelectorAll("#habIdea").forEach(fitIdea));

    function mount(el, opts = {}) {
        const page = opts.page === "add" ? "add" : "claim";
        const descMax = opts.descMax || DESC_MAX;
        const qOnly = !!opts.questionsOnly;
        const MAX_QS = 5;
        const saved = opts.saved || {};
        const S = {
            mode: null,                          // A | B | C | D | null (no box)
            aiOn: false,                         // C shows "Help me prepare" only when the AI is on
            topics: [],
            idea: saved.idea || "",
            title: saved.title ?? opts.title ?? "",
            desc: saved.desc ?? opts.desc ?? "",
            qs: Array.isArray(saved.qs) ? saved.qs : [],    // [{ text, spare, side, edits: { text, spare } }]
            // C / D: their own questions (optional), 3 boxes, up to 5 ("+ Add a question").
            ownQs: Array.from({ length: Math.min(MAX_QS, Math.max(3, (saved.ownQs || []).length)) }, (_, i) => String((saved.ownQs || [])[i] || "")),
            preparing: false,
            token: 0,                            // bumps on "No thanks", so a late reply is ignored
            cooldownUntil: 0,
            limitHit: false,
            error: "",
            titleError: "",
            descError: ""
        };
        const changed = () => { try { opts.onChange && opts.onChange(); } catch (e) { } };

        el.classList.add("hab");
        el.hidden = true;

        /* ---------- rendering ---------- */

        function titleFieldHtml(required) {
            return `
                <div class="hab-field">
                    <label class="hab-label" for="topic">${esc(tr("habSessionTitle", "Session title"))}</label>
                    <input class="hab-input" id="topic" name="topic" type="text" maxlength="${TITLE_MAX}" autocomplete="off"
                        ${required ? "required" : ""} aria-describedby="topicError"
                        placeholder="${esc(tr("habTitlePlaceholder", "Street food stories"))}">
                    <p class="hc-error hab-error" id="topicError"${S.titleError ? "" : " hidden"}>${esc(S.titleError)}</p>
                </div>`;
        }

        // claim: the session's description (B, and C / D when they prepare on their own).
        function descFieldHtml() {
            return `
                <div class="hab-field">
                    <label class="hab-label" for="desc">${esc(tr("habDescription", "Description"))}</label>
                    <p class="hab-sub hab-desc-hint" id="habDescHint"${S.aiOn ? "" : " hidden"}>${esc(tr("eeDescHintAi", "Share with us a general idea of what you want to discuss, we'll prepare you a set of questions!"))}</p>
                    <textarea class="hab-textarea" id="desc" name="desc" rows="4" maxlength="${descMax}" required
                        aria-describedby="habDescHint descError" aria-invalid="${S.descError ? "true" : "false"}"
                        placeholder="${esc(tr("eeDescPlaceholderFood", "I'm curious about the foods from your hometown, what you grew up eating, which dishes you can only find in your hometown and nowhere else that does them better, and how the food you grew up with has shaped your food preferences."))}"></textarea>
                    <p class="hc-error hab-error" id="descError"${S.descError ? "" : " hidden"}>${esc(S.descError)}</p>
                </div>`;
        }

        // C / D (claim and add-event): up to 3 questions of their own, optional. Placeholders show the idea.
        function ownQuestionsHtml() {
            const ph = [
                tr("habOwnQ1", "What's your hometown like?"),
                tr("habOwnQ2", "How has it shaped who you are?"),
                tr("habOwnQ3", "Where do you live now? How is it different from your hometown?")
            ];
            return `
                <fieldset class="hab-field hab-own">
                    <legend class="hab-label hab-legend">${esc(tr("habQuestions", "Questions to explore"))} <span class="hab-opt">${esc(tr("hsOptional", "(optional)"))}</span>${qOnly ? clearBtnHtml() : ""}</legend>
                    <ol class="hab-own-list">
                        ${S.ownQs.map((_, i) => `
                        <li class="hab-own-q">
                            <span class="hab-qn" aria-hidden="true">${i + 1}</span>
                            <textarea class="hab-input hab-own-text" rows="1" maxlength="${Q_MAX}" data-own="${i}"
                                aria-label="${esc(tr("habQuestionN", "Question {n}", { n: i + 1 }))}" placeholder="${esc(ph[i] || "")}"></textarea>
                        </li>`).join("")}
                    </ol>
                    ${S.ownQs.length < MAX_QS ? `<button type="button" class="hab-textbtn hab-add-q" id="habAddQ">${esc(tr("habAddQuestion", "+ Add a question"))}</button>` : ""}
                </fieldset>`;
        }

        // questionsOnly (edit-event): empty the questions, back to three empty boxes.
        function clearBtnHtml() {
            return `<button type="button" class="hab-clear" id="habClearQs" aria-label="${esc(tr("habClearQuestions", "Clear questions"))}">${esc(tr("habClear", "Clear"))}</button>`;
        }

        function helpButtonHtml(disabled, describedBy) {
            return `<button type="button" class="hab-btn" id="habPrepare"${disabled ? " disabled" : ""}${describedBy ? ` aria-describedby="${describedBy}"` : ""}>${S.preparing ? busyLabelHtml() : esc(tr("habHelp", "Help me prepare"))}</button>`;
        }

        // While the AI works (it can take up to 30 s): a spinner, and the button keeps its colour.
        function busyLabelHtml() {
            return `<span class="hab-spinner" aria-hidden="true"></span><span>${esc(tr("habPreparingGood", "Preparing a good conversation…"))}</span>`;
        }

        function render(focus) {
            if (!S.mode) { el.hidden = true; el.innerHTML = ""; return; }
            el.hidden = false;
            el.dataset.state = S.mode;
            let html = "";

            if (S.mode === "A") {
                const chips = S.topics.length ? `
                    <p class="hab-chips-h" id="habTopicsH">${esc(tr("habTopicsWeek", "Or start with a topic this week"))}</p>
                    <div class="hab-chips" role="group" aria-labelledby="habTopicsH">
                        ${S.topics.map((t, i) => `<button type="button" class="hab-chip" data-topic="${i}"></button>`).join("")}
                    </div>` : "";
                // The heading is the textarea's label.
                html = `
                    <h2 class="hab-h" id="habHeading" tabindex="-1"><label for="habIdea">${esc(tr("habCurious", "What are you curious about?"))}</label></h2>
                    <p class="hab-sub" id="habIdeaHint">${esc(tr("habShareIdea", "Share what you're curious about, even if it's just a rough idea. We'll help you turn it into a great conversation."))}</p>
                    <textarea class="hab-textarea hab-idea" id="habIdea" rows="6" maxlength="${IDEA_MAX}" aria-describedby="habIdeaHint"
                        placeholder="${esc(tr("habIdeaPh", "I'm curious about the foods from your hometown, what you grew up eating, which dishes you can only find in your hometown and nowhere else that does them better, which foods from your country are overrated by foreigners, and how the food you grew up with has shaped your food preferences."))}"></textarea>
                    ${chips}
                    <div class="hab-actions">
                        ${helpButtonHtml(true)}
                        <button type="button" class="hab-textbtn hab-own-btn" id="habNoThanks">${esc(tr("habOwnBtn", "I'll prepare my own"))}</button>
                    </div>
                    <p class="hab-msg" id="habMsg" aria-live="polite"></p>`;
            } else if (S.mode === "B") {
                html = `
                    ${qOnly ? "" : titleFieldHtml(true) + descFieldHtml()}
                    <div class="hab-h-row"><h2 class="hab-h${qOnly ? "" : " hab-h--mid"}" id="habHeading" tabindex="-1">${esc(tr("habQuestions", "Questions to explore"))}</h2>${qOnly ? clearBtnHtml() : ""}</div>
                    <p class="hab-sub">${esc(tr("habQuestionsText", "These are some questions we'll explore. Feel free to go with the flow too!"))}</p>
                    <ol class="hab-qs">
                        ${S.qs.map((q, i) => `
                        <li class="hab-q">
                            <span class="hab-qn" aria-hidden="true">${i + 1}</span>
                            <textarea class="hab-qtext" rows="1" maxlength="${Q_MAX}" data-q="${i}" aria-label="${esc(tr("habQuestionN", "Question {n}", { n: i + 1 }))}"></textarea>
                            ${q.spare && q.spare !== q.text ? `<button type="button" class="hab-swap" data-swap="${i}" aria-label="${esc(tr("habSwapN", "Swap question {n}", { n: i + 1 }))}">${SWAP}</button>` : ""}
                        </li>`).join("")}
                    </ol>
                    <div class="hab-reset-row">
                        <button type="button" class="hab-textbtn" id="habReset">${esc(tr("habStartOver", "Start over"))}</button>
                    </div>`;
            } else if (S.mode === "C" && qOnly) {
                // A session with its title / description: Help me prepare uses them, no idea step.
                html = `
                    ${ownQuestionsHtml()}
                    <div class="hab-qprep" id="habOwnRow"${S.aiOn ? "" : " hidden"}>
                        <p class="hab-qprep-note">${esc(tr("habFromTitleDesc", "We'll use your title and description to suggest a new title, description and questions."))}</p>
                        ${helpButtonHtml(false)}
                        <p class="hab-msg" id="habMsg" aria-live="polite"></p>
                    </div>`;
            } else if (S.mode === "C") {
                html = `
                    ${titleFieldHtml(true) + descFieldHtml() + ownQuestionsHtml()}
                    <div class="hab-own-row" id="habOwnRow"${S.aiOn ? "" : " hidden"}>
                        <span>${esc(tr("habPreparingOwn", "You're preparing your own."))}</span>
                        <button type="button" class="hab-textbtn" id="habBack"${S.aiOn ? "" : " hidden"}>${esc(tr("habHelp", "Help me prepare"))}</button>
                    </div>`;
            } else if (S.mode === "D") {
                html = `
                    ${titleFieldHtml(true) + descFieldHtml() + ownQuestionsHtml()}
                    <button type="button" class="hab-btn" disabled aria-describedby="habRegion">${esc(tr("habHelp", "Help me prepare"))}</button>
                    <p class="hab-region" id="habRegion">${INFO}<span>${esc(tr("habRegion", "This feature is not available in your country or region. You can still prepare your own questions."))}</span></p>`;
            }
            el.innerHTML = html;
            fill();
            wire();
            if (focus === "heading") document.getElementById("habHeading")?.focus();
            if (focus) document.getElementById(focus)?.focus();
        }

        // Every value the host or the AI wrote goes in here, never through innerHTML.
        function fill() {
            el.querySelectorAll("[data-topic]").forEach(b => { b.textContent = S.topics[+b.dataset.topic]; });
            const idea = el.querySelector("#habIdea");
            if (idea) { idea.value = S.idea; requestAnimationFrame(() => fitIdea(idea)); }
            const topic = el.querySelector("#topic");
            if (topic) topic.value = S.title;
            const desc = el.querySelector("#desc");
            if (desc) { desc.value = S.desc; requestAnimationFrame(() => autoGrow(desc)); }
            el.querySelectorAll("[data-own]").forEach(ta => { ta.value = S.ownQs[+ta.dataset.own]; requestAnimationFrame(() => autoGrow(ta)); });
            el.querySelectorAll("[data-q]").forEach(ta => { ta.value = shown(S.qs[+ta.dataset.q]); requestAnimationFrame(() => autoGrow(ta)); });
            refreshButton();
        }

        function shown(q) {
            const v = q.edits[q.side];
            return v != null ? v : q[q.side];
        }

        function cooling() { return Date.now() < S.cooldownUntil; }

        function refreshButton() {
            const btn = el.querySelector("#habPrepare");
            const direct = qOnly && S.mode === "C";
            if (!btn || !(S.mode === "A" || direct)) return;
            btn.disabled = S.preparing || S.limitHit || cooling() || (!direct && S.idea.trim().length < IDEA_MIN);
            btn.setAttribute("aria-busy", String(S.preparing));
            btn.classList.toggle("hab-btn--busy", S.preparing);
            if (S.preparing) { if (!btn.querySelector(".hab-spinner")) btn.innerHTML = busyLabelHtml(); }
            else btn.textContent = tr("habHelp", "Help me prepare");
            const msg = el.querySelector("#habMsg");
            if (msg) {
                // Said once for screen readers; after 8 s, a line that it's still working.
                msg.textContent = S.preparing
                    ? (S.slow ? tr("habStillPreparing", "Still preparing. This can take up to 30 seconds.") : tr("habPreparingGood", "Preparing a good conversation…"))
                    : S.error;
                msg.classList.toggle("hab-msg--error", !S.preparing && !!S.error);
                msg.classList.toggle("hab-msg--quiet", S.preparing && !S.slow);
            }
        }

        function wire() {
            const idea = el.querySelector("#habIdea");
            idea?.addEventListener("input", () => { S.idea = idea.value; fitIdea(idea); refreshButton(); changed(); });
            idea?.addEventListener("keydown", e => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); prepare(); }
            });
            el.querySelectorAll("[data-topic]").forEach(b => b.addEventListener("click", () => {
                S.idea = S.topics[+b.dataset.topic];
                idea.value = S.idea;
                fitIdea(idea);
                idea.focus();
                refreshButton();
                changed();
            }));
            el.querySelector("#habPrepare")?.addEventListener("click", prepare);
            el.querySelector("#habNoThanks")?.addEventListener("click", () => {
                S.token++; // a reply still on its way is ignored
                S.error = "";
                go("C", "topic");
            });
            el.querySelector("#habBack")?.addEventListener("click", () => {
                // questionsOnly: start the idea from the session (e.g. its title), editable.
                if (qOnly && !S.idea.trim() && typeof opts.ideaSeed === "function") {
                    try { S.idea = String(opts.ideaSeed() || "").slice(0, IDEA_MAX); } catch (e) { }
                }
                go("A", "habIdea");
            });
            el.querySelector("#habClearQs")?.addEventListener("click", e => {
                e.preventDefault();
                S.token++; // a reply still on its way is ignored
                S.qs = []; S.ownQs = ["", "", ""];
                go("C");
                el.querySelector('[data-own="0"]')?.focus();
                changed();
            });
            el.querySelector("#habAddQ")?.addEventListener("click", () => {
                if (S.ownQs.length >= MAX_QS) return;
                S.ownQs.push("");
                const n = S.ownQs.length - 1;
                render();
                el.querySelector(`[data-own="${n}"]`)?.focus();
                changed();
            });
            // Don't like it: back to "What are you curious about?" with everything cleared.
            el.querySelector("#habReset")?.addEventListener("click", () => {
                if (!window.confirm(tr("habStartOverConfirm", "Start over? This clears the title, description and questions."))) return;
                S.token++; // a reply still on its way is ignored
                S.idea = ""; S.qs = []; S.ownQs = ["", "", ""];
                if (!qOnly) { S.title = ""; S.desc = ""; } // questionsOnly: the page's own title / description stay
                S.error = ""; S.titleError = ""; S.descError = "";
                // questionsOnly: back to the question boxes, where Help me prepare is.
                if (qOnly) { go("C"); el.querySelector('[data-own="0"]')?.focus(); }
                else go("A", "habIdea");
                changed();
            });

            const topic = el.querySelector("#topic");
            topic?.addEventListener("input", () => {
                S.title = topic.value;
                if (S.titleError && topic.value.trim()) setTitleError("");
                changed();
            });
            const desc = el.querySelector("#desc");
            desc?.addEventListener("input", () => {
                S.desc = desc.value;
                autoGrow(desc);
                if (S.descError && desc.value.trim()) setDescError("");
                changed();
            });


            el.querySelectorAll("[data-own]").forEach(ta => ta.addEventListener("input", () => {
                S.ownQs[+ta.dataset.own] = ta.value;
                autoGrow(ta);
                changed();
            }));
            el.querySelectorAll("[data-q]").forEach(ta => ta.addEventListener("input", () => {
                const q = S.qs[+ta.dataset.q];
                q.edits[q.side] = ta.value;
                autoGrow(ta);
                changed();
            }));
            el.querySelectorAll("[data-swap]").forEach(b => b.addEventListener("click", () => {
                const q = S.qs[+b.dataset.swap];
                q.side = q.side === "text" ? "spare" : "text";
                const ta = el.querySelector(`[data-q="${b.dataset.swap}"]`);
                ta.value = shown(q);
                autoGrow(ta);
                changed();
            }));
        }

        function go(mode, focus) {
            S.mode = mode;
            render(focus);
            changed();
        }

        function setTitleError(message) {
            S.titleError = message;
            const p = el.querySelector("#topicError");
            const input = el.querySelector("#topic");
            if (p) { p.textContent = message; p.hidden = !message; }
            if (input) input.setAttribute("aria-invalid", message ? "true" : "false");
        }

        function setDescError(message) {
            S.descError = message;
            const p = el.querySelector("#descError");
            const input = el.querySelector("#desc");
            if (p) { p.textContent = message; p.hidden = !message; }
            if (input) input.setAttribute("aria-invalid", message ? "true" : "false");
        }

        /* ---------- the one AI call ---------- */

        // questionsOnly: the session's title + description, as the idea.
        function seedIdea() {
            if (typeof opts.ideaSeed !== "function") return "";
            try { return String(opts.ideaSeed() || "").trim().slice(0, IDEA_MAX); } catch (e) { return ""; }
        }

        async function prepare() {
            if (S.preparing) return; // set before the request: fast taps send one
            const direct = qOnly && S.mode === "C";
            if ((S.mode !== "A" && !direct) || S.limitHit || cooling()) return;
            const idea = direct ? seedIdea() : S.idea.trim();
            if (direct && idea.length < IDEA_MIN) { go("A", "habIdea"); return; } // no title / description yet
            if (idea.length < IDEA_MIN) return;
            S.preparing = true;
            S.slow = false;
            S.error = "";
            clearTimeout(S.slowTimer);
            S.slowTimer = setTimeout(() => { if (S.preparing) { S.slow = true; refreshButton(); } }, SLOW_MS);
            refreshButton();
            const token = S.token;
            if (window.Analytics?.track) try { Analytics.track("host_ai_prepare", { page }); } catch (e) { }
            try {
                let language;
                try { language = typeof opts.language === "function" ? opts.language() : opts.language; } catch (e) { }
                let levels;
                try { levels = typeof opts.levels === "function" ? opts.levels() : opts.levels; } catch (e) { }
                const d = await getDraft(idea, opts.category, language, levels);
                S.preparing = false; S.slow = false; clearTimeout(S.slowTimer);
                if (token !== S.token) { refreshButton(); return; } // they chose "No thanks" meanwhile
                applyDraft(d);
            } catch (e) {
                S.preparing = false; S.slow = false; clearTimeout(S.slowTimer);
                if (token !== S.token) { refreshButton(); return; }
                const code = e.code;
                if (code === "AI_REGION") return go("D");
                if (code === "AI_LIMIT") S.limitHit = true;
                S.error = (ERR[code] || ERR.AI_UNAVAILABLE)();
                // The backend refuses another try within 5 s.
                S.cooldownUntil = Date.now() + COOLDOWN_MS;
                setTimeout(refreshButton, COOLDOWN_MS + 50);
                refreshButton();
            }
        }

        function applyDraft(d) {
            const clip = (v, n) => String(v ?? "").trim().slice(0, n);
            S.qs = d.questions.slice(0, 5).map(q => ({
                text: clip(q?.text, Q_MAX), spare: clip(q?.spare || q?.text, Q_MAX), side: "text", edits: { text: null, spare: null }
            }));
            // A title the host typed stays; the description always becomes the AI's.
            const desc = clip(d.description, descMax);
            if (!qOnly) {
                if (!S.title.trim()) S.title = clip(d.title, TITLE_MAX);
                if (desc) S.desc = desc;
            } else if (typeof opts.onDraft === "function") {
                // questionsOnly: the page's own Title / Description take the AI's too.
                try { opts.onDraft(clip(d.title, TITLE_MAX), desc); } catch (e) { console.error(e); }
            }
            go("B", "heading");
        }

        /* ---------- start ---------- */

        const api = {
            questions() {
                // Their own questions (C / D). questionsOnly: also on the idea step, so the saved
                // ones aren't dropped if they look at AI help and save without using it.
                if (S.mode === "C" || S.mode === "D" || (qOnly && S.mode === "A")) {
                    const own = S.ownQs.map(q => q.trim()).filter(Boolean).map(q => q.slice(0, Q_MAX));
                    return own.length ? own : undefined;
                }
                if (S.mode !== "B") return undefined;
                const list = S.qs.map(q => shown(q).trim()).filter(Boolean).map(q => q.slice(0, Q_MAX));
                return list.length ? list : undefined;
            },
            title() { return S.title; },
            // What's in the box's Description (B, C, D). In A there's no field yet.
            desc() { return S.mode === "B" || S.mode === "C" || S.mode === "D" ? S.desc : (opts.desc || ""); },
            mode() { return S.mode; },
            // claim: state A with no title → state C with "Add a session title".
            requireTitle(message) {
                if (S.mode === "A") {
                    S.token++;
                    S.titleError = message;
                    go("C", "topic");
                    return el.querySelector("#topic");
                }
                setTitleError(message);
                return el.querySelector("#topic");
            },
            setTitleError,
            // claim: no description → state C (from A) with the error under Description.
            requireDesc(message) {
                if (S.mode === "A") {
                    S.token++;
                    S.descError = message;
                    go("C", "desc");
                    return el.querySelector("#desc");
                }
                setDescError(message);
                return el.querySelector("#desc");
            },
            setDescError,
            snapshot() {
                return { mode: S.mode, idea: S.idea, title: S.title, desc: S.desc, qs: S.mode === "B" ? S.qs : [], ownQs: S.ownQs };
            }
        };

        // Questions they already got stay, whatever /host-topics says now (no second call).
        if (saved.mode === "B" && S.qs.length) {
            S.mode = "B";
            render();
            getTopics().then(r => { S.aiOn = r.aiStatus === "on"; }).catch(() => { });
            return api;
        }

        // While /host-topics loads, the claim page still needs somewhere to type a title.
        S.mode = "C"; render();

        getTopics().then(r => {
            S.aiOn = r.aiStatus === "on";
            S.topics = r.topics;
            // Hong Kong / China / Macau (the server's AI_BLOCKED_COUNTRIES): straight to
            // "prepare on my own", no AI button. Everywhere else starts with the AI (A).
            if (r.aiStatus === "region") return "C";
            if (r.aiStatus === "on") return saved.mode === "C" || qOnly ? "C" : "A";
            return "C"; // AI off: they prepare on their own, in the box
        }).catch(err => {
            console.error(err);
            S.aiOn = false;
            return "C";
        }).then(next => {
            // Someone already typing a title while this loaded: leave them in "their own".
            const typing = S.mode === "C" && (S.title.trim() || S.desc.trim()) && el.contains(document.activeElement);
            if (typing) next = "C";
            if (next === S.mode) { // still C: just show or hide the link, keep their caret
                const back = el.querySelector("#habBack");
                if (back) back.hidden = !S.aiOn;
                const row = el.querySelector("#habOwnRow");
                if (row) row.hidden = !S.aiOn;
                const hint = el.querySelector("#habDescHint");
                if (hint) hint.hidden = !S.aiOn;
                return;
            }
            S.mode = next;
            render();
            changed();
        });

        return api;
    }

    // The AI's session language as its English name ("Thai"): the first non-English
    // language; only English → "English"; none → undefined (the language of the idea).
    function sessionLanguage(codes, options) {
        const list = [...new Set((codes || []).filter(Boolean))];
        if (!list.length) return undefined;
        const code = list.find(c => c !== "en") || "en";
        const fromOptions = (options?.languages || []).find(l => l.value === code)?.label;
        const NAMES = { en: "English", th: "Thai", zh: "Chinese", yue: "Cantonese", ja: "Japanese", es: "Spanish", fr: "French", ru: "Russian", it: "Italian", de: "German", ko: "Korean" };
        return NAMES[code] || fromOptions || code;
    }

    // The levels of the AI's session language: the first non-English language's, or English's.
    // pairs: a session's languages, [{ language, proficiencyLevel }] (from the database).
    function sessionLevels(pairs) {
        const list = (pairs || []).filter(p => p && p.language);
        const code = list.map(p => p.language).find(c => c !== "en") || (list.length ? "en" : null);
        if (!code) return undefined;
        const levels = [...new Set(list.filter(p => p.language === code).map(p => p.proficiencyLevel).filter(Boolean))];
        return levels.length ? levels : undefined;
    }

    window.HostAiBox = { mount, sessionLanguage, sessionLevels };
})();
