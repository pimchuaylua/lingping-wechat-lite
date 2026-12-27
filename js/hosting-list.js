/**
 * hosting-list.js
 * "My Events" (my-bookings.html): the member's upcoming sessions, one horizontal card
 * each, with All / Joining / Hosting on top (?type=attending | hosting opens on that one).
 * Invite friends opens the same sheet as the event page (js/invite-share.js).
 *
 *   HostingList.render(rootEl, tab)   tab: "all" | "attending" | "hosting"
 *
 * Data: getEventsToHost() and getMyBookings() (js/booking.js),
 *       GET /reading-sessions/:id/attendees for the avatars.
 *
 * Card states (first match wins):
 *   canceled  → Canceled chip; Edit only
 *   soon      → starts within 60 min (or is on now): orange border + "Starts in N min";
 *               main Get directions / Join meeting, then See who's coming, Invite friends, Edit
 *   full      → main See who's coming, then Add to calendar, Copy link, Edit
 *   booked    → main Invite more friends, then Add to calendar, Copy link, Edit
 *   empty     → "No one's booked yet" note; main Invite friends, then Add to calendar, Copy link, Edit
 * Joining (s.joining): the same, with a Joining chip, the hosts, and Cancel booking instead of Edit.
 */
(function () {
    const SOON_MS = 60 * 60000;

    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

    function tr(key, fallback, vars) {
        let text = fallback;
        if (typeof window.t === "function") {
            const v = window.t(key);
            if (v && v !== key) text = v;
        }
        return vars ? String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : text;
    }

    const PATHS = {
        clock: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/>',
        pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
        video: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="m22 8-6 4 6 4V8z"/>',
        userPlus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/>',
        calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
        link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
        pencil: '<path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M14 6l4 4"/>',
        search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/>',
        plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>'
    };
    const icon = (name, size = 16) =>
        `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;

    const locale = () => {
        const lang = window.getSiteLanguage ? window.getSiteLanguage() : "en";
        return lang === "zh" ? "zh-CN" : lang === "th" ? "th-TH" : "en-US";
    };

    // "Asia/Bangkok" → "Bangkok"; the device zone for online sessions.
    const zoneCity = tz => String(tz || "").split("/").pop().replace(/_/g, " ");

    function whenText(s) {
        const tz = Utils.sessionTimeZone(s) || undefined;
        const start = new Date(s.startTime);
        const day = new Intl.DateTimeFormat(locale(), { timeZone: tz, weekday: "short", month: "short", day: "numeric" }).format(start);
        const time = Utils.formatTime(start, tz);
        const zone = zoneCity(tz || Intl.DateTimeFormat().resolvedOptions().timeZone);
        return `${day} · ${time}${zone ? ` (${zone})` : ""}`;
    }

    function dateTile(s) {
        const tz = Utils.sessionTimeZone(s) || undefined;
        const start = new Date(s.startTime);
        const month = new Intl.DateTimeFormat(locale(), { timeZone: tz, month: "short" }).format(start);
        const day = new Intl.DateTimeFormat("en-US", { timeZone: tz, day: "numeric" }).format(start);
        return `<div class="hl-date" aria-hidden="true"><span class="hl-date-m">${esc(month)}</span><span class="hl-date-d">${esc(day)}</span></div>`;
    }

    const isOnline = s => !!s.online || s.type === "online";
    const shareUrl = s => new URL(`event-detail.html?sessionId=${encodeURIComponent(s._id)}`, location.href).href;
    const detailUrl = (s, hash = "") => `event-detail.html?sessionId=${encodeURIComponent(s._id)}${hash}`;
    const meetingLink = s => s.online?.meetingUrl || s.online?.meetingLink || s.online?.link || s.online?.url || "";

    function counts(s) {
        const cap = Number(s.maxParticipants) || 0;
        const left = Math.max(0, Number(s.numberOfSeatsLeft ?? cap) || 0);
        return { cap, left, going: Math.max(0, cap - left) };
    }

    function stateOf(s, now) {
        if (s.maxParticipants === -1 || s.canceledAt) return "canceled";
        const start = new Date(s.startTime).getTime();
        const end = start + (s.durationMins || 60) * 60000;
        if (start - now <= SOON_MS && now < end) return "soon";
        if (s.isFull || counts(s).left === 0) return "full";
        return counts(s).going > 0 ? "booked" : "empty";
    }

    function soonText(s, now) {
        const mins = Math.round((new Date(s.startTime).getTime() - now) / 60000);
        return mins <= 0 ? tr("hlHappeningNow", "Happening now") : tr("hlStartsIn", "Starts in {n} min", { n: mins });
    }

    function chipsHtml(s, state, options, now) {
        const out = [];
        if (state === "soon") out.push(`<span class="hl-chip hl-chip--soon"><i></i>${esc(soonText(s, now))}</span>`);
        if (!s.joining) out.push(`<span class="hl-chip hl-chip--host">${esc(tr("navHosting", "Hosting"))}</span>`);
        if (state === "canceled") out.push(`<span class="hl-chip hl-chip--full">${esc(tr("statusCanceled", "Canceled"))}</span>`);
        else if (s.joining) out.push(`<span class="hl-chip hl-chip--ok">✓ ${esc(tr("joining", "Joining"))}</span>`);
        else if (s.isFull || counts(s).left === 0) out.push(`<span class="hl-chip hl-chip--full">${esc(tr("statusFull", "Full"))}</span>`);
        else out.push(`<span class="hl-chip hl-chip--ok">${esc(tr("statusAvailable", "Available"))}</span>`);
        const ll = window.HostSlots ? HostSlots.langLevel(s.languages, options) : null;
        if (ll && ll.lang) out.push(`<span class="hl-chip">${esc([ll.lang, ll.level].filter(Boolean).join(" · "))}</span>`);
        return `<div class="hl-chips">${out.join("")}</div>`;
    }

    // Some sessions have "To be announced" where the map link goes.
    const mapUrl = s => (/^https?:\/\//i.test(s.locationUrl || "") ? s.locationUrl : "");

    // "With Melly, Pim": who's hosting, linked to their profiles.
    function hostsHtml(s) {
        const hosts = (s.hosts || []).filter(h => h && h._id);
        if (!hosts.length) return "";
        const people = hosts.map(h => ({ id: h._id, name: h.profile?.displayName?.trim() || h.displayName || h.name || "", pic: h.profile?.profilePic || "" }));
        const link = p => `<a href="view-profile.html?userId=${encodeURIComponent(p.id)}">${esc(p.name)}</a>`;
        return `
            <div class="hl-hosts">
                <div class="hl-avatars">${people.map(p => MemberRow.avatarHtml(p, 30, "hl-avatar")).join("")}</div>
                <span>${esc(tr("hostedBy", "With"))} ${people.map(link).join(", ")} ${esc(window.t ? t("hostedByEnd") : "")}</span>
            </div>`;
    }

    function placeHtml(s, options) {
        if (isOnline(s)) {
            const platform = window.HostSlots ? HostSlots.platformLabel(s.online, options) : (s.online?.platform || "");
            const label = platform ? `${tr("tabOnline", "Online")} · ${platform}` : tr("tabOnline", "Online");
            return `<span class="hl-meta-item">${icon("video")}<span>${esc(label)}</span></span>`;
        }
        if (!s.location && !s.locationUrl) return "";
        const name = esc(s.location || tr("viewLocation", "View location"));
        return `<span class="hl-meta-item">${icon("pin")}${mapUrl(s)
            ? `<a href="${esc(mapUrl(s))}" target="_blank" rel="noopener">${name}</a>`
            : `<span>${name}</span>`}</span>`;
    }

    function goingHtml(s) {
        const { cap, left, going } = counts(s);
        if (!going) return "";
        const pct = cap > 0 ? Math.min(100, Math.round((going / cap) * 100)) : 0;
        const spots = s.joining && !left ? tr("statusFull", "Full") : left === 1 ? tr("hlSpotLeft", "1 spot left") : tr("hlSpotsLeft", "{n} spots left", { n: left });
        return `
            <div class="hl-going">
                <div class="hl-avatars" data-avatars></div>
                <span class="hl-going-text"><b>${esc(tr("hlGoing", "{n} going", { n: going }))}</b> · ${esc(spots)}</span>
                <span class="hl-bar" aria-hidden="true"><span style="width:${pct}%"></span></span>
            </div>`;
    }

    const btn = (action, label, iconName, primary) =>
        `<button type="button" class="hl-btn${primary ? " hl-btn--main" : ""}" data-act="${action}">${iconName ? icon(iconName) : ""}<span>${esc(label)}</span></button>`;

    function actionsHtml(s, state) {
        const L = {
            invite: tr("hlInvite", "Invite friends"),
            inviteMore: tr("hlInviteMore", "Invite more friends"),
            calendar: tr("hlAddCalendar", "Add to calendar"),
            copy: tr("hsCopyLink", "Copy link"),
            who: tr("hlWhosComing", "See who's coming"),
            directions: tr("hlDirections", "Get directions"),
            join: tr("hlJoinMeeting", "Join meeting")
        };
        const parts = [];
        if (state === "soon") {
            if (isOnline(s) && meetingLink(s)) parts.push(btn("join", L.join, "video", true));
            else if (!isOnline(s) && mapUrl(s)) parts.push(btn("directions", L.directions, "pin", true));
            parts.push(btn("who", L.who, "", !parts.length));
            if (!s.isFull) parts.push(btn("invite", L.invite, "userPlus"));
        } else if (state === "full") {
            parts.push(btn("who", L.who, "", true), btn("calendar", L.calendar, "calendar"), btn("copy", L.copy, "link"));
        } else if (state === "booked" || state === "empty") {
            parts.push(btn("invite", state === "booked" ? L.inviteMore : L.invite, "userPlus", true),
                btn("calendar", L.calendar, "calendar"), btn("copy", L.copy, "link"));
        }
        parts.push(s.joining ? btn("cancel", tr("cancelBookingLink", "Cancel booking"), "") : btn("edit", tr("edit", "Edit"), "pencil"));
        return `<div class="hl-actions">${parts.join("")}</div>`;
    }

    function cardHtml(s, options, now) {
        const state = stateOf(s, now);
        const note = state === "empty" && !s.joining
            ? `<div class="hl-note">${icon("userPlus", 18)}<span><b>${esc(tr("hlNoBookings", "No one's booked yet."))}</b> ${esc(tr("hlNoBookingsHint", "Invite people you've met to get it going."))}</span></div>`
            : "";
        return `
            <article class="hl-card${state === "soon" ? " hl-card--soon" : ""}" data-id="${esc(s._id)}">
                <div class="hl-photo${s.photoUrl ? "" : " hl-photo--empty"}">
                    ${s.photoUrl ? `<img src="${esc(s.photoUrl)}" alt="" loading="lazy" onerror="this.remove()">` : ""}
                    ${dateTile(s)}
                </div>
                <div class="hl-body">
                    ${chipsHtml(s, state, options, now)}
                    <h2 class="hl-title"><a href="${detailUrl(s)}">${esc(s.title || "")}</a></h2>
                    <div class="hl-meta">
                        <span class="hl-meta-item">${icon("clock")}<span>${esc(whenText(s))}</span></span>
                        ${placeHtml(s, options)}
                    </div>
                    ${s.joining ? hostsHtml(s) : ""}
                    ${state === "canceled" ? "" : goingHtml(s)}
                    ${note}
                    ${actionsHtml(s, state)}
                </div>
            </article>`;
    }

    /* ---------------- attendees (avatars) ---------------- */

    async function loadAvatars(card, s) {
        const box = card.querySelector("[data-avatars]");
        if (!box) return;
        try {
            const { BASE_URL, API_KEY } = window.CONFIG;
            const res = await fetch(`${BASE_URL}/reading-sessions/${encodeURIComponent(s._id)}/attendees`, { headers: { "X-API-KEY": API_KEY } });
            const json = await res.json();
            const list = Array.isArray(json?.data) ? json.data : [];
            if (!list.length) return;
            const total = Math.max(list.length, counts(s).going);
            const shown = list.slice(0, 3).map(a => {
                const person = { id: a.userId, name: a.profile?.displayName?.trim() || a.name || "", pic: a.profile?.profilePic || "" };
                return MemberRow.avatarHtml(person, 30, "hl-avatar");
            });
            if (total > 3) shown.push(`<span class="hl-avatar hl-avatar--more">+${total - 3}</span>`);
            box.innerHTML = shown.join("");
        } catch (err) {
            console.error("attendees", err);
        }
    }

    /* ---------------- actions ---------------- */

    async function copyText(text) {
        try {
            await navigator.clipboard.writeText(text);
        } catch (err) {
            const tmp = document.createElement("textarea");
            tmp.value = text;
            tmp.setAttribute("readonly", "");
            tmp.style.cssText = "position:fixed;opacity:0";
            document.body.appendChild(tmp);
            tmp.select();
            document.execCommand("copy");
            tmp.remove();
        }
    }

    let toastTimer = null;
    function toast(text) {
        let el = document.getElementById("hlToast");
        if (!el) {
            el = document.createElement("div");
            el.id = "hlToast";
            el.className = "hl-toast";
            el.setAttribute("role", "status");
            document.body.appendChild(el);
        }
        el.textContent = text;
        el.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
    }

    const copyLink = async s => {
        await copyText(shareUrl(s));
        toast(tr("hsLinkCopied", "Link copied"));
    };

    function runAction(act, s, options, reload) {
        const start = new Date(s.startTime);
        const end = new Date(start.getTime() + (s.durationMins || 60) * 60000);
        switch (act) {
            case "invite": return InviteShare.open(formatReadingSessionToDisplay(s, options), { hosting: !s.joining });
            case "copy": return copyLink(s);
            case "calendar": return window.open(buildGoogleCalendarLink(s, start, end, options), "_blank", "noopener");
            case "directions": return window.open(mapUrl(s), "_blank", "noopener");
            case "join": return window.open(meetingLink(s), "_blank", "noopener");
            case "who": location.href = detailUrl(s, "#attendeesSection"); return;
            case "cancel": return cancelBooking(s._id, s.startTime, reload);
            case "edit": location.href = `edit-event.html?readingSessionId=${encodeURIComponent(s._id)}`; return;
        }
    }

    /* ---------------- page ---------------- */

    const TABS = [["all", "levelAll", "All"], ["attending", "navAttending", "Joining"], ["hosting", "navHosting", "Hosting"]];
    const FIND = ["index.html", "hlFindSession", "Find a session", "search"];
    const HOST = ["host-event.html", "hlHostSession", "Host a session", "plus"];
    const FIND_SLOT = ["host-slots.html", "hlFindSlot", "Find a session to host"];

    const inTab = (s, tab) => tab === "all" || (tab === "attending") === !!s.joining;

    // null in place of a list that couldn't be loaded. Sessions that are over are left out.
    async function loadSessions() {
        const quiet = request => request.catch(err => { console.error("my events", err); return null; });
        const [hosting, bookings] = await Promise.all([quiet(getEventsToHost()), quiet(getMyBookings().then(list => list || []))]);
        const byId = new Map();
        (bookings || []).forEach(b => b.readingSession && byId.set(String(b.readingSession._id), { ...b.readingSession, joining: true }));
        (Array.isArray(hosting) ? hosting : []).forEach(s => byId.set(String(s._id), s));
        const now = Date.now();
        const list = [...byId.values()]
            .filter(s => new Date(s.startTime).getTime() + (s.durationMins || 60) * 60000 > now)
            .sort((a, b) => new Date(a.startTime) - new Date(b.startTime));
        return { list, failed: hosting === null || bookings === null };
    }

    async function render(root, tab = "all") {
        const message = text => `<div class="hl-empty"><p>${esc(text)}</p></div>`;
        document.body.classList.add("hl-page");
        root.innerHTML = `
            <header class="hl-head">
                <div>
                    <h1 class="hl-h1">${esc(tr("navMyEvents", "My Events"))}</h1>
                    <div class="hl-tabs" role="group" aria-label="${esc(tr("navMyEvents", "My Events"))}">
                        ${TABS.map(([id, key, text]) => `<button type="button" class="hl-tab" data-tab="${id}">${esc(tr(key, text))}<span data-count></span></button>`).join("")}
                    </div>
                </div>
                <a class="hl-host-btn"></a>
            </header>
            <div class="hl-list"><div class="hl-loading">${esc(tr("loading", "Loading…"))}</div></div>
            <div class="hl-empty" data-none hidden></div>`;
        const box = root.querySelector(".hl-list"), none = root.querySelector("[data-none]");
        let list = null; // null until loaded

        function show(next) {
            tab = next;
            root.querySelectorAll(".hl-tab").forEach(b => {
                const on = b.dataset.tab === tab;
                b.classList.toggle("is-on", on);
                b.setAttribute("aria-pressed", String(on));
                if (list) b.querySelector("[data-count]").textContent = ` · ${list.filter(s => inTab(s, b.dataset.tab)).length}`;
            });
            const [href, key, text, iconName] = tab === "attending" ? FIND : HOST;
            const button = root.querySelector(".hl-host-btn");
            button.href = href;
            button.innerHTML = `${icon(iconName)}<span>${esc(tr(key, text))}</span>`;
            if (!list) return;
            const shown = list.filter(s => inTab(s, tab)), ids = new Set(shown.map(s => String(s._id)));
            box.querySelectorAll(".hl-card").forEach(card => { card.hidden = !ids.has(card.dataset.id); });
            none.hidden = shown.length > 0 || !!box.querySelector("[data-failed]");
            const [to, toKey, toText] = tab === "hosting" ? FIND_SLOT : FIND;
            const noneText = tab === "hosting" ? tr("noUpcomingHosted", "You have no upcoming hosted events.")
                : tab === "attending" ? tr("noUpcomingBookings", "You have no upcoming bookings.")
                : tr("noUpcomingEvents", "You have no upcoming events.");
            none.innerHTML = `<p>${esc(noneText)}</p><a class="hl-btn hl-btn--main" href="${to}">${esc(tr(toKey, toText))}</a>`;
        }

        root.querySelector(".hl-tabs").addEventListener("click", e => {
            const b = e.target.closest("[data-tab]");
            if (!b) return;
            show(b.dataset.tab);
            // So Back and refresh return to the same tab.
            const url = new URL(location.href);
            if (tab === "all") url.searchParams.delete("type"); else url.searchParams.set("type", tab);
            history.replaceState(null, "", url);
        });
        show(tab);

        if (!localStorage.getItem("userId")) {
            box.innerHTML = message(tr("pleaseLogInBookings", "Please log in to see your bookings."));
            return;
        }

        const options = loadSessionOptions().catch(() => null);
        async function load() {
            const [found, opts] = await Promise.all([loadSessions(), options]);
            list = found.list;
            const now = Date.now(), byId = new Map(list.map(s => [String(s._id), s]));
            box.innerHTML = (found.failed ? `<div class="hl-note" data-failed role="status">${esc(tr("myEventsFailed", "Some of your events couldn't be loaded. Refresh the page to try again."))}</div>` : "")
                + list.map(s => cardHtml(s, opts, now)).join("");
            box.querySelectorAll(".hl-card").forEach(card => loadAvatars(card, byId.get(card.dataset.id)));
            box.onclick = e => {
                const card = e.target.closest(".hl-card");
                if (!card) return;
                const s = byId.get(card.dataset.id);
                const b = e.target.closest("[data-act]");
                if (b) {
                    e.preventDefault();
                    runAction(b.dataset.act, s, opts, load);
                    return;
                }
                if (e.target.closest("a, button")) return;
                location.href = detailUrl(s);
            };
            show(tab);
        }
        await load();
    }

    window.HostingList = { render, stateOf };
})();
