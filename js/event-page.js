/**
 * event-page.js: what event-detail.html draws for one session.
 *
 * Globals from event-detail.html: s (the session), userId, BASE_URL, API_KEY,
 * container, isHostOfSession, getSessionAction (js/event-card.js), handleBookClick,
 * cancelBooking (js/booking.js), viewProfile, openHostHelpPopup, copyMeetingNumber,
 * scrollToMaterialsOnce, firstHostName, platformLabelFor, sessionViewer.
 *
 *   renderSession()      the whole page from `s`
 *   updateBookBar()      bottom bar (phone) + the action in the When card (computer)
 *   loadAttendees()      People you'll meet
 *   loadMeetingDetails() the online row once we know if they may see the link
 *
 * Text from the database (titles, names, bios, descriptions, questions, places)
 * only ever goes in with textContent.
 */

/* ---------------- small helpers ---------------- */

function evTx(key, en, vars) {
    let text = (typeof TRANSLATIONS !== "undefined" && TRANSLATIONS[key] && typeof t === "function") ? t(key) : en;
    if (!text || text === key) text = en;
    return vars ? String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : text;
}

function evEsc(v) {
    return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const EV_ICONS = {
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    video: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-4v12l-6-4z"/>',
    pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    money: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/>',
    chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
    people: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
    heart: '<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
    chevron: '<polyline points="6 9 12 15 18 9"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3"/>'
};

function evIcon(name, size = 19, stroke = 2) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${EV_ICONS[name] || ""}</svg>`;
}

// A card heading: tinted circle + <h2>.
function evHeadHtml(icon, tone, id, text) {
    return `<div class="ev-h"><span class="ev-h-ic ev-tone-${tone}">${evIcon(icon)}</span><h2 class="ev-h-t" id="${id}">${evEsc(text)}</h2></div>`;
}

function evLocale() {
    const lang = typeof getSiteLanguage === "function" ? getSiteLanguage() : "en";
    return { zh: "zh-CN", th: "th-TH" }[lang] || "en-US";
}

function evZone() {
    return s?.tz || undefined;
}

function evStart() {
    const d = new Date(s?.startTimeISO);
    return isNaN(d) ? null : d;
}

// "Fri, Dec 25"
function evDayShort(d) {
    try { return new Intl.DateTimeFormat(evLocale(), { weekday: "short", month: "short", day: "numeric", timeZone: evZone() }).format(d); }
    catch (e) { return d.toDateString(); }
}

// "Friday"
function evWeekday(d) {
    try { return new Intl.DateTimeFormat(evLocale(), { weekday: "long", timeZone: evZone() }).format(d); }
    catch (e) { return ""; }
}

function evTime(d) {
    return String(Utils.formatTime(d, evZone())).replace(/^0(\d:)/, "$1"); // "8:00 PM", not "08:00 PM"
}

// "8:00 – 9:00 PM" (one AM/PM when both match), in the same zone as today.
function evTimeRange() {
    const st = evStart();
    if (!st) return s?.time || "";
    const end = new Date(st.getTime() + (s.durationMins || 60) * 60000);
    const a = evTime(st), b = evTime(end);
    const ma = /^(.*?)\s*(AM|PM)$/i.exec(a), mb = /^(.*?)\s*(AM|PM)$/i.exec(b);
    return ma && mb && ma[2].toUpperCase() === mb[2].toUpperCase() ? `${ma[1]} – ${b}` : `${a} – ${b}`;
}

// "Bangkok time" (today's zone logic, without the GMT offset).
function evZoneWords() {
    const name = Utils.sessionZoneName(s) || "";
    return name.split(/,\s*GMT/)[0];
}

// Fills [data-fill="key"] with textContent.
function evFill(root, map) {
    Object.entries(map).forEach(([k, v]) => {
        root.querySelectorAll(`[data-fill="${k}"]`).forEach(el => { el.textContent = v ?? ""; });
    });
}

// A host's description as paragraphs, with http(s) links, built as DOM nodes.
function evDescriptionNodes(text) {
    const frag = document.createDocumentFragment();
    String(text).split("\n").forEach(line => {
        const p = document.createElement("p");
        const re = /(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g;
        let last = 0, m;
        while ((m = re.exec(line))) {
            if (m.index > last) p.appendChild(document.createTextNode(line.slice(last, m.index)));
            const a = document.createElement("a");
            a.href = m[1];
            a.target = "_blank";
            a.rel = "noopener";
            a.textContent = m[1];
            p.appendChild(a);
            last = m.index + m[1].length;
        }
        if (last < line.length) p.appendChild(document.createTextNode(line.slice(last)));
        frag.appendChild(p);
    });
    return frag;
}

function evRealDescription() {
    const text = String(s.fullDescription || s.description || "").trim();
    if (window.HostSlots?.realDescription) return HostSlots.realDescription({ fullDescription: text });
    return /^(na|n\/a|tbd|tba)$/i.test(text) ? "" : text;
}

const EV_AVATAR_TONES = [["#DCEBFA", "#1F4E8C"], ["#E2F1E4", "#2E6B3A"], ["#FCE3C2", "#8A4510"], ["#EDE4F7", "#5B3C8C"], ["#FADFE3", "#8C2F3E"]];

// 56px photo, or the first letter on a soft colour.
function evAvatar(name, pic, cls) {
    const wrap = document.createElement("span");
    wrap.className = `ev-avatar ${cls || ""}`;
    wrap.setAttribute("aria-hidden", "true");
    if (pic) {
        const img = document.createElement("img");
        img.src = pic;
        img.alt = "";
        img.loading = "lazy";
        img.onerror = () => { img.remove(); wrap.appendChild(letter()); };
        wrap.appendChild(img);
    } else {
        wrap.appendChild(letter());
    }
    function letter() {
        const n = String(name || "?").trim();
        const ch = Array.from(n)[0] || "?";
        const [bg, fg] = EV_AVATAR_TONES[(ch.codePointAt(0) || 0) % EV_AVATAR_TONES.length];
        wrap.style.background = bg;
        wrap.style.color = fg;
        const span = document.createElement("span");
        span.textContent = ch.toUpperCase();
        return span;
    }
    return wrap;
}

function evProfileUrl(id) {
    return `view-profile.html?userId=${encodeURIComponent(id || "")}`;
}

function evIsOnline() {
    return !!s?.levelName?.toLowerCase().includes("online");
}

function evMyStatus() {
    return s.myStatus ?? (isHostOfSession(s) ? "hosting" : undefined);
}

/* ---------------- the page ---------------- */

function evSkeletonHtml() {
    return `<div class="ev-skel" aria-hidden="true">
        <div class="ev-skel-photo"></div>
        <div class="ev-skel-line ev-skel-short"></div>
        <div class="ev-skel-line ev-skel-title"></div>
        <div class="ev-skel-card"></div><div class="ev-skel-card"></div><div class="ev-skel-card ev-skel-tall"></div>
    </div><span class="ev-sr" role="status">${evEsc(evTx("loading", "Loading…"))}</span>`;
}

function renderSession() {
    if (!s) {
        updateBookBar();
        container.innerHTML = `<div class="ev-card ev-empty"><p data-fill="msg"></p></div>`;
        evFill(container, { msg: evTx("evNotFound", "Session not found.") });
        return;
    }

    document.title = `${s.title} | Lingping Club`;
    const online = evIsOnline();
    const openSlot = !!window.HostSlots && HostSlots.isOpenSlot(s);
    const materials = window.Materials ? Materials.detailSectionHtml(s.materials, firstHostName(s)) : "";
    const start = evStart();

    container.innerHTML = `
        <div class="ev-hero"><img class="ev-photo" id="evPhoto" alt=""></div>
        <div class="ev-chips" id="evChips"></div>
        <div class="ev-titlerow">
            <h1 class="ev-title" data-fill="title"></h1>
            ${openSlot ? HostSlots.openPillHtml() : ""}
        </div>

        <div class="ev-grid">
            <div class="ev-col ev-left">
                ${evTipsHtml()}
                <section class="ev-card ev-host" id="evHost" aria-label="${evEsc(evTx("evYourHost", "Your host"))}"></section>
                ${materials ? `<div class="ev-card ev-mat">${materials}</div>` : ""}
                <section class="ev-card ev-qs" id="evQs" aria-labelledby="evQsTitle"></section>
            </div>
            <div class="ev-col ev-right">
                <section class="ev-card ev-when" aria-label="${evEsc(evTx("evWhenWhere", "When and where"))}">
                    <div class="ev-row">
                        <span class="ev-ic ev-tone-cal">${evIcon("calendar")}</span>
                        <div class="ev-row-body">
                            <p class="ev-row-t" data-fill="when"></p>
                            <p class="ev-row-s" data-fill="zone"></p>
                        </div>
                    </div>
                    ${online ? `
                    <div class="ev-row">
                        <span class="ev-ic ev-tone-blue">${evIcon("video")}</span>
                        <div class="ev-row-body">
                            <p class="ev-row-t" id="evOnlineTitle" data-fill="online"></p>
                            <div class="ev-row-s" id="meetingDetails"></div>
                        </div>
                    </div>` : `
                    <div class="ev-row">
                        <span class="ev-ic ev-tone-cal">${evIcon("pin")}</span>
                        <div class="ev-row-body">
                            <p class="ev-row-t">${s.locationUrl
                                ? `<a class="ev-place-link" id="evPlace" target="_blank" rel="noopener"></a>`
                                : `<span data-fill="place"></span>`}</p>
                            ${s.locationUrl ? `<p class="ev-row-s"><a class="ev-map-link" id="evMap" target="_blank" rel="noopener">${evEsc(evTx("evOpenMap", "Open in Maps"))}${evIcon("external", 13)}</a></p>` : ""}
                            <button type="button" class="ev-textbtn" onclick="openHostHelpPopup()">${evEsc(String(evTx("needHelpFinding", "Need help finding us?")).replace(/^📍\s*/, ""))}</button>
                        </div>
                    </div>`}
                    <div class="ev-row" id="costSection" hidden>
                        <span class="ev-ic ev-tone-green">${evIcon("money")}</span>
                        <div class="ev-row-body">
                            <p class="ev-row-t" id="costAmount"></p>
                            <p class="ev-row-s">${evEsc(evTx("costSubtext", "Not covered by your Lingping membership — paid directly to the venue."))}</p>
                            <div id="costModeContent"></div>
                        </div>
                    </div>
                    <div class="ev-card-action" id="evCardAction"></div>
                </section>

                <section class="ev-card ev-people" id="attendeesSection" aria-labelledby="evPeopleTitle">
                    ${evHeadHtml("people", "blue", "evPeopleTitle", evTx("evPeople", "People you'll meet"))}
                    <div class="pc-heading" id="evPractice" hidden></div>
                    <p class="ev-people-sub" id="evPeopleSub"></p>
                    <ul class="ev-people-grid" id="evPeopleGrid"></ul>
                </section>

                <div class="ev-invite" id="evInvite" hidden></div>

                <section class="ev-card ev-fit" id="evFit" aria-labelledby="evFitTitle"></section>
            </div>
        </div>`;

    const photo = document.getElementById("evPhoto");
    photo.src = s.photoUrl || "https://via.placeholder.com/480x200";

    evFill(container, {
        title: s.title,
        when: start ? `${evDayShort(start)} · ${evTimeRange()}` : `${Utils.formatDate(s.date)} · ${s.time}`,
        zone: evZoneWords(),
        online: evTx("evOnline", "Online"),
        place: s.location || evTx("locationTBA", "To be announced")
    });
    const place = document.getElementById("evPlace");
    if (place) {
        place.href = s.locationUrl;
        place.textContent = s.location || evTx("viewLocation", "View location");
        document.getElementById("evMap").href = s.locationUrl;
    }

    renderChips();
    renderHostCard(openSlot);
    renderQuestions();
    renderFit();
    renderCost();
    renderMeetingRow();
    updateBookBar();
    renderInvite(openSlot);
    bindTips();
    renderPeople(null); // seats + "You?" right away; names once /attendees answers

    scrollToMaterialsOnce();
    loadAttendees();
    if (userId && online) loadMeetingDetails();
}

function renderChips() {
    const box = document.getElementById("evChips");
    const options = s.options || {};

    (s.categories || []).forEach(c => {
        const st = window.HostContent?.categoryStyle ? HostContent.categoryStyle(c) : null;
        const chip = document.createElement("span");
        chip.className = "ev-chip ev-chip-cat";
        chip.innerHTML = st && window.HostContent?.icon ? HostContent.icon(st.icon, 14) : "";
        chip.querySelector("svg")?.setAttribute("aria-hidden", "true");
        const label = document.createElement("span");
        label.textContent = translatedCategoryLabel(c, findMeta(options.categories, c)?.label || c);
        chip.appendChild(label);
        box.appendChild(chip);
    });

    groupLanguageLevels(s.languages || []).forEach(g => {
        const meta = (typeof LANG_META !== "undefined" && LANG_META[g.code]) || { label: g.code, flag: "" };
        const langLabel = translatedLangLabel(g.code, findMeta(options.languages, g.code)?.label || meta.label);
        const range = levelRangeLabel(g.levels, options);
        const chip = document.createElement("span");
        chip.className = "ev-chip ev-chip-lang";
        if (meta.flag) {
            const f = document.createElement("span");
            f.setAttribute("aria-hidden", "true");
            f.textContent = meta.flag;
            chip.appendChild(f);
        }
        const label = document.createElement("span");
        label.textContent = range ? `${langLabel} · ${range}` : langLabel;
        chip.appendChild(label);
        box.appendChild(chip);
    });

    if (s.isSpecial && window.Specials?.tagHtml) box.insertAdjacentHTML("beforeend", Specials.tagHtml(s));
    if (s.isOpenToAll && window.OpenToAll?.tagHtml) box.insertAdjacentHTML("beforeend", OpenToAll.tagHtml(s));
    box.hidden = !box.children.length;
}

function renderHostCard(openSlot) {
    const card = document.getElementById("evHost");
    const hosts = s.hostObjects || [];
    const desc = evRealDescription();

    if (!hosts.length) {
        if (openSlot) {
            card.innerHTML = HostSlots.detailHostCardHtml(s);
        } else {
            card.innerHTML = `<p class="ev-host-label" data-fill="label"></p><p class="ev-host-name" data-fill="tba"></p>`;
            evFill(card, { label: evTx("evYourHost", "Your host"), tba: evTx("hostTBA", "TBA") });
        }
    } else {
        if (hosts.length > 1) {
            const label = document.createElement("p");
            label.className = "ev-host-label ev-host-label--top";
            label.textContent = evTx("evYourHosts", "Your hosts");
            card.appendChild(label);
        }
        hosts.forEach(h => {
            const profile = h.profile || {};
            const name = profile.displayName || h.displayName || h.name || "Host";
            const url = evProfileUrl(h._id);
            const row = document.createElement("div");
            row.className = "ev-host-row";

            const picLink = document.createElement("a");
            picLink.className = "ev-host-pic";
            picLink.href = url;
            picLink.tabIndex = -1; // the name below is the same link
            picLink.setAttribute("aria-hidden", "true");
            picLink.appendChild(evAvatar(name, profile.profilePic, "ev-avatar--host"));

            const text = document.createElement("div");
            text.className = "ev-host-text";
            if (hosts.length === 1) {
                const label = document.createElement("p");
                label.className = "ev-host-label";
                label.textContent = evTx("evYourHost", "Your host");
                text.appendChild(label);
            }
            const nameLink = document.createElement("a");
            nameLink.className = "ev-host-name";
            nameLink.href = url;
            nameLink.textContent = name;
            text.appendChild(nameLink);
            if (profile.bio) {
                const bio = document.createElement("p");
                bio.className = "ev-host-bio";
                bio.textContent = profile.bio;
                text.appendChild(bio);
            }

            const see = document.createElement("a");
            see.className = "ev-see-profile";
            see.href = url;
            see.textContent = evTx("evSeeProfile", "See profile");
            see.setAttribute("aria-label", `${evTx("evSeeProfile", "See profile")}: ${name}`);

            row.append(picLink, text, see);
            card.appendChild(row);
        });
    }

    if (desc) {
        const msg = document.createElement("div");
        msg.className = "ev-msg";
        msg.appendChild(evDescriptionNodes(desc));
        card.appendChild(msg);
    }
}

function renderQuestions() {
    const card = document.getElementById("evQs");
    const list = (Array.isArray(s.questions) ? s.questions : [])
        .map(q => String(q ?? "").trim())
        .filter(Boolean);
    if (!list.length) { card.remove(); return; }
    // Older sessions have no style: no chip, and the open flow line.
    const style = ["open", "guided"].includes(s.conversationStyle) ? s.conversationStyle : null;
    const guided = style === "guided";

    card.innerHTML = `
        <div class="ev-h"><span class="ev-h-ic ev-h-ic--white">${evIcon("chat")}</span><h2 class="ev-h-t" id="evQsTitle" data-fill="h"></h2>${style ? `<span class="ev-style" data-fill="style"></span>` : ""}</div>
        <p class="ev-qs-sub" data-fill="sub"></p>
        <ol class="ev-qs-list"></ol>`;
    evFill(card, {
        h: evTx("habQuestions", "Questions to explore"),
        ...(style ? { style: guided ? evTx("csGuided", "Guided") : evTx("csOpen", "Open flow") } : {}),
        sub: guided
            ? evTx("csGuidedText", "We'll go through these together, one by one. Everyone gets a chance to share!")
            : evTx("evQuestionsText", "These are some guiding questions for us to explore, but don't be afraid to let the conversation flow naturally!")
    });
    const ol = card.querySelector("ol");
    list.forEach((q, i) => {
        const li = document.createElement("li");
        const n = document.createElement("span");
        n.className = "ev-qn";
        n.setAttribute("aria-hidden", "true");
        n.textContent = String(i + 1);
        // Up to three lines (session language, pronunciation, English), each its own line.
        const text = document.createElement("span");
        text.className = "ev-qt";
        String(q).split("\n").map(x => x.trim()).filter(Boolean).forEach((line, li2) => {
            const part = document.createElement("span");
            part.className = li2 === 0 ? "ev-qt-main" : "ev-qt-more";
            part.textContent = line;
            text.appendChild(part);
        });
        li.append(n, text);
        ol.appendChild(li);
    });

    // Members get the first 3 from the API; the rest stay with the host (not in the response).
    const more = Number(s.moreQuestionsCount) || 0;
    if (more > 0) {
        const row = document.createElement("div");
        row.className = "ev-qs-locked";
        row.innerHTML = `<span class="ev-qs-lock" aria-hidden="true">${EV_LOCK}</span><span class="ev-qs-locked-text"><span class="ev-qs-locked-t"></span><span class="ev-qs-locked-s"></span></span>`;
        row.querySelector(".ev-qs-locked-t").textContent = more === 1
            ? evTx("evOneMoreQuestion", "1 more question")
            : evTx("evMoreQuestions", "{n} more questions").replace("{n}", more);
        row.querySelector(".ev-qs-locked-s").textContent = guided
            ? evTx("csGuidedMoreNote", "Saved for the session.")
            : evTx("evMoreQuestionsNote", "Saved for the session. Let's see where the conversation goes!");
        card.appendChild(row);
    } else if (list.length > 3) {
        // Only hosts, co-hosts and admins get more than 3 back.
        const note = document.createElement("p");
        note.className = "ev-qs-hostnote";
        note.textContent = evTx("evQsHostNote", "Only hosts see all {total}. Members see the first 3.").replace("{total}", list.length);
        card.appendChild(note);
    }
}

const EV_LOCK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';

const EV_FIT_LINES = {
    beginner: "You're just starting {language}. Simple words are fine, and we'll help.",
    upper_beginner: "You can make simple sentences in {language} and want to practise.",
    intermediate: "You can keep a conversation going in {language}, even if you sometimes need help with a word.",
    advanced: "You're comfortable chatting about almost anything in {language}."
};

function renderFit() {
    const card = document.getElementById("evFit");
    const options = s.options || {};
    const groups = groupLanguageLevels(s.languages || []);
    const lines = [];

    groups.forEach(g => {
        const lowest = LEVEL_ORDER.find(l => g.levels.includes(l));
        if (!lowest) return;
        const meta = (typeof LANG_META !== "undefined" && LANG_META[g.code]) || { label: g.code };
        const language = translatedLangLabel(g.code, findMeta(options.languages, g.code)?.label || meta.label);
        lines.push(evTx(`fit_${lowest}`, EV_FIT_LINES[lowest], { language }));
    });
    (s.categories || []).forEach(c => {
        if (c === "discussion") {
            lines.push(evTx("fitDiscussion", "You like an open chat where everyone takes turns sharing. It's not a class."));
            return;
        }
        const d = translatedDesc("catDesc", c, findMeta(options.categories, c)?.description || "");
        if (d) lines.push(d);
    });

    const levelsUsed = LEVEL_ORDER.filter(l => groups.some(g => g.levels.includes(l)));
    const levelRows = levelsUsed.map(l => {
        const meta = findMeta(options.proficiencyLevels, l);
        return meta?.description ? { name: translatedLevelLabel(l, meta.label || l), desc: translatedDesc("levelDesc", l, meta.description) } : null;
    }).filter(Boolean);

    if (!lines.length && !levelRows.length) { card.remove(); return; }

    card.innerHTML = `
        ${evHeadHtml("heart", "green", "evFitTitle", evTx("evForYou", "Is this for you?"))}
        <ul class="ev-fit-list"></ul>
        ${levelRows.length ? `
        <button type="button" class="ev-levels-btn" id="evLevelsBtn" aria-expanded="false" aria-controls="evLevels">
            <span>${evEsc(evTx("evLevelsMean", "What do the levels mean?"))}</span>${evIcon("chevron", 16, 2.4)}
        </button>
        <dl class="ev-levels" id="evLevels" hidden></dl>` : ""}`;

    const ul = card.querySelector(".ev-fit-list");
    lines.forEach(text => {
        const li = document.createElement("li");
        li.innerHTML = `<span class="ev-tick">${evIcon("check", 18, 2.4)}</span>`;
        const span = document.createElement("span");
        span.textContent = text;
        li.appendChild(span);
        ul.appendChild(li);
    });
    if (!lines.length) ul.remove();

    const dl = card.querySelector("#evLevels");
    if (dl) {
        levelRows.forEach(r => {
            const dt = document.createElement("dt");
            dt.textContent = r.name;
            const dd = document.createElement("dd");
            dd.textContent = r.desc;
            dl.append(dt, dd);
        });
        const btn = card.querySelector("#evLevelsBtn");
        btn.addEventListener("click", () => {
            const open = btn.getAttribute("aria-expanded") !== "true";
            btn.setAttribute("aria-expanded", String(open));
            dl.hidden = !open;
        });
    }
}

// Extra cost, one more row in the When card (s.cost only).
function renderCost() {
    const row = document.getElementById("costSection");
    const cost = typeof formatEventCost === "function" ? formatEventCost(s.cost) : null;
    if (!row || !cost) return;
    row.hidden = false;
    document.getElementById("costAmount").textContent = evTx("evCostPerPerson", "{amount} per person", { amount: cost.amountLabel });
    const mode = document.getElementById("costModeContent");
    // Prepayment isn't built yet: same placeholder buttons as before.
    if (cost.paymentMode === "prepayRequired") {
        mode.innerHTML = `<p class="ev-row-s">${evEsc(t("costPrepayRequiredLabel"))}</p>
            <button class="cost-btn cost-btn-primary" disabled>${evEsc(t("costPayAmountNowBtn").replace("{amount}", cost.amountLabel))}</button>`;
    } else if (cost.paymentMode === "prepayOptional") {
        mode.innerHTML = `<div class="cost-btn-row">
                <button class="cost-btn cost-btn-outline">${evEsc(t("costPrepayNowBtn"))}</button>
                <button class="cost-btn cost-btn-neutral">${evEsc(t("costPayAtVenueBtn"))}</button>
            </div><p class="ev-row-s">${evEsc(t("costPrepayOptionalHelper"))}</p>`;
    } else {
        mode.innerHTML = `<p class="ev-row-s">${evEsc(t("costPayOnSpotNote"))}</p>`;
    }
}

/* ---------------- online row ---------------- */

function renderMeetingRow() {
    const el = document.getElementById("meetingDetails");
    if (!el) return;
    if (!userId) {
        // Today's text; no link.
        el.textContent = evTx("loginForMeetingDetails", "Log in to see meeting details & get your first free trial");
        return;
    }
    el.textContent = evTx("evLinkWhenJoin", "You'll get the meeting link when you join");
}

// GET /reading-sessions/:id/meeting answers only for people who booked or host
// (403 otherwise): with a link → "Online · Platform" + "Open the meeting link".
async function loadMeetingDetails() {
    if (!document.getElementById("meetingDetails") || !s) return;
    const sessionIdAtRequest = s.id;

    let meeting = null;
    try {
        const res = await fetch(`${BASE_URL}/reading-sessions/${encodeURIComponent(s.id)}/meeting?userId=${encodeURIComponent(userId)}`, {
            headers: { "X-API-KEY": API_KEY }
        });
        if (res.ok) meeting = (await res.json())?.data || null;
    } catch (err) {
        console.error("Failed to load meeting details:", err);
    }

    const el = document.getElementById("meetingDetails");
    const title = document.getElementById("evOnlineTitle");
    if (!el || !s || s.id !== sessionIdAtRequest) return; // re-rendered meanwhile
    const platform = platformLabelFor(meeting?.platform || s.online?.platform);

    if (meeting && meeting.meetingStatus === "pending" && !meeting.meetingNumber && !meeting.meetingUrl) {
        title.textContent = `${evTx("evOnline", "Online")} · ${platform}`;
        el.innerHTML = `<span class="ev-meet-pending"></span><br><span class="ev-meet-note"></span>`;
        el.querySelector(".ev-meet-pending").textContent = t("meetingLinkComingSoon");
        el.querySelector(".ev-meet-note").textContent = t("meetingLinkComingSoonNote");
        return;
    }
    if (!meeting || (!meeting.meetingNumber && !meeting.meetingUrl)) return; // keeps "You'll get the link when you join"

    title.textContent = `${evTx("evOnline", "Online")} · ${platform}`;
    el.textContent = "";
    if (meeting.meetingUrl) {
        const a = document.createElement("a");
        a.className = "ev-meet-link";
        a.href = /^https?:\/\//i.test(meeting.meetingUrl) ? meeting.meetingUrl : `https://${meeting.meetingUrl}`;
        a.target = "_blank";
        a.rel = "noopener";
        a.textContent = evTx("evOpenMeetingLink", "Open the meeting link");
        el.appendChild(a);
    }
    if (meeting.meetingNumber) {
        const row = document.createElement("div");
        row.className = "ev-meet-number";
        const label = document.createElement("span");
        label.textContent = `${t("meetingRoomNumber")} `;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ev-copy-number";
        btn.setAttribute("aria-label", `${evTx("evCopyNumber", "Copy meeting number")} ${meeting.meetingNumber}`);
        const num = document.createElement("span");
        num.textContent = meeting.meetingNumber;
        btn.appendChild(num);
        btn.insertAdjacentHTML("beforeend", evIcon("copy", 14));
        btn.addEventListener("click", () => copyMeetingNumber(meeting.meetingNumber));
        row.append(label, btn);
        el.appendChild(row);
    }
}

/* ---------------- bottom bar / When-card action ---------------- */

let currentBookAction = null;

function evSeatsText() {
    const left = Number(s.seatsLeft);
    if (!Number.isFinite(left)) return "";
    if (left <= 0) return evTx("evFull", "Full");
    return left === 1 ? evTx("evOneSeatLeft", "1 seat left") : evTx("evSeatsLeft", "{n} seats left", { n: left });
}

function evDateLine() {
    const st = evStart();
    return st ? `${evDayShort(st)} · ${evTime(st)}` : "";
}

// { status (HTML, our own text only), button (HTML) } for one state.
function evActionParts(action, myStatus) {
    const esc = evEsc;
    const line = (top, sub) => `${top ? `<p class="ev-st-top">${esc(top)}</p>` : ""}${sub ? `<p class="ev-st-sub">${sub}</p>` : ""}`;
    const isChip = action.variant.startsWith("chip-");
    const btnHtml = `<button type="button" class="book-btn ev-action-btn sa-${action.variant}${isChip ? " sa-static" : ""}" ${action.disabled ? "disabled" : ""}
        onclick="event.stopPropagation(); handleBookClick(s.id, s.levelName, s)">${action.icon ? ACTION_ICONS[action.icon] : ""}<span>${esc(action.label)}</span></button>`;
    const why = action.whyLink ? ` · <a href="${action.whyLink}" target="_blank" rel="noopener">${esc(cardText("why", "Why?"))}</a>` : "";
    const cancelLink = `<button type="button" class="ev-cancel-link" onclick="event.stopPropagation(); cancelBooking(s.id)">${esc(evTx("cancelBooking", "Cancel booking"))}</button>`;
    // Status unknown but logged in: keep Cancel so members can always cancel (as before).
    const fallbackCancel = !!userId && !s.canceledAt && myStatus === undefined ? cancelLink : "";

    if (s.canceledAt) {
        return { status: line(evDateLine(), action.subtext ? esc(action.subtext) : ""), button: btnHtml };
    }
    if (myStatus === "booked") {
        const st = evStart();
        const cal = s.googleCalendarLink
            ? `<a class="book-btn ev-action-btn ev-cal-btn" href="${esc(s.googleCalendarLink)}" target="_blank" rel="noopener">${esc(evTx("evAddCalendar", "Add to calendar"))}</a>`
            : btnHtml;
        return {
            status: `<div class="ev-in"><span class="ev-in-tick">${evIcon("check", 16, 2.6)}</span><div>
                <p class="ev-st-top">${esc(evTx("evYoureIn", "You're in!"))}</p>
                <p class="ev-st-sub">${esc(st ? evTx("evSeeYou", "See you {day}", { day: evWeekday(st) }) : "")}</p>
                ${cancelLink}</div></div>`,
            button: cal
        };
    }
    if (myStatus === "hosting") {
        // "You're hosting" beside it, and the button edits the session.
        return {
            status: `<p class="ev-st-top ev-hosting">${ACTION_ICONS.mic}<span>${esc(action.label)}</span></p>` + line("", `${esc(cardText("hostHelpQuestion", "Need help with hosting?"))} <a href="join-us.html">${esc(cardText("hostHelpLink", "Just let us know!"))}</a>`),
            button: `<a class="book-btn ev-action-btn ev-edit-btn" href="${editSessionUrl(s.id)}">${ACTION_ICONS.pencil}<span>${esc(evTx("hlEditSession", "Edit session"))}</span></a>`
        };
    }
    if (myStatus === "waitlisted" && action.variant !== "primary") {
        return { status: line(evTx("evFull", "Full"), esc(evTx("evFullNote", "We'll open a new session if we have 2 people"))), button: btnHtml };
    }
    if (action.variant === "outline") { // full → "This session is full" + a full-width Join waitlist
        const waitBtn = `<button type="button" class="book-btn ev-action-btn ev-wait-btn sa-outline"
            onclick="event.stopPropagation(); handleBookClick(s.id, s.levelName, s)">${esc(evTx("evJoinWaitlist", "Join waitlist"))}</button>`;
        return {
            stack: true,
            status: `<p class="ev-full-t">${esc(evTx("evFullTitle", "This session is full"))}</p>
                <p class="ev-full-s">${esc(evTx("evFullNote", "Join the waitlist! We'll open a new session when at least 2 people sign up."))}</p>${fallbackCancel}`,
            button: waitBtn
        };
    }
    if (action.disabled) { // booking paused
        return { status: line(evSeatsText() || evDateLine(), `${esc(action.subtext || "")}${why}`), button: btnHtml };
    }
    // Join (or "A spot opened up!")
    const sub = action.subtext ? esc(action.subtext) : esc(evDateLine());
    return { status: line(evSeatsText() || evDateLine(), evSeatsText() ? sub : (action.subtext ? sub : "")) + fallbackCancel, button: btnHtml };
}

function updateBookBar() {
    const bar = document.querySelector(".book-bar");
    const cardAction = document.getElementById("evCardAction");
    const past = s?.startTimeISO && new Date(s.startTimeISO) < new Date();
    if (!s || past) {
        if (bar) bar.hidden = true;
        if (cardAction) cardAction.hidden = true;
        document.body.classList.toggle("ev-no-bar", true);
        return;
    }
    if (bar) bar.hidden = false;
    document.body.classList.remove("ev-no-bar");

    const myStatus = evMyStatus();
    const action = getSessionAction({ ...s, myStatus }, typeof sessionViewer !== "undefined" ? sessionViewer : null);
    currentBookAction = action;
    const parts = evActionParts(action, myStatus);

    document.getElementById("evBarLeft").innerHTML = parts.status;
    document.getElementById("evBarRight").innerHTML = parts.button;
    bar?.classList.toggle("ev-bar--stack", !!parts.stack);
    document.body.classList.toggle("ev-bar-stacked", !!parts.stack);
    if (cardAction) {
        cardAction.hidden = false;
        cardAction.classList.toggle("ev-card-action--stack", !!parts.stack);
        cardAction.innerHTML = parts.stack
            ? `<div class="ev-ca-status">${parts.status}</div>${parts.button}`
            : `${parts.button}<div class="ev-ca-status">${parts.status}</div>`;
    }
}

/* ---------------- people ---------------- */

function evCanJoin() {
    return !!currentBookAction && currentBookAction.variant === "primary" && !currentBookAction.disabled && !s.canceledAt;
}

// attendees: [{ userId, name, profile }] or null while loading.
function renderPeople(attendees) {
    const sub = document.getElementById("evPeopleSub");
    const grid = document.getElementById("evPeopleGrid");
    if (!sub || !grid) return;
    // No host yet: same headline as the card (js/practice-card.js).
    if (window.PracticeCard) PracticeCard.renderHeading(document.getElementById("evPractice"), s);
    const max = Number(s.maxParticipants), left = Number(s.seatsLeft);
    const going = Number.isFinite(max) && Number.isFinite(left) ? Math.max(0, max - left) : (attendees || []).length;

    if (attendees && !attendees.length && going === 0) {
        sub.textContent = evTx("evBeFirst", "Be the first to join.");
    } else if (attendees || going > 0) {
        const seats = !Number.isFinite(left) ? ""
            : left <= 0 ? evTx("evFull", "Full")
            : left === 1 ? evTx("evOneSeatLeft", "1 seat left")
            : evTx("evSeatsLeft", "{n} seats left", { n: left });
        const strong = document.createElement("strong");
        strong.textContent = [evTx("evGoing", "{n} going", { n: going }), seats].filter(Boolean).join(" · ");
        sub.textContent = "";
        sub.append(strong, document.createTextNode(`. ${evTx("evTapPhoto", "Tap a photo to get to know them.")}`));
    } else {
        sub.textContent = "";
    }

    grid.textContent = "";
    (attendees || []).forEach(a => {
        const name = a.profile?.displayName?.trim() || a.name || "";
        const li = document.createElement("li");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ev-person";
        btn.addEventListener("click", () => viewProfile(a.userId));
        btn.appendChild(evAvatar(name, a.profile?.profilePic));
        const label = document.createElement("span");
        label.className = "ev-person-name";
        label.textContent = name;
        btn.appendChild(label);
        li.appendChild(btn);
        grid.appendChild(li);
    });

    const you = evCanJoin();
    if (you) {
        const li = document.createElement("li");
        li.innerHTML = `<button type="button" class="ev-person ev-you" aria-label="${evEsc(currentBookAction.label)}">
            <span class="ev-avatar ev-avatar--you" aria-hidden="true">${evIcon("plus", 22, 2)}</span>
            <span class="ev-person-name">${evEsc(evTx("evYou", "You?"))}</span></button>`;
        li.querySelector("button").addEventListener("click", e => { e.stopPropagation(); handleBookClick(s.id, s.levelName, s); });
        grid.appendChild(li);
    }

    // One empty seat per seat left; none for big sessions.
    if (Number.isFinite(max) && max <= 9 && Number.isFinite(left)) {
        for (let i = 0; i < Math.max(0, left - (you ? 1 : 0)); i++) {
            const li = document.createElement("li");
            li.setAttribute("aria-hidden", "true");
            li.innerHTML = `<span class="ev-seat"></span>`;
            grid.appendChild(li);
        }
    }
    grid.hidden = !grid.children.length;
}

/* ---------------- invite friends (hosts) ---------------- */

// "Invite Lingping friends" (js/invite-card.js), for this session's hosts only: the
// API refuses anyone else. The card is kept between renders, so the background
// refresh doesn't clear a search or load the suggestions twice.
let evInviteCard = null; // { id, el, card }

function renderInvite(openSlot) {
    const slot = document.getElementById("evInvite");
    const start = evStart();
    const show = !!window.InviteCard && !!window.Flags && Flags.isOn("invite_friends")
        && isHostOfSession(s) && !openSlot && !s.canceledAt && !!start && start > new Date();
    slot.hidden = !show;
    if (!show) return;

    if (evInviteCard?.id !== s.id) {
        const el = document.createElement("section");
        el.className = "ev-card";
        el.setAttribute("aria-labelledby", "ivTitle");
        slot.appendChild(el); // in the page before mounting
        const card = InviteCard.mount(el, { sessionId: s.id, sessionFull: s.isFull === true, onShare: shareSession, from: "event_page" });
        evInviteCard = { id: s.id, el, card };
        return;
    }
    slot.appendChild(evInviteCard.el);
    const { state, render } = evInviteCard.card;
    if (state.full !== (s.isFull === true)) {
        state.full = s.isFull === true;
        state.fullNote = "";
        render();
    }
}

/* ---------------- tips for hosting (hosts) ---------------- */

// The tips from "You're all set" (js/hosting-tips.js), for this session's hosts until it ends.
// "Just relax" shows; the rest are behind "Show 10 tips" at first.
let evTipsOpen = null; // the session whose tips are all showing, kept between renders

function evTipsHtml() {
    const start = evStart();
    const ended = !start || start.getTime() + (s.durationMins || 60) * 60000 <= Date.now();
    if (!window.HostingTips || evMyStatus() !== "hosting" || s.canceledAt || ended) return "";
    const note = (s.hostObjects || s.hosts || []).length > 1
        ? evTx("evTipsOnlyHosts", "Only you and your co-hosts can see this.")
        : evTx("evTipsOnlyYou", "Only you can see this.");
    return `<section class="ev-card ev-tips hdn-tips" id="evTips" aria-labelledby="evTipsTitle">
                    <div>
                        ${evHeadHtml("chat", "cal", "evTipsTitle", evTx("evTipsTitle", "Tips for hosting"))}
                        <p class="ev-tips-note">${evEsc(note)}</p>
                    </div>${HostingTips.html({ button: true, open: evTipsOpen === s.id })}
                </section>`;
}

function bindTips() {
    const card = document.getElementById("evTips");
    if (!card) return;
    const id = s.id;
    HostingTips.bind(card, open => { evTipsOpen = open ? id : null; });
}

let evAttendees = []; // also named in the Share message (event-detail.html)

// js/booking.js calls this after booking to refresh the people and seats.
async function loadAttendees() {
    if (!s) return;
    const idAtRequest = s.id;
    try {
        const res = await fetch(`${BASE_URL}/reading-sessions/${s.id}/attendees`, {
            headers: { "Content-Type": "application/json", "X-API-KEY": API_KEY }
        });
        const json = await res.json();
        if (!s || s.id !== idAtRequest) return;
        evAttendees = json.status && Array.isArray(json.data) ? json.data : [];
        renderPeople(evAttendees);
    } catch (err) {
        console.error(err);
        renderPeople([]);
    }
}
