/**
 * hosting-done.js: "You're all set. Enjoy!", the page after claiming a slot or creating an event.
 * host-claim.html shows it to a session's host; add-event.html sends its new event there.
 *
 *   HostingDone.render(root, s, { options, langSlot, onCopyLink, onShare })
 *     s         raw GET /reading-sessions/:id
 *     options   loadSessionOptions()
 *     langSlot  the element with the language button, moved into the top row
 *
 * Needs js/host-slots.js, js/hosting-tips.js, js/invite-card.js, js/booking.js (calendar link).
 * Styles: assets/hosting-done.css.
 */
(function () {
    const H = HostSlots;
    const tr = H.tr, esc = H.esc, I = H.icon;

    const isOnline = s => !!s.online || s.type === "online";

    // "Sun, Jan 3 · 8:00 PM · Online": device time online, the city's time in person.
    function whenText(s) {
        const start = new Date(s.startTime), tz = H.zoneFor(s);
        const day = start.toLocaleDateString(H.locale(), { weekday: "short", month: "short", day: "numeric", timeZone: tz });
        return [day, H.timeText(start, tz), isOnline(s) ? tr("tabOnline") : String(s.location || "").trim()].filter(Boolean).join(" · ");
    }

    function sessionHtml(s) {
        const eventUrl = `event-detail.html?sessionId=${encodeURIComponent(s._id)}`;
        return `
            <section class="hdn-card hdn-session">
                <div class="hdn-row">
                    <div class="hdn-photo">${I("image", 24, 2)}${s.photoUrl ? `<img src="${esc(s.photoUrl)}" alt="">` : ""}</div>
                    <div class="hdn-about">
                        <h2 class="hdn-name"><a href="${eventUrl}">${esc(H.stripTitleSuffix(s.title))}</a></h2>
                        <p class="hdn-when">${esc(whenText(s))}</p>
                        ${isOnline(s) && s.meetingStatus === "pending" ? `<p class="hdn-when">${esc(tr("hdnLinkSoon"))}</p>` : ""}
                    </div>
                    <a class="hdn-edit" href="edit-event.html?readingSessionId=${encodeURIComponent(s._id)}" aria-label="${esc(tr("hlEditSession"))}">
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-4L16 5l3 3L8 19l-4 1zM14 7l3 3"/></svg>
                    </a>
                </div>
                <div class="hdn-pair">
                    <button type="button" class="btn-primary hdn-btn hdn-btn--main" id="hdnInvite" aria-haspopup="dialog">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M19 8v6M16 11h6"/></svg>
                        <span>${esc(tr("hlInvite"))}</span>
                    </button>
                    <button type="button" class="hdn-btn" id="hdnCalendar">${I("calendar", 18, 2)}<span>${esc(tr("hsAddCalendar"))}</span></button>
                </div>
            </section>`;
    }

    function tipsHtml() {
        return `
            <section class="hdn-card hdn-tips" aria-labelledby="hdnTipsTitle">
                <h2 class="hdn-tips-title" id="hdnTipsTitle">${esc(tr("hdnTipsTitle"))}</h2>${HostingTips.html()}
            </section>`;
    }

    /* ---------- Invite friends: the "Invite people you like" card in a sheet ---------- */

    // Built once and kept while closed, so people already invited stay marked.
    let sheet = null, lastFocus = null;

    function closeSheet() {
        if (!sheet || sheet.hidden) return;
        sheet.hidden = true;
        document.documentElement.classList.remove("hdn-noscroll");
        document.removeEventListener("keydown", onKey);
        lastFocus?.focus({ preventScroll: true });
    }

    function onKey(e) {
        if (e.defaultPrevented || document.querySelector(".ish-overlay")) return; // Share's own sheet is on top
        if (e.key === "Escape") {
            closeSheet();
        } else if (e.key === "Tab") {
            const all = [...sheet.querySelectorAll("button, input, a[href]")].filter(x => !x.disabled && x.offsetParent);
            const first = all[0], last = all[all.length - 1], at = document.activeElement;
            if (e.shiftKey ? at === first || !all.includes(at) : at === last || !sheet.contains(at)) {
                e.preventDefault();
                (e.shiftKey ? last : first).focus();
            }
        }
    }

    function openSheet(s, { onCopyLink, onShare }) {
        lastFocus = document.getElementById("hdnInvite");
        if (!sheet) {
            sheet = document.createElement("div");
            sheet.className = "hdn-overlay";
            sheet.innerHTML = `
                <div class="hdn-sheet" role="dialog" aria-modal="true" aria-labelledby="ivTitle">
                    <button type="button" class="hdn-close" aria-label="${esc(tr("close"))}">${I("close", 20, 2)}</button>
                    <div data-card></div>
                </div>`;
            document.body.appendChild(sheet);
            sheet.addEventListener("click", e => { if (e.target === sheet || e.target.closest(".hdn-close")) closeSheet(); });
            InviteCard.mount(sheet.querySelector("[data-card]"), {
                sessionId: s._id,
                sessionFull: s.isFull === true,
                subtitle: tr("hdnInviteText"),
                onCopy: onCopyLink,
                onShare
            });
        }
        sheet.hidden = false;
        document.documentElement.classList.add("hdn-noscroll");
        document.addEventListener("keydown", onKey);
        sheet.querySelector(".hdn-close").focus({ preventScroll: true });
    }

    /* ---------- the page ---------- */

    function render(root, s, { options, langSlot, onCopyLink, onShare }) {
        document.title = tr("hsDoneTitle");
        root.innerHTML = `
            <div class="hdn">
                <div class="hdn-top lp-backbar">
                    <a class="hdn-home" href="index.html">${I("back", 20, 2)}<span>${esc(tr("hsHome"))}</span></a>
                </div>
                <div class="hdn-head">
                    <span class="hdn-check" aria-hidden="true">${I("check", 20, 2.8)}</span>
                    <h1 class="hdn-title" id="hdnTitle" tabindex="-1">${esc(tr("hsDoneTitle"))}</h1>
                </div>
                ${sessionHtml(s)}
                ${tipsHtml()}
                <p class="hdn-contact">${esc(tr("hdnPlansChanged"))} <a href="${H.LINKS.contact}">${esc(tr("hdnContact"))}</a></p>
            </div>`;
        if (langSlot) root.querySelector(".hdn-top").appendChild(langSlot);
        const $ = id => document.getElementById(id);
        root.querySelector(".hdn-photo img")?.addEventListener("error", e => e.target.remove());
        window.scrollTo(0, 0);
        $("hdnTitle").focus({ preventScroll: true });

        $("hdnInvite").onclick = () => {
            if (window.Flags && Flags.isOn("invite_friends")) openSheet(s, { onCopyLink, onShare });
            else onShare(); // inviting members is switched off: share only
        };
        $("hdnCalendar").onclick = () => {
            const start = new Date(s.startTime);
            const end = new Date(start.getTime() + (s.durationMins || 60) * 60000);
            window.open(buildGoogleCalendarLink(s, start, end, options), "_blank", "noopener");
        };
    }

    window.HostingDone = { render };
})();
