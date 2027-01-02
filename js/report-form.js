/**
 * report-form.js: "Report someone privately". Used on its own page
 * (report.html) and as a screen inside the reflect flow (js/reflect.js).
 *
 *   ReportForm.available({ token, userId })   → true when reports are open to them
 *   ReportForm.open(root, {
 *       token, userId,        // the caller: email token or logged-in member
 *       sessionId,            // known session; without it the form asks which one
 *       sessionHtml,          // optional card about that session
 *       source,               // stars | low_rating | end_screen | guidelines
 *       onBack                // Back was tapped
 *   })
 *
 * Nothing is kept in the browser: other people may use the same device. Don't
 * log what's in the form either.
 */
(function () {
    const { BASE_URL, API_KEY } = window.CONFIG;
    const TEXT_MAX = 2000;
    const OTHER_MAX = 200;
    const OTHER = "other";

    const FEELINGS = [
        ["uncomfortable", "rpUncomfortable", "Uncomfortable"],
        ["unsafe", "rpUnsafe", "Unsafe"],
        ["intimidated", "rpIntimidated", "Intimidated"],
        ["disrespected", "rpDisrespected", "Disrespected"]
    ];

    const SHIELD = size => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3l7.5 3v5.5c0 4.6-3.1 8-7.5 9.5-4.4-1.5-7.5-4.9-7.5-9.5V6z"/></svg>`;
    const CLOSE = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18"/></svg>`;
    const LOCK = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`;

    function tr(key, en, vars) {
        let s = typeof t === "function" ? t(key) : "";
        if (!s || s === key) s = en;
        return String(s).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? vars[k] : m));
    }
    const esc = v => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

    function locale() {
        const lang = window.getSiteLanguage ? getSiteLanguage() : "en";
        return lang === "zh" ? "zh-CN" : lang === "th" ? "th-TH" : "en-US";
    }

    // Random id for one report, so sending it twice still makes one.
    function newId() {
        return [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("");
    }

    async function api(method, path, caller, body) {
        const who = caller.token ? { t: caller.token } : { userId: caller.userId };
        const opts = { method, headers: { "X-API-KEY": API_KEY } };
        let url = `${BASE_URL}${path}`;
        if (method === "GET") {
            const query = Object.entries({ ...who, ...body }).filter(([, v]) => v);
            url += `?${new URLSearchParams(query)}`;
        } else {
            opts.headers["Content-Type"] = "application/json";
            opts.body = JSON.stringify({ ...who, ...body });
        }
        let res;
        try { res = await fetch(url, opts); } catch (e) { throw Object.assign(new Error("network"), { status: 0 }); }
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
        return json.data;
    }

    function available(caller) {
        return api("GET", "/reports/availability", caller).then(d => d?.available === true).catch(() => false);
    }

    function topHtml() {
        return `
            <header class="rf-top">
                <a class="rf-icon-btn" href="index.html" aria-label="${esc(tr("rfClose", "Close"))}">${CLOSE}</a>
                <span></span><span></span>
            </header>`;
    }

    // A screen with only a message: log in, couldn't load, not open.
    function gate(root, { title, text = "", action, retry }) {
        root.innerHTML = `
            ${topHtml()}
            <main class="rf-main rf-gate">
                <span class="rf-thanks-ic">${SHIELD(36)}</span>
                <h1 class="rf-h" tabindex="-1">${esc(title)}</h1>
                ${text ? `<p class="rf-sub">${esc(text)}</p>` : ""}
                ${action}
                <p class="rp-contact"><a href="join-us.html">${esc(tr("rpContactUs", "Or contact us directly"))}</a></p>
            </main>`;
        root.querySelector(".rf-h").focus();
        if (retry) root.querySelector("[data-retry]").addEventListener("click", retry);
    }

    function open(root, opts) {
        const caller = { token: opts.token || null, userId: opts.userId || null };
        const F = {
            sessionId: opts.sessionId || "",
            people: [],
            feelings: new Set(),
            who: new Set(),       // user ids, and OTHER
            busy: false,
            last: null            // { key, id } of the last try
        };
        const $ = sel => root.querySelector(sel);
        const load = sessionId => api("GET", "/reports/form", caller, { sessionId });

        function chip(attr, value, label, on) {
            return `<button type="button" class="rf-chip rp-chip" data-${attr}="${esc(value)}" aria-pressed="${on}">${esc(label)}</button>`;
        }

        // People from the session and "Someone else"; no session, only the box.
        function whoHtml() {
            const typed = $("#rpOther")?.value || "";
            const showBox = !F.people.length || F.who.has(OTHER);
            return `
                ${F.people.length ? `<div class="rf-chips">
                    ${F.people.map(p => chip("who", p._id, p.displayName, F.who.has(p._id))).join("")}
                    ${chip("who", OTHER, tr("rpSomeoneElse", "Someone else"), F.who.has(OTHER))}
                </div>` : ""}
                <input class="rf-input rp-other" id="rpOther" type="text" maxlength="${OTHER_MAX}" autocomplete="off" ${showBox ? "" : "hidden"}
                    aria-label="${esc(tr("rpOtherLabel", "Name or description of the person"))}"
                    placeholder="${esc(tr("rpOtherPh", "Their name, or how we can recognize them"))}" value="${esc(typed)}">`;
        }

        function sessionPickerHtml(sessions) {
            const date = s => new Date(s.startTime).toLocaleDateString(locale(), { weekday: "short", month: "short", day: "numeric" });
            return `
                <div class="rp-q">
                    <label class="rp-label" for="rpSession">${esc(tr("rpWhichSession", "Which session was it?"))}</label>
                    <select class="rf-input" id="rpSession" autocomplete="off">
                        <option value="">${esc(tr("rpNoSession", "Not about a session"))}</option>
                        ${sessions.map(s => `<option value="${esc(s._id)}">${esc(`${date(s)} · ${s.title}`)}</option>`).join("")}
                    </select>
                    <p class="rp-note" id="rpSessionErr" role="alert" hidden></p>
                </div>`;
        }

        function formHtml(sessions) {
            return `
                ${topHtml()}
                ${opts.sessionHtml || ""}
                <main class="rf-main">
                    <h1 class="rf-h" tabindex="-1">${esc(tr("rpTitle", "Tell us what happened"))}</h1>
                    <p class="rf-sub rp-sub">${esc(tr("rpSub", "If someone made you feel uncomfortable, unsafe, intimidated or disrespected, please report it. We take it seriously."))}</p>
                    <div class="rf-card rp-form">
                        ${opts.sessionId ? "" : sessionPickerHtml(sessions)}
                        <div class="rp-q" role="group" aria-labelledby="rpFeelH">
                            <h2 class="rp-label" id="rpFeelH">${esc(tr("rpFeel", "How did it make you feel?"))}</h2>
                            <div class="rf-chips">${FEELINGS.map(([key, k, en]) => chip("feel", key, tr(k, en), false)).join("")}</div>
                        </div>
                        <div class="rp-q" role="group" aria-labelledby="rpWhoH">
                            <h2 class="rp-label" id="rpWhoH">${esc(tr("rpWho", "Who was it?"))} <span>${esc(tr("rpOptional", "(optional)"))}</span></h2>
                            <div id="rpWho">${whoHtml()}</div>
                        </div>
                        <div class="rp-q">
                            <label class="rp-label" for="rpText">${esc(tr("rpWhat", "What happened?"))}</label>
                            <textarea class="rf-textarea" id="rpText" rows="4" maxlength="${TEXT_MAX}" autocomplete="off" placeholder="${esc(tr("rpWhatPh", "Share as much or as little as you want"))}"></textarea>
                            <p class="rf-count rf-count-right" id="rpCount" aria-live="polite"></p>
                        </div>
                        <label class="rp-check"><input type="checkbox" id="rpContact" checked autocomplete="off"><span>${esc(tr("rpContactOk", "It's OK to contact me about this"))}</span></label>
                    </div>
                    <p class="rp-private">${LOCK}<span>${esc(tr("rpPrivate", "Only the Lingping team sees this. We won't tell them who reported it. If you're in danger right now, call local emergency services first."))}
                        <a href="community_guidelines.html" target="_blank" rel="noopener">${esc(tr("rpGuidelines", "Community guidelines"))}</a></span></p>
                </main>
                <footer class="rf-foot">
                    <p class="rf-err rp-err" id="rpErr" role="alert" hidden></p>
                    <div class="rf-foot-in">
                        <button type="button" class="rf-outline" data-act="back">${esc(tr("rfBack", "Back"))}</button>
                        <button type="button" class="rf-primary" data-act="send" disabled>${esc(tr("rpSend", "Send report"))}</button>
                    </div>
                </footer>`;
        }

        const ready = () => F.feelings.size > 0 || !!$("#rpText").value.trim();
        function update() {
            if (F.busy) return;
            $('[data-act="send"]').disabled = !ready();
            const n = $("#rpText").value.length;
            $("#rpCount").textContent = n > TEXT_MAX - 200 ? tr("rfCharsLeft", "{n} characters left", { n: TEXT_MAX - n }) : "";
        }
        function showError(msg) {
            $("#rpErr").textContent = msg;
            $("#rpErr").hidden = !msg;
        }

        function toggle(set, key, el) {
            set.has(key) ? set.delete(key) : set.add(key);
            el.setAttribute("aria-pressed", set.has(key));
        }

        // Another session: its people, and nobody picked yet. What they wrote stays.
        async function pickSession(id) {
            const err = $("#rpSessionErr");
            F.sessionId = id;
            F.people = [];
            F.who.clear();
            err.hidden = true;
            $("#rpWho").innerHTML = whoHtml();
            if (!id) return;
            try {
                const { people } = await load(id);
                if (F.sessionId !== id) return;
                F.people = people;
                if ($("#rpOther").value.trim()) F.who.add(OTHER);
                $("#rpWho").innerHTML = whoHtml();
            } catch (e) {
                if (F.sessionId !== id) return;
                err.textContent = tr("rpNoPeople", "We couldn't load who was there. You can type a name instead.");
                err.hidden = false;
            }
        }

        function body() {
            const other = !F.people.length || F.who.has(OTHER) ? $("#rpOther").value.trim() : "";
            const ids = [...F.who].filter(id => id !== OTHER);
            return {
                ...(F.sessionId ? { sessionId: F.sessionId } : {}),
                feelings: [...F.feelings],
                ...(ids.length ? { reportedUserIds: ids } : {}),
                ...(other ? { reportedOther: other } : {}),
                text: $("#rpText").value.trim(),
                contactOk: $("#rpContact").checked,
                source: opts.source
            };
        }

        async function send() {
            if (F.busy || !ready()) return;
            F.busy = true;
            const report = body();
            const key = JSON.stringify(report);
            // Trying again unchanged is the same report; edited, it's a new one.
            if (F.last?.key !== key) F.last = { key, id: newId() };
            const btn = $('[data-act="send"]');
            const fields = root.querySelectorAll(".rp-form button, .rp-form input, .rp-form select, .rp-form textarea, [data-act]");
            fields.forEach(el => { el.disabled = true; });
            btn.textContent = tr("rpSending", "Sending…");
            showError("");
            const post = () => api("POST", "/reports", caller, { ...report, requestId: F.last.id });
            try {
                await post().catch(e => {
                    // The email link expired, but they're logged in here.
                    const userId = localStorage.getItem("userId");
                    if (e.status !== 401 || !caller.token || !userId) throw e;
                    caller.token = null;
                    caller.userId = userId;
                    return post();
                });
                renderSent(report.contactOk);
            } catch (e) {
                F.busy = false;
                fields.forEach(el => { el.disabled = false; });
                btn.textContent = tr("rpSend", "Send report");
                update();
                showError(e.status === 429 ? tr("rpLimit", "You've sent the most reports we can take in one day. Please contact us directly.")
                    : e.status === 401 ? tr("rpExpired", "This link has expired. Log in to Lingping in another tab, then tap Send report again.")
                        : tr("rpFailed", "Your report wasn't sent. What you wrote is still here. Check your connection and try again."));
                btn.focus();
            }
        }

        function renderSent(contactOk) {
            root.innerHTML = `
                ${topHtml()}
                <main class="rf-main rp-sent">
                    <span class="rf-thanks-ic">${SHIELD(36)}</span>
                    <h1 class="rf-h" tabindex="-1">${esc(tr("rpSentTitle", "Thank you for telling us"))}</h1>
                    <p>${esc(tr("rpSentText", "We take this seriously. The Lingping team will read your report and decide what to do next."))}</p>
                    ${contactOk ? `<p>${esc(tr("rpSentContact", "We'll contact you privately to follow up."))}</p>` : ""}
                </main>
                <footer class="rf-foot"><div class="rf-foot-in"><a class="rf-primary" href="index.html">${esc(tr("rpDone", "Done"))}</a></div></footer>`;
            window.scrollTo(0, 0);
            $(".rf-h").focus();
        }

        function wire() {
            $(".rp-form").addEventListener("click", e => {
                const el = e.target.closest("[data-feel], [data-who]");
                if (!el) return;
                if (el.dataset.feel) { toggle(F.feelings, el.dataset.feel, el); update(); return; }
                toggle(F.who, el.dataset.who, el);
                if (el.dataset.who === OTHER) {
                    $("#rpOther").hidden = !F.who.has(OTHER);
                    if (F.who.has(OTHER)) $("#rpOther").focus();
                }
            });
            $("#rpText").addEventListener("input", update);
            $("#rpSession")?.addEventListener("change", e => pickSession(e.target.value));
            $('[data-act="back"]').addEventListener("click", () => opts.onBack());
            $('[data-act="send"]').addEventListener("click", send);
        }

        async function start() {
            root.innerHTML = `
                ${topHtml()}
                <div class="rf-skel rf-skel-h"></div><div class="rf-skel rf-skel-line"></div><div class="rf-skel rp-skel"></div>
                <span class="rf-sr" role="status">${esc(tr("loading", "Loading..."))}</span>`;
            window.scrollTo(0, 0);
            let data;
            try {
                data = await load(F.sessionId);
            } catch (e) {
                if (e.status === 401) { gate(root, loginGate()); return; }
                if (e.status === 404) { gate(root, { title: tr("rpNotOpen", "Reports aren't open here yet."), action: "" }); return; }
                gate(root, {
                    title: tr("rpLoadFailed", "Couldn't load the form."),
                    action: `<button type="button" class="rf-primary rf-gate-btn" data-retry>${esc(tr("rfTryAgain", "Try again"))}</button>`,
                    retry: start
                });
                return;
            }
            if (opts.sessionId) F.people = data.people;
            root.innerHTML = formHtml(data.sessions);
            wire();
            $(".rf-h").focus();
        }
        start();
    }

    function loginGate() {
        const back = new URL("report.html?source=guidelines", location.href).href;
        return {
            title: tr("rpLogin", "Log in to report someone"),
            text: tr("rpLoginSub", "You'll come right back to the form."),
            action: `<a class="rf-primary rf-gate-btn" href="login.html?returnUrl=${encodeURIComponent(back)}">${esc(tr("rpLoginBtn", "Log in"))}</a>`
        };
    }

    // The notice that leads to the form.
    function noticeHtml({ strong = false } = {}) {
        return `
            <section class="rp-notice${strong ? " rp-strong" : ""}" aria-labelledby="rpNoticeH">
                <div class="rp-notice-top">${SHIELD(22)}<div>
                    <h2 id="rpNoticeH">${esc(tr("rpNoticeTitle", "Did someone make you feel uncomfortable, unsafe, intimidated or disrespected?"))}</h2>
                    <p>${esc(tr("rpNoticeText", "Please tell us, even if it seems small. We take it seriously."))}</p>
                </div></div>
                <button type="button" class="rf-outline-sm" data-act="report">${esc(tr("rpNoticeBtn", "Report it privately"))}</button>
            </section>`;
    }

    window.ReportForm = { available, open, noticeHtml, showLogin: root => gate(root, loginGate()) };
})();
