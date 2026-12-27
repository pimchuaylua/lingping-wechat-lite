/**
 * booking.js?v=202602182
 * Shared booking logic for Lingping
 */

let currentSession = null;

window.bookSession = async function ({ sessionId }) {
    const { BASE_URL, API_KEY } = window.CONFIG;

    const LOGIN_URL = BASE_URL + "/auth/login";
    const BOOK_URL = BASE_URL + "/bookings/";
    const PENDING_PREPAYMENT_SESSION_KEY = "pendingSessionIdToBookBeforeCompletePayment";

    let userId = localStorage.getItem("userId");

    // Who they're joining (js/practice-card.js), read before booking changes the card.
    const practiceBefore = window.PracticeCard ? PracticeCard.beforeBooking(sessionId) : null;

    try {
        // ✅ If no userId, ask user to log in
        if (!userId) {
            localStorage.setItem("pendingSessionId", sessionId);
            localStorage.setItem("redirectAfterLogin", window.location.href);
            window.location.href = "login.html";
            return;
        }

        // ✅ Book session
        const bookRes = await fetch(BOOK_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-API-KEY": API_KEY
            },
            body: JSON.stringify({
                userId,
                sessionId,
                numberOfSeats: 1,
                consent: true,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
            })
        });

        const bookData = await bookRes.json();

        if (!bookRes.ok) {
            if (isMembersOnlyError(bookData)) {
                showMembersOnlyPopup(sessionId, bookData);
                return;
            }
            if (bookData?.result?.error === "BOOKING_BLOCKED") {
                showBookingBlockedModal(bookData.result);
                return;
            }
            if (isAlreadyHostError(bookData)) {
                showAlreadyHostDialog();
                return;
            }
            if (isScheduleConflictError(bookData)) {
                showScheduleConflictDialog();
                return;
            }
            throw new Error(
                bookData?.result?.originalError ||
                bookData?.message ||
                "Booking failed. Please try again."
            );
        }

        // 🔥 THIS is the missing piece
        if (window.renderUserWelcome) {
            window.renderUserWelcome();
        }

        // event-detail.html: re-fetch this session and re-render the page
        // immediately rather than waiting for a reload — status, seat count,
        // the book/waitlist button, and the attendee list all come from this.
        if (typeof refreshSessionInfo === "function") {
            refreshSessionInfo();
        }
        // List pages: re-fetch so the card switches to "Booked".
        if (typeof window.refreshSessionCards === "function") {
            window.refreshSessionCards();
        }

        showBookingSuccessModal(bookData, sessionId, practiceBefore);

    } catch (err) {
        if (err.message.includes("No valid subscription found") || err.message.includes("Error occured")) {
            localStorage.setItem(
                PENDING_PREPAYMENT_SESSION_KEY,
                JSON.stringify({
                    sessionId: sessionId,
                    expiresAt: Date.now() + 5 * 60 * 1000 // 5 minutes
                })
            );
            document.getElementById("membershipModal").style.display = "flex";
        } else {
            alert(err.message);
        }
    }
};

async function getMyBookings() {
    const userId = localStorage.getItem("userId");
    if (!userId) return null;

    const res = await fetch(
        `${BASE_URL}/bookings/future/user/${userId}`,
        {
            headers: {
                "Content-Type": "application/json",
                "X-API-KEY": API_KEY
            }
        }
    );

    const json = await res.json();
    return json.data;
}

async function getEventsToHost() {
    const userId = localStorage.getItem("userId");

    if (!userId) return null;

    const res = await fetch(
        `${BASE_URL}/reading-sessions?hostId=${userId}&status=future`,
        {
            headers: {
                "Content-Type": "application/json",
                "X-API-KEY": API_KEY
            }
        }
    );

    const json = await res.json();
    const sessions = json.data;

    // Public session data no longer includes the meeting number/link — fetch
    // them (hosts are allowed) so the hosting cards' calendar links keep them.
    if (Array.isArray(sessions)) {
        await Promise.all(sessions.filter(s => s.online).map(async s => {
            const meeting = await getMeetingDetails(s._id);
            if (meeting) s.online = { ...s.online, ...meeting };
        }));
    }
    return sessions;
}

/** Online meeting number/link for a session — only answers (200) for a user
 * who booked it or hosts it; null otherwise. */
async function getMeetingDetails(sessionId) {
    const userId = localStorage.getItem("userId");
    if (!userId || !sessionId) return null;
    try {
        const res = await fetch(`${BASE_URL}/reading-sessions/${encodeURIComponent(sessionId)}/meeting?userId=${encodeURIComponent(userId)}`, {
            headers: { "X-API-KEY": API_KEY }
        });
        if (!res.ok) return null;
        return (await res.json())?.data || null;
    } catch (err) {
        return null;
    }
}

/* ---- Cancel-booking confirmation dialog ----
 * hoursUntilStart is computed fresh each time the dialog opens (not cached
 * anywhere), so a session that crosses the 3-hour line while the page is
 * sitting open still gets the right message next time cancel is tapped.
 * This only picks which message to show — the backend is the sole source
 * of truth on whether a penalty is actually applied. */

let cancelDialogTriggerEl = null;

function cancelBooking(sessionId, startTimeISO, onSuccess) {
    // startTimeISO defaults to the page-global "selected session" (used by
    // event-detail.html, which only ever shows one session at a time). List
    // pages with multiple bookings on screen (e.g. my-bookings.html) pass
    // their own per-card startTimeISO explicitly instead.
    if (startTimeISO === undefined) {
        startTimeISO = typeof s !== "undefined" && s ? s.startTimeISO : null;
    }
    const hoursUntilStart = startTimeISO
        ? (new Date(startTimeISO).getTime() - Date.now()) / (1000 * 60 * 60)
        : Infinity;

    openCancelDialog(sessionId, hoursUntilStart < 3, onSuccess);
}

function openCancelDialog(sessionId, isLate, onSuccess) {
    cancelDialogTriggerEl = document.activeElement;

    const body = document.getElementById("cancelDialogBody");
    const box = document.getElementById("cancelDialogPenaltyBox");
    const boxText = document.getElementById("cancelDialogPenaltyText");
    const confirmBtn = document.getElementById("cancelDialogConfirmBtn");

    if (isLate) {
        body.innerHTML = window.t ? t("cancelDialogBodyLate") : "This session starts in less than 3 hours, so cancelling now counts as a <strong>late cancellation</strong> and adds <strong>1 penalty point</strong>.";
        boxText.innerHTML = window.t ? t("cancelDialogPenaltyBox") : 'At <strong>3 points</strong>, booking is paused for <strong>3 days</strong>. <a href="community_guidelines.html#late-cancellation-no-show" target="_blank">View policy</a>';
        box.hidden = false;
        confirmBtn.textContent = window.t ? t("cancelAnyway") : "Cancel anyway";
    } else {
        body.innerHTML = window.t ? t("cancelDialogBody3h") : "We'd love to have you in the conversation! If you cancel now, your spot will open up for someone else.";
        box.hidden = true;
        confirmBtn.textContent = window.t ? t("yesCancel") : "Yes, cancel";
    }

    confirmBtn.onclick = () => performCancel(sessionId, onSuccess);

    document.getElementById("cancelConfirmDialog").hidden = false;
    document.addEventListener("keydown", handleCancelDialogKeydown);
    document.getElementById("cancelDialogKeepBtn").focus();
}

function closeCancelDialog() {
    document.getElementById("cancelConfirmDialog").hidden = true;
    document.removeEventListener("keydown", handleCancelDialogKeydown);
    if (cancelDialogTriggerEl && typeof cancelDialogTriggerEl.focus === "function") {
        cancelDialogTriggerEl.focus();
    }
    cancelDialogTriggerEl = null;
}
window.closeCancelDialog = closeCancelDialog;

function handleCancelDialogKeydown(e) {
    if (e.key === "Escape") {
        e.preventDefault();
        closeCancelDialog();
        return;
    }
    if (e.key === "Tab") {
        const dialog = document.querySelector("#cancelConfirmDialog .cancel-dialog");
        const focusable = dialog.querySelectorAll("button, a[href]");
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
        }
    }
}

async function performCancel(sessionId, onSuccess) {
    closeCancelDialog();

    try {
        const res = await fetch(`${BASE_URL}/bookings/cancel_by_session`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-API-KEY": API_KEY
            },
            body: JSON.stringify({
                userId: userId,
                sessionId: sessionId
            })
        });

        const json = await res.json();

        if (json.status) {
            alert("Booking cancelled ✅");
            if (onSuccess) {
                onSuccess();
            } else {
                location.reload(); // refresh page — default when no caller-supplied update
            }
        } else {
            alert(json.message || "Cancel failed");
        }

    } catch (err) {
        console.error(err);
        alert("Cancel failed. Please try again.");
    }
}

async function joinWaitlist(sessionId) {
    const { BASE_URL, API_KEY } = window.CONFIG;
    const userId = localStorage.getItem("userId");

    if (!userId) {
        localStorage.setItem("pendingWaitlistSessionId", sessionId);
        localStorage.setItem("redirectAfterLogin", window.location.href);
        window.location.href = "login.html";
        return;
    }

    openWaitlistDialog(sessionId);
}

// Waitlist dialogs reuse the cancel dialog's styles (assets/policy-modal.css).
// Built in JS because joinWaitlist is called from several pages.
let waitlistDialogTriggerEl = null;

function getWaitlistDialog() {
    let overlay = document.getElementById("waitlistDialog");
    if (overlay) return overlay;

    overlay = document.createElement("div");
    overlay.id = "waitlistDialog";
    overlay.className = "cancel-dialog-overlay";
    overlay.hidden = true;
    overlay.innerHTML = `
        <div class="cancel-dialog" role="alertdialog" aria-modal="true" aria-labelledby="waitlistDialogTitle">
            <div class="cancel-dialog-title" id="waitlistDialogTitle"></div>
            <div class="cancel-dialog-body" id="waitlistDialogBody"></div>
            <div class="cancel-dialog-actions" id="waitlistDialogActions"></div>
        </div>`;
    overlay.addEventListener("click", e => {
        if (e.target === overlay) closeWaitlistDialog();
    });
    document.body.appendChild(overlay);
    return overlay;
}

function renderWaitlistDialog(title, body, buttons) {
    const overlay = getWaitlistDialog();
    overlay.querySelector("#waitlistDialogTitle").textContent = title;
    overlay.querySelector("#waitlistDialogBody").textContent = body;

    const actions = overlay.querySelector("#waitlistDialogActions");
    actions.innerHTML = "";
    buttons.forEach(({ label, variant, onClick }) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `cancel-dialog-btn cancel-dialog-btn-${variant}`;
        btn.textContent = label;
        btn.onclick = onClick;
        actions.appendChild(btn);
    });

    if (overlay.hidden) {
        waitlistDialogTriggerEl = document.activeElement;
        overlay.hidden = false;
        document.addEventListener("keydown", handleWaitlistDialogKeydown);
    }
    actions.lastElementChild.focus();
}

// t() returns the key itself when a translation is missing (e.g. a stale
// cached translations.js), so fall back to the English text in that case.
function waitlistText(key, fallback) {
    const text = window.t ? t(key) : key;
    return text && text !== key ? text : fallback;
}

function openWaitlistDialog(sessionId) {
    renderWaitlistDialog(
        waitlistText("waitlistDialogTitle", "This session is full"),
        waitlistText("waitlistDialogBody", "Join the waitlist and we’ll email you if a spot opens up."),
        [
            { label: waitlistText("notNow", "Not now"), variant: "secondary", onClick: closeWaitlistDialog },
            { label: waitlistText("joinWaitlist", "Join Waitlist"), variant: "primary", onClick: () => submitWaitlist(sessionId) }
        ]
    );
}

function showWaitlistSuccessDialog() {
    renderWaitlistDialog(
        waitlistText("waitlistSuccessTitle", "You’re on the waitlist! 🎉"),
        waitlistText("waitlistSuccessBody", "We’ll email you if a spot opens or a new session is added. Signup is first come, first served."),
        [{ label: waitlistText("gotIt", "Got it"), variant: "primary", onClick: closeWaitlistDialog }]
    );
}

// 403 MEMBERS_ONLY: a non-member tried to book a members-only session.
function isMembersOnlyError(bookData) {
    return /MEMBERS_ONLY/.test(bookingErrorText(bookData));
}

// "This one needs a membership" sheet (js/open-to-all.js). "See membership"
// remembers the session so payment.js books it once they've paid.
function showMembersOnlyPopup(sessionId, bookData) {
    // currentSessionId is an implicit global that not every page sets.
    const knownId = typeof currentSessionId !== "undefined" ? currentSessionId : null;
    const session = currentSession && (currentSession.id === sessionId || knownId === sessionId) ? currentSession : null;
    const rememberSession = () => localStorage.setItem(
        "pendingSessionIdToBookBeforeCompletePayment",
        JSON.stringify({ sessionId, expiresAt: Date.now() + 5 * 60 * 1000 })
    );

    if (window.OpenToAll) {
        OpenToAll.showMembersOnlySheet(session, sessionId, { onSeeMembership: rememberSession });
        return;
    }
    // Page without open-to-all.js: show the server's message in the shared dialog.
    renderWaitlistDialog(
        waitlistText("membersOnlyTitle", "This one needs a membership"),
        bookData?.message || bookData?.result?.message || "This session is for members.",
        [{ label: waitlistText("gotIt", "Got it"), variant: "primary", onClick: closeWaitlistDialog }]
    );
}

// Backend rejects a booking by one of the session's hosts. Match on the
// error code or message since the exact shape may vary.
function isAlreadyHostError(bookData) {
    return /host/i.test(bookingErrorText(bookData));
}

function bookingErrorText(bookData) {
    const r = bookData?.result || {};
    return [r.error, r.code, r.originalError, bookData?.error, bookData?.code, bookData?.message]
        .filter(v => typeof v === "string")
        .join(" ");
}

// Backend rejects a booking that overlaps another session the user booked.
function isScheduleConflictError(bookData) {
    return /conflict|overlap/i.test(bookingErrorText(bookData));
}

function showScheduleConflictDialog() {
    renderWaitlistDialog(
        waitlistText("scheduleConflictTitle", "Schedule conflict"),
        waitlistText("scheduleConflictBody", "You already have another session scheduled during this time. Please choose a different session."),
        [{ label: waitlistText("gotIt", "Got it"), variant: "primary", onClick: closeWaitlistDialog }]
    );
}

function showAlreadyHostDialog() {
    renderWaitlistDialog(
        waitlistText("alreadyHostTitle", "You're the host 🎤"),
        waitlistText("alreadyHostBody", "You're hosting this session, so there's no need to book a spot. We look forward to seeing you!"),
        [{ label: waitlistText("gotIt", "Got it"), variant: "primary", onClick: closeWaitlistDialog }]
    );
}

function closeWaitlistDialog() {
    const overlay = document.getElementById("waitlistDialog");
    if (overlay) overlay.hidden = true;
    document.removeEventListener("keydown", handleWaitlistDialogKeydown);
    if (waitlistDialogTriggerEl && typeof waitlistDialogTriggerEl.focus === "function") {
        waitlistDialogTriggerEl.focus();
    }
    waitlistDialogTriggerEl = null;
}
window.closeWaitlistDialog = closeWaitlistDialog;

function handleWaitlistDialogKeydown(e) {
    if (e.key === "Escape") {
        e.preventDefault();
        closeWaitlistDialog();
        return;
    }
    if (e.key === "Tab") {
        const focusable = document.querySelectorAll("#waitlistDialog button");
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
        }
    }
}

async function submitWaitlist(sessionId) {
    const { BASE_URL, API_KEY } = window.CONFIG;
    const userId = localStorage.getItem("userId");
    const joinBtn = document.querySelector("#waitlistDialogActions .cancel-dialog-btn-primary");
    if (joinBtn) joinBtn.disabled = true;

    try {
        const res = await fetch(`${BASE_URL}/waitlist`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-API-KEY": API_KEY
            },
            body: JSON.stringify({
                userId,
                sessionId,
                numberOfSeats: 1
            })
        });

        const json = await res.json();

        if (res.ok && json.status) {
            showWaitlistSuccessDialog();
            if (typeof window.refreshSessionCards === "function") {
                window.refreshSessionCards();
            }
        } else {
            closeWaitlistDialog();
            const detail = json.result?.message || json.message;
            const text = Array.isArray(detail) ? detail.join("\n") : detail;
            alert(text || "Failed to join waitlist.");
        }
    } catch (err) {
        console.error(err);
        closeWaitlistDialog();
        alert("Failed to join waitlist. Please try again.");
    }
}

function buildGoogleCalendarLink(s, start, end, eventOptions) {
    const fmt = d => d.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
    const text = encodeURIComponent(`[Lingping] ${s.title || ""}`);
    const location = encodeURIComponent(s.locationUrl || s.location || "");
    const description = s.fullDescription || s.shortDescription || "";

    let detailsLines;
    if (s.online) {
        const platformLabel = findMeta(eventOptions?.platforms, s.online.platform)?.label || s.online.platform;
        detailsLines = [`<b>Platform: ${platformLabel}</b>`];
        if (s.online.meetingNumber) detailsLines.push(`<b>Meeting Number: ${s.online.meetingNumber}</b>`);
        detailsLines.push(
            "",
            "Having trouble finding us or getting in? Contact us.",
            `<a href="https://lingpingclub.com/join-us.html">https://lingpingclub.com/join-us.html</a>`,
            "",
            description
        );
    } else {
        const locationLabel = s.locationUrl
            ? `<a href="${s.locationUrl}">${s.location || ""}</a>`
            : (s.location || "");
        detailsLines = [
            `<b>Location: ${locationLabel}</b>`,
            "",
            description,
            "",
            `<b>Having trouble finding us or getting in? Contact us.</b>`,
            `📞 Call <b>+66 61 192 3366</b>`,
            `🌐 Or reach us at <b><a href="https://lingpingclub.com/join-us.html">lingpingclub.com/join-us.html</a></b>`
        ];
    }

    const details = encodeURIComponent(detailsLines.join("\n"));

    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${text}&dates=${fmt(start)}/${fmt(end)}&details=${details}&location=${location}`;
}

function formatReadingSessionToDisplay(s, eventOptions) {
    const start = new Date(s.startTime);
    const end = new Date(start.getTime() + s.durationMins * 60000);

    const hostObjects = s.hosts || [];
    const hosts = hostObjects.length
        ? hostObjects.map(h => h.name).join(", ")
        : "TBA";

    // Online: the device's time; in person: the event's local time (Utils.sessionTimeZone).
    const tz = Utils.sessionTimeZone(s);
    return {
        id: s._id,
        startTimeISO: s.startTime,
        tz,
        date: Utils.dateKey(start, tz),
        startTime: `${Utils.formatTime(start, tz)}`,
        time: `${Utils.formatTime(start, tz)}–${Utils.formatTime(end, tz)}`,
        title: s.title,
        description: s.shortDescription,
        fullDescription: s.fullDescription,
        hosts: s.hosts || [],
        hostObjects: hostObjects,
        isFull: s.isFull,
        seatsLeft: s.numberOfSeatsLeft,
        maxParticipants: s.maxParticipants,
        canceledAt: s.canceledAt,
        photoUrl: s.photoUrl,
        booked: true,
        location: s.location,
        locationUrl: s.locationUrl,
        level: s.level,
        levelName: s.level,
        durationMins: s.durationMins,
        timezone: s.timezone,
        city: s.city,
        type: s.type,
        languages: s.languages,
        practice: s.practice, // no host: who's coming (null: nobody; missing: older API), js/practice-card.js
        categories: s.categories,
        options: eventOptions,
        online: s.online,
        cost: s.cost,
        materials: s.materials || [],
        questions: Array.isArray(s.questions) ? s.questions : [],
        conversationStyle: s.conversationStyle || null, // session detail only
        moreQuestionsCount: Number(s.moreQuestionsCount) > 0 ? Number(s.moreQuestionsCount) : 0, // session detail only
        isOpenToAll: s.isOpenToAll === true,
        isSpecial: s.isSpecial === true,
        specialLabel: s.specialLabel || null,
        googleCalendarLink: buildGoogleCalendarLink(s, start, end, eventOptions)
    };

}
function mapBookingsToSessions(bookings, eventOptions) {
    return bookings
        .map(b => {
            return formatReadingSessionToDisplay(b.readingSession, eventOptions);
        })
        .sort((a, b) => new Date(a.startTimeISO) - new Date(b.startTimeISO)); // 🔽 order by time
}


function closeMembershipPopup() {
    document.getElementById("membershipModal").style.display = "none";
}

function escapeHtmlForModal(str) {
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

// Shown when a booking attempt is rejected with the backend's
// BOOKING_BLOCKED error (too many penalty points). `blockedResult` is the
// error response's `result` object, which already carries `blockedUntil` —
// the points total and reason history come from a second call to
// /users/{userId}/penalty-status, since the booking error itself doesn't
// include those.
//
// Built in JS (like the waitlist dialogs) because bookSession runs on several
// pages — index, event-detail, english-sessions, login — not just one.
// Styled with the cancel dialog's classes from assets/policy-modal.css.
function getBookingBlockedModal() {
    let overlay = document.getElementById("bookingBlockedModal");
    if (overlay) return overlay;

    // login.html doesn't load the dialog stylesheet — add it on demand.
    if (!document.querySelector('link[href*="policy-modal.css"]')) {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = "assets/policy-modal.css?v=20260525";
        document.head.appendChild(link);
    }

    overlay = document.createElement("div");
    overlay.id = "bookingBlockedModal";
    overlay.className = "cancel-dialog-overlay";
    overlay.hidden = true;
    overlay.innerHTML = `
        <div class="cancel-dialog" role="alertdialog" aria-modal="true" aria-labelledby="bookingBlockedTitle">
            <div class="cancel-dialog-title" id="bookingBlockedTitle"></div>
            <div class="cancel-dialog-body" id="bookingBlockedUntilText"></div>
            <div class="penalty-policy-box">
                <span class="penalty-icon">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
                </span>
                <span id="bookingBlockedPointsText"></span>
            </div>
            <div id="bookingBlockedReasonsWrap" hidden>
                <div style="margin-top:16px; font-weight:700; font-size:13px; color:#6B7280;" id="bookingBlockedReasonsLabel"></div>
                <ul id="bookingBlockedReasonsList" style="margin:6px 0 0; padding-left:18px; font-size:14px; color:#374151; line-height:1.5;"></ul>
            </div>
            <div class="cancel-dialog-actions">
                <button type="button" class="cancel-dialog-btn cancel-dialog-btn-primary" id="bookingBlockedOkBtn" onclick="closeBookingBlockedModal()"></button>
            </div>
        </div>`;
    overlay.addEventListener("click", e => {
        if (e.target === overlay) closeBookingBlockedModal();
    });
    document.body.appendChild(overlay);
    return overlay;
}

// login.html doesn't load utils.js, so don't assume Utils exists.
function blockedDate(d, withTime) {
    if (window.Utils) return withTime ? `${Utils.formatDate(d)} ${Utils.formatTime(d)}` : Utils.formatDate(d);
    return withTime ? d.toLocaleString() : d.toLocaleDateString();
}

function blockedText(key, fallback) {
    const text = window.t ? t(key) : key;
    return text && text !== key ? text : fallback;
}

function handleBookingBlockedKeydown(e) {
    if (e.key === "Escape") closeBookingBlockedModal();
}

async function showBookingBlockedModal(blockedResult) {
    const modal = getBookingBlockedModal();

    document.getElementById("bookingBlockedTitle").textContent = blockedText("bookingBlockedTitle", "Booking Paused");
    document.getElementById("bookingBlockedReasonsLabel").textContent = blockedText("bookingBlockedReasonsLabel", "Recent reasons");
    document.getElementById("bookingBlockedOkBtn").textContent = blockedText("ok", "OK");

    const untilText = document.getElementById("bookingBlockedUntilText");
    const blockedUntil = blockedResult?.blockedUntil;
    untilText.innerHTML = blockedUntil
        ? blockedText("bookingBlockedUntil", "You won't be able to book new sessions until {date}.").replace(
            "{date}",
            `<strong>${blockedDate(new Date(blockedUntil), true)}</strong>`
        )
        : "";

    const pointsText = document.getElementById("bookingBlockedPointsText");
    const reasonsWrap = document.getElementById("bookingBlockedReasonsWrap");
    const reasonsList = document.getElementById("bookingBlockedReasonsList");
    pointsText.textContent = blockedText("loading", "Loading...");
    reasonsWrap.hidden = true;
    reasonsList.innerHTML = "";

    modal.hidden = false;
    document.addEventListener("keydown", handleBookingBlockedKeydown);
    document.getElementById("bookingBlockedOkBtn").focus();

    try {
        const { BASE_URL, API_KEY } = window.CONFIG;
        const userId = localStorage.getItem("userId");
        const res = await fetch(`${BASE_URL}/users/${userId}/penalty-status`, {
            headers: { "X-API-KEY": API_KEY }
        });
        const json = await res.json();
        if (!json.status || !json.data) throw new Error("Failed to load penalty status");

        const { penaltyPoints, history } = json.data;
        pointsText.innerHTML = blockedText("bookingBlockedPenaltyBox", 'You have <strong>{n} penalty points</strong>. <a href="community_guidelines.html#late-cancellation-no-show" target="_blank">View policy</a>').replace("{n}", penaltyPoints);

        const reasons = (history || []).filter(h => !h.reversed).slice(0, 3);
        if (reasons.length) {
            const reasonLabel = (h) => h.type === "noShow"
                ? blockedText("reasonNoShow", "No-show")
                : blockedText("reasonLateCancel", "Late cancellation");
            reasonsList.innerHTML = reasons.map(h => `
                <li>${reasonLabel(h)} — ${escapeHtmlForModal(h.sessionName || "")} (${blockedDate(new Date(h.sessionDate), false)}) · +${h.points}</li>
            `).join("");
            reasonsWrap.hidden = false;
        }
    } catch (err) {
        console.error("Failed to load penalty status:", err);
        pointsText.innerHTML = blockedText("bookingBlockedPolicyLink", '<a href="community_guidelines.html#late-cancellation-no-show" target="_blank">View policy</a>');
    }
}

function closeBookingBlockedModal() {
    const modal = document.getElementById("bookingBlockedModal");
    if (modal) modal.hidden = true;
    document.removeEventListener("keydown", handleBookingBlockedKeydown);
}

function goToMembership() {
    const levelName = (currentSession?.levelName || "").toLowerCase();
    const base = "subscriptions/";
    let target = "subscription_main.html"; // fallback: we don't know the session's level

    if (levelName.includes("english")) {
        target = "english-classes.html";
    } else if (levelName.includes("online")) {
        target = "community-access.html"; // city + online plans both live here
    } else if (levelName.includes("bangkok")) {
        target = "community-plans-bangkok.html";
    } else if (levelName.includes("chiang")) {
        target = "community-plans-chiangmai.html";
    } else if (levelName.includes("phuket")) {
        target = "community-plans-phuket.html";
    } else if (levelName.includes("chengdu")) {
        target = "community-plans-chengdu.html";
    } else if (levelName.includes("hong kong")) {
        target = "community-plans-hongkong.html";
    } else if (levelName) {
        // any other community level without its own plan page yet
        target = "community-access.html";
    }

    window.location.href = base + target;
}

function preBookingModal(sessionId, session) {
    // session = JSON.parse(session);
    currentSessionId = sessionId;
    currentSession = session;

    document.getElementById("modalSessionName").innerText = session.title;
    document.getElementById("modalSessionDate").innerText = Utils.formatDate(session.date);
    document.getElementById("modalSessionTime").innerText = `${session.time} (${Utils.sessionZoneName(session)})`;

    const isOnline = session.levelName?.toLowerCase().includes("online");
    document.getElementById("modalSessionLocation").innerText = isOnline
        ? t("tabOnline")
        : (session.location || t("locationTBA"));

    const locationIconEl = document.getElementById("modalLocationIcon");
    locationIconEl.innerHTML = isOnline
        ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><line x1="3" y1="12" x2="21" y2="12"></line><path d="M12 3a15 15 0 0 1 0 18a15 15 0 0 1 0-18z"></path></svg>'
        : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-6.5-7-11a7 7 0 1 1 14 0c0 4.5-7 11-7 11z"></path><circle cx="12" cy="10" r="2.5"></circle></svg>';

    const categoryEl = document.getElementById("modalSessionCategory");
    const category = (session.categories || [])[0];
    if (categoryEl) {
        if (category) {
            const meta = findMeta(session.options?.categories, category);
            categoryEl.textContent = translatedCategoryLabel(category, meta?.label || category);
            categoryEl.removeAttribute("hidden");
        } else {
            categoryEl.setAttribute("hidden", "");
        }
    }

    const chipRow = document.getElementById("modalChipRow");
    chipRow.querySelectorAll(".pbm-chip-dynamic").forEach(el => el.remove());

    // One chip per language with its own levels — same renderer as the event
    // cards (render-langague-level.js).
    const languages = session.languages || [];
    if (languages.length && typeof groupLanguageLevels === "function") {
        groupLanguageLevels(languages).forEach(group => {
            const tpl = document.createElement("template");
            tpl.innerHTML = langLevelChipHtml(group, session.options).trim();
            const chip = tpl.content.firstElementChild;
            chip.classList.add("pbm-chip-dynamic");
            chipRow.appendChild(chip);
        });
    }

    renderPreBookingCost(session);

    const materialsEl = document.getElementById("pbmMaterials");
    if (materialsEl) {
        const html = window.Materials ? Materials.confirmNoticeHtml(session.materials) : "";
        materialsEl.innerHTML = html;
        materialsEl.hidden = !html;
    }

    clearBookingAgreeError();
    const agreeCheckbox = document.getElementById("bookingAgreeCheckbox");
    if (agreeCheckbox) agreeCheckbox.checked = false;

    document.getElementById("preBookingModal").style.display = "flex";
}

// Renders the "This event costs extra" section, shown only when session.cost
// is set (events fully covered by membership have no cost field at all).
// Prepayment isn't built yet — prepayRequired/prepayOptional render their
// buttons as inert placeholders (no onclick) until a real checkout exists.
function renderPreBookingCost(session) {
    const costBlock = document.getElementById("pbmCostBlock");
    const costDivider = document.getElementById("pbmCostDivider");
    const cost = formatEventCost(session.cost);

    if (!cost) {
        costBlock?.setAttribute("hidden", "");
        costDivider?.setAttribute("hidden", "");
        return;
    }

    costBlock?.removeAttribute("hidden");
    costDivider?.removeAttribute("hidden");
    document.getElementById("pbmCostAmount").textContent = cost.amountLabel;

    const modeContent = document.getElementById("pbmCostModeContent");

    if (cost.paymentMode === "prepayRequired") {
        // TODO: wire this button up to a real payment/checkout flow once built.
        modeContent.innerHTML = `
            <div class="pbm-cost-note-label">${t("costPrepayRequiredLabel")}</div>
            <button class="pbm-cost-btn pbm-cost-btn-primary" disabled>
                ${t("costPayAmountNowBtn").replace("{amount}", cost.amountLabel)}
            </button>
        `;
    } else if (cost.paymentMode === "prepayOptional") {
        // TODO: wire "Prepay now" up to a real payment/checkout flow once built.
        modeContent.innerHTML = `
            <div class="pbm-cost-btn-row">
                <button class="pbm-cost-btn pbm-cost-btn-outline">${t("costPrepayNowBtn")}</button>
                <button class="pbm-cost-btn pbm-cost-btn-neutral">${t("costPayAtVenueBtn")}</button>
            </div>
            <div class="pbm-cost-helper">${t("costPrepayOptionalHelper")}</div>
        `;
    } else {
        modeContent.innerHTML = `
            <div class="pbm-cost-note">
                <span class="pbm-icon">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>
                </span>
                <span>${t("costPayOnSpotNote")}</span>
            </div>
        `;
    }
}

function clearBookingAgreeError() {
    document.getElementById("pbmAgreeRow")?.classList.remove("pbm-agree-row-error");
    document.getElementById("pbmAgreeError")?.setAttribute("hidden", "");
}

function confirmPreBooking() {
    const agreed = document.getElementById("bookingAgreeCheckbox")?.checked;

    if (!agreed) {
        const agreeRow = document.getElementById("pbmAgreeRow");
        agreeRow?.classList.add("pbm-agree-row-error");
        document.getElementById("pbmAgreeError")?.removeAttribute("hidden");
        agreeRow?.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
    }

    document.getElementById("preBookingModal").style.display = "none";

    bookSession({ sessionId: currentSessionId });
}

function closePreBookingModal() {
    document.getElementById("preBookingModal").style.display = "none";
}

// booking.js loads in <head>, so a fast response can arrive before the
// containers in <body> exist: wait for the page before inserting.
const domReady = new Promise(resolve => {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", resolve, { once: true });
    else resolve();
});

function loadComponent(url, containerId) {
    Promise.all([fetch(url).then(res => res.text()), domReady])
        .then(([html]) => {
            const container = document.getElementById(containerId);
            if (!container) return; // page without this popup
            container.innerHTML = html;
            if (typeof applyTranslations === "function") applyTranslations(container);
        })
        .catch(err => console.error(`Failed to load ${url}:`, err));
}

loadComponent("components/pre-booking-modal.html?v=202611101", "preBookingModalContainer");
loadComponent("components/booking-success-modal.html", "bookingSuccessModalContainer");

function showBookingSuccessModal(bookData, sessionId, practiceBefore) {
    // "You're booked!" sheet with specials to join (js/specials.js), where loaded.
    if (window.Specials && sessionId) {
        Specials.openBookedSheet({ sessionId, bookData, practiceBefore });
        return;
    }

    document.getElementById("bookingSuccessModal").style.display = "flex";

    const calendarBtn = document.getElementById("addToCalendarBtn");
    const calendarLink = bookData?.data?.googleCalendarLink;

    if (calendarLink) {
        calendarBtn.style.display = "inline-block";
        calendarBtn.onclick = () => window.open(calendarLink, "_blank");
    } else {
        calendarBtn.style.display = "none";
        calendarBtn.onclick = null;
    }
}

function closeBookingSuccessModal() {
    document.getElementById("bookingSuccessModal").style.display = "none";
}