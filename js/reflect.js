/**
 * reflect.js: the after-session reflect flow (reflect.html).
 *
 *   Step 1  How did you feel?   stars (saved on tap) + tags (+ comment for 1–3)
 *   Step 2  Anyone to thank?    kudos per person (saved on Done)
 *   Step 3  What will you take? reflection → a Feed post
 *   Step 4  Thanks
 *
 * The caller is `t` (email token, no login needed) or the logged-in `userId`.
 * Labels for ratings, tags and kudos come from GET /reflect/context; we only
 * ever send keys.
 */
(function () {
    const { BASE_URL, API_KEY } = window.CONFIG;
    const params = new URLSearchParams(location.search);
    const userId = localStorage.getItem("userId");
    const urlSessionId = params.get("sessionId") || null;
    let token = params.get("t") || null;

    const SOURCES = ["email", "home", "past_sessions", "inbox"];
    const source = SOURCES.includes(params.get("source")) ? params.get("source") : (token ? "email" : "past_sessions");
    const urlRating = Number(params.get("rating"));
    const REFLECTION_MAX = 2000;
    const NOTE_MAX = 200;

    const root = document.getElementById("rf");

    const S = {
        ctx: null,
        step: 1,
        rating: null,          // what the stars show
        rated: false,          // a rating reached the server
        tags: new Set(),
        comment: "",
        kudos: new Map(),      // toUserId → { tags: [], note }
        openRow: null,         // person id with the kudos panel open
        draft: null,           // { tags: Set, note } for the open row
        reflection: "",
        postedId: null,
        busy: false
    };

    // ---------- helpers ----------

    function tr(key, en, vars) {
        let s = typeof t === "function" ? t(key) : "";
        if (!s || s === key) s = en;
        return String(s).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? vars[k] : m));
    }

    function esc(v) {
        return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    function locale() {
        const lang = window.getSiteLanguage ? getSiteLanguage() : "en";
        return lang === "zh" ? "zh-CN" : lang === "th" ? "th-TH" : "en-US";
    }

    function joinNames(names) {
        if (names.length <= 1) return names[0] || "";
        return `${names.slice(0, -1).join(", ")}${tr("rfAnd", " and ")}${names[names.length - 1]}`;
    }

    function sessionId() {
        return S.ctx?.session?._id || urlSessionId;
    }

    function people() {
        return S.ctx?.people || [];
    }

    class ApiError extends Error {
        constructor(status, code, message) { super(message || `HTTP ${status}`); this.status = status; this.code = code; }
    }

    // Every call carries the caller: the token when there is one, else userId.
    async function api(method, path, body) {
        const caller = token ? { t: token } : { userId };
        if (sessionId()) caller.sessionId = sessionId();
        let url = `${BASE_URL}${path}`;
        const opts = { method, headers: { "X-API-KEY": API_KEY } };
        if (method === "GET") {
            url += `?${new URLSearchParams(caller)}`;
        } else {
            opts.headers["Content-Type"] = "application/json";
            opts.body = JSON.stringify({ ...caller, ...body });
        }
        let res;
        try { res = await fetch(url, opts); } catch (e) { throw new ApiError(0, null, ""); }
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new ApiError(res.status, json?.result?.error || null, typeof json?.message === "string" ? json.message : "");
        return json.data;
    }

    // Messages the API phrases for members; everything else is a generic "couldn't save".
    function errorText(err) {
        if (err && ["REFLECTION_EMPTY", "KUDOS_LIMIT_REACHED"].includes(err.code) && err.message) return err.message;
        return tr("rfSaveFailed", "Couldn't save. Check your connection and try again.");
    }

    // 401 / 403 mid-flow: the link expired or the session closed. Show that page.
    function handleFatal(err) {
        if (err?.status === 401) { renderGate("expired"); return true; }
        if (err?.status === 403 || err?.status === 404) { renderGate("closed"); return true; }
        return false;
    }

    // ---------- icons ----------

    const ICON = {
        close: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18"/></svg>`,
        chat: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z"/></svg>`,
        star: `<svg width="40" height="40" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2.8l2.75 5.57 6.15.9-4.45 4.33 1.05 6.12L12 16.83 6.5 19.72l1.05-6.12L3.1 9.27l6.15-.9z" stroke-width="1.5" stroke-linejoin="round"/></svg>`,
        lock: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`,
        check: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`,
        heart: `<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20.8 5.6a5.2 5.2 0 0 0-7.4 0L12 7l-1.4-1.4a5.2 5.2 0 1 0-7.4 7.4L12 21.8l8.8-8.8a5.2 5.2 0 0 0 0-7.4z"/></svg>`
    };

    const TINTS = ["#F7B267", "#F6D7B0", "#CFE3F7", "#D6EBD3", "#E9D6F2", "#F8D3D0"];

    function avatar(p) {
        if (p.profilePic) return `<img class="rf-av" src="${esc(p.profilePic)}" alt="" width="42" height="42" loading="lazy">`;
        const name = (p.displayName || "?").trim();
        const letter = (Array.from(name)[0] || "?").toUpperCase();
        const tint = TINTS[(name.codePointAt(0) || 0) % TINTS.length];
        return `<span class="rf-av" style="background:${tint}" aria-hidden="true">${esc(letter)}</span>`;
    }

    // ---------- shared chrome ----------

    function headerHtml({ progress = true, skip = true } = {}) {
        const step = Math.min(S.step, 3);
        const bars = progress
            ? `<div class="rf-progress" role="img" aria-label="${esc(tr("rfStepOf", "Step {n} of 3", { n: step }))}">
                    ${[1, 2, 3].map(n => `<span class="${n <= step ? "on" : ""}"></span>`).join("")}
               </div>`
            : `<div></div>`;
        return `
            <header class="rf-top">
                <a class="rf-icon-btn" href="index.html" aria-label="${esc(tr("rfClose", "Close"))}">${ICON.close}</a>
                ${bars}
                ${skip ? `<button type="button" class="rf-skip" data-act="skip">${esc(tr("rfSkip", "Skip"))}</button>` : `<span></span>`}
            </header>`;
    }

    function sessionCardHtml() {
        const s = S.ctx.session;
        const start = new Date(s.startTime);
        const date = Number.isFinite(start.getTime())
            ? start.toLocaleDateString(locale(), { weekday: "short", month: "short", day: "numeric" })
            : "";
        const hosts = (s.hosts || []).map(h => h.displayName).filter(Boolean);
        const meta = [date, s.levelName, hosts.length ? tr("rfHostedBy", "hosted by {name}", { name: joinNames(hosts) }) : ""]
            .filter(Boolean).join(" · ");
        return `
            <div class="rf-session">
                <span class="rf-session-ic">${ICON.chat}</span>
                <div class="rf-session-text">
                    <p class="rf-session-title">${esc(s.title)}</p>
                    <p class="rf-session-meta">${esc(meta)}</p>
                </div>
            </div>`;
    }

    function footerHtml(backBtn, primaryHtml) {
        return `
            <footer class="rf-foot">
                <div class="rf-foot-in">
                    ${backBtn ? `<button type="button" class="rf-outline" data-act="back">${esc(tr("rfBack", "Back"))}</button>` : ""}
                    ${primaryHtml}
                </div>
            </footer>`;
    }

    function setError(msg) {
        const el = document.getElementById("rfErr");
        if (!el) return;
        el.textContent = msg || "";
        el.hidden = !msg;
    }

    // ---------- step 1: How did you feel? ----------

    function labels() { return S.ctx.labels || {}; }
    function ratingLabel(n) { return labels().ratings?.[n] || ""; }
    function isLow(n) { return n >= 1 && n <= 3; }

    function starsHtml() {
        return [1, 2, 3, 4, 5].map(n => {
            const checked = S.rating === n;
            const focusable = checked || (!S.rating && n === 1);
            const aria = n === 1
                ? tr("rfStarAria1", "1 star, {label}", { label: ratingLabel(1) })
                : tr("rfStarAriaN", "{n} stars, {label}", { n, label: ratingLabel(n) });
            return `<button type="button" class="rf-star${S.rating && n <= S.rating ? " on" : ""}" role="radio" aria-checked="${checked}" tabindex="${focusable ? 0 : -1}" data-rate="${n}" aria-label="${esc(aria)}">${ICON.star}</button>`;
        }).join("");
    }

    function tagsCardHtml() {
        if (!S.rating) return "";
        const low = isLow(S.rating);
        const set = (low ? labels().negative : labels().positive) || {};
        const chips = Object.entries(set).map(([key, label]) =>
            `<button type="button" class="rf-chip" data-tag="${esc(key)}" aria-pressed="${S.tags.has(key)}">${esc(label)}</button>`).join("");
        return `
            <section class="rf-card" aria-labelledby="rfTagsH">
                <h2 class="rf-card-h" id="rfTagsH">${esc(low ? tr("rfBetterTitle", "What could have been better?") : tr("rfGoodTitle", "What made it good?"))}</h2>
                <p class="rf-card-sub">${esc(tr("rfPickAny", "Pick any that fit"))}</p>
                <div class="rf-chips">${chips}</div>
                ${low ? `
                    <label class="rf-label" for="rfComment">${esc(tr("rfTellMore", "Tell us more (optional)"))}</label>
                    <textarea class="rf-textarea" id="rfComment" rows="3" maxlength="1000" placeholder="${esc(tr("rfTellMorePh", "What happened? This goes only to the Lingping team."))}">${esc(S.comment)}</textarea>
                    <p class="rf-private">${ICON.lock}<span>${esc(tr("rfPrivateNote", "Only the Lingping team sees this. We use it to make sessions better, never to call anyone out."))}</span></p>
                ` : ""}
            </section>`;
    }

    function feelHtml() {
        return `
            <h1 class="rf-h" tabindex="-1">${esc(tr("rfFeelTitle", "How did you feel?"))}</h1>
            <p class="rf-sub">${esc(tr("rfFeelSub", "Your stars are private. Hosts never see them."))}</p>
            <div class="rf-stars" role="radiogroup" aria-label="${esc(tr("rfFeelTitle", "How did you feel?"))}" id="rfStars">${starsHtml()}</div>
            <p class="rf-rating-label" id="rfRatingLabel">${esc(S.rating ? ratingLabel(S.rating) : "")}</p>
            <p class="rf-err" id="rfErr" role="alert" hidden></p>
            <div id="rfTags">${tagsCardHtml()}</div>`;
    }

    function feelFooter() {
        return footerHtml(false, `<button type="button" class="rf-primary" data-act="next" ${S.rating ? "" : "disabled"}>${esc(tr("rfNext", "Next"))}</button>`);
    }

    // Saves run one after another so a quick second tap can't land first.
    let saveChain = Promise.resolve();
    function saveFeedback() {
        const body = { rating: S.rating, tags: [...S.tags], source };
        if (isLow(S.rating) && S.comment.trim()) body.comment = S.comment.trim();
        const p = saveChain.then(() => api("PUT", "/session-feedback", body)).then(data => {
            S.rated = true;
            if (S.ctx) S.ctx.myFeedback = { ...(S.ctx.myFeedback || {}), rating: data?.rating ?? body.rating, tags: body.tags };
            return data;
        });
        saveChain = p.catch(() => {});
        return p;
    }

    function setRating(n, { focus = false } = {}) {
        if (!(n >= 1 && n <= 5)) return;
        if (S.rating && isLow(n) !== isLow(S.rating)) { S.tags.clear(); S.comment = ""; }
        const setChanged = !S.rating || isLow(n) !== isLow(S.rating);
        S.rating = n;
        const stars = document.getElementById("rfStars");
        if (stars) {
            stars.innerHTML = starsHtml();
            document.getElementById("rfRatingLabel").textContent = ratingLabel(n);
            if (setChanged) document.getElementById("rfTags").innerHTML = tagsCardHtml();
            const next = root.querySelector('[data-act="next"]');
            if (next) next.disabled = false;
            if (focus) stars.querySelector(`[data-rate="${n}"]`)?.focus();
        }
        setError("");
        saveFeedback().catch(err => { if (!handleFatal(err)) setError(errorText(err)); });
    }

    // ---------- step 2: kudos ----------

    function kudosSummary(k) {
        if (!k || !k.tags.length) return "";
        if (k.tags.length === 1) return labels().kudos?.[k.tags[0]] || k.tags[0];
        return tr("rfNKudos", "{n} kudos", { n: k.tags.length });
    }

    function personHtml(p) {
        const saved = S.kudos.get(p._id);
        const open = S.openRow === p._id;
        const btn = saved
            ? `<button type="button" class="rf-kudos-given" data-act="row" aria-expanded="${open}" aria-label="${esc(tr("rfEditKudosFor", "Edit kudos for {name}", { name: p.displayName }))}">${ICON.check}<span>${esc(kudosSummary(saved))}</span></button>`
            : `<button type="button" class="rf-outline-sm" data-act="row" aria-expanded="${open}" aria-label="${esc(tr("rfGiveKudosTo", "Give kudos to {name}", { name: p.displayName }))}">${esc(tr("rfGiveKudos", "Give kudos"))}</button>`;
        let panel = "";
        if (open) {
            const d = S.draft;
            const chips = Object.entries(labels().kudos || {}).map(([key, label]) =>
                `<button type="button" class="rf-chip rf-chip-sm" data-ktag="${esc(key)}" aria-pressed="${d.tags.has(key)}">${esc(label)}</button>`).join("");
            panel = `
                <div class="rf-kudos-panel">
                    <div class="rf-chips">${chips}</div>
                    <label class="rf-sr" for="rfNote">${esc(tr("rfNoteLabel", "Add a short note (optional)"))}</label>
                    <input class="rf-input" id="rfNote" type="text" maxlength="${NOTE_MAX}" value="${esc(d.note)}" placeholder="${esc(tr("rfNoteLabel", "Add a short note (optional)"))}">
                    <div class="rf-panel-foot">
                        <span class="rf-count" id="rfNoteCount" aria-live="polite">${noteCount(d.note)}</span>
                        <button type="button" class="rf-done" data-act="kudos-done">${esc(tr("rfDone", "Done"))}</button>
                    </div>
                    <p class="rf-err rf-err-left" id="rfErr" role="alert" hidden></p>
                </div>`;
        }
        return `
            <div class="rf-person${open ? " open" : ""}" data-person="${esc(p._id)}">
                <div class="rf-person-row">
                    ${avatar(p)}
                    <span class="rf-person-name">${esc(p.displayName)}</span>
                    ${btn}
                </div>
                ${panel}
            </div>`;
    }

    function noteCount(note) {
        const n = (note || "").length;
        return n > 150 ? `${n}/${NOTE_MAX}` : "";
    }

    function kudosHtml() {
        return `
            <h1 class="rf-h" tabindex="-1">${esc(tr("rfThankTitle", "Anyone you'd like to thank?"))}</h1>
            <p class="rf-sub">${esc(tr("rfThankSub", "Kudos go privately to the person, with your name."))}</p>
            <div class="rf-card rf-people" id="rfPeople">${people().map(personHtml).join("")}</div>`;
    }

    function kudosFooter() {
        return footerHtml(true, `<button type="button" class="rf-primary" data-act="next">${esc(kudosPrimaryLabel())}</button>`);
    }

    // Chips picked in an open row count too: Next saves them (see leaveKudosStep).
    function kudosPrimaryLabel() {
        const pending = S.draft && S.draft.tags.size;
        return S.kudos.size || pending ? tr("rfSendKudosNext", "Send kudos & next") : tr("rfNext", "Next");
    }

    // Leaving step 2 with chips picked in an open row saves that kudos first,
    // so tapping Next / Back / Skip without Done never drops it.
    async function leaveKudosStep(step) {
        if (S.openRow && S.draft && S.draft.tags.size && !(await kudosDone())) return;
        goTo(step);
    }

    function renderPeople(focusId, focusSel) {
        document.getElementById("rfPeople").innerHTML = people().map(personHtml).join("");
        root.querySelector(".rf-foot").outerHTML = kudosFooter();
        if (focusId) root.querySelector(`[data-person="${CSS.escape(focusId)}"] ${focusSel}`)?.focus();
    }

    function toggleRow(id) {
        if (S.openRow === id) { S.openRow = null; S.draft = null; renderPeople(id, '[data-act="row"]'); return; }
        const saved = S.kudos.get(id);
        S.openRow = id;
        S.draft = { tags: new Set(saved?.tags || []), note: saved?.note || "" };
        renderPeople(id, ".rf-chip");
    }

    // Saves the open row. Resolves true when it's saved (or there was nothing to save).
    async function kudosDone() {
        const id = S.openRow;
        if (!id) return true;
        if (S.busy) return false;
        const d = S.draft;
        if (!d.tags.size) { S.openRow = null; S.draft = null; renderPeople(id, '[data-act="row"]'); return true; }
        S.busy = true;
        const btn = root.querySelector('[data-act="kudos-done"]');
        if (btn) btn.disabled = true;
        try {
            const note = d.note.trim();
            await api("PUT", "/kudos", { toUserId: id, tags: [...d.tags], ...(note ? { note } : {}) });
            S.kudos.set(id, { tags: [...d.tags], note });
            S.openRow = null; S.draft = null;
            renderPeople(id, '[data-act="row"]');
            return true;
        } catch (err) {
            if (!handleFatal(err)) { setError(errorText(err)); if (btn) btn.disabled = false; }
            return false;
        } finally {
            S.busy = false;
        }
    }

    // ---------- step 3: reflection ----------

    const PROMPTS = [
        ["rfPromptWord", "A word I learned"],
        ["rfPromptSurprise", "What surprised me"],
        ["rfPromptPerspective", "A new perspective"]
    ];

    function reflectionCount() {
        const n = S.reflection.length;
        return n > REFLECTION_MAX - 200 ? tr("rfCharsLeft", "{n} characters left", { n: REFLECTION_MAX - n }) : "";
    }

    function reflectHtml() {
        const already = S.ctx.myFeedback?.hasReflection;
        return `
            <h1 class="rf-h" tabindex="-1">${esc(tr("rfTakeTitle", "What will you take with you?"))}</h1>
            <p class="rf-sub">${esc(tr("rfTakeSub", "A few lines is plenty. It's shared on the Feed with this session."))}</p>
            ${already ? `<p class="rf-already">${esc(tr("rfAlreadyShared", "You already shared a reflection. Anything new will be a new post."))}</p>` : ""}
            <div class="rf-prompts">
                ${PROMPTS.map(([k, en], i) => `<button type="button" class="rf-prompt" data-prompt="${i}">+ ${esc(tr(k, en))}</button>`).join("")}
            </div>
            <label class="rf-sr" for="rfText">${esc(tr("rfReflectionLabel", "Your reflection"))}</label>
            <textarea class="rf-textarea rf-reflection" id="rfText" rows="7" maxlength="${REFLECTION_MAX}" placeholder="${esc(tr("rfReflectionPh", "A word I learned, something that surprised me, a new way of seeing things…"))}">${esc(S.reflection)}</textarea>
            <p class="rf-count rf-count-right" id="rfTextCount" aria-live="polite">${esc(reflectionCount())}</p>
            <p class="rf-err" id="rfErr" role="alert" hidden></p>`;
    }

    function reflectPrimaryLabel() {
        return S.reflection.trim() ? tr("rfPost", "Post reflection") : tr("rfFinish", "Finish");
    }

    function reflectFooter() {
        return footerHtml(true, `<button type="button" class="rf-primary" data-act="next">${esc(reflectPrimaryLabel())}</button>`);
    }

    function addPrompt(i) {
        const [k, en] = PROMPTS[i];
        const ta = document.getElementById("rfText");
        const prefix = ta.value && !ta.value.endsWith("\n") ? "\n" : "";
        const insert = `${prefix}${tr(k, en)}: `;
        if (ta.value.length + insert.length > REFLECTION_MAX) return;
        ta.value += insert;
        S.reflection = ta.value;
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
        onReflectionInput();
    }

    function onReflectionInput() {
        document.getElementById("rfTextCount").textContent = reflectionCount();
        const btn = root.querySelector('[data-act="next"]');
        if (btn && !S.busy) btn.textContent = reflectPrimaryLabel();
    }

    async function postReflection() {
        const text = S.reflection.trim();
        if (!text) { goTo(4); return; }
        S.busy = true;
        const btn = root.querySelector('[data-act="next"]');
        btn.disabled = true;
        btn.textContent = tr("rfPosting", "Posting…");
        setError("");
        try {
            const data = await api("POST", "/reflect/reflection", { text });
            S.postedId = data?.learningId || null;
            S.ctx.myFeedback = { ...(S.ctx.myFeedback || {}), hasReflection: true };
            S.reflection = "";
            S.busy = false;
            goTo(4);
        } catch (err) {
            S.busy = false;
            if (handleFatal(err)) return;
            setError(errorText(err));
            btn.disabled = false;
            btn.textContent = reflectPrimaryLabel();
        }
    }

    // ---------- step 4: thanks ----------

    function thanksHtml() {
        const lines = [];
        if (S.rated || S.ctx.myFeedback?.rating) lines.push(esc(tr("rfThanksFeedback", "Your feedback went to the Lingping team")));
        const thanked = people().filter(p => S.kudos.has(p._id)).map(p => p.displayName);
        if (thanked.length) lines.push(esc(tr("rfThanksKudos", "Kudos sent privately to {names}. We'll email them.", { names: joinNames(thanked) })));
        if (S.postedId) {
            lines.push(`${esc(tr("rfThanksReflection", "Your reflection is on the Feed. Everyone from the session will see it."))} <a href="feed-detail.html?postId=${encodeURIComponent(S.postedId)}">${esc(tr("rfSeePost", "See your post"))}</a>`);
        }
        return `
            <div class="rf-thanks">
                <span class="rf-thanks-ic">${ICON.heart}</span>
                <h1 class="rf-h" tabindex="-1">${esc(tr("rfThanksTitle", "Thanks for reflecting"))}</h1>
                <p class="rf-sub">${esc(tr("rfThanksSub", "It helps us make every session feel like this one."))}</p>
            </div>
            ${lines.length ? `<ul class="rf-card rf-done-list">${lines.map(l => `<li><span class="rf-done-ic">${ICON.check}</span><span>${l}</span></li>`).join("")}</ul>` : ""}`;
    }

    function thanksFooter() {
        return footerHtml(false, `<a class="rf-primary" href="index.html">${esc(tr("rfBackToEvents", "Back to events"))}</a>`);
    }

    // ---------- rendering ----------

    function render() {
        const step = S.step;
        const body = step === 1 ? feelHtml() : step === 2 ? kudosHtml() : step === 3 ? reflectHtml() : thanksHtml();
        const foot = step === 1 ? feelFooter() : step === 2 ? kudosFooter() : step === 3 ? reflectFooter() : thanksFooter();
        root.innerHTML = `
            ${step === 4 ? headerHtml({ progress: false, skip: false }) : headerHtml()}
            ${step === 4 ? "" : sessionCardHtml()}
            <main class="rf-main">${body}</main>
            ${foot}`;
        document.title = `${tr("rfPageTitle", "Reflect")} | Lingping Club`;
    }

    function goTo(step) {
        if (step === 2 && !people().length) step = S.step === 3 ? 1 : 3; // no one to thank
        S.step = step;
        S.openRow = null; S.draft = null;
        render();
        window.scrollTo(0, 0);
        root.querySelector(".rf-h")?.focus();
    }

    function renderSkeleton() {
        root.innerHTML = `
            ${headerHtml({ skip: false })}
            <div class="rf-skel rf-skel-card"></div>
            <div class="rf-skel rf-skel-h"></div>
            <div class="rf-skel rf-skel-line"></div>
            <div class="rf-skel rf-skel-stars"></div>
            <span class="rf-sr" role="status">${esc(tr("loading", "Loading..."))}</span>`;
    }

    function renderGate(kind) {
        const back = urlSessionId ? `reflect.html?sessionId=${encodeURIComponent(urlSessionId)}` : "past-sessions.html";
        const loginHref = `login.html?returnUrl=${encodeURIComponent(new URL(back, location.href).href)}`;
        const map = {
            login: [tr("rfLoginNeeded", "Log in to reflect on your session."), loginHref, tr("rfLoginToReflect", "Log in to reflect")],
            expired: [tr("rfExpired", "This link has expired."), loginHref, tr("rfLoginToReflect", "Log in to reflect")],
            closed: [tr("rfNotOpen", "This session isn't open for reflections."), "index.html", tr("rfBackToEvents", "Back to events")],
            failed: [tr("rfLoadFailed", "Couldn't load this session."), null, tr("rfTryAgain", "Try again")]
        };
        const [msg, href, cta] = map[kind] || map.failed;
        const action = href
            ? `<a class="rf-primary rf-gate-btn" href="${esc(href)}">${esc(cta)}</a>`
            : `<button type="button" class="rf-primary rf-gate-btn" data-act="retry">${esc(cta)}</button>`;
        root.innerHTML = `
            ${headerHtml({ progress: false, skip: false })}
            <main class="rf-main rf-gate">
                <span class="rf-thanks-ic">${ICON.chat}</span>
                <h1 class="rf-h" tabindex="-1">${esc(msg)}</h1>
                ${action}
            </main>`;
        root.querySelector(".rf-h")?.focus();
    }

    // ---------- events ----------

    root.addEventListener("click", e => {
        const el = e.target.closest("[data-act], [data-rate], [data-tag], [data-ktag], [data-prompt]");
        if (!el || !root.contains(el)) return;

        if (el.dataset.rate) { setRating(Number(el.dataset.rate)); return; }

        if (el.dataset.tag) {
            const key = el.dataset.tag;
            S.tags.has(key) ? S.tags.delete(key) : S.tags.add(key);
            el.setAttribute("aria-pressed", S.tags.has(key));
            return;
        }

        if (el.dataset.ktag && S.draft) {
            const key = el.dataset.ktag;
            S.draft.tags.has(key) ? S.draft.tags.delete(key) : S.draft.tags.add(key);
            el.setAttribute("aria-pressed", S.draft.tags.has(key));
            const next = root.querySelector('[data-act="next"]');
            if (next) next.textContent = kudosPrimaryLabel();
            return;
        }

        if (el.dataset.prompt) { addPrompt(Number(el.dataset.prompt)); return; }

        const act = el.dataset.act;
        if (act === "retry") { load(); return; }
        if (act === "row") { toggleRow(el.closest("[data-person]").dataset.person); return; }
        if (act === "kudos-done") { kudosDone(); return; }
        if (act === "back") { S.step === 2 ? leaveKudosStep(1) : goTo(S.step === 3 ? 2 : 1); return; }
        if (act === "skip") { S.step === 2 ? leaveKudosStep(3) : goTo(S.step + 1); return; }
        if (act === "next") { onNext(); }
    });

    root.addEventListener("input", e => {
        if (e.target.id === "rfComment") S.comment = e.target.value;
        if (e.target.id === "rfNote" && S.draft) {
            S.draft.note = e.target.value;
            document.getElementById("rfNoteCount").textContent = noteCount(S.draft.note);
        }
        if (e.target.id === "rfText") { S.reflection = e.target.value; onReflectionInput(); }
    });

    // Arrow keys move through the stars like any radio group.
    root.addEventListener("keydown", e => {
        if (e.target.matches?.(".rf-star")) {
            const cur = Number(e.target.dataset.rate);
            let n = null;
            if (e.key === "ArrowRight" || e.key === "ArrowUp") n = Math.min(5, cur + 1);
            if (e.key === "ArrowLeft" || e.key === "ArrowDown") n = Math.max(1, cur - 1);
            if (n) { e.preventDefault(); setRating(n, { focus: true }); }
        }
        if (e.target.id === "rfNote" && e.key === "Enter") { e.preventDefault(); kudosDone(); }
    });

    async function onNext() {
        if (S.busy) return;
        if (S.step === 1) {
            if (!S.rating) return;
            S.busy = true;
            const btn = root.querySelector('[data-act="next"]');
            btn.disabled = true;
            setError("");
            try {
                await saveFeedback();
                S.busy = false;
                goTo(2);
            } catch (err) {
                S.busy = false;
                if (handleFatal(err)) return;
                setError(errorText(err));
                btn.disabled = false;
            }
            return;
        }
        if (S.step === 2) { leaveKudosStep(3); return; }
        if (S.step === 3) { postReflection(); }
    }

    // ---------- load ----------

    async function load() {
        if (!token && !userId) { renderGate("login"); return; }
        if (!token && !urlSessionId) { renderGate("closed"); return; }
        renderSkeleton();
        try {
            S.ctx = await api("GET", "/reflect/context");
        } catch (err) {
            // A stale email link, but they're logged in here: carry on as themselves.
            if (token && userId && urlSessionId && err.status === 401) { token = null; return load(); }
            renderGate(err.status === 401 ? "expired" : (err.status === 403 || err.status === 404) ? "closed" : "failed");
            return;
        }

        const f = S.ctx.myFeedback;
        if (f && f.rating) {
            S.rating = f.rating;
            S.rated = true;
            (f.tags || []).forEach(k => S.tags.add(k));
            S.comment = f.comment || "";
        }
        (S.ctx.myKudos || []).forEach(k => S.kudos.set(String(k.toUserId), { tags: k.tags || [], note: k.note || "" }));

        S.step = params.get("step") === "kudos" ? (people().length ? 2 : 3) : 1;
        render();

        // A star tapped in the email or on the home card: select and save it now.
        if (S.step === 1 && urlRating >= 1 && urlRating <= 5 && urlRating !== f?.rating) setRating(urlRating);
    }

    load();
})();
