/**
 * hosting-list.js
 * "Sessions I'm Hosting" (my-bookings.html?type=hosting): page header + one
 * horizontal card per upcoming session, with an Invite friends sheet that reuses
 * the "Invite people you like" card (js/invite-card.js).
 *
 *   HostingList.render(rootEl)
 *
 * Data: getEventsToHost() (js/booking.js) → GET /reading-sessions?hostId=&status=future,
 *       GET /reading-sessions/:id/attendees for the avatars.
 *
 * Card states (first match wins):
 *   canceled  → Canceled chip; Edit only
 *   soon      → starts within 60 min (or is on now): orange border + "Starts in N min";
 *               main Get directions / Join meeting, then See who's coming, Invite friends, Edit
 *   full      → main See who's coming, then Add to calendar, Copy link, Edit
 *   booked    → main Invite more friends, then Add to calendar, Copy link, Edit
 *   empty     → "No one's booked yet" note; main Invite friends, then Add to calendar, Copy link, Edit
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
        plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
        close: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'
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
        if (state === "canceled") out.push(`<span class="hl-chip hl-chip--full">${esc(tr("statusCanceled", "Canceled"))}</span>`);
        else if (s.isFull || counts(s).left === 0) out.push(`<span class="hl-chip hl-chip--full">${esc(tr("statusFull", "Full"))}</span>`);
        else out.push(`<span class="hl-chip hl-chip--ok">${esc(tr("statusAvailable", "Available"))}</span>`);
        const ll = window.HostSlots ? HostSlots.langLevel(s.languages, options) : null;
        if (ll && ll.lang) out.push(`<span class="hl-chip">${esc([ll.lang, ll.level].filter(Boolean).join(" · "))}</span>`);
        return `<div class="hl-chips">${out.join("")}</div>`;
    }

    function placeHtml(s, options) {
        if (isOnline(s)) {
            const platform = window.HostSlots ? HostSlots.platformLabel(s.online, options) : (s.online?.platform || "");
            const label = platform ? `${tr("tabOnline", "Online")} · ${platform}` : tr("tabOnline", "Online");
            return `<span class="hl-meta-item">${icon("video")}<span>${esc(label)}</span></span>`;
        }
        if (!s.location && !s.locationUrl) return "";
        const name = esc(s.location || tr("viewLocation", "View location"));
        return `<span class="hl-meta-item">${icon("pin")}${s.locationUrl
            ? `<a href="${esc(s.locationUrl)}" target="_blank" rel="noopener">${name}</a>`
            : `<span>${name}</span>`}</span>`;
    }

    function goingHtml(s) {
        const { cap, left, going } = counts(s);
        if (!going) return "";
        const pct = cap > 0 ? Math.min(100, Math.round((going / cap) * 100)) : 0;
        const spots = left === 1 ? tr("hlSpotLeft", "1 spot left") : tr("hlSpotsLeft", "{n} spots left", { n: left });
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
            else if (!isOnline(s) && s.locationUrl) parts.push(btn("directions", L.directions, "pin", true));
            parts.push(btn("who", L.who, "", !parts.length));
            if (!s.isFull) parts.push(btn("invite", L.invite, "userPlus"));
        } else if (state === "full") {
            parts.push(btn("who", L.who, "", true), btn("calendar", L.calendar, "calendar"), btn("copy", L.copy, "link"));
        } else if (state === "booked" || state === "empty") {
            parts.push(btn("invite", state === "booked" ? L.inviteMore : L.invite, "userPlus", true),
                btn("calendar", L.calendar, "calendar"), btn("copy", L.copy, "link"));
        }
        parts.push(btn("edit", tr("edit", "Edit"), "pencil"));
        return `<div class="hl-actions">${parts.join("")}</div>`;
    }

    function cardHtml(s, options, now) {
        const state = stateOf(s, now);
        const note = state === "empty"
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

    async function shareMessage(s, options) {
        // "Where are your friends?" first (js/share-zone.js): the time is written in their zone.
        const going = window.HostSlots ? HostSlots.attendeesOf(s._id) : []; // loads while they pick
        const zone = window.ShareZone ? await ShareZone.pick(s) : undefined;
        if (zone === null) return; // closed the picker
        const message = window.HostSlots ? HostSlots.buildInviteMessage(s, options, zone, { attendees: await going }) : shareUrl(s);
        if (typeof navigator.share === "function") {
            try {
                await navigator.share({ text: message });
                return;
            } catch (err) {
                if (err && err.name === "AbortError") return;
            }
        }
        await copyText(message);
        toast(tr("hsInviteCopied", "Invite message copied"));
    }

    const copyLink = async s => {
        await copyText(shareUrl(s));
        toast(tr("hsLinkCopied", "Link copied"));
    };

    let lastFocus = null;
    function openInviteSheet(s, options) {
        if (!(window.InviteCard && window.Flags && Flags.isOn("invite_friends"))) {
            shareMessage(s, options);
            return;
        }
        closeSheet();
        lastFocus = document.activeElement;
        const overlay = document.createElement("div");
        overlay.className = "hl-sheet-overlay";
        overlay.id = "hlSheet";
        overlay.innerHTML = `
            <div class="hl-sheet" role="dialog" aria-modal="true" aria-labelledby="ivTitle">
                <button type="button" class="hl-sheet-close" aria-label="${esc(tr("close", "Close"))}">${icon("close", 20)}</button>
                <p class="hl-sheet-for">${esc(s.title || "")}</p>
                <section class="hd-box" id="hlInviteCard"></section>
            </div>`;
        document.body.appendChild(overlay);
        document.body.classList.add("hl-no-scroll");
        overlay.addEventListener("click", e => { if (e.target === overlay) closeSheet(); });
        overlay.querySelector(".hl-sheet-close").onclick = closeSheet;
        InviteCard.mount(overlay.querySelector("#hlInviteCard"), {
            sessionId: s._id,
            sessionFull: s.isFull === true,
            onCopy: () => copyLink(s),
            onShare: () => shareMessage(s, options)
        });
        window.Analytics && Analytics.track("invite_sheet_opened", { sessionId: s._id, from: "hosting_list" });
        overlay.querySelector(".hl-sheet-close").focus();
    }

    function closeSheet() {
        const el = document.getElementById("hlSheet");
        if (!el) return;
        el.remove();
        document.body.classList.remove("hl-no-scroll");
        if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
    }
    document.addEventListener("keydown", e => { if (e.key === "Escape") closeSheet(); });

    function runAction(act, s, options) {
        const start = new Date(s.startTime);
        const end = new Date(start.getTime() + (s.durationMins || 60) * 60000);
        switch (act) {
            case "invite": return openInviteSheet(s, options);
            case "copy": return copyLink(s);
            case "calendar": return window.open(buildGoogleCalendarLink(s, start, end, options), "_blank", "noopener");
            case "directions": return window.open(s.locationUrl, "_blank", "noopener");
            case "join": return window.open(meetingLink(s), "_blank", "noopener");
            case "who": location.href = detailUrl(s, "#attendeesSection"); return;
            case "edit": location.href = `edit-event.html?readingSessionId=${encodeURIComponent(s._id)}`; return;
        }
    }

    /* ---------------- page ---------------- */

    function headerHtml(count) {
        return `
            <header class="hl-head">
                <div>
                    <h1 class="hl-h1">${esc(tr("eventsHosting", "Sessions I'm Hosting"))}</h1>
                    <div class="hl-tabs" role="tablist">
                        <span class="hl-tab is-on" role="tab" aria-selected="true">${esc(tr("hlUpcoming", "Upcoming"))} · ${count}</span>
                    </div>
                </div>
                <a class="hl-host-btn" href="host-event.html">${icon("plus")}<span>${esc(tr("hlHostSession", "Host a session"))}</span></a>
            </header>`;
    }

    async function render(root) {
        document.body.classList.add("hl-page");
        document.title = `${tr("eventsHosting", "Sessions I'm Hosting")} | Lingping Club`;
        root.innerHTML = `${headerHtml("")}<div class="hl-list"><div class="hl-loading">${esc(tr("loading", "Loading…"))}</div></div>`;

        if (!localStorage.getItem("userId")) {
            root.querySelector(".hl-list").innerHTML = `<div class="hl-empty">${esc(tr("pleaseLogInBookings", "Please log in to see your sessions."))}</div>`;
            return;
        }

        const [options, sessions] = await Promise.all([
            loadSessionOptions().catch(() => null),
            getEventsToHost().catch(() => null)
        ]);
        const list = (Array.isArray(sessions) ? sessions : [])
            .slice()
            .sort((a, b) => new Date(a.startTime) - new Date(b.startTime));

        root.innerHTML = headerHtml(list.length) + `<div class="hl-list"></div>`;
        const box = root.querySelector(".hl-list");
        if (!list.length) {
            box.innerHTML = `
                <div class="hl-empty">
                    <p>${esc(tr("noUpcomingHosted", "You're not hosting any upcoming sessions."))}</p>
                    <a class="hl-btn hl-btn--main" href="host-slots.html">${esc(tr("hlFindSlot", "Find a session to host"))}</a>
                </div>`;
            return;
        }

        const now = Date.now();
        box.innerHTML = list.map(s => cardHtml(s, options, now)).join("");
        const byId = new Map(list.map(s => [String(s._id), s]));

        box.addEventListener("click", e => {
            const card = e.target.closest(".hl-card");
            if (!card) return;
            const s = byId.get(card.dataset.id);
            const b = e.target.closest("[data-act]");
            if (b) {
                e.preventDefault();
                runAction(b.dataset.act, s, options);
                return;
            }
            if (e.target.closest("a, button")) return;
            location.href = detailUrl(s);
        });

        box.querySelectorAll(".hl-card").forEach(card => loadAvatars(card, byId.get(card.dataset.id)));
    }

    window.HostingList = { render, stateOf };
})();
