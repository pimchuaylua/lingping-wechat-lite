/**
 * booked-page.js: "You're booked!" (booked.html), the page after a booking.
 * js/booking.js opens it with BookedPage state in sessionStorage.
 *
 * Under the event card, the version GET /hosting/prompt picks:
 *   3      "Join 5, host 1." + Pick my hosting date
 *   3b     first month, no button
 *   3c     hosting soon: their next hosting session, no button
 *   4      "You've joined 5 sessions. Now it's your turn to host!" (once a week)
 *   plain  the card without a box: no membership, so no turn to host
 * If that can't be loaded, the member still sees their booking.
 */
(function () {
    const KEY = "lp_booked";
    const { esc, tr } = HostSlots;
    const sessionId = new URLSearchParams(location.search).get("sessionId");
    const root = document.getElementById("bookedRoot");

    const CHECK = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

    const icon = shapes => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes}</svg>`;
    const ICON = {
        calendar: icon('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'),
        share: icon('<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13"/>')
    };

    function readState() {
        try {
            const state = JSON.parse(sessionStorage.getItem(KEY));
            return state && state.sessionId === sessionId ? state : null;
        } catch (e) { return null; }
    }

    async function getData(path) {
        const { BASE_URL, API_KEY } = window.CONFIG;
        const res = await fetch(`${BASE_URL}${path}`, { headers: { "X-API-KEY": API_KEY } });
        if (!res.ok) throw new Error(`GET ${path} failed: ${res.status}`);
        return (await res.json()).data;
    }

    /* ---------------- booking details ---------------- */

    const nameOf = h => String(h?.profile?.displayName || h?.displayName || "").trim();

    // The initial sits under the photo, so a missing or broken photo shows it.
    function faceHtml(name, pic) {
        const initial = (Array.from(name)[0] || "").toUpperCase();
        return `<span class="eh-face"><span>${esc(initial)}</span>${pic ? `<img src="${esc(pic)}" alt="" onerror="this.remove()">` : ""}</span>`;
    }

    // "Tue · 8:00 PM · Online · English". With the date when it's a week away or more.
    function detailsText(s, options) {
        const start = new Date(s.startTime);
        const zone = HostSlots.zoneFor(s);
        const day = HostSlots.dayParts(start, zone);
        const online = s.online || s.type === "online";
        return [
            start - Date.now() < 6 * 24 * 60 * 60 * 1000 ? day.shortWeekday : day.long,
            HostSlots.timeText(start, zone),
            online ? tr("tabOnline") : s.location || tr("locationTBA"),
            HostSlots.langLevel(s.languages, options).lang
        ].filter(Boolean).join(" · ");
    }

    // "Min is a member like you, taking a turn to host."
    function hostLineHtml(hosts) {
        const named = (hosts || []).filter(nameOf);
        if (!named.length) return "";
        const names = named.map(h => `<strong>${esc(nameOf(h))}</strong>`);
        const list = names.length > 1
            ? tr("ehNamesAnd", { names: names.slice(0, -1).join(tr("ehNamesComma")), last: names[names.length - 1] })
            : names[0];
        const text = esc(tr(names.length > 1 ? "ehMembersLikeYou" : "ehMemberLikeYou")).replace("{name}", () => list);
        return `
            <div class="eh-hostline">
                <span class="eh-faces" aria-hidden="true">${named.slice(0, 2).map(h => faceHtml(nameOf(h), h.profile?.profilePic)).join("")}</span>
                <p>${text}</p>
            </div>`;
    }

    function bookingHtml(s, options, screen, calendarLink) {
        const buttons = [
            calendarLink ? `<a class="eh-action" id="calendarBtn" href="${esc(calendarLink)}" target="_blank" rel="noopener">${ICON.calendar}<span>${esc(tr("ehAddToCalendar"))}</span></a>` : "",
            s ? `<button type="button" class="eh-action" id="shareBtn">${ICON.share}<span>${esc(tr("shareEvent"))}</span></button>` : ""
        ].join("");
        const parts = [
            s ? `
                <div class="eh-booking">
                    ${s.photoUrl ? `<img class="eh-photo" src="${esc(s.photoUrl)}" alt="" width="64" height="64" onerror="this.remove()">` : ""}
                    <div><h2 class="eh-session">${esc(s.title)}</h2><p class="eh-details">${esc(detailsText(s, options))}</p></div>
                </div>` : "",
            s && screen !== "4" ? hostLineHtml(s.hosts) : "",
            buttons && `<div class="eh-actions">${buttons}</div>`
        ].join("");
        return parts ? `<section class="eh-card eh-card--white">${parts}</section>` : "";
    }

    /* ---------------- learn & host card ---------------- */

    const picHtml = (width, height) => `<img class="eh-pic" src="assets/everyone-hosts.svg" alt="" width="${width}" height="${height}">`;
    const pickHtml = () => `<a class="eh-btn eh-pick" href="${HostSlots.slotsUrl()}">${esc(tr("ehPickDate"))}</a>`;

    // "Sun, Jan 10 · 3:30 PM". Online: the member's own time, like the rest of the
    // site; in person: the event's.
    function hostingWhen(s) {
        const start = new Date(s.startTime), timeZone = HostSlots.zoneFor(s);
        const day = start.toLocaleDateString(HostSlots.locale(), { weekday: "short", month: "short", day: "numeric", timeZone });
        return `${day} · ${HostSlots.timeText(start, timeZone)}`;
    }

    // The white box of versions 3, 3b and 3c.
    function boxHtml(screen, hosting) {
        if (screen === "3") return `<div class="eh-box eh-box--join"><p><b>${esc(tr("ehJoin5"))}</b> ${esc(tr("ehBringTopic"))}</p></div>`;
        if (screen === "3b") return `
            <div class="eh-box"><p class="eh-box-title">${esc(tr("ehFirstMonthTitle"))}</p>
                <p><span>${esc(tr("ehFirstMonthText"))}</span> <strong>${esc(tr("ehFirstMonthRule"))}</strong></p></div>`;
        if (screen === "3c") return `
            <div class="eh-box"><p class="eh-box-title">${esc(tr("ehHostingSoon"))}</p>
                ${hosting ? `<p><strong>${esc(hosting.title)}</strong></p><p>${esc(hostingWhen(hosting))}</p>` : ""}</div>`;
        return "";
    }

    function membersHtml(screen, hosting) {
        return `
            <section class="eh-card eh-card--cream eh-card--members">
                ${screen === "3" ? picHtml(140, 105) : picHtml(176, 131)}
                <div>
                    <p class="eh-ready">${esc(tr("ehReady"))}</p>
                    <h2 class="eh-led"><span>${esc(tr("ehLedByMembers"))}</span> <span>${esc(tr("ehEveryone"))}</span></h2>
                    <p>${esc(tr("ehMadePossible"))}</p>
                </div>
                ${boxHtml(screen, hosting)}
                ${screen === "3" ? pickHtml() : ""}
            </section>`;
    }

    function yourTurnHtml({ count, hosts }) {
        const people = hosts.map(h => `
            <li><span class="eh-thanked" aria-hidden="true">${faceHtml(h.displayName, h.profilePic)}<i>${CHECK}</i></span>
                <span class="eh-name">${esc(h.displayName.split(/\s+/)[0])}</span></li>`).join("");
        return `
            <section class="eh-card eh-card--cream eh-card--turn">
                ${picHtml(200, 149)}
                <div>
                    <h2 class="eh-turn-title">${esc(tr("ehTurnTitle", { n: count }))}</h2>
                    <p>${esc(tr("ehTurnText"))}</p>
                </div>
                <ul class="eh-people">${people}
                    <li class="eh-you"><span class="eh-plus" aria-hidden="true">${HostSlots.icon("plus", 18, 2.2)}</span><span>${esc(tr("ehYourTurn"))}</span></li>
                </ul>
                <p><strong>${esc(tr("ehBringTopicMind"))}</strong><br>${esc(tr("ehNoExpert"))}</p>
                ${pickHtml()}
            </section>`;
    }

    /* ---------------- start ---------------- */

    async function init() {
        const state = readState();
        // Not straight after a booking (an old link, say): show the session instead.
        if (!state) {
            location.replace(sessionId ? `event-detail.html?sessionId=${encodeURIComponent(sessionId)}` : "index.html");
            return;
        }
        const userId = localStorage.getItem("userId");
        const quiet = promise => promise.catch(err => { console.error(err); return null; });
        const getSession = id => quiet(getData(`/reading-sessions/${encodeURIComponent(id)}?locale=en_US`));
        // Version 4 is kept: asked again after a reload, it would count as shown this week.
        const getPrompt = async () => state.prompt?.screen === "4" ? state.prompt
            : quiet(getData(`/hosting/prompt?userId=${encodeURIComponent(userId)}`));

        const [session, options, [prompt, hosting]] = await Promise.all([
            getSession(sessionId),
            quiet(loadSessionOptions()),
            getPrompt().then(async p => [p, p?.nextHostingSessionId ? await getSession(p.nextHostingSessionId) : null])
        ]);

        const screen = prompt?.screen;
        root.innerHTML = bookingHtml(session, options, screen, state.calendarLink)
            + (!prompt ? "" : screen === "4" ? yourTurnHtml(prompt) : membersHtml(screen, hosting));
        root.removeAttribute("aria-busy");

        // The same Share event window as on the event page: a picture and a message.
        document.getElementById("shareBtn")?.addEventListener("click", () => {
            HostingEvents.track("share_event_clicked", { sessionId });
            InviteShare.open(formatReadingSessionToDisplay(session, options), { hosting: false });
        });

        root.querySelector(".eh-pick")?.addEventListener("click", () => {
            HostingEvents.setSource(`booked_${screen}`);
            HostingEvents.track("host_prompt_clicked", { screen, sessionId });
        });

        // Once per version, not again on a reload.
        if (!prompt || screen === "plain" || state.shown === screen) return;
        sessionStorage.setItem(KEY, JSON.stringify({ ...state, prompt, shown: screen }));
        HostingEvents.track("host_prompt_shown", { screen, sessionId });
    }

    init();
})();
