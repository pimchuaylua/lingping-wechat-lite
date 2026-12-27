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
 *       style,                       // the session's saved conversationStyle, with its questions (Duplicate, edit-event)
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
 *   box.style()       → "open" | "guided" for those questions, or undefined (their own questions, or none)
 *   box.title(), box.desc()          what's in the box's Title / Description
 *   box.requireTitle(message)        state A without a title → state C + inline error
 *   box.requireDesc(message)         same for the description (required)
 *
 * The page hides its own Title / Description while the box is there: they live in the box
 * (B, C, D), so nothing shows twice.
 *   box.needsChoice()                still on the idea, AI on: the page's Host button is outlined
 *   box.checkBeforeHost(button)      → Promise "go" | "stop". Call it before the page's own checks: on the
 *                                    idea step it asks once if they want guiding questions (never saves anything)
 *   box.descTooLong()                message when the description is over the limit, or ""
 *   box.snapshot()                   claim: what to keep while they move between dates
 *
 * States: A idea · B questions · C their own (also the start in HK / China / Macau) · D unused.
 * GET /host-topics → { aiStatus: on | off | region, topics[] } picks the first state.
 * POST /ai/session-draft is called at most once per form, never retried on its own (only a 400
 * is, without `style`: a server that doesn't know the field yet. It's refused before the AI is asked).
 * Conversation style, picked on the idea step and remembered per member on this device:
 *   open    5 big questions, each with a Swap
 *   guided  10 shorter ones, each with a × (at least 2 stay)
 * AI text only ever goes in with .value / .textContent.
 */
(function () {
    // Two-language drafts: title "thai (english)", description in two paragraphs,
    // questions up to three lines (session language, pronunciation, English). Same limits as the server.
    const IDEA_MIN = 2, IDEA_MAX = 500, SEED_MAX = 1000, TITLE_MAX = 200, DESC_MAX = 700, Q_MAX = 700;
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
    const REMOVE = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18"/></svg>`;
    const SWAP = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 12a9 9 0 0 0-15-6.7L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 15 6.7l3-2.7"/><path d="M16 16h5v5"/></svg>`;
    const INFO = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>`;

    /* ---------- conversation style ---------- */

    const STYLES = ["open", "guided"];
    const MAX_BY_STYLE = { open: 5, guided: 10 };
    const MIN_QS = 2; // the last two can't be removed
    const styleOf = v => (STYLES.includes(v) ? v : null);
    const styleKey = () => `lingpingConversationStyle:${localStorage.getItem("userId")}`;
    function rememberedStyle() {
        try { return styleOf(localStorage.getItem(styleKey())) || "open"; } catch (e) { return "open"; }
    }
    function rememberStyle(style) {
        try { localStorage.setItem(styleKey(), style); } catch (e) { /* storage blocked */ }
    }
    // The line under "Questions to explore", here and on the event page. No style = open.
    function styleIntro(style) {
        return style === "guided"
            ? tr("csGuidedText", "We'll go through these together, one by one. Everyone gets a chance to share!")
            : tr("evQuestionsText", "These are some guiding questions for us to explore, but don't be afraid to let the conversation flow naturally!");
    }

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
    // → the draft, with the style its questions are in (null: the server doesn't know styles yet).
    async function getDraft(idea, category, language, levels, style) {
        const { BASE_URL, API_KEY } = window.CONFIG;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
        try {
            const send = withStyle => fetch(`${BASE_URL}/ai/session-draft`, {
                method: "POST",
                headers: { "Content-Type": "application/json", "X-API-KEY": API_KEY },
                body: JSON.stringify({ userId: localStorage.getItem("userId"), idea, ...(category ? { category } : {}), ...(language ? { language: String(language).slice(0, 40) } : {}), ...(Array.isArray(levels) && levels.length ? { levels } : {}), ...(withStyle ? { style } : {}) }),
                signal: ctrl.signal
            });
            let res = await send(true), sent = style;
            if (res.status === 400) { res = await send(false); sent = null; }
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw { code: body.code || body.result?.error || "AI_UNAVAILABLE" };
            const d = body.data || {};
            if (!Array.isArray(d.questions) || !d.questions.length) throw { code: "AI_UNAVAILABLE" };
            return { ...d, style: sent };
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

    // The idea box: 3 rows (Description in "their own": 4), grows with the text up to 7, then scrolls inside.
    const IDEA_ROWS = 3, DESC_ROWS = 4, IDEA_ROWS_MAX = 7;
    function fitIdea(ta) {
        if (!ta || !ta.offsetWidth) return;
        const cs = getComputedStyle(ta);
        const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
        const row = parseFloat(cs.lineHeight) || 23;
        const border = ta.offsetHeight - ta.clientHeight; // height includes the border
        ta.style.height = "0px";
        const text = ta.scrollHeight;
        const max = Math.ceil(row * IDEA_ROWS_MAX + pad);
        ta.style.height = `${Math.min(max, Math.max(Math.ceil(row * (ta.id === "desc" ? DESC_ROWS : IDEA_ROWS) + pad), text)) + border}px`;
        ta.style.overflowY = text > max ? "auto" : "hidden";
    }

    // Description: in "their own" step it looks and grows like the idea box.
    const growDesc = ta => (ta.classList.contains("hab-idea") ? fitIdea(ta) : autoGrow(ta));

    // Phone keyboard: keep the idea box and its button above it, when both fit.
    function revealIdea(ta, btn) {
        const vv = window.visualViewport;
        if (!vv || !btn || document.activeElement !== ta) return;
        const bar = document.querySelector(".book-bar")?.getBoundingClientRect();
        let bottom = vv.offsetTop + vv.height;
        if (bar && bar.height && bar.top > vv.offsetTop && bar.top < bottom) bottom = bar.top;
        const top = ta.getBoundingClientRect().top - vv.offsetTop - 8;
        const over = btn.getBoundingClientRect().bottom + 12 - bottom;
        if (over > 0 && over <= top) window.scrollBy({ top: over, behavior: "smooth" });
    }

    /* ---------- the popup before hosting ---------- */

    const ASK_ICON = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></svg>`;
    let askOpen = false;

    // → "get" | "skip" | null (Esc or the backdrop: focus goes back to `trigger`).
    function askForQuestions(trigger) {
        if (askOpen) return Promise.resolve(null);
        askOpen = true;
        return new Promise(resolve => {
            const wrap = document.createElement("div");
            wrap.className = "hab-ask-wrap";
            wrap.innerHTML = `
                <div class="hab-ask" role="dialog" aria-modal="true" aria-labelledby="habAskTitle" aria-describedby="habAskText">
                    <span class="hab-ask-icon">${ASK_ICON}</span>
                    <h2 class="hab-ask-title" id="habAskTitle">${esc(tr("habAskTitle", "Make your conversation more engaging"))}</h2>
                    <p class="hab-ask-text" id="habAskText">${esc(tr("habAskText", "Guiding questions help everyone join in, share experiences, and explore the topic more deeply."))}</p>
                    <button type="button" class="hab-btn hab-ask-get" data-ask="get">${esc(tr("habAskGet", "Prepare guiding questions"))}</button>
                    <button type="button" class="hab-textbtn hab-ask-skip" data-ask="skip">${esc(tr("habAskSkip", "Continue without questions"))}</button>
                </div>`;
            const buttons = [...wrap.querySelectorAll("button")];
            const close = answer => {
                document.removeEventListener("keydown", onKey, true);
                document.documentElement.classList.remove("hab-noscroll");
                wrap.remove();
                askOpen = false;
                trigger?.focus?.({ preventScroll: true });
                resolve(answer);
            };
            const onKey = e => {
                if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(null); return; }
                if (e.key !== "Tab") return;
                // Two buttons: Tab only ever moves between them.
                e.preventDefault();
                const at = buttons.indexOf(document.activeElement);
                buttons[(at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
            };
            wrap.addEventListener("click", e => {
                const b = e.target.closest("[data-ask]");
                if (b) close(b.dataset.ask);
                else if (e.target === wrap) close(null);
            });
            document.addEventListener("keydown", onKey, true);
            document.documentElement.classList.add("hab-noscroll");
            document.body.appendChild(wrap);
            buttons[0].focus();
        });
    }

    /* A tapped topic starts a sentence for them: "Hometowns. I'm curious about ". */
    const curiousAbout = () => tr("habCuriousAbout", "I'm curious about ").trim();
    function topicStart(topic) {
        const t = topic.trim();
        const gap = /[.!?…。！？]$/.test(t) ? " " : tr("habTopicGap", ". ");
        return `${t}${gap}${tr("habCuriousAbout", "I'm curious about ")}`;
    }
    // Without an "I'm curious about" they never finished.
    function finished(idea) {
        const text = String(idea || "").trim();
        const bare = text.replace(/[\s.…。]+$/, "");
        const end = curiousAbout();
        return bare.toLowerCase().endsWith(end.toLowerCase()) ? bare.slice(0, -end.length).trim() : text;
    }

    window.addEventListener("resize", () => document.querySelectorAll(".hab-idea").forEach(fitIdea));

    function mount(el, opts = {}) {
        const page = opts.page === "add" ? "add" : "claim";
        const descMax = opts.descMax || DESC_MAX;
        const qOnly = !!opts.questionsOnly;
        const saved = opts.saved || {};
        const uid = localStorage.getItem("userId");
        // The style of the questions they have; null = their own, or from before styles.
        const savedQsStyle = styleOf(opts.style) || styleOf(saved.qsStyle);
        const maxQs = () => MAX_BY_STYLE[S.qsStyle || "open"];
        const S = {
            skip: !!saved.skip,                  // "Continue without questions": never asked again
            failed: false,                       // a request failed in this visit: never asked either
            ideaError: "",
            topicText: "",                       // the sentence start from the last topic they tapped
            descOwn: !!saved.descOwn,            // the host wrote in Description: the AI never replaces it
            mode: null,                          // A | B | C | D | null (no box)
            aiOn: false,                         // C shows "Help me prepare" only when the AI is on
            topics: [],
            idea: saved.idea || "",
            style: (qOnly && styleOf(opts.style)) || (saved.uid === uid && styleOf(saved.style)) || rememberedStyle(), // what's picked
            qsStyle: savedQsStyle,
            title: saved.title ?? opts.title ?? "",
            desc: saved.desc ?? opts.desc ?? "",
            qs: Array.isArray(saved.qs) ? saved.qs : [],    // [{ text, spare, side, edits: { text, spare } }]
            // C / D: their own questions (optional), 3 boxes, up to 5 ("+ Add a question"; 10 on a guided session).
            ownQs: Array.from({ length: Math.min(MAX_BY_STYLE.guided, Math.max(3, (saved.ownQs || []).length)) }, (_, i) => String((saved.ownQs || [])[i] || "")),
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
                        placeholder="${esc(tr("habTitlePlaceholder", "Food From Home"))}">
                    <p class="hc-error hab-error" id="topicError"${S.titleError ? "" : " hidden"}>${esc(S.titleError)}</p>
                </div>`;
        }

        const exampleText = () => tr("habShareIdea", "Example: food you grew up eating, dishes only your hometown has, ones foreigners overrate");

        // The session's description (B, and C / D when they prepare on their own). Optional on claim.
        function descFieldHtml(withExample) {
            const optional = page === "claim";
            return `
                <div class="hab-field">
                    <label class="hab-label" for="desc">${esc(tr("habDescription", "Description"))}${optional ? ` <span class="hab-opt">${esc(tr("hsOptional", "(optional)"))}</span>` : ""}</label>
                    ${withExample ? `<p class="hab-sub hab-sub--idea" id="descHint">${esc(exampleText())}</p>` : ""}
                    <textarea class="hab-textarea${withExample ? " hab-idea" : ""}" id="desc" name="desc" rows="4" maxlength="${descMax}"${optional ? "" : " required"}
                        aria-describedby="${withExample ? "descHint " : ""}descCount descError" aria-invalid="${S.descError ? "true" : "false"}"
                        placeholder="${esc(tr("habIdeaPh", "I'm curious about…"))}"></textarea>
                    <p class="hab-count" id="descCount" hidden></p>
                    <p class="hc-error hab-error" id="descError"${S.descError ? "" : " hidden"}>${esc(S.descError)}</p>
                </div>`;
        }

        // Shown near the limit. An idea can be longer than a description: it's kept whole, and counted.
        function refreshDescCount() {
            const p = el.querySelector("#descCount");
            if (!p) return;
            const n = S.desc.trim().length;
            p.hidden = n < descMax * 0.9;
            p.textContent = `${n} / ${descMax}`;
            p.classList.toggle("hab-count--over", n > descMax);
        }

        // C / D (claim and add-event): up to 3 questions of their own, optional. Placeholders show the idea.
        function ownQuestionsHtml() {
            const ph = [
                tr("habOwnQ1", "What food did you grow up eating?"),
                tr("habOwnQ2", "Which dish can you only find in your hometown?"),
                tr("habOwnQ3", "Which dish from home do foreigners overrate?")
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
                    ${S.ownQs.length < maxQs() ? `<button type="button" class="hab-textbtn hab-add-q" id="habAddQ">${esc(tr("habAddQuestion", "+ Add a question"))}</button>` : ""}
                </fieldset>`;
        }

        // questionsOnly (edit-event): empty the questions, back to three empty boxes.
        function clearBtnHtml() {
            return `<button type="button" class="hab-clear" id="habClearQs" aria-label="${esc(tr("habClearQuestions", "Clear questions"))}">${esc(tr("habClear", "Clear"))}</button>`;
        }

        // questionsOnly (edit-event) works from the title and description, not an idea.
        const helpLabel = () => (qOnly && S.mode !== "A" ? tr("habAskGet", "Prepare guiding questions") : tr("habGuide", "Turn my ideas into guiding questions"));
        const busyText = () => tr("habPreparingQs", "Preparing your questions…");

        function helpButtonHtml(disabled, describedBy) {
            return `<button type="button" class="hab-btn" id="habPrepare"${disabled ? " disabled" : ""}${describedBy ? ` aria-describedby="${describedBy}"` : ""}>${S.preparing ? busyLabelHtml() : esc(helpLabel())}</button>`;
        }

        // Two radio buttons side by side; the whole box is the label.
        function styleHtml() {
            const options = [
                ["open", tr("csOpen", "Open flow"), tr("csOpenNote", "5 big questions, go where it takes you")],
                ["guided", tr("csGuided", "Guided"), tr("csGuidedNote", "10 shorter questions, one after another")]
            ];
            return `
                <fieldset class="hab-styles"${S.preparing ? " disabled" : ""}>
                    <legend>${esc(tr("csLabel", "Conversation style"))}</legend>
                    <div class="hab-styles-row">
                        ${options.map(([id, name, note]) => `
                        <label class="hab-style${S.style === id ? " is-on" : ""}">
                            <span class="hab-style-t"><span id="habStyle-${id}">${esc(name)}</span><input type="radio" name="habStyle" value="${id}" aria-labelledby="habStyle-${id}" aria-describedby="habStyleNote-${id}"${S.style === id ? " checked" : ""}></span>
                            <span class="hab-style-n" id="habStyleNote-${id}">${esc(note)}</span>
                        </label>`).join("")}
                    </div>
                </fieldset>`;
        }

        // While the AI works (it can take up to 30 s): a spinner, and the button keeps its colour.
        function busyLabelHtml() {
            return `<span class="hab-spinner" aria-hidden="true"></span><span>${esc(busyText())}</span>`;
        }

        function render(focus) {
            if (!S.mode) { el.hidden = true; el.innerHTML = ""; return; }
            el.hidden = false;
            el.dataset.state = S.mode;
            let html = "";

            if (S.mode === "A") {
                const chips = S.topics.length ? `
                    <p class="hab-chips-h" id="habTopicsH">${esc(tr("habTopicsWeek", "Or tap a topic"))}</p>
                    <div class="hab-chips" role="group" aria-labelledby="habTopicsH">
                        ${S.topics.map((t, i) => `<button type="button" class="hab-chip" data-topic="${i}"></button>`).join("")}
                    </div>` : "";
                // The heading is the textarea's label.
                html = `
                    <h2 class="hab-h" id="habHeading" tabindex="-1"><label for="habIdea">${esc(tr("habCurious", "What are you curious about?"))}</label></h2>
                    <p class="hab-sub hab-sub--idea" id="habIdeaHint">${esc(exampleText())}</p>
                    <textarea class="hab-textarea hab-idea" id="habIdea" rows="${IDEA_ROWS}" maxlength="${IDEA_MAX}" aria-describedby="habIdeaHint habIdeaError"
                        placeholder="${esc(tr("habIdeaPh", "I'm curious about…"))}"></textarea>
                    <p class="hab-idea-error" id="habIdeaError" role="alert"></p>
                    ${styleHtml()}
                    ${helpButtonHtml(false)}
                    <p class="hab-msg" id="habMsg" aria-live="polite"></p>
                    <p class="hab-msg hab-msg--error" id="habErr" role="alert"></p>
                    ${chips}
                    <button type="button" class="hab-textbtn hab-own-btn" id="habNoThanks">${esc(tr("habOwnBtn", "I'll prepare my own"))}</button>`;
            } else if (S.mode === "B") {
                html = `
                    ${qOnly ? "" : titleFieldHtml(true) + descFieldHtml()}
                    <div class="hab-h-row"><h2 class="hab-h${qOnly ? "" : " hab-h--mid"}" id="habHeading" tabindex="-1">${esc(tr("habQuestions", "Questions to explore"))}</h2>${qOnly ? clearBtnHtml() : ""}</div>
                    <p class="hab-sub">${esc(styleIntro(S.qsStyle))}</p>
                    <ol class="hab-qs" id="habQs">
                        ${S.qs.map((q, i) => `
                        <li class="hab-q">
                            <span class="hab-qn" aria-hidden="true">${i + 1}</span>
                            <textarea class="hab-qtext" rows="1" maxlength="${Q_MAX}" data-q="${i}" aria-label="${esc(tr("habQuestionN", "Question {n}", { n: i + 1 }))}"></textarea>
                            ${S.qsStyle === "guided" ? `<button type="button" class="hab-remove" data-remove="${i}" aria-label="${esc(tr("csRemoveN", "Remove question {n}", { n: i + 1 }))}"${S.qs.length <= MIN_QS ? " hidden" : ""}>${REMOVE}</button>`
                                : q.spare && q.spare !== q.text ? `<button type="button" class="hab-swap" data-swap="${i}" aria-label="${esc(tr("habSwapN", "Swap question {n}", { n: i + 1 }))}">${SWAP}</button>` : ""}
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
                        ${styleHtml()}
                        ${helpButtonHtml(false)}
                        <p class="hab-msg" id="habMsg" aria-live="polite"></p>
                        <p class="hab-msg hab-msg--error" id="habErr" role="alert"></p>
                    </div>`;
            } else if (S.mode === "C") {
                html = `
                    ${titleFieldHtml(true) + descFieldHtml(true)}
                    <div class="hab-own-row" id="habOwnRow"${S.aiOn ? "" : " hidden"}>
                        ${helpButtonHtml(false)}
                        <p class="hab-msg" id="habMsg" aria-live="polite"></p>
                        <p class="hab-msg hab-msg--error" id="habErr" role="alert"></p>
                    </div>
                    ${ownQuestionsHtml()}`;
            } else if (S.mode === "D") {
                html = `
                    ${titleFieldHtml(true) + descFieldHtml(true) + ownQuestionsHtml()}
                    <button type="button" class="hab-btn" disabled aria-describedby="habRegion">${esc(helpLabel())}</button>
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
            if (desc) { desc.value = S.desc; requestAnimationFrame(() => growDesc(desc)); refreshDescCount(); }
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
            if (!btn || !(S.mode === "A" || S.mode === "C")) return;
            btn.disabled = S.preparing || S.limitHit || cooling(); // never grey just because the box is empty
            btn.setAttribute("aria-busy", String(S.preparing));
            btn.classList.toggle("hab-btn--busy", S.preparing);
            if (S.preparing) { if (!btn.querySelector(".hab-spinner")) btn.innerHTML = busyLabelHtml(); }
            else btn.textContent = helpLabel();
            const msg = el.querySelector("#habMsg");
            if (msg) {
                // Said once for screen readers; after 8 s, a line that it's still working.
                msg.textContent = S.preparing
                    ? (S.slow ? tr("habStillPreparing", "Still preparing. This can take up to 30 seconds.") : busyText())
                    : "";
                msg.classList.toggle("hab-msg--quiet", S.preparing && !S.slow);
            }
            const styles = el.querySelector(".hab-styles");
            if (styles) styles.disabled = S.preparing; // the questions come in the style they asked for
            const err = el.querySelector("#habErr");
            const text = S.preparing ? "" : S.error;
            if (err && err.textContent !== text) err.textContent = text;
        }

        function setIdeaError(message) {
            S.ideaError = message;
            const p = el.querySelector("#habIdeaError");
            if (p && p.textContent !== message) p.textContent = message;
            el.querySelector("#habIdea")?.setAttribute("aria-invalid", message ? "true" : "false");
        }

        // The box is empty: say so under it, and put the cursor there.
        function askForIdea() {
            const idea = el.querySelector("#habIdea");
            setIdeaError(tr("habNeedIdea", "Write a few words first, or tap a topic."));
            idea?.focus({ preventScroll: true });
            el.scrollIntoView({ behavior: "smooth", block: "start" });
        }

        // To "their own". What they typed as an idea becomes the description, unless they wrote one.
        function toOwn(focus) {
            S.token++; // a reply still on its way is ignored
            S.error = ""; S.ideaError = "";
            if (finished(S.idea) && !(S.descOwn && S.desc.trim())) { S.desc = finished(S.idea); S.descOwn = false; }
            go("C", focus);
        }

        function wire() {
            const idea = el.querySelector("#habIdea");
            idea?.addEventListener("input", () => { S.idea = idea.value; if (S.ideaError) setIdeaError(""); fitIdea(idea); refreshButton(); changed(); });
            if (idea && window.matchMedia("(pointer: coarse)").matches) {
                // The keyboard slides in after focus and resizes the visible area.
                const reveal = () => revealIdea(idea, el.querySelector("#habPrepare"));
                const vv = window.visualViewport;
                idea.addEventListener("focus", () => { vv?.addEventListener("resize", reveal); setTimeout(reveal, 350); });
                idea.addEventListener("blur", () => vv?.removeEventListener("resize", reveal));
            }
            idea?.addEventListener("keydown", e => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); prepare(); }
            });
            el.querySelectorAll("[data-topic]").forEach(b => b.addEventListener("click", () => {
                // What they typed stays. Another topic they tapped but didn't add to is replaced.
                let typed = S.idea;
                if (S.topicText && typed.endsWith(S.topicText)) typed = typed.slice(0, -S.topicText.length);
                typed = typed.trim();
                const start = topicStart(S.topics[+b.dataset.topic]);
                const next = typed ? `${typed}\n${start}` : start;
                if (next.length <= IDEA_MAX) { S.idea = next; S.topicText = start; }
                idea.value = S.idea;
                setIdeaError("");
                fitIdea(idea);
                idea.focus();
                idea.setSelectionRange(idea.value.length, idea.value.length);
                idea.scrollTop = idea.scrollHeight;
                refreshButton();
                changed();
            }));
            el.querySelectorAll('[name="habStyle"]').forEach(r => r.addEventListener("change", () => {
                if (!r.checked) return;
                S.style = r.value;
                el.querySelectorAll(".hab-style").forEach(l => l.classList.toggle("is-on", l.contains(r)));
                changed();
            }));
            el.querySelectorAll("[data-remove]").forEach(b => b.addEventListener("click", () => removeQuestion(+b.dataset.remove)));
            el.querySelector("#habPrepare")?.addEventListener("click", () => prepare());
            el.querySelector("#habNoThanks")?.addEventListener("click", () => toOwn("topic"));
            el.querySelector("#habClearQs")?.addEventListener("click", e => {
                e.preventDefault();
                S.token++; // a reply still on its way is ignored
                S.qs = []; S.ownQs = ["", "", ""]; S.qsStyle = null;
                go("C");
                el.querySelector('[data-own="0"]')?.focus();
                changed();
            });
            el.querySelector("#habAddQ")?.addEventListener("click", () => {
                if (S.ownQs.length >= maxQs()) return;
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
                S.idea = ""; S.qs = []; S.ownQs = ["", "", ""]; S.qsStyle = null;
                if (!qOnly) { S.title = ""; S.desc = ""; S.descOwn = false; } // questionsOnly: the page's own title / description stay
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
                S.descOwn = true;
                growDesc(desc);
                refreshDescCount();
                if (S.descError && desc.value.trim() && !api.descTooLong()) setDescError("");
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

        // Guided: take one out and renumber the rest in place (the page doesn't jump).
        function removeQuestion(at) {
            if (S.qs.length <= MIN_QS) return;
            S.qs.splice(at, 1);
            const list = el.querySelector("#habQs");
            list.children[at].remove();
            [...list.children].forEach((li, i) => {
                li.querySelector(".hab-qn").textContent = i + 1;
                const ta = li.querySelector("[data-q]"), x = li.querySelector("[data-remove]");
                ta.dataset.q = i;
                ta.setAttribute("aria-label", tr("habQuestionN", "Question {n}", { n: i + 1 }));
                x.dataset.remove = i;
                x.setAttribute("aria-label", tr("csRemoveN", "Remove question {n}", { n: i + 1 }));
                x.hidden = S.qs.length <= MIN_QS;
            });
            const next = list.children[Math.min(at, S.qs.length - 1)];
            const x = next.querySelector("[data-remove]");
            (x.hidden ? next.querySelector("[data-q]") : x).focus();
            changed();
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
            try { return String(opts.ideaSeed() || "").trim().slice(0, SEED_MAX); } catch (e) { return ""; }
        }

        const ownText = max => [S.title, finished(S.desc)].map(v => v.trim()).filter(Boolean).join("\n").slice(0, max);

        // `from`: an idea to use instead of the box's (add-event: their own title and description).
        async function prepare(from) {
            if (S.preparing) return; // set before the request: fast taps send one
            // C: straight from the title + description they wrote (questionsOnly: the page's own).
            const direct = S.mode === "C";
            if ((S.mode !== "A" && !direct) || S.limitHit || cooling()) return;
            const idea = direct ? (qOnly ? seedIdea() : ownText(SEED_MAX)) : from || finished(S.idea);
            if (direct && idea.length < IDEA_MIN) { // nothing written yet: the idea step, with its topics
                go("A", "habIdea");
                if (!qOnly) askForIdea();
                return;
            }
            if (idea.length < IDEA_MIN) return askForIdea();
            const style = S.style;
            rememberStyle(style);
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
                const d = await getDraft(idea, opts.category, language, levels, style);
                S.preparing = false; S.slow = false; clearTimeout(S.slowTimer);
                if (token !== S.token) { refreshButton(); return; } // they chose "No thanks" meanwhile
                applyDraft(d);
            } catch (e) {
                S.preparing = false; S.slow = false; clearTimeout(S.slowTimer);
                if (token !== S.token) { refreshButton(); return; }
                const code = e.code;
                if (code === "AI_REGION") return go("D");
                if (code === "AI_LIMIT") S.limitHit = true;
                S.failed = true;
                S.error = (ERR[code] || ERR.AI_UNAVAILABLE)();
                // The backend refuses another try within 5 s.
                S.cooldownUntil = Date.now() + COOLDOWN_MS;
                setTimeout(refreshButton, COOLDOWN_MS + 50);
                refreshButton();
            }
        }

        function applyDraft(d) {
            const clip = (v, n) => String(v ?? "").trim().slice(0, n);
            S.qsStyle = d.style;
            S.qs = d.questions.slice(0, maxQs()).map(q => ({
                text: clip(q?.text, Q_MAX), spare: clip(q?.spare || q?.text, Q_MAX), side: "text", edits: { text: null, spare: null }
            }));
            // A title or description the host wrote stays.
            const desc = clip(d.description, descMax);
            if (!qOnly) {
                if (!S.title.trim()) S.title = clip(d.title, TITLE_MAX);
                if (desc && !(S.descOwn && S.desc.trim())) S.desc = desc;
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
            // Only with questions, and never for ones they wrote from scratch.
            style() { return api.questions() ? S.qsStyle || undefined : undefined; },
            title() { return S.title; },
            // What's in the box's Description. In A there's no field, but one they wrote before is kept.
            desc() { return S.desc; },
            descTooLong() {
                const n = S.desc.trim().length;
                return n > descMax ? tr("habDescTooLong", "Keep the description to {max} characters ({n} now).", { max: descMax, n }) : "";
            },
            needsChoice() { return S.mode === "A" && S.aiOn && !qOnly && !S.skip; },
            async checkBeforeHost(button) {
                if (S.preparing && !qOnly) {
                    el.scrollIntoView({ behavior: "smooth", block: "start" });
                    return "stop";
                }
                if (S.mode !== "A" || !S.aiOn || qOnly) return "go";
                // They can always finish without the AI.
                if (S.skip || S.failed || S.limitHit) return "go";
                let from;
                if (finished(S.idea).length < IDEA_MIN) {
                    if (page === "claim") { askForIdea(); return "stop"; }
                    if (!S.title.trim()) return "go"; // the page's own "add a title"
                    from = ownText(IDEA_MAX);
                }
                const answer = await askForQuestions(button);
                if (answer === "get") {
                    el.querySelector("#habHeading")?.focus({ preventScroll: true });
                    el.scrollIntoView({ behavior: "smooth", block: "start" });
                    prepare(from); // never hosts by itself
                } else if (answer === "skip") {
                    S.skip = true;
                    toOwn("topic");
                    if (page === "add") return "go"; // carries on with what they typed
                }
                return "stop";
            },
            mode() { return S.mode; },
            // claim: state A with no title → state C with "Add a session title".
            requireTitle(message) {
                if (S.mode === "A") {
                    S.titleError = message;
                    toOwn("topic");
                    return el.querySelector("#topic");
                }
                setTitleError(message);
                return el.querySelector("#topic");
            },
            setTitleError,
            // claim: no description → state C (from A) with the error under Description.
            requireDesc(message) {
                if (S.mode === "A") {
                    S.descError = message;
                    toOwn("desc");
                    return el.querySelector("#desc");
                }
                setDescError(message);
                return el.querySelector("#desc");
            },
            setDescError,
            snapshot() {
                return { mode: S.mode, idea: S.idea, title: S.title, desc: S.desc, qs: S.mode === "B" ? S.qs : [], ownQs: S.ownQs, skip: S.skip, descOwn: S.descOwn, uid, style: S.style, qsStyle: S.qsStyle };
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
                const row = el.querySelector("#habOwnRow");
                if (row) row.hidden = !S.aiOn;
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

    window.HostAiBox = { mount, styleIntro, sessionLanguage, sessionLevels };
})();
