/**
 * invite-card.js
 * "Invite Lingping friends": hosts pick members and Lingping emails them. In a pop-up from the
 * You're all set. Enjoy! page (js/hosting-done.js) and My Events (js/hosting-list.js), and, for
 * its hosts, on the session page (event-detail.html, js/event-page.js), behind the
 * invite_friends flag (js/flags.js). Hosts invite members they've met; each tap
 * emails an invite straight away. For anyone else there's Share event at the bottom.
 * Opens on members who speak the session's language, grouped by level, people the host
 * has met on top; the language
 * buttons switch to another one, or off for the plain "People you've met" list.
 *
 *   InviteCard.open({ sessionId, sessionFull, subtitle, onShare, from, trigger })
 *     the pop-up; Share event closes it first. trigger: the button that gets the focus back
 *   InviteCard.mount(el, { sessionId, sessionFull, subtitle, onShare, from, api })
 *     subtitle          optional, in place of the usual line under the title
 *     onShare           opens the share page (js/invite-share.js) for the same session
 *     from              where the card is, for share_link_used: event_page | all_set | my_events
 *     api               optional { suggestions, search, invite } (tests); default InviteCard.api()
 *
 * API (caller = ?userId=, locale en_US | zh_CN; TODO: JWT):
 *   GET  /reading-sessions/:id/invite-suggestions?language=   session | a code | left out
 *        a language   → { language, isSessionLanguage, sessionLevels, languages, groups: { helpers, rightLevel, otherLevels, unlisted } }
 *        without one, or the session has none → { language: null, languages, members (≤ 5) }
 *        languages = [{ code, isSession, friendCount }], in button order
 *   GET  /reading-sessions/:id/invite-search?q=        → { members: InviteMember[] } (≤ 10)
 *   POST /reading-sessions/:id/invites { inviteeId, source, language?, reason } → 201 (or 200 if already invited) { inviteId }
 *        source: suggestion | search | language; reason: join | help
 *   InviteMember = { userId, name, photoUrl, note, state: invitable | invited | joined | self }
 *                  in groups also level (…| null) and, in unlisted, languages: [code]
 *   Needs js/member-row.js and js/language-flags.js (+ its css).
 *   Errors (result.error): SESSION_FULL, SESSION_STARTED, ALREADY_JOINED, INVITE_LIMIT, NOT_HOST
 *   (lowercase codes are accepted too).
 * With the invite_mock flag on, the same functions answer from fake data.
 */
(function () {
    const DEBOUNCE_MS = 250;
    const MAX_QUERY = 40;
    const CHIPS_SHOWN = 4;
    const ROWS_SHOWN = 5;
    const SESSION = "session";   // the session's own language, whichever it is
    const LANG_CODES = ["en", "th", "zh", "ja", "yue", "es", "fr", "ru", "it", "de"];
    const LEVELS = ["beginner", "upper_beginner", "intermediate", "advanced"];
    const esc = s => MemberRow.esc(s);

    function tr(key, fallback, vars) {
        let text = fallback;
        if (typeof window.t === "function") {
            const v = window.t(key);
            if (v && v !== key) text = v;
        }
        return vars ? String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : text;
    }

    const langName = code => tr(`lang_${code}`, code);
    const levelName = level => tr(`ivLevel_${level}`, level);

    // "Intermediate", "Beginner to Advanced"; levels with a gap are listed.
    function levelsText(levels) {
        const at = levels.map(l => LEVELS.indexOf(l));
        if (levels.length > 1 && at.every((n, i) => !i || n === at[i - 1] + 1)) {
            return tr("ivLevelsTo", "{a} to {b}", { a: levelName(levels[0]), b: levelName(levels[levels.length - 1]) });
        }
        return levels.map(levelName).join(", ");
    }

    // The language whose name starts with what was typed (2+ letters), in the
    // site's language or English.
    function languageFor(query) {
        const q = query.toLocaleLowerCase();
        if ([...q].length < 2) return "";
        const names = code => [langName(code), typeof TRANSLATIONS !== "undefined" ? TRANSLATIONS[`lang_${code}`]?.en : ""];
        return LANG_CODES.find(code => names(code).some(n => n && n.toLocaleLowerCase().startsWith(q))) || "";
    }

    const track = (event, props) => window.Analytics && Analytics.track(event, props);

    /* ---------------- API ---------------- */

    class InviteError extends Error {
        constructor(status, code) { super(code || `HTTP ${status}`); this.status = status; this.code = String(code || "").toUpperCase(); }
    }

    function apiLocale() {
        const lang = window.getSiteLanguage ? window.getSiteLanguage() : "en";
        return lang === "zh" ? "zh_CN" : "en_US";
    }

    async function request(method, path, { query = {}, body } = {}) {
        const { BASE_URL, API_KEY } = window.CONFIG;
        const params = new URLSearchParams({ ...query, userId: localStorage.getItem("userId") || "", locale: apiLocale() });
        let res;
        try {
            res = await fetch(`${BASE_URL}${path}?${params}`, {
                method,
                headers: { "X-API-KEY": API_KEY, ...(body ? { "Content-Type": "application/json" } : {}) },
                body: body ? JSON.stringify(body) : undefined
            });
        } catch (e) {
            throw new InviteError(0, "NETWORK");
        }
        const json = await res.json().catch(() => ({}));
        if (!res.ok || json.status === false) throw new InviteError(res.status, json?.result?.error || json?.code || json?.error);
        return json.data ?? json;
    }

    const realApi = {
        suggestions: (id, language) => request("GET", `/reading-sessions/${encodeURIComponent(id)}/invite-suggestions`, { query: language ? { language } : {} }),
        search: (id, q) => request("GET", `/reading-sessions/${encodeURIComponent(id)}/invite-search`, { query: { q } }),
        invite: (id, inviteeId, source, { language, reason = "join" } = {}) => request("POST", `/reading-sessions/${encodeURIComponent(id)}/invites`, { body: { inviteeId, source, ...(language ? { language } : {}), reason } })
    };

    // Same signatures, fake data: for trying the card before the backend is live.
    function mockApi() {
        const people = [
            { userId: "m-ploy", name: "Ploy", note: "Met at Book Club · Nov 28", state: "invitable", l: { th: "native", en: "upper_beginner" } },
            { userId: "m-ben", name: "Ben", note: "Met at Explore the City · Nov 22", state: "invitable", l: { en: "native", th: "intermediate" } },
            { userId: "m-nok", name: "Nok", note: "In 3 of your sessions", state: "invitable", l: { th: "beginner", zh: "fluent" } },
            { userId: "m-kai", name: "Kai", note: "In 4 of your sessions", state: "invitable", l: {} },
            { userId: "m-jun", name: "Jun", note: "Already joined this session", state: "joined", l: {} },
            { userId: "m-bella", name: "Bella", note: "Lingping member", state: "invitable", l: {} }
        ];
        const friends = () => people.slice(0, 4).filter(p => p.state === "invitable");
        const languages = () => ["th", "en", "zh"].map(code => ({ code, isSession: code === "th", friendCount: friends().filter(p => p.l[code]).length }));
        function byLanguage(code) {
            const groups = { helpers: [], rightLevel: [], otherLevels: [], unlisted: [] };
            const sessionLevels = code === "th" ? ["intermediate", "advanced"] : [];
            friends().forEach(({ l, ...m }) => {
                const level = l[code] || null;
                if (!level) groups.unlisted.push({ ...m, level, languages: Object.keys(l) });
                else groups[level === "native" || level === "fluent" ? "helpers" : sessionLevels.includes(level) ? "rightLevel" : "otherLevels"].push({ ...m, level });
            });
            return { language: code, isSessionLanguage: code === "th", sessionLevels, languages: languages(), groups };
        }
        let sent = 0;
        const wait = ms => new Promise(r => setTimeout(r, ms));
        const copy = list => ({ members: list.map(m => ({ ...m })) });
        return {
            async suggestions(id, language) { await wait(400); return language ? byLanguage(language === SESSION ? "th" : language) : { language: null, languages: languages(), ...copy(friends()) }; },
            async search(id, q) { await wait(250); const ql = q.toLowerCase(); return copy(people.filter(p => p.name.toLowerCase().split(/\s+/).some(w => w.startsWith(ql)))); },
            async invite(id, inviteeId) {
                await wait(500);
                if (sent >= 10) throw new InviteError(429, "INVITE_LIMIT");
                const p = people.find(x => x.userId === inviteeId);
                if (p?.state === "joined") throw new InviteError(409, "ALREADY_JOINED");
                if (p) p.state = "invited";
                sent += 1;
                return { inviteId: "mock-" + sent };
            }
        };
    }
    let mock = null;
    const api = () => (window.Flags && Flags.isOn("invite_mock") ? (mock = mock || mockApi()) : realApi);

    /* ---------------- messages ---------------- */

    function errorText(code, name) {
        switch (code) {
            case "SESSION_FULL": return tr("ivErrFull", "This session just filled up.");
            case "SESSION_STARTED": return tr("ivErrStarted", "This session has already started.");
            case "ALREADY_JOINED": return tr("ivErrJoined", "{name} already joined.", { name });
            case "INVITE_LIMIT": return tr("ivErrLimit", "You've sent 10 invites today. Try again tomorrow, or share the event.");
            case "NOT_HOST": return tr("ivErrNotHost", "Only a host of this session can invite members.");
            default: return tr("ivErrSend", "Couldn't send the invite. Try again.");
        }
    }

    function invitedSummary(names) {
        const [a, b, c] = names;
        if (names.length === 1) return tr("ivSummary1", "{a} is invited", { a });
        if (names.length === 2) return tr("ivSummary2", "{a} and {b} are invited", { a, b });
        if (names.length === 3) return tr("ivSummary3", "{a}, {b} and {c} are invited", { a, b, c });
        return tr("ivSummaryMany", "{a}, {b} and {n} others are invited", { a, b, n: names.length - 2 });
    }

    const ICON = {
        search: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
        close: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
        clear: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
        mail: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
        check: '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
        share: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.6" y1="13.5" x2="15.4" y2="17.5"/><line x1="15.4" y1="6.5" x2="8.6" y2="10.5"/></svg>'
    };

    /* ---------------- the card ---------------- */

    function mount(el, { sessionId, sessionFull = false, subtitle, onShare, from, api: injected } = {}) {
        const API = injected || api();
        const state = {
            query: "",
            lang: SESSION,            // the language picked: a code, or "" for "People you've met"
            lists: new Map(),         // language → { status: loading | ok | error, data }, kept while the card is open
            languages: [],            // the buttons, in the order the first answer gave
            moreLangs: false,
            open: new Set(),          // groups showing all their rows, and opened "Don't see someone?" rows
            results: [],
            searching: false,
            searchError: false,
            full: !!sessionFull,
            fullNote: "",             // "This session just filled up." after a SESSION_FULL
            status: "",               // "Invite emailed to Ploy"
            pending: new Set(),
            rowErrors: new Map(),
            invited: new Map(),       // userId → { id, name, pic }, in invite order; wins over the state in any list
            joined: new Set(),        // found out while inviting
            inviteDisabled: false     // NOT_HOST etc.: share only
        };
        let searchSeq = 0, debounce = null, viewed = false;

        el.classList.add("iv-card");
        el.innerHTML = `
            <h2 class="hd-box-title iv-title" id="ivTitle">${esc(tr("inviteLingping", "Invite Lingping friends"))}</h2>
            <p class="hd-box-text">${esc(subtitle || tr("ivSubtitle", "Hosting is more fun with friends in the room. We'll email them the session for you."))}</p>
            <div class="iv-full" id="ivFull" hidden></div>
            <div class="iv-search" id="ivSearchWrap">
                <span class="iv-search-icon">${ICON.search}</span>
                <label class="iv-sr" for="ivSearch">${esc(tr("ivSearchLabel", "Search Lingping members"))}</label>
                <input type="search" id="ivSearch" class="iv-input" maxlength="${MAX_QUERY}" autocomplete="off"
                    placeholder="${esc(tr("ivSearchPlaceholder", "Type a name or language"))}">
                <button type="button" class="iv-clear" id="ivClear" aria-label="${esc(tr("chClearSearch", "Clear search"))}" hidden>${ICON.clear}</button>
            </div>
            <div class="iv-langs" id="ivLangs" role="group" aria-label="${esc(tr("ivLangsLabel", "Find friends by language"))}" hidden></div>
            <p class="iv-status" id="ivStatus" role="status" aria-live="polite"></p>
            <h3 class="iv-list-title" id="ivListTitle"></h3>
            <div class="iv-list" id="ivList" aria-labelledby="ivListTitle"></div>
            <div class="iv-summary" id="ivSummary" hidden></div>
            <div class="iv-share">
                <span>${esc(tr("ivNotOnLingping", "Friend not on Lingping yet?"))}</span>
                <button type="button" class="iv-share-btn" id="ivShare">${ICON.share}<span>${esc(tr("shareEvent", "Share event"))}</span></button>
            </div>`;
        const $ = sel => el.querySelector(sel);
        const input = $("#ivSearch");

        /* ----- rendering ----- */

        const stateOf = m => state.joined.has(m.userId) ? "joined" : state.invited.has(m.userId) ? "invited" : m.state;
        const total = data => data.groups ? Object.values(data.groups).reduce((n, g) => n + g.length, 0) : (data.members || []).length;
        // The language whose groups are showing. While searching, only a language that was typed.
        const shownLang = () => state.query ? languageFor(state.query) : state.lang;

        // where: search | members | helpers | rightLevel | otherLevels | unlisted
        function actionHtml(m, where) {
            const st = stateOf(m);
            if (st === "invited") return `<span class="iv-pill iv-pill--invited">${ICON.check}<span>${esc(tr("ivInvited", "Invited"))}</span></span>`;
            if (st === "joined") return `<span class="iv-joined">${esc(tr("ivJoined", "Joined"))}</span>`;
            if (st !== "invitable" || state.full || state.inviteDisabled) return "";
            const busy = state.pending.has(m.userId);
            const label = tr("ivInviteName", "Invite {name}", { name: m.name });
            return `<button type="button" class="iv-pill iv-pill--invite" data-invite="${esc(m.userId)}" data-where="${where}" data-key="invite:${where}:${esc(m.userId)}"
                aria-label="${esc(label)}" ${busy ? "disabled aria-busy=\"true\"" : ""}>
                ${busy ? `<span class="iv-spinner" aria-hidden="true"></span>` : ""}<span>${esc(tr("ivInvite", "Invite"))}</span></button>`;
        }

        function noteHtml(m, where) {
            if (m.state === "self") return esc(tr("ivThatsYou", "That's you"));
            if (where !== "unlisted") return esc(m.note || "");
            const langs = (m.languages || []).map(langName).join(", ") || tr("ivNoLanguages", "No languages yet");
            return esc([m.note, langs].filter(Boolean).join(" · "));
        }

        function rowHtml(m, where, data) {
            const err = state.rowErrors.get(m.userId);
            return MemberRow.html({ id: m.userId, name: m.name, pic: m.photoUrl }, {
                attrs: `data-user="${esc(m.userId)}"`,
                profile: { type: "link", href: `view-profile.html?userId=${encodeURIComponent(m.userId)}`, label: tr("chSeeProfile", "See {name}'s profile", { name: m.name }) },
                nameHtml: where === "search" ? MemberRow.highlight(m.name, state.query) : esc(m.name),
                tagHtml: m.level ? `<span class="iv-level iv-level--${where}">${esc(levelName(m.level))}</span>` : "",
                noteHtml: noteHtml(m, where),
                action: actionHtml(m, where),
                after: err ? `<p class="iv-row-error" role="alert">${esc(err)}</p>` : ""
            });
        }

        // The first rows of a group, then "Show {n} more".
        function rowsHtml(list, where, data) {
            const key = `${data.language}:${where}`;
            const shown = state.open.has(key) ? list : list.slice(0, ROWS_SHOWN);
            const rest = list.length - shown.length;
            return shown.map(m => rowHtml(m, where, data)).join("")
                + (rest ? `<button type="button" class="iv-more" data-open="${key}" data-key="more:${key}" aria-expanded="false">${esc(tr("ivShowMore", "Show {n} more", { n: rest }))}</button>` : "");
        }

        function groupHtml(where, title, sub, data) {
            const list = data.groups[where];
            if (!list.length) return "";
            const id = `ivGroup-${where}`;
            return `<section class="iv-group" data-group="${where}" aria-labelledby="${id}">
                <h3 class="iv-group-title" id="${id}">${esc(title)}</h3>
                ${sub ? `<p class="iv-group-sub">${esc(sub)}</p>` : ""}
                ${rowsHtml(list, where, data)}
            </section>`;
        }

        function groupsHtml(data) {
            const language = langName(data.language), mine = data.isSessionLanguage, { unlisted } = data.groups;
            const speakers = tr("ivSpeakersTitle", "{language} speakers", { language });
            const key = `${data.language}:unlistedRow`, open = state.open.has(key), n = unlisted.length;
            return groupHtml("helpers", tr("ivHelpersTitle", "Native–Fluent"),
                    mine ? tr("ivHelpersSub", "Enjoy conversations and help others practice.") : tr("ivHelpersSubOther", "They speak it with ease."), data)
                + (data.sessionLevels.length
                    ? groupHtml("rightLevel", tr("ivRightTitle", "Right level"), tr("ivRightSub", "This session is {levels}.", { levels: levelsText(data.sessionLevels) }), data)
                    : groupHtml("rightLevel", speakers, "", data))
                + (mine
                    ? groupHtml("otherLevels", speakers, tr("ivAlsoSub", "A different level, still welcome to join."), data)
                    : groupHtml("otherLevels", speakers, tr("ivMetFirst", "People you've met first."), data))
                + (n ? `<section class="iv-group" data-group="unlisted">
                    <button type="button" class="iv-unlisted" data-toggle="${key}" data-key="${key}" aria-expanded="${open}">
                        <span>${esc(n === 1 ? tr("ivUnlisted1", "Don't see someone? 1 more friend isn't listed under {language}", { language }) : tr("ivUnlistedMany", "Don't see someone? {n} more friends aren't listed under {language}", { n, language }))}</span>
                        <span class="iv-unlisted-action">${esc(open ? tr("ivHide", "Hide") : tr("ivShow", "Show"))}</span>
                    </button>
                    ${open ? rowsHtml(unlisted, "unlisted", data) : ""}
                </section>` : "");
        }

        function langsHtml() {
            const on = shownLang();
            const codes = state.languages.map(l => l.code);
            if (on && on !== SESSION && !codes.includes(on)) codes.push(on); // typed, and no friend has it
            const chips = codes.filter((code, i) => state.moreLangs || i < CHIPS_SHOWN || code === on).map(code =>
                `<button type="button" class="iv-lang" data-lang="${code}" data-key="lang:${code}" aria-pressed="${code === on}">${window.LanguageFlags ? LanguageFlags.html(code) : ""}<span>${esc(langName(code))}</span></button>`);
            if (codes.length > CHIPS_SHOWN) chips.push(`<button type="button" class="iv-lang" data-more-langs data-key="more-langs" aria-expanded="${state.moreLangs}">${esc(state.moreLangs ? tr("ivLess", "Less") : tr("ivMore", "More"))}</button>`);
            return chips.join("");
        }

        function skeletonHtml() {
            return Array.from({ length: 3 }, () => `<div class="mr-row iv-skel-row" aria-hidden="true"><span class="iv-skel iv-skel--ava"></span><span class="iv-skel-lines"><span class="iv-skel" style="width:45%"></span><span class="iv-skel" style="width:70%"></span></span></div>`).join("");
        }

        const errorHtml = () => `<p class="iv-empty" role="alert">${esc(tr("ivLoadError", "Couldn't load friends. Try again."))}</p>
            <button type="button" class="iv-more" data-retry data-key="retry">${esc(tr("ivRetry", "Retry"))}</button>`;

        // { title, html } of one language's list, or of "People you've met".
        function listHtml(lang) {
            const entry = state.lists.get(lang);
            const met = lang === "" ? tr("ivPeopleMet", "People you've met") : "";
            if (!entry || entry.status === "loading") return { title: met, html: skeletonHtml(), busy: true };
            if (entry.status === "error") return { title: "", html: errorHtml() };
            if (entry.data.groups) return { title: "", html: groupsHtml(entry.data) };
            const members = entry.data.members;
            return { title: members.length ? met : "", html: members.map(m => rowHtml(m, "members", entry.data)).join("") }; // none: just the search field
        }

        function searchHtml() {
            const lang = shownLang();
            const groups = lang ? listHtml(lang) : { html: "" };
            const title = state.results.length ? tr("ivMembers", "Lingping members") : "";
            let names = state.results.map(m => rowHtml(m, "search", {})).join("");
            if (state.searchError) names = `<p class="iv-empty">${esc(tr("chSearchError", "Couldn't search right now. Please try again."))}</p>`;
            else if (!state.searching && !names && !groups.html) names = `<p class="iv-empty">${esc(tr("ivNobody", "No one found. Try another name, or share the event below."))}</p>`;
            return { title, html: names + groups.html, busy: groups.busy };
        }

        function render() {
            const inviting = !state.full && !state.inviteDisabled;
            // The list is redrawn: keep the keyboard on the same button.
            const focused = el.contains(document.activeElement) ? document.activeElement.dataset.key : "";
            $("#ivFull").hidden = !state.full;
            $("#ivFull").textContent = state.full ? (state.fullNote || tr("ivFull", "This session is full")) : "";
            $("#ivSearchWrap").hidden = !inviting;
            $("#ivClear").hidden = !state.query;

            const langs = $("#ivLangs");
            langs.innerHTML = langsHtml();
            // Someone who has met nobody has nothing to pick from.
            const first = [...state.lists.values()].find(l => l.status === "ok");
            langs.hidden = !inviting || !langs.innerHTML || (!!first && !total(first.data) && !(state.query && shownLang()));

            const status = $("#ivStatus");
            status.innerHTML = state.status ? `${ICON.mail}<span>${esc(state.status)}</span>` : "";

            const title = $("#ivListTitle"), list = $("#ivList");
            const view = !inviting ? { title: "", html: "" } : state.query ? searchHtml() : listHtml(state.lang);
            title.hidden = !view.title;
            title.textContent = view.title;
            list.innerHTML = view.html;
            list.toggleAttribute("aria-busy", false);
            if (view.busy) list.setAttribute("aria-busy", "true");

            const invited = [...state.invited.values()];
            const summary = $("#ivSummary");
            summary.hidden = !invited.length;
            summary.innerHTML = invited.length
                ? `<span class="iv-stack" aria-hidden="true">${invited.slice(0, 3).map(p => MemberRow.avatarHtml(p, 24)).join("")}</span><span>${esc(invitedSummary(invited.map(p => p.name)))}</span>`
                : "";
            if (focused && !el.contains(document.activeElement)) el.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
        }

        /* ----- data ----- */

        function noteInvited(m) {
            if (m.state === "invited" && !state.invited.has(m.userId)) state.invited.set(m.userId, { id: m.userId, name: m.name, pic: m.photoUrl });
        }

        // Loads a language once ("" = People you've met). Each answer goes in its own place,
        // so a slow one never replaces the language now showing.
        async function load(lang) {
            if (["loading", "ok"].includes(state.lists.get(lang)?.status)) return;
            state.lists.set(lang, { status: "loading" });
            render();
            try {
                const data = await API.suggestions(sessionId, lang || undefined);
                const byLanguage = !!(data?.language && data.groups);
                const at = byLanguage ? data.language : "";
                const list = byLanguage
                    ? { ...data, sessionLevels: data.sessionLevels || [] }
                    : { language: "", members: Array.isArray(data?.members) ? data.members : [] };
                (list.members || Object.values(list.groups).flat()).forEach(noteInvited);
                if (lang !== at) state.lists.delete(lang);
                state.lists.set(at, { status: "ok", data: list });
                if (lang === SESSION && state.lang === SESSION) state.lang = at;
                if (!state.languages.length) state.languages = data?.languages || [];
                if (!viewed) {
                    viewed = true;
                    track("invite_card_viewed", { sessionId, suggestionCount: total(list), language: list.language || null });
                }
            } catch (err) {
                console.error("Invite suggestions failed", err);
                state.lists.set(lang, { status: "error" });
                if (err.code === "NOT_HOST" || err.code === "SESSION_NOT_FOUND") state.inviteDisabled = true;
                if (err.code === "SESSION_FULL") state.full = true;
            }
            render();
        }

        function pick(lang) {
            clearTimeout(debounce);
            clearSearch();
            state.lang = lang;
            input.value = "";
            load(lang);
            render();
        }

        function clearSearch() {
            state.query = "";
            state.results = [];
            state.searching = false;
            state.searchError = false;
            searchSeq++; // ignore any search still in flight
        }

        async function runSearch(q) {
            const seq = ++searchSeq;
            state.searching = true;
            state.searchError = false;
            const lang = languageFor(q);
            if (lang) load(lang);
            render();
            try {
                const data = await API.search(sessionId, q);
                if (seq !== searchSeq) return; // an older search
                state.results = Array.isArray(data?.members) ? data.members : [];
                state.results.forEach(noteInvited);
                track("invite_search_used", { sessionId, queryLength: q.length, resultCount: state.results.length });
            } catch (err) {
                if (seq !== searchSeq) return;
                console.error("Invite search failed", err);
                state.results = [];
                state.searchError = true;
            }
            state.searching = false;
            render();
        }

        async function invite(userId, where) {
            const data = state.lists.get(shownLang())?.data || {};
            const list = where === "search" ? state.results : where === "members" ? data.members : data.groups?.[where];
            const m = (list || []).find(x => x.userId === userId);
            if (!m || state.pending.has(userId)) return;
            const inGroup = ["helpers", "rightLevel", "otherLevels"].includes(where);
            const source = where === "search" ? "search" : inGroup ? "language" : "suggestion";
            const language = inGroup ? data.language : undefined;
            const reason = where === "helpers" && data.isSessionLanguage ? "help" : "join";
            track("invite_tapped", { sessionId, inviteeId: userId, source, language: language || null, reason, rank: list.indexOf(m) + 1 });
            state.pending.add(userId);
            state.rowErrors.delete(userId);
            render();
            try {
                await API.invite(sessionId, userId, source, { language, reason });
                state.invited.set(userId, { id: userId, name: m.name, pic: m.photoUrl });
                state.status = tr("ivEmailed", "Invite emailed to {name}", { name: m.name });
            } catch (err) {
                if (err.code === "SESSION_FULL") {
                    state.full = true;
                    state.fullNote = errorText("SESSION_FULL");
                } else if (err.code === "ALREADY_JOINED") {
                    state.joined.add(userId);
                    state.rowErrors.set(userId, errorText("ALREADY_JOINED", m.name));
                } else {
                    state.rowErrors.set(userId, errorText(err.code, m.name));
                }
            }
            state.pending.delete(userId);
            render();
            // Keep keyboard users in place: back on the row's button, if it's still there.
            const again = el.querySelector(`[data-key="${CSS.escape(`invite:${where}:${userId}`)}"]`);
            if (again && document.activeElement === document.body) again.focus();
        }

        /* ----- events ----- */

        input.addEventListener("input", () => {
            const q = input.value.trim().slice(0, MAX_QUERY);
            clearTimeout(debounce);
            if (!q) {
                clearSearch();
                load(state.lang);
                render();
                return;
            }
            state.query = q;
            state.searching = true;
            $("#ivClear").hidden = false;
            debounce = setTimeout(() => runSearch(q), DEBOUNCE_MS);
        });
        $("#ivClear").addEventListener("click", () => {
            input.value = "";
            input.dispatchEvent(new Event("input"));
            input.focus();
        });
        $("#ivList").addEventListener("click", e => {
            const btn = e.target.closest("[data-invite]");
            if (btn) return invite(btn.dataset.invite, btn.dataset.where);
            if (e.target.closest("[data-retry]")) return load(shownLang());
            const more = e.target.closest("[data-open]"), toggle = e.target.closest("[data-toggle]");
            if (more) {
                const group = more.closest(".iv-group").dataset.group;
                state.open.add(more.dataset.open);
                render();
                // The button is gone: on to the first person it revealed.
                el.querySelectorAll(`[data-group="${group}"] a.mr-name`)[ROWS_SHOWN]?.focus({ preventScroll: true });
            } else if (toggle) {
                const key = toggle.dataset.toggle;
                state.open.has(key) ? state.open.delete(key) : state.open.add(key);
                render();
            }
        });
        $("#ivLangs").addEventListener("click", e => {
            const lang = e.target.closest("[data-lang]")?.dataset.lang;
            if (lang) pick(!state.query && lang === state.lang ? "" : lang); // tapping the one that's on turns it off
            else if (e.target.closest("[data-more-langs]")) {
                state.moreLangs = !state.moreLangs;
                render();
            }
        });
        $("#ivShare").addEventListener("click", () => {
            track("share_link_used", { sessionId, method: "share", from });
            onShare && onShare();
        });

        load(state.lang);
        return { state, render };
    }

    /* ---------------- the pop-up: bottom sheet on phones, centred on desktop ---------------- */

    // One per session, kept while closed, so people already invited stay marked.
    const sheets = new Map();
    let opened = null, lastFocus = null;

    function close() {
        if (!opened) return;
        opened.hidden = true;
        opened = null;
        document.documentElement.classList.remove("iv-noscroll");
        document.removeEventListener("keydown", onKey);
        if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
    }

    function onKey(e) {
        if (e.defaultPrevented) return;
        if (e.key === "Escape") {
            close();
        } else if (e.key === "Tab") {
            const all = [...opened.querySelectorAll("button, input, a[href]")].filter(x => !x.disabled && x.offsetParent);
            const first = all[0], last = all[all.length - 1], at = document.activeElement;
            if (e.shiftKey ? at === first || !all.includes(at) : at === last || !opened.contains(at)) {
                e.preventDefault();
                (e.shiftKey ? last : first).focus();
            }
        }
    }

    function open({ sessionId, onShare, trigger, ...options }) {
        if (opened) return;
        lastFocus = trigger || document.activeElement;
        let sheet = sheets.get(sessionId);
        if (!sheet) {
            sheet = document.createElement("div");
            sheet.className = "iv-overlay";
            sheet.innerHTML = `
                <div class="iv-sheet" role="dialog" aria-modal="true" aria-label="${esc(tr("inviteLingping", "Invite Lingping friends"))}">
                    <button type="button" class="iv-close" aria-label="${esc(tr("close", "Close"))}">${ICON.close}</button>
                    <div data-card></div>
                </div>`;
            sheet.addEventListener("click", e => { if (e.target === sheet || e.target.closest(".iv-close")) close(); });
            // The share page takes this one's place: closing it goes back to where the host started.
            mount(sheet.querySelector("[data-card]"), { ...options, sessionId, onShare: () => { close(); onShare(); } });
            sheets.set(sessionId, sheet);
        }
        // Only the open one is in the page, so ids stay unique.
        sheets.forEach(other => other !== sheet && other.remove());
        document.body.appendChild(sheet);
        opened = sheet;
        sheet.hidden = false;
        document.documentElement.classList.add("iv-noscroll");
        document.addEventListener("keydown", onKey);
        sheet.querySelector(".iv-close").focus({ preventScroll: true });
    }

    window.InviteCard = { open, mount, api, errorText, invitedSummary, InviteError };
})();
