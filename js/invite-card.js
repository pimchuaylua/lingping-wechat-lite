/**
 * invite-card.js
 * "Invite people you like" on the You're all set. Enjoy! page (js/hosting-done.js) and, for
 * its hosts, on the session page (event-detail.html, js/event-page.js), behind the
 * invite_friends flag (js/flags.js). Hosts invite members they've met; each tap
 * emails an invite straight away. Copy link / Share stay at the bottom.
 *
 *   InviteCard.mount(el, { sessionId, sessionFull, subtitle, onCopy, onShare, api })
 *     subtitle          optional, in place of the usual line under the title
 *     onCopy / onShare  the existing share actions (the card adds share_link_used)
 *     api               optional { suggestions, search, invite } (tests); default InviteCard.api()
 *
 * API (caller = ?userId=, locale en_US | zh_CN; TODO: JWT):
 *   GET  /reading-sessions/:id/invite-suggestions      → { members: InviteMember[] } (≤ 5)
 *   GET  /reading-sessions/:id/invite-search?q=        → { members: InviteMember[] } (≤ 10)
 *   POST /reading-sessions/:id/invites { inviteeId, source } → 201 (or 200 if already invited) { inviteId }
 *   InviteMember = { userId, name, photoUrl, note, state: invitable | invited | joined | self }
 *   Errors (result.error): SESSION_FULL, SESSION_STARTED, ALREADY_JOINED, INVITE_LIMIT, NOT_HOST
 *   (lowercase codes are accepted too).
 * With the invite_mock flag on, the same functions answer from fake data.
 */
(function () {
    const DEBOUNCE_MS = 250;
    const MAX_QUERY = 40;
    const esc = s => MemberRow.esc(s);

    function tr(key, fallback, vars) {
        let text = fallback;
        if (typeof window.t === "function") {
            const v = window.t(key);
            if (v && v !== key) text = v;
        }
        return vars ? String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : text;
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
        suggestions: id => request("GET", `/reading-sessions/${encodeURIComponent(id)}/invite-suggestions`),
        search: (id, q) => request("GET", `/reading-sessions/${encodeURIComponent(id)}/invite-search`, { query: { q } }),
        invite: (id, inviteeId, source) => request("POST", `/reading-sessions/${encodeURIComponent(id)}/invites`, { body: { inviteeId, source } })
    };

    // Same signatures, fake data: for trying the card before the backend is live.
    function mockApi() {
        const people = [
            { userId: "m-ploy", name: "Ploy", note: "Met at Book Club · Nov 28", state: "invitable" },
            { userId: "m-ben", name: "Ben", note: "Met at Explore the City · Nov 22", state: "invitable" },
            { userId: "m-nok", name: "Nok", note: "In 3 of your sessions", state: "invitable" },
            { userId: "m-jun", name: "Jun", note: "Already joined this session", state: "joined" },
            { userId: "m-bella", name: "Bella", note: "Lingping member", state: "invitable" }
        ];
        let sent = 0;
        const wait = ms => new Promise(r => setTimeout(r, ms));
        const copy = list => ({ members: list.map(m => ({ ...m })) });
        return {
            async suggestions() { await wait(400); return copy(people.slice(0, 4)); },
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
            case "INVITE_LIMIT": return tr("ivErrLimit", "You've sent 10 invites today. Try again tomorrow, or share the link.");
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
        clear: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
        mail: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
        check: '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
        copy: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
        share: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.6" y1="13.5" x2="15.4" y2="17.5"/><line x1="15.4" y1="6.5" x2="8.6" y2="10.5"/></svg>'
    };

    /* ---------------- the card ---------------- */

    function mount(el, { sessionId, sessionFull = false, subtitle, onCopy, onShare, api: injected } = {}) {
        const API = injected || api();
        const state = {
            query: "",
            suggestions: null,        // null = loading
            results: [],
            searching: false,
            searchError: false,
            full: !!sessionFull,
            fullNote: "",             // "This session just filled up." after a SESSION_FULL
            status: "",               // "Invite emailed to Ploy"
            pending: new Set(),
            rowErrors: new Map(),
            invited: new Map(),       // userId → { id, name, pic }, in invite order
            inviteDisabled: false     // NOT_HOST etc.: share only
        };
        let searchSeq = 0, debounce = null;

        el.classList.add("iv-card");
        el.innerHTML = `
            <h2 class="hd-box-title iv-title" id="ivTitle">${esc(tr("hsInviteTitle", "Invite people you like"))}</h2>
            <p class="hd-box-text">${esc(subtitle || tr("ivSubtitle", "Hosting is more fun with friends in the room. We'll email them the session for you."))}</p>
            <div class="iv-full" id="ivFull" hidden></div>
            <div class="iv-search" id="ivSearchWrap">
                <span class="iv-search-icon">${ICON.search}</span>
                <label class="iv-sr" for="ivSearch">${esc(tr("ivSearchLabel", "Search Lingping members"))}</label>
                <input type="search" id="ivSearch" class="iv-input" maxlength="${MAX_QUERY}" autocomplete="off"
                    placeholder="${esc(tr("ivSearchPlaceholder", "Type a member's name"))}">
                <button type="button" class="iv-clear" id="ivClear" aria-label="${esc(tr("chClearSearch", "Clear search"))}" hidden>${ICON.clear}</button>
            </div>
            <p class="iv-status" id="ivStatus" role="status" aria-live="polite"></p>
            <h3 class="iv-list-title" id="ivListTitle"></h3>
            <div class="iv-list" id="ivList" aria-labelledby="ivListTitle"></div>
            <div class="iv-summary" id="ivSummary" hidden></div>
            <div class="iv-divider"><span>${esc(tr("ivOrShare", "or share a link"))}</span></div>
            <div class="hd-share">
                <button type="button" id="ivCopy">${ICON.copy}<span>${esc(tr("hsCopyLink", "Copy link"))}</span></button>
                ${onShare ? `<button type="button" id="ivShare">${ICON.share}<span>${esc(tr("ivShareBtn", "Share…"))}</span></button>` : ""}
            </div>`;
        const $ = sel => el.querySelector(sel);
        const input = $("#ivSearch");

        /* ----- rendering ----- */

        function current() { return state.query ? state.results : (state.suggestions || []); }
        function sourceNow() { return state.query ? "search" : "suggestion"; }

        function actionHtml(m) {
            if (m.state === "invited") return `<span class="iv-pill iv-pill--invited">${ICON.check}<span>${esc(tr("ivInvited", "Invited"))}</span></span>`;
            if (m.state === "joined") return `<span class="iv-joined">${esc(tr("ivJoined", "Joined"))}</span>`;
            if (m.state !== "invitable" || state.full || state.inviteDisabled) return "";
            const busy = state.pending.has(m.userId);
            return `<button type="button" class="iv-pill iv-pill--invite" data-invite="${esc(m.userId)}"
                aria-label="${esc(tr("ivInviteName", "Invite {name}", { name: m.name }))}" ${busy ? "disabled aria-busy=\"true\"" : ""}>
                ${busy ? `<span class="iv-spinner" aria-hidden="true"></span>` : ""}<span>${esc(tr("ivInvite", "Invite"))}</span></button>`;
        }

        function rowHtml(m) {
            const err = state.rowErrors.get(m.userId);
            return MemberRow.html({ id: m.userId, name: m.name, pic: m.photoUrl }, {
                attrs: `data-user="${esc(m.userId)}"`,
                profile: { type: "link", href: `view-profile.html?userId=${encodeURIComponent(m.userId)}`, label: tr("chSeeProfile", "See {name}'s profile", { name: m.name }) },
                nameHtml: state.query ? MemberRow.highlight(m.name, state.query) : esc(m.name),
                noteHtml: esc(m.state === "self" ? tr("ivThatsYou", "That's you") : (m.note || "")),
                action: actionHtml(m),
                after: err ? `<p class="iv-row-error" role="alert">${esc(err)}</p>` : ""
            });
        }

        function skeletonHtml() {
            return Array.from({ length: 3 }, () => `<div class="mr-row iv-skel-row" aria-hidden="true"><span class="iv-skel iv-skel--ava"></span><span class="iv-skel-lines"><span class="iv-skel" style="width:45%"></span><span class="iv-skel" style="width:70%"></span></span></div>`).join("");
        }

        function render() {
            const inviting = !state.full && !state.inviteDisabled;
            $("#ivFull").hidden = !state.full;
            $("#ivFull").textContent = state.full ? (state.fullNote || tr("ivFull", "This session is full")) : "";
            $("#ivSearchWrap").hidden = !inviting;
            $("#ivClear").hidden = !state.query;

            const status = $("#ivStatus");
            status.innerHTML = state.status ? `${ICON.mail}<span>${esc(state.status)}</span>` : "";

            const title = $("#ivListTitle"), list = $("#ivList");
            if (!inviting) {
                title.hidden = true;
                list.innerHTML = "";
            } else if (!state.query) {
                if (state.suggestions === null) {
                    title.hidden = false;
                    title.textContent = tr("ivPeopleMet", "People you've met");
                    list.innerHTML = skeletonHtml();
                    list.setAttribute("aria-busy", "true");
                } else {
                    list.removeAttribute("aria-busy");
                    title.hidden = !state.suggestions.length; // none: just the search field
                    title.textContent = tr("ivPeopleMet", "People you've met");
                    list.innerHTML = state.suggestions.map(rowHtml).join("");
                }
            } else {
                title.hidden = false;
                title.textContent = tr("ivMembers", "Lingping members");
                if (state.searchError) list.innerHTML = `<p class="iv-empty">${esc(tr("chSearchError", "Couldn't search right now. Please try again."))}</p>`;
                else if (!state.searching && !state.results.length) list.innerHTML = `<p class="iv-empty">${esc(tr("ivNoMatch", "No member called “{query}”. Not on Lingping yet? Send them the link below.", { query: state.query }))}</p>`;
                else list.innerHTML = state.results.map(rowHtml).join("");
            }

            const invited = [...state.invited.values()];
            const summary = $("#ivSummary");
            summary.hidden = !invited.length;
            summary.innerHTML = invited.length
                ? `<span class="iv-stack" aria-hidden="true">${invited.slice(0, 3).map(p => MemberRow.avatarHtml(p, 24)).join("")}</span><span>${esc(invitedSummary(invited.map(p => p.name)))}</span>`
                : "";
        }

        /* ----- data ----- */

        function noteInvited(m) {
            if (m.state === "invited" && !state.invited.has(m.userId)) state.invited.set(m.userId, { id: m.userId, name: m.name, pic: m.photoUrl });
        }

        async function loadSuggestions() {
            try {
                const data = await API.suggestions(sessionId);
                state.suggestions = Array.isArray(data?.members) ? data.members : [];
            } catch (err) {
                console.error("Invite suggestions failed", err);
                state.suggestions = [];
                if (err.code === "NOT_HOST" || err.code === "SESSION_NOT_FOUND") state.inviteDisabled = true;
                if (err.code === "SESSION_FULL") state.full = true;
            }
            state.suggestions.forEach(noteInvited);
            track("invite_card_viewed", { sessionId, suggestionCount: state.suggestions.length });
            render();
        }

        async function runSearch(q) {
            const seq = ++searchSeq;
            state.searching = true;
            state.searchError = false;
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

        async function invite(userId) {
            const list = current();
            const m = list.find(x => x.userId === userId);
            if (!m || state.pending.has(userId)) return;
            const source = sourceNow();
            track("invite_tapped", { sessionId, inviteeId: userId, source, rank: list.indexOf(m) + 1 });
            state.pending.add(userId);
            state.rowErrors.delete(userId);
            render();
            try {
                await API.invite(sessionId, userId, source);
                // Keep both lists in step (the same person can be in suggestions and results).
                [state.suggestions || [], state.results].forEach(l => l.forEach(x => { if (x.userId === userId) x.state = "invited"; }));
                state.invited.set(userId, { id: userId, name: m.name, pic: m.photoUrl });
                state.status = tr("ivEmailed", "Invite emailed to {name}", { name: m.name });
            } catch (err) {
                if (err.code === "SESSION_FULL") {
                    state.full = true;
                    state.fullNote = errorText("SESSION_FULL");
                } else if (err.code === "ALREADY_JOINED") {
                    [state.suggestions || [], state.results].forEach(l => l.forEach(x => { if (x.userId === userId) x.state = "joined"; }));
                    state.rowErrors.set(userId, errorText("ALREADY_JOINED", m.name));
                } else {
                    state.rowErrors.set(userId, errorText(err.code, m.name));
                }
            }
            state.pending.delete(userId);
            render();
            // Keep keyboard users in place: back on the row's button, if it's still there.
            const again = el.querySelector(`[data-invite="${CSS.escape(userId)}"]`);
            if (again && document.activeElement === document.body) again.focus();
        }

        /* ----- events ----- */

        input.addEventListener("input", () => {
            const q = input.value.trim().slice(0, MAX_QUERY);
            clearTimeout(debounce);
            if (!q) {
                state.query = "";
                state.results = [];
                state.searchError = false;
                searchSeq++; // ignore any search still in flight
                render();
                return;
            }
            state.query = q;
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
            if (btn) invite(btn.dataset.invite);
        });
        $("#ivCopy").addEventListener("click", () => {
            track("share_link_used", { sessionId, method: "copy" });
            onCopy && onCopy();
        });
        $("#ivShare")?.addEventListener("click", () => {
            track("share_link_used", { sessionId, method: "share" });
            onShare && onShare();
        });

        render();
        loadSuggestions();
        return { state, render };
    }

    window.InviteCard = { mount, api, errorText, invitedSummary, InviteError };
})();
