/**
 * host-ai-box.js: "What are you curious about?" on host-claim.html and add-event.html.
 *
 *   const box = HostAiBox.mount(el, {
 *       page: "claim" | "add",
 *       category,                    // "discussion" | "language" | undefined (sent to the AI)
 *       title, desc,                 // claim: starting values of the box's own fields
 *       titleEl, descEl,             // add: the form's own Title / Description fields
 *       saved,                       // claim: box.snapshot() from sessionStorage, if any
 *                                    // add (Duplicate): { mode: "B", copied: true, qs } with the old session's questions
 *       onChange                     // called after anything the host types or gets back
 *   });
 *   box.questions()   → string[] to send, or undefined (A; C / D unless they wrote their own on claim)
 *   box.title(), box.desc()          claim only
 *   box.requireTitle(message)        claim: state A without a title → state C + inline error
 *   box.requireDesc(message)         claim: same for the description (required)
 *   box.snapshot()                   claim: what to keep while they move between dates
 *
 * States: A idea · B questions · C their own · D not in this region.
 * GET /host-topics → { aiStatus: on | off | region, topics[] } picks the first state.
 * POST /ai/session-draft is called at most once per form, never retried on its own.
 * AI text only ever goes in with .value / .textContent.
 */
(function () {
    const IDEA_MIN = 2, IDEA_MAX = 500, TITLE_MAX = 80, DESC_MAX = 300, Q_MAX = 200;
    const COOLDOWN_MS = 5000;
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

    async function getTopics() {
        const { BASE_URL, API_KEY } = window.CONFIG;
        const res = await fetch(`${BASE_URL}/host-topics`, { headers: { "X-API-KEY": API_KEY }, cache: "no-store" });
        if (!res.ok) throw new Error(`host-topics ${res.status}`);
        const data = (await res.json())?.data || {};
        return { aiStatus: data.aiStatus || "off", topics: Array.isArray(data.topics) ? data.topics.slice(0, 6) : [] };
    }

    // No `language`: the draft is always in English; the session language is just what people speak.
    async function getDraft(idea, category) {
        const { BASE_URL, API_KEY } = window.CONFIG;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
        try {
            const res = await fetch(`${BASE_URL}/ai/session-draft`, {
                method: "POST",
                headers: { "Content-Type": "application/json", "X-API-KEY": API_KEY },
                body: JSON.stringify({ userId: localStorage.getItem("userId"), idea, ...(category ? { category } : {}) }),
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

    function mount(el, opts = {}) {
        const page = opts.page === "add" ? "add" : "claim";
        const saved = opts.saved || {};
        const S = {
            mode: null,                          // A | B | C | D | null (no box)
            aiOn: false,                         // C shows "Help me prepare" only when the AI is on
            topics: [],
            idea: saved.idea || "",
            title: saved.title ?? opts.title ?? "",
            desc: saved.desc ?? opts.desc ?? "",
            qs: Array.isArray(saved.qs) ? saved.qs : [],    // [{ text, spare, side, edits: { text, spare } }]
            ownQs: [0, 1, 2].map(i => String((saved.ownQs || [])[i] || "")), // claim C / D: their own questions (optional)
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
                    <textarea class="hab-textarea" id="desc" name="desc" rows="4" maxlength="${DESC_MAX}" required
                        aria-describedby="descError" aria-invalid="${S.descError ? "true" : "false"}"
                        placeholder="${esc(tr("habDescPlaceholder", "Let's share the places we call home, the memories and experiences that shaped who we are, and how the places we've lived have changed our perspectives. Explore different corners of the world through each other's stories!"))}"></textarea>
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
                    <legend class="hab-label">${esc(tr("habQuestions", "Questions to explore"))} <span class="hab-opt">${esc(tr("hsOptional", "(optional)"))}</span></legend>
                    <ol class="hab-own-list">
                        ${ph.map((p, i) => `
                        <li class="hab-own-q">
                            <span class="hab-qn" aria-hidden="true">${i + 1}</span>
                            <textarea class="hab-input hab-own-text" rows="1" maxlength="${Q_MAX}" data-own="${i}"
                                aria-label="${esc(tr("habQuestionN", "Question {n}", { n: i + 1 }))}" placeholder="${esc(p)}"></textarea>
                        </li>`).join("")}
                    </ol>
                </fieldset>`;
        }

        function helpButtonHtml(disabled, describedBy) {
            return `<button type="button" class="hab-btn" id="habPrepare"${disabled ? " disabled" : ""}${describedBy ? ` aria-describedby="${describedBy}"` : ""}>${esc(S.preparing ? tr("habPreparing", "Preparing…") : tr("habHelp", "Help me prepare"))}</button>`;
        }

        function render(focus) {
            if (!S.mode) { el.hidden = true; el.innerHTML = ""; return; }
            el.hidden = false;
            el.dataset.state = S.mode;
            let html = "";

            if (S.mode === "A") {
                const chips = S.topics.length ? `
                    <p class="hab-chips-h" id="habTopicsH">${esc(tr("habSuggested", "Suggested topics this week"))}</p>
                    <div class="hab-chips" role="group" aria-labelledby="habTopicsH">
                        ${S.topics.map((t, i) => `<button type="button" class="hab-chip" data-topic="${i}"></button>`).join("")}
                    </div>` : "";
                html = `
                    <h2 class="hab-h" id="habHeading" tabindex="-1">${esc(tr("habCurious", "What are you curious about?"))}</h2>
                    <p class="hab-sub" id="habIdeaHint">${esc(tr("habCuriousText", "Tell us about your idea and what you'd like to learn. We'll help you prepare a good conversation!"))}</p>
                    <label class="hab-sr" for="habIdea">${esc(tr("habCurious", "What are you curious about?"))}</label>
                    <textarea class="hab-textarea" id="habIdea" rows="4" maxlength="${IDEA_MAX}" aria-describedby="habIdeaHint"
                        placeholder="${esc(tr("habIdeaPlaceholder", "Food. I'm curious what food reminds people of home, and I want to learn about food in their cultures…"))}"></textarea>
                    ${chips}
                    ${helpButtonHtml(true)}
                    <p class="hab-msg" id="habMsg" aria-live="polite"></p>
                    <button type="button" class="hab-link" id="habNoThanks">${esc(tr("habNoThanks", "No thanks, I'll prepare my own"))}</button>`;
            } else if (S.mode === "B") {
                const fields = page === "claim" ? `
                    ${titleFieldHtml(true)}
                    ${descFieldHtml()}` : `
                    <div class="hab-field">
                        <label class="hab-label" for="habDesc">${esc(tr("habDescription", "Description"))}</label>
                        <textarea class="hab-textarea" id="habDesc" rows="4"></textarea>
                    </div>`;
                html = `
                    ${fields}
                    <h2 class="hab-h${page === "claim" ? " hab-h--mid" : ""}" id="habHeading" tabindex="-1">${esc(tr("habQuestions", "Questions to explore"))}</h2>
                    <p class="hab-sub">${esc(tr("habQuestionsText", "These are some questions we'll explore. Feel free to go with the flow too!"))}</p>
                    <ol class="hab-qs">
                        ${S.qs.map((q, i) => `
                        <li class="hab-q">
                            <span class="hab-qn" aria-hidden="true">${i + 1}</span>
                            <textarea class="hab-qtext" rows="1" maxlength="${Q_MAX}" data-q="${i}" aria-label="${esc(tr("habQuestionN", "Question {n}", { n: i + 1 }))}"></textarea>
                            ${q.spare && q.spare !== q.text ? `<button type="button" class="hab-swap" data-swap="${i}" aria-label="${esc(tr("habSwapN", "Swap question {n}", { n: i + 1 }))}">${SWAP}</button>` : ""}
                        </li>`).join("")}
                    </ol>
                    ${page === "add" && !saved.copied ? `<p class="hab-foot">${esc(tr("habFilledBelow", "We've filled in your title and description below too. Change anything you like."))}</p>` : ""}`;
            } else if (S.mode === "C") {
                html = `
                    ${page === "claim" ? titleFieldHtml(true) + descFieldHtml() + ownQuestionsHtml() : ownQuestionsHtml()}
                    <button type="button" class="hab-link" id="habBack"${S.aiOn ? "" : " hidden"}>${esc(tr("habHelp", "Help me prepare"))}</button>`;
            } else if (S.mode === "D") {
                html = `
                    ${page === "claim" ? titleFieldHtml(true) + descFieldHtml() + ownQuestionsHtml() : ownQuestionsHtml()}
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
            if (idea) idea.value = S.idea;
            const topic = el.querySelector("#topic");
            if (topic) topic.value = S.title;
            const desc = el.querySelector("#desc");
            if (desc) { desc.value = S.desc; }
            const habDesc = el.querySelector("#habDesc");
            if (habDesc && opts.descEl) habDesc.value = opts.descEl.value;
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
            if (!btn || S.mode !== "A") return;
            btn.disabled = S.preparing || S.limitHit || cooling() || S.idea.trim().length < IDEA_MIN;
            btn.setAttribute("aria-busy", String(S.preparing));
            btn.textContent = S.preparing ? tr("habPreparing", "Preparing…") : tr("habHelp", "Help me prepare");
            const msg = el.querySelector("#habMsg");
            if (msg) {
                msg.textContent = S.preparing ? tr("habPreparing", "Preparing…") : S.error;
                msg.classList.toggle("hab-msg--error", !S.preparing && !!S.error);
            }
        }

        function wire() {
            const idea = el.querySelector("#habIdea");
            idea?.addEventListener("input", () => { S.idea = idea.value; refreshButton(); changed(); });
            idea?.addEventListener("keydown", e => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); prepare(); }
            });
            el.querySelectorAll("[data-topic]").forEach(b => b.addEventListener("click", () => {
                S.idea = S.topics[+b.dataset.topic];
                idea.value = S.idea;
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
            el.querySelector("#habBack")?.addEventListener("click", () => go("A", "habIdea"));

            const topic = el.querySelector("#topic");
            topic?.addEventListener("input", () => {
                S.title = topic.value;
                if (S.titleError && topic.value.trim()) setTitleError("");
                changed();
            });
            const desc = el.querySelector("#desc");
            desc?.addEventListener("input", () => {
                S.desc = desc.value;
                if (S.descError && desc.value.trim()) setDescError("");
                changed();
            });

            // add-event: the box's Description and the form's own one are the same text.
            const habDesc = el.querySelector("#habDesc");
            if (habDesc && opts.descEl) {
                habDesc.addEventListener("input", () => {
                    opts.descEl.value = habDesc.value;
                    opts.descEl.dispatchEvent(new Event("input", { bubbles: true })); // word count
                    const tag = opts.descEl.closest(".section")?.querySelector(".hab-tag");
                    if (tag) tag.hidden = true;
                });
                if (!opts.descEl.dataset.habSync) {
                    opts.descEl.dataset.habSync = "1";
                    opts.descEl.addEventListener("input", e => {
                        const box = el.querySelector("#habDesc");
                        if (e.isTrusted && box) box.value = opts.descEl.value;
                    });
                }
            }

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

        async function prepare() {
            if (S.preparing) return; // set before the request: fast taps send one
            if (S.mode !== "A" || S.limitHit || cooling()) return;
            const idea = S.idea.trim();
            if (idea.length < IDEA_MIN) return;
            S.preparing = true;
            S.error = "";
            refreshButton();
            const token = S.token;
            if (window.Analytics?.track) try { Analytics.track("host_ai_prepare", { page }); } catch (e) { }
            try {
                const d = await getDraft(idea, opts.category);
                S.preparing = false;
                if (token !== S.token) { refreshButton(); return; } // they chose "No thanks" meanwhile
                applyDraft(d);
            } catch (e) {
                S.preparing = false;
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
            const desc = clip(d.description, DESC_MAX);
            if (page === "claim") {
                if (!S.title.trim()) S.title = clip(d.title, TITLE_MAX);
                if (desc) S.desc = desc;
            } else {
                fillFormField(opts.titleEl, clip(d.title, TITLE_MAX), false);
                fillFormField(opts.descEl, desc, true);
            }
            go("B", "heading");
        }

        // add-event.html: the form's own Title / Description, plus a "Filled in for you" tag.
        function fillFormField(input, value, overwrite) {
            if (!input || !value || (!overwrite && input.value.trim())) return;
            input.value = value;
            input.dispatchEvent(new Event("input", { bubbles: true }));
            const label = input.closest(".section")?.querySelector(".label");
            if (!label || label.querySelector(".hab-tag")) return;
            const tag = document.createElement("span");
            tag.className = "hab-tag";
            tag.textContent = tr("habFilledTag", "Filled in for you");
            label.appendChild(tag);
            const clear = () => { tag.remove(); input.removeEventListener("input", onEdit); };
            const onEdit = e => { if (e.isTrusted) clear(); };
            input.addEventListener("input", onEdit);
        }

        /* ---------- start ---------- */

        const api = {
            questions() {
                if (S.mode === "C" || S.mode === "D") { // their own questions (claim and add-event)
                    const own = S.ownQs.map(q => q.trim()).filter(Boolean).map(q => q.slice(0, Q_MAX));
                    return own.length ? own : undefined;
                }
                if (S.mode !== "B") return undefined;
                const list = S.qs.map(q => shown(q).trim()).filter(Boolean).map(q => q.slice(0, Q_MAX));
                return list.length ? list : undefined;
            },
            title() { return S.title; },
            // claim: what's in the Description box (B, C, D); add-event keeps its own field.
            desc() { return S.mode === "B" || (page === "claim" && (S.mode === "C" || S.mode === "D")) ? S.desc : (opts.desc || ""); },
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
        if (page === "claim") { S.mode = "C"; render(); }

        getTopics().then(r => {
            S.aiOn = r.aiStatus === "on";
            S.topics = r.topics;
            if (r.aiStatus === "region") return "D";
            if (r.aiStatus === "on") return saved.mode === "C" ? "C" : "A";
            return page === "claim" ? "C" : null;
        }).catch(err => {
            console.error(err);
            S.aiOn = false;
            return page === "claim" ? "C" : null;
        }).then(next => {
            // Someone already typing a title while this loaded: leave them in "their own".
            const typing = page === "claim" && S.mode === "C" && (S.title.trim() || S.desc.trim()) && el.contains(document.activeElement);
            if (typing) next = "C";
            if (next === S.mode) { // still C: just show or hide the link, keep their caret
                const back = el.querySelector("#habBack");
                if (back) back.hidden = !S.aiOn;
                return;
            }
            S.mode = next;
            render();
            changed();
        });

        return api;
    }

    window.HostAiBox = { mount };
})();
