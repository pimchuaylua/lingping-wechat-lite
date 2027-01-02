/**
 * reflect.js: the after-session reflect flow (reflect.html).
 *
 *   Step 1  How did you feel?   stars (saved on tap) + tags (+ comment for 1–3)
 *   Step 2  Reflect with us     a Feed post, with @mentions (js/mentions.js)
 *   Step 3  Anyone else?        one optional thank-you note to one person
 *   Step 4  Thanks
 *
 * Steps 1 and 4 also lead to the private report form (js/report-form.js).
 *
 * The caller is `t` (email token, no login needed) or the logged-in `userId`.
 * Labels for ratings and tags come from GET /reflect/context; we only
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
    const reportRoot = document.getElementById("rfReport");

    const S = {
        ctx: null,
        step: 1,
        rating: null,          // what the stars show
        rated: false,          // a rating reached the server
        tags: new Set(),
        comment: "",
        text: "",              // the post being written
        canReport: false,      // private reports are open
        mentions: [],          // [{ userId, name }] the text mentions
        tip: null,             // the last prompt tapped
        posted: null,          // this visit's post: { id, text, mentions, notified: [userId] }
        sent: new Set(),       // user ids they already sent kudos for this session
        picking: false,        // the people list is showing
        person: null,          // who the note is for
        note: "",
        notedTo: null,         // who got a note on this visit
        seenKudos: false,      // for counting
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
        if (err && ["REFLECTION_EMPTY", "KUDOS_LIMIT_REACHED", "MENTION_INVALID_USER"].includes(err.code) && err.message) return err.message;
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
        bell: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9zM10 20a2.2 2.2 0 0 0 4 0"/></svg>`,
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
    // Labels come from the API in English; ReflectLabels swaps in Chinese / Thai by key.
    const RL = window.ReflectLabels;
    function ratingLabel(n) {
        const en = labels().ratings?.[n] || "";
        return RL ? RL.rating(n, en) : en;
    }
    function tagLabel(key, en) { return RL ? RL.tag(key, en, S.ctx?.session?.languages || []) : en; }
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
            `<button type="button" class="rf-chip" data-tag="${esc(key)}" aria-pressed="${S.tags.has(key)}">${esc(tagLabel(key, label))}</button>`).join("");
        return `
            <section class="rf-card" aria-labelledby="rfTagsH">
                <h2 class="rf-card-h" id="rfTagsH">${esc(low ? tr("rfBetterTitle", "What could have been better?") : tr("rfGoodTitle", "What made it good?"))}</h2>
                <p class="rf-card-sub">${esc(tr("rfPickAny", "Pick any that fit"))}</p>
                <div class="rf-chips">${chips}</div>
                <div id="rfUrgent" aria-live="polite"></div>
                ${low ? `
                    <label class="rf-label" for="rfComment">${esc(tr("rfTellMore", "Tell us more (optional)"))}</label>
                    <textarea class="rf-textarea" id="rfComment" rows="3" maxlength="1000" placeholder="${esc(tr("rfTellMorePh", "What happened? This goes only to the Lingping team."))}">${esc(S.comment)}</textarea>
                    <p class="rf-private">${ICON.lock}<span>${esc(tr("rfPrivateNote", "Only the Lingping team sees this."))}</span></p>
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
            <div id="rfTags">${tagsCardHtml()}</div>
            <div id="rfNotice"></div>`;
    }

    // ---------- report someone privately ----------

    const REPORT_TAGS = ["disrespected", "someone_rude", "unsafe_uncomfortable"];
    const pickedReportTag = () => isLow(S.rating) && REPORT_TAGS.some(k => S.tags.has(k));

    // At the bottom of step 1. Once a tag says someone was the problem, it
    // stands out right under the tags instead.
    function placeNotice() {
        if (!S.canReport || S.step !== 1) return;
        const strong = pickedReportTag();
        const target = document.getElementById(strong ? "rfUrgent" : "rfNotice");
        if (!target || target.firstElementChild) return;
        root.querySelector(".rp-notice")?.remove();
        target.innerHTML = ReportForm.noticeHtml({ strong });
    }

    // The flow is only hidden meanwhile, so nothing they filled in is lost.
    let scrollBefore = 0;
    function openReport() {
        scrollBefore = window.scrollY;
        root.hidden = true;
        reportRoot.hidden = false;
        history.pushState({ report: true }, "");
        ReportForm.open(reportRoot, {
            token, userId,
            sessionId: sessionId(),
            sessionHtml: sessionCardHtml(),
            source: S.step === 4 ? "end_screen" : pickedReportTag() ? "low_rating" : "stars",
            onBack: () => history.back()
        });
    }

    // Back, on the form or in the browser.
    window.addEventListener("popstate", () => {
        if (reportRoot.hidden) return;
        reportRoot.hidden = true;
        reportRoot.innerHTML = "";
        root.hidden = false;
        window.scrollTo(0, scrollBefore);
        root.querySelector('[data-act="report"]')?.focus({ preventScroll: true });
    });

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
            placeNotice();
            const next = root.querySelector('[data-act="next"]');
            if (next) next.disabled = false;
            if (focus) stars.querySelector(`[data-rate="${n}"]`)?.focus();
        }
        setError("");
        saveFeedback().catch(err => { if (!handleFatal(err)) setError(errorText(err)); });
    }

    // ---------- step 2: the post ----------

    const PROMPTS = [
        {
            key: "rfPromptLearned", en: "New things I learned",
            title: ["rfTipLearned", "What new things did you learn?"],
            body: ["rfTipLearnedBody", "It can be about the world, a culture, or how other people live."]
        },
        {
            key: "rfPromptWords", en: "Words I'll use",
            title: ["rfTipWords", "Which words will you use?"],
            body: ["rfTipWordsBody", "Share the word, what it means, and how you'd use it."]
        },
        {
            key: "rfPromptViews", en: "New perspectives",
            title: ["rfTipViews", "What hadn't you thought about before?"],
            body: ["rfTipViewsBody", "It can be a new idea, or another way of looking at something."]
        }
    ];
    const THANK_TIP = {
        title: ["rfTipThank", "Anyone you want to thank?"],
        body: ["rfTipThankBody", "Share what you learned from them, how they made you think, or what you appreciated. Type @ to mention them."]
    };
    let picker = null; // Mentions.picker on the text box

    function tipHtml() {
        // Nobody else was there: nobody to thank, so start with the first prompt.
        const tip = S.tip || (people().length ? THANK_TIP : PROMPTS[0]);
        return `<h2>${esc(tr(...tip.title))}</h2><p>${esc(tr(...tip.body))}</p>`;
    }

    function charsLeft() {
        const n = S.text.length;
        return n > REFLECTION_MAX - 200 ? tr("rfCharsLeft", "{n} characters left", { n: REFLECTION_MAX - n }) : "";
    }

    // "We'll tell Guy: “Melly mentioned you in a post!”"
    function tellHtml() {
        if (!S.ctx.mentionEmails || !S.mentions.length || picker?.isOpen()) return "";
        const line = esc(tr("rfWillTell", "We'll tell {names}: “{writer} mentioned you in a post!”", { writer: S.ctx.me?.displayName || "" }));
        // Names go in last, so a name can't be taken for part of the template.
        return `${ICON.bell}<span>${line.replace("{names}", () => `<b>${esc(joinNames(S.mentions.map(m => m.name)))}</b>`)}</span>`;
    }

    function postHtml() {
        const title = `
            <h1 class="rf-h" tabindex="-1">${esc(tr("rfPostTitle", "Reflect with us"))}</h1>
            <p class="rf-sub">${esc(tr("rfPostSub", "A few lines is plenty. It's shared on the Feed."))}</p>`;
        // Back from the last step: it's posted, so there is nothing to post again.
        if (S.posted) {
            return `${title}
                <div class="rf-card rf-posted">
                    <p class="rf-posted-h"><span class="rf-done-ic">${ICON.check}</span>${esc(tr("rfThanksPost", "Your post is on the Feed"))}</p>
                    <p class="rf-posted-text">${Mentions.html(S.posted.text, S.posted.mentions)}</p>
                </div>`;
        }
        return `${title}
            ${S.ctx.myFeedback?.hasReflection ? `<p class="rf-already">${esc(tr("rfAlreadyShared", "You already shared a reflection. Anything new will be a new post."))}</p>` : ""}
            <div class="rf-card rf-write">
                <div class="rf-tip" id="rfTip" aria-live="polite">${tipHtml()}</div>
                <div class="rf-prompts">
                    ${people().length ? `<button type="button" class="rf-prompt rf-prompt-thank" data-act="thank">${esc(tr("rfThankSomeone", "@ Thank someone"))}</button>` : ""}
                    ${PROMPTS.map((p, i) => `<button type="button" class="rf-prompt" data-prompt="${i}">+ ${esc(tr(p.key, p.en))}</button>`).join("")}
                </div>
                <label class="rf-sr" for="rfText">${esc(tr("rfPostLabel", "Your post"))}</label>
                <textarea class="rf-textarea" id="rfText" rows="5" maxlength="${REFLECTION_MAX}" placeholder="${esc(people().length
                    ? tr("rfPostPh", "Type @ to mention someone. Share what you learned from them, and what you appreciated…")
                    : tr("rfPostPhAlone", "Share what you learned…"))}">${esc(S.text)}</textarea>
                <div class="mention-list" id="rfMentions" hidden></div>
                <p class="rf-count rf-count-right" id="rfTextCount" aria-live="polite">${esc(charsLeft())}</p>
                <div class="rf-tell" id="rfTell" aria-live="polite"></div>
            </div>
            <p class="rf-err" id="rfErr" role="alert" hidden></p>`;
    }

    // Runs after the step is on the page.
    function mountPost() {
        const ta = document.getElementById("rfText");
        picker = null;
        if (!ta) return;
        picker = Mentions.picker(ta, document.getElementById("rfMentions"), { people: people(), avatar, onChange: onPostChange, mentions: S.mentions });
        onPostChange();
    }

    function onPostChange() {
        const ta = document.getElementById("rfText");
        if (!ta || !picker) return;
        S.text = ta.value;
        S.mentions = picker.mentioned();
        document.getElementById("rfTextCount").textContent = charsLeft();
        document.getElementById("rfTell").innerHTML = tellHtml();
        const btn = root.querySelector('[data-act="next"]');
        if (btn && !S.busy) btn.textContent = postPrimaryLabel();
    }

    function postPrimaryLabel() {
        return S.text.trim() && !S.posted ? tr("rfPostNext", "Post & next") : tr("rfNext", "Next");
    }

    function postFooter() {
        return footerHtml(true, `<button type="button" class="rf-primary" data-act="next">${esc(postPrimaryLabel())}</button>`);
    }

    // A prompt: its tip, and its words at the end with an empty line before them.
    function addToPost(words, tip) {
        S.tip = tip;
        document.getElementById("rfTip").innerHTML = tipHtml();
        const ta = document.getElementById("rfText");
        const kept = ta.value.replace(/\s+$/, "");
        const insert = `${kept ? "\n\n" : ""}${words}`;
        if (kept.length + insert.length <= REFLECTION_MAX) ta.setRangeText(insert, kept.length, ta.value.length, "end");
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
        ta.scrollTop = ta.scrollHeight;
        picker.refresh();
    }

    async function postAndNext() {
        const text = S.text.trim();
        if (!text || S.posted) { goTo(3); return; }
        S.busy = true;
        const btn = root.querySelector('[data-act="next"]');
        const ta = document.getElementById("rfText");
        btn.disabled = true;
        ta.readOnly = true;
        btn.textContent = tr("rfPosting", "Posting…");
        setError("");
        try {
            const ids = S.mentions.map(m => m.userId);
            const data = await api("POST", "/reflect/reflection", { text, ...(ids.length ? { mentionedUserIds: ids } : {}) });
            S.posted = { id: data.learningId, text, mentions: data.mentions || [], notified: data.notifiedUserIds || [] };
            S.busy = false;
            if (S.step === 2) goTo(3);
        } catch (err) {
            S.busy = false;
            if (handleFatal(err)) return;
            setError(errorText(err));
            btn.disabled = false;
            ta.readOnly = false;
            btn.textContent = postPrimaryLabel();
        }
    }

    // ---------- step 3: a thank-you note (optional) ----------
    // One note to one person. The list shows only after they ask for it.

    const STARTERS = [
        ["rfStarter1", "Thanks for being there. You…"],
        ["rfStarter2", "I enjoyed talking about…"],
        ["rfStarter3", "I appreciated how you…"]
    ];
    const starterText = s => tr(...s).replace(/…$/, "").trim();
    const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

    const isBareStarter = note => STARTERS.some(s => starterText(s) === note);

    function noteReady() {
        const note = S.note.trim();
        return Array.from(note).length >= (CJK.test(note) ? 4 : 10) && !isBareStarter(note);
    }

    function thankedInPost(p) {
        return !!S.posted?.mentions.some(m => m.userId === p._id);
    }

    function personHtml(p) {
        const open = S.person === p._id;
        const sub = thankedInPost(p) ? tr("rfThankedInPost", "You thanked them in your post") : p.isHost ? tr("mentionHost", "Host") : "";
        const button = open
            ? `<button type="button" class="rf-skip" data-act="cancel">${esc(tr("rfCancel", "Cancel"))}</button>`
            : S.sent.has(p._id)
                ? `<span class="rf-note-sent">${ICON.check}${esc(tr("rfNoteSent", "Note sent"))}</span>`
                : `<button type="button" class="rf-outline-sm" data-act="write" aria-label="${esc(tr("rfWriteNoteTo", "Write a note to {name}", { name: p.displayName }))}">${esc(tr("rfWriteNote", "Write a note"))}</button>`;
        return `
            <div class="rf-person" data-person="${esc(p._id)}">
                <div class="rf-person-row">
                    ${avatar(p)}
                    <span class="rf-person-name">${esc(p.displayName)}${sub ? `<small>${esc(sub)}</small>` : ""}</span>
                    ${button}
                </div>
                ${open ? `
                    <div class="rf-note-panel">
                        <label for="rfNote">${esc(tr("rfNoteQuestion", "What did you appreciate about talking with {name}?", { name: p.displayName }))}</label>
                        <div class="rf-prompts">
                            ${STARTERS.map((s, i) => `<button type="button" class="rf-prompt" data-starter="${i}">${esc(tr(...s))}</button>`).join("")}
                        </div>
                        <textarea class="rf-textarea" id="rfNote" rows="3" maxlength="${NOTE_MAX}" placeholder="${esc(tr("rfNotePh", "One sentence is enough"))}">${esc(S.note)}</textarea>
                        <p class="rf-note-foot"><span>${esc(tr("rfNotePrivate", "Only {name} sees this, with your name.", { name: p.displayName }))}</span><span id="rfNoteCount" aria-live="polite">${noteCount()}</span></p>
                    </div>` : ""}
            </div>`;
    }

    function noteCount() {
        return S.note.length > 150 ? `${S.note.length}/${NOTE_MAX}` : "";
    }

    function kudosHtml() {
        const rest = people().filter(p => !thankedInPost(p));
        const shown = S.person ? people().filter(p => p._id === S.person) : rest.length ? rest : people();
        return `
            <div class="rf-thank-intro">
                <h1 class="rf-h" tabindex="-1">${esc(tr("rfElseTitle", "Anyone else you want to thank?"))}</h1>
                <p class="rf-optional">${esc(tr("rfElseOptional", "This is totally optional!"))}</p>
                <p class="rf-sub">${esc(tr("rfElseSub", "If someone made the conversation better, let them know."))}</p>
            </div>
            ${S.picking
                ? `<div class="rf-card rf-people">${shown.map(personHtml).join("")}</div>`
                : `<button type="button" class="rf-outline rf-start-note" data-act="pick">${esc(tr("rfSendNote", "Send a short note"))}</button>`}
            <p class="rf-err" id="rfErr" role="alert" hidden></p>`;
    }

    function kudosPrimaryHtml() {
        const p = people().find(x => x._id === S.person);
        const label = !p ? tr("rfFinishNoNote", "Finish without a note")
            : noteReady() ? tr("rfSendTo", "Send to {name}", { name: p.displayName })
                : tr("rfWriteToSend", "Write a short note to send");
        return `<button type="button" class="rf-primary" data-act="next" ${p && !noteReady() ? "disabled" : ""}><span>${esc(label)}</span></button>`;
    }

    function kudosFooter() {
        return footerHtml(true, kudosPrimaryHtml());
    }

    function onNoteInput(value) {
        S.note = value;
        document.getElementById("rfNoteCount").textContent = noteCount();
        if (!S.busy) root.querySelector('[data-act="next"]').outerHTML = kudosPrimaryHtml();
    }

    function useStarter(i) {
        const ta = document.getElementById("rfNote");
        const typed = ta.value.trim();
        // Never over something they wrote themselves.
        const next = `${typed && !isBareStarter(typed) ? `${typed} ` : ""}${starterText(STARTERS[i])} `;
        if (next.length <= NOTE_MAX) ta.value = next;
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
        onNoteInput(ta.value);
    }

    function choosePerson(id, focusSel) {
        S.picking = true;
        S.person = id;
        S.note = "";
        render();
        root.querySelector(focusSel)?.focus({ preventScroll: true });
        // Their card at the top, so the note isn't under the buttons or the keyboard.
        root.querySelector(".rf-people").scrollIntoView({ block: id ? "start" : "nearest" });
    }

    async function sendNote() {
        if (!S.person) { count("kudos_step_skipped"); goTo(4); return; }
        if (!noteReady()) return;
        S.busy = true;
        const btn = root.querySelector('[data-act="next"]');
        const ta = document.getElementById("rfNote");
        btn.disabled = true;
        ta.readOnly = true;
        setError("");
        try {
            await api("PUT", "/kudos", { toUserId: S.person, note: S.note.trim() });
            S.sent.add(S.person);
            S.notedTo = S.person;
            S.busy = false;
            goTo(4);
        } catch (err) {
            S.busy = false;
            if (handleFatal(err)) return;
            setError(errorText(err));
            btn.disabled = false;
            ta.readOnly = false;
        }
    }

    // Counting only: never in the way.
    function count(event) {
        api("POST", "/reflect/events", { event }).catch(err => console.error(err));
    }

    // ---------- step 4: thanks ----------

    function thanksHtml() {
        const lines = [];
        if (S.rated || S.ctx.myFeedback?.rating) lines.push(esc(tr("rfThanksFeedback", "Your feedback went to the Lingping team")));
        const names = ids => joinNames(people().filter(p => ids.includes(p._id)).map(p => p.displayName));
        if (S.posted) {
            lines.push(`${esc(tr("rfThanksPost", "Your post is on the Feed"))} · <a href="feed-detail.html?postId=${encodeURIComponent(S.posted.id)}">${esc(tr("rfSeePost", "See your post"))}</a>`);
            if (S.posted.notified.length) lines.push(esc(tr("rfThanksTold", "We told {names} that you mentioned them", { names: names(S.posted.notified) })));
        }
        if (S.notedTo) lines.push(esc(tr("rfThanksNote", "Your note went to {name}", { name: names([S.notedTo]) })));
        return `
            <div class="rf-thanks">
                <span class="rf-thanks-ic">${ICON.heart}</span>
                <h1 class="rf-h" tabindex="-1">${esc(tr("rfThanksTitle", "Thanks for reflecting"))}</h1>
                <p class="rf-sub">${esc(tr("rfThanksSub", "It helps us make every session feel like this one."))}</p>
            </div>
            ${lines.length ? `<ul class="rf-card rf-done-list">${lines.map(l => `<li><span class="rf-done-ic">${ICON.check}</span><span>${l}</span></li>`).join("")}</ul>` : ""}
            ${S.canReport ? `<p class="rp-end">${esc(tr("rpEndText", "Did someone make you feel uncomfortable or unsafe?"))}<br><button type="button" class="rp-link" data-act="report">${esc(tr("rpNoticeBtn", "Report it privately"))}</button></p>` : ""}`;
    }

    function thanksFooter() {
        return footerHtml(false, `<a class="rf-primary" href="index.html">${esc(tr("rfBackToEvents", "Back to events"))}</a>`);
    }

    // ---------- rendering ----------

    function render() {
        const step = S.step;
        const body = step === 1 ? feelHtml() : step === 2 ? postHtml() : step === 3 ? kudosHtml() : thanksHtml();
        const foot = step === 1 ? feelFooter() : step === 2 ? postFooter() : step === 3 ? kudosFooter() : thanksFooter();
        root.innerHTML = `
            ${step === 4 ? headerHtml({ progress: false, skip: false }) : headerHtml()}
            ${step === 4 ? "" : sessionCardHtml()}
            <main class="rf-main">${body}</main>
            ${foot}`;
        if (step === 1) placeNotice();
        if (step === 2) mountPost();
        if (step === 3 && !S.seenKudos) { S.seenKudos = true; count("kudos_step_shown"); }
        document.title = `${tr("rfPageTitle", "Reflect")} | Lingping Club`;
    }

    function goTo(step) {
        if (step === 3 && !people().length) step = 4; // no one to thank
        S.step = step;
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
        const el = e.target.closest("[data-act], [data-rate], [data-tag], [data-prompt], [data-starter]");
        if (!el || !root.contains(el)) return;

        if (el.dataset.rate) { setRating(Number(el.dataset.rate)); return; }

        if (el.dataset.tag) {
            const key = el.dataset.tag;
            S.tags.has(key) ? S.tags.delete(key) : S.tags.add(key);
            el.setAttribute("aria-pressed", S.tags.has(key));
            placeNotice();
            return;
        }

        if (S.busy && S.step > 1) return; // a post or note is on its way

        if (el.dataset.prompt) {
            const p = PROMPTS[Number(el.dataset.prompt)];
            addToPost(`${tr(p.key, p.en)}: `, p);
            return;
        }
        if (el.dataset.starter) { useStarter(Number(el.dataset.starter)); return; }

        const act = el.dataset.act;
        if (act === "retry") { load(); return; }
        if (act === "report") { openReport(); return; }
        if (act === "thank") { addToPost(tr("rfThankYouAt", "Thank you @"), THANK_TIP); return; }
        if (act === "pick") { choosePerson(null, ".rf-outline-sm"); return; }
        if (act === "write") { choosePerson(el.closest("[data-person]").dataset.person, "#rfNote"); return; }
        if (act === "cancel") { choosePerson(null, ".rf-outline-sm"); return; }
        if (act === "back") { goTo(S.step - 1); return; }
        if (act === "skip") { // sends nothing
            if (S.step === 3) count("kudos_step_skipped");
            goTo(S.step + 1);
            return;
        }
        if (act === "next") { onNext(); }
    });

    root.addEventListener("input", e => {
        if (e.target.id === "rfComment") S.comment = e.target.value;
        if (e.target.id === "rfNote") onNoteInput(e.target.value);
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
        if (S.step === 2) { postAndNext(); return; }
        if (S.step === 3) { sendNote(); }
    }

    // ---------- load ----------

    async function load() {
        if (!token && !userId) { renderGate("login"); return; }
        if (!token && !urlSessionId) { renderGate("closed"); return; }
        renderSkeleton();
        try {
            [S.ctx, S.canReport] = await Promise.all([api("GET", "/reflect/context"), ReportForm.available({ token, userId })]);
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
        (S.ctx.myKudos || []).forEach(k => S.sent.add(String(k.toUserId)));

        S.step = params.get("step") === "kudos" ? (people().length ? 3 : 2) : 1;
        render();

        // A star tapped in the email or on the home card: select and save it now.
        if (S.step === 1 && urlRating >= 1 && urlRating <= 5 && urlRating !== f?.rating) setRating(urlRating);
    }

    load();
})();
