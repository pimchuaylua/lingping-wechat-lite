/**
 * host-slots.js
 * "Host an open weekly slot" (phase 1): sessions on the weekly schedule that
 * have no host yet, which a member can claim by bringing a topic.
 *
 *   HostSlots.isOpenSlot(session)         no host, not cancelled, starts in the future.
 *                                         Works on raw API sessions and on index.html's mapped ones.
 *   HostSlots.langLevel(languages, opts)  → { code, lang, level }  ("Thai", "Beginner")
 *   HostSlots.flagHtml(code)              small inline SVG flag (th / en / zh), "" otherwise
 *   HostSlots.scheduleKey(raw, opts)      language|level|place|HH:mm, groups the weekly schedule
 *   HostSlots.openHostSheet(trigger)      "What do you want to host?" sheet
 *   HostSlots.openWhySheet(trigger)       "Why members host" sheet
 *   HostSlots.setUpcomingCount(n)             the "N upcoming slots" pill in the Host sheet
 *   HostSlots.openSlotCardHtml(s, { isOnline, viewer })   "Topic: you choose" card in the day list
 *   HostSlots.claimUrl(id) / slotsUrl(levelId) / loginUrl(returnTo)
 *   HostSlots.zoneFor(session)            time zone to show it in: the device's for online,
 *                                         the city's for in person. timeText/dayParts/… take it.
 *
 * Needs js/host-content.js (icons, Bring an Idea chips, links). The day-list card
 * also needs js/event-card.js and js/render-langague-level.js, like the normal card.
 * Copy (en / zh / th) lives in js/translations.js; tr(key, vars) reads it.
 */
(function () {
    const C = window.HostContent;

    // All copy is in js/translations.js (en / zh / th). tr() looks a key up in
    // the site language and fills {name} placeholders.
    function tr(key, vars) {
        const text = typeof t === "function" ? t(key) : key;
        return vars ? String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : text;
    }
    const trCount = (oneKey, manyKey, n) => tr(n === 1 ? oneKey : manyKey, { n });

    // City names from GET /levels are English; same keys as the home city picker (filter-bar.js).
    const CITY_KEYS = { "Bangkok": "cityBangkok", "Chiang Mai": "cityChiangMai", "Phuket": "cityPhuket", "Chengdu": "cityChengdu", "Guangzhou": "cityGuangzhou", "Hong Kong": "cityHongKong" };
    const cityLabel = name => (CITY_KEYS[name] ? tr(CITY_KEYS[name]) : name);

    // Short names the pages use (H.COPY.host …), read in the current language.
    const COPY_KEYS = {
        hostSheetTitle: "hsHostSheetTitle", weeklyTitle: "hsWeeklyTitle", weeklyText: "hsWeeklyText",
        ownTitle: "hsOwnTitle", ownText: "hsOwnText", whyLink: "hsWhyLink", close: "hsClose",
        whyTitle: "hsWhyTitle", whySub: "hsWhySub", needTitle: "hsNeedTitle", needText: "hsNeedText",
        seeOpenSlots: "hsSeeOpenSlots", host: "hsHost", whyHost: "hsWhyHost",
        topicYouChoose: "hsTopicYouChoose", openToHost: "hsOpenToHost", with: "hsWith", you: "hsYou", hostThis: "hsHostThis"
    };
    const COPY = { upcomingSlots: n => trCount("hsUpcomingOne", "hsUpcomingMany", n) };
    Object.entries(COPY_KEYS).forEach(([name, key]) => Object.defineProperty(COPY, name, { get: () => tr(key), enumerable: true }));

    // The five reasons (Why host sheet + slots page list). Titles/texts: hsReason1Title … in translations.js.
    // ink: title colour in the Why sheet; iconInk: icon colour in both places.
    const REASONS = [
        { tint: "#FFF4E2", ink: "#3A2205", iconInk: "#8A4B00", icon: "chat" },
        { tint: "#EEF0FB", ink: "#262C66", iconInk: "#343C82", icon: "users" },
        { tint: "#E8F3EE", ink: "#1F4A3C", iconInk: "#2E5E4E", icon: "heart" },
        { tint: "#F3EEF5", ink: "#46304F", iconInk: "#5A3D66", icon: "trend" },
        { tint: "#F2F1EE", ink: "#2B2B2B", iconInk: "#444444", icon: "globe" }
    ].map((r, i) => Object.defineProperties(r, {
        title: { get: () => tr(`hsReason${i + 1}Title`), enumerable: true },
        text: { get: () => tr(`hsReason${i + 1}Text`), enumerable: true }
    }));

    const EXTRA_ICONS = {
        heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
        trend: '<polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/>',
        copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
        share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.6" y1="13.5" x2="15.4" y2="17.5"/><line x1="15.4" y1="6.5" x2="8.6" y2="10.5"/>',
        calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
        pagoda: '<path d="M12 2v3"/><path d="M5 9l7-4 7 4"/><path d="M7 9v3M17 9v3"/><path d="M4 15l8-3 8 3"/><path d="M6 15v6h12v-6"/><path d="M10 21v-3h4v3"/>',
        image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
        undo: '<polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>'
    };

    function icon(name, size = 20, stroke = 1.8) {
        if (!EXTRA_ICONS[name]) return C.icon(name, size, stroke);
        return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${EXTRA_ICONS[name]}</svg>`;
    }

    const esc = v => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

    /* ---------------- Links ---------------- */

    const LINKS = {
        slots: "host-slots.html",
        claim: "host-claim.html",
        login: "login.html",
        contact: C.LINKS.askTeam,          // the Contact us page
        tips: `${C.LINKS.guide}?tab=tips`,
        bringIdea: C.LINKS.startPage
    };

    function claimUrl(sessionId) {
        return `${LINKS.claim}?sessionId=${encodeURIComponent(sessionId)}`;
    }

    function slotsUrl(levelId) {
        return levelId ? `${LINKS.slots}?city=${encodeURIComponent(levelId)}` : LINKS.slots;
    }

    // login.html sends the member back to ?returnUrl= after signing in.
    function loginUrl(returnTo) {
        return `${LINKS.login}?returnUrl=${encodeURIComponent(returnTo || location.href)}`;
    }

    /* ---------------- Open slot ---------------- */

    function startOf(s) {
        return new Date(s.startTimeISO || s.startTime);
    }

    // No host yet (hosts / hostIds missing, null or []), not cancelled, still to come.
    function isOpenSlot(s) {
        if (!s) return false;
        const hasHosts = Array.isArray(s.hosts) && s.hosts.length > 0;
        const hasHostIds = Array.isArray(s.hostIds) && s.hostIds.length > 0;
        if (hasHosts || hasHostIds || s.canceledAt) return false;
        const start = startOf(s).getTime();
        return Number.isFinite(start) && start > Date.now();
    }

    /* ---------------- Labels ---------------- */

    function locale() {
        const lang = window.getSiteLanguage ? window.getSiteLanguage() : "en";
        return lang === "zh" ? "zh-CN" : lang === "th" ? "th-TH" : "en-US";
    }

    /* ---------------- Time zones ----------------
       Online sessions show the viewer's own (device) time; in-person sessions show
       the city's time, so "7 PM in Hong Kong" reads 7 PM wherever you look from.
       Every date/time helper below takes the zone; zoneFor(session) picks it. */

    const DEVICE_TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined; } catch (e) { return undefined; } })();

    function zoneFor(s) {
        if (!s) return DEVICE_TZ;
        return s.online || s.type === "online" ? DEVICE_TZ : sessionTimeZone(s);
    }

    // Calendar parts of a moment in a zone: { year, month (0-11), day, weekday (0 = Sun), hour, minute }.
    const WEEKDAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    function zonedParts(d, tz) {
        const parts = new Intl.DateTimeFormat("en-US", {
            timeZone: tz, year: "numeric", month: "numeric", day: "numeric",
            weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23"
        }).formatToParts(d);
        const get = type => parts.find(p => p.type === type)?.value;
        return {
            year: Number(get("year")), month: Number(get("month")) - 1, day: Number(get("day")),
            weekday: WEEKDAY_INDEX[get("weekday")], hour: Number(get("hour")) % 24, minute: Number(get("minute"))
        };
    }
    // "2026-11-5"-style key of the local date in a zone (month 0-based, like Date#getMonth).
    const dayKeyIn = (d, tz) => { const p = zonedParts(d, tz); return `${p.year}-${p.month}-${p.day}`; };

    function timeText(d, tz) {
        return d.toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit", timeZone: tz });
    }

    // → { weekday: "MON", day: "1", month: "Dec", long: "Mon 1 Dec" }
    function dayParts(d, tz) {
        const weekday = d.toLocaleDateString(locale(), { weekday: "short", timeZone: tz });
        const month = d.toLocaleDateString(locale(), { month: "short", timeZone: tz });
        const day = String(zonedParts(d, tz).day);
        const long = locale() === "en-US"
            ? `${weekday} ${day} ${month}`
            : d.toLocaleDateString(locale(), { weekday: "short", day: "numeric", month: "short", timeZone: tz });
        return { weekday: weekday.toUpperCase(), shortWeekday: weekday, day, month, long };
    }

    // "ICT" / "HKT" / "CST", else the browser's short name ("GMT+9").
    function zoneShort(tz, date = new Date()) {
        if (window.Utils && Utils.getTimeZoneName) return Utils.getTimeZoneName(tz, "");
        return tzLabel(tz || DEVICE_TZ || "Asia/Bangkok", date);
    }

    // "Bangkok time (GMT+7)" / "Hong Kong time (GMT+8)". place: the session's city for
    // in person (Hong Kong sessions are stored as Asia/Shanghai); else from the zone id.
    function zoneLabel(tz, date = new Date(), place = "") {
        // Same wording as event times site-wide ("Bangkok time, GMT+7").
        if (window.Utils && Utils.getTimeZoneName) return Utils.getTimeZoneName(tz || DEVICE_TZ, place);
        const id = tz || DEVICE_TZ || "Asia/Bangkok";
        place = place || cityLabel(id.split("/").pop().replace(/_/g, " "));
        let offset = "";
        try {
            offset = new Intl.DateTimeFormat("en-US", { timeZone: id, timeZoneName: "shortOffset" })
                .formatToParts(date).find(p => p.type === "timeZoneName")?.value || "";
        } catch (e) { /* older browsers: no shortOffset */ }
        if (!offset || offset === "GMT") {
            const z = zonedParts(date, id);
            const mins = Math.round((Date.UTC(z.year, z.month, z.day, z.hour, z.minute) - Math.floor(date.getTime() / 60000) * 60000) / 60000);
            const hh = Math.trunc(Math.abs(mins) / 60), mm = Math.abs(mins) % 60;
            offset = mins === 0 ? "GMT" : `GMT${mins < 0 ? "-" : "+"}${hh}${mm ? ":" + String(mm).padStart(2, "0") : ""}`;
        }
        return tr("hsLocalTime", { city: place, offset });
    }

    // "Thai" + "Beginner" from languages[{ language, proficiencyLevel }].
    function langLevel(languages, options) {
        const groups = typeof groupLanguageLevels === "function" ? groupLanguageLevels(languages || []) : [];
        if (!groups.length) return { code: "", lang: "", level: "", levels: [] };
        const label = code => {
            const meta = (typeof LANG_META !== "undefined" && LANG_META[code]) || null;
            const api = typeof findMeta === "function" ? findMeta(options?.languages, code)?.label : null;
            const fallback = api || meta?.label || code;
            return typeof translatedLangLabel === "function" ? translatedLangLabel(code, fallback) : fallback;
        };
        return {
            code: groups[0].code,
            lang: groups.map(g => label(g.code)).join(" & "),
            level: typeof levelRangeLabel === "function" ? levelRangeLabel(groups[0].levels, options) : "",
            levels: groups[0].levels
        };
    }

    // The level as on the home page's language chips (render-langague-level.js):
    // the coloured level bars + "Int – Native". Needs assets/chip_style.css.
    // pill: true → in a grey pill like the home chip; otherwise inline.
    function levelTagHtml(levels, options, { pill = false } = {}) {
        if (!levels || !levels.length) return "";
        const label = typeof levelRangeLabel === "function" ? levelRangeLabel(levels, options) : "";
        const bars = typeof levelBarHtml === "function" ? levelBarHtml(levels, options) : "";
        return `<span class="hs-level${pill ? " hs-level--pill" : ""}">${bars}${label ? `<span class="lang-level-label">${esc(label)}</span>` : ""}</span>`;
    }

    function platformLabel(online, options) {
        if (!online) return "";
        const meta = typeof findMeta === "function" ? findMeta(options?.platforms, online.platform) : null;
        return meta?.label || online.platform || "";
    }

    // "Online, Zoom" for online sessions, else the venue name.
    function placeText(s, options) {
        if (s.online || s.type === "online") {
            const platform = platformLabel(s.online, options);
            return platform ? `${tr("tabOnline")}, ${platform}` : tr("tabOnline");
        }
        return s.location || "";
    }

    // Same language + level + place + local start time = the same weekly session.
    // Same weekly session = same language, level and start time (plus the platform
    // online). In-person venues often change week to week, so they aren't part of it.
    function scheduleKey(s, options) {
        const ll = langLevel(s.languages, options);
        const z = zonedParts(startOf(s), zoneFor(s));
        const hhmm = `${String(z.hour).padStart(2, "0")}:${String(z.minute).padStart(2, "0")}`;
        const where = s.online || s.type === "online" ? placeText(s, options) : "in-person";
        // No language (a dinner, a walk…): the event itself is the weekly session.
        const what = ll.code || `event:${stripTitleSuffix(s.title).toLowerCase()}`;
        return [what, ll.level, where, hhmm].join("|");
    }

    /* ---------------- Flags (inline SVG, 22×15) ---------------- */

    // [viewBox, shapes] per language code.
    const FLAGS = {
        th: ["0 0 9 6", '<rect width="9" height="6" fill="#A51931"/><rect y="1" width="9" height="4" fill="#F4F5F8"/><rect y="2" width="9" height="2" fill="#2D2A4A"/>'],
        en: ["0 0 60 30", '<rect width="60" height="30" fill="#012169"/><path d="M0 0L60 30M60 0L0 30" stroke="#fff" stroke-width="6"/><path d="M0 0L60 30M60 0L0 30" stroke="#C8102E" stroke-width="2"/><path d="M30 0v30M0 15h60" stroke="#fff" stroke-width="10"/><path d="M30 0v30M0 15h60" stroke="#C8102E" stroke-width="6"/>'],
        zh: ["0 0 30 20", '<rect width="30" height="20" fill="#DE2910"/><polygon fill="#FFDE00" points="5,2 5.67,4.07 7.85,4.07 6.09,5.35 6.76,7.43 5,6.15 3.24,7.43 3.91,5.35 2.15,4.07 4.33,4.07"/><circle cx="10" cy="2" r=".7" fill="#FFDE00"/><circle cx="12" cy="4" r=".7" fill="#FFDE00"/><circle cx="12" cy="7" r=".7" fill="#FFDE00"/><circle cx="10" cy="9" r=".7" fill="#FFDE00"/>']
    };

    // 22×15 rectangle with a hairline outline (CSS .hs-flag).
    function flagHtml(code) {
        const f = FLAGS[code];
        return f ? `<span class="hs-flag" aria-hidden="true"><svg viewBox="${f[0]}" preserveAspectRatio="none">${f[1]}</svg></span>` : "";
    }

    // Flag clipped to a circle. Each clipPath gets its own id: duplicate ids on
    // one page make some browsers clip with the wrong (or no) shape.
    let clipSeq = 0;
    function flagCircleHtml(code, size = 22) {
        const f = FLAGS[code];
        if (!f) return "";
        const id = `hsFlagClip${++clipSeq}`;
        const r = size / 2;
        const w = size * 1.5; // flag drawn wider than the circle, centred
        return `<svg class="hs-flag-circle" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true" focusable="false">
            <defs><clipPath id="${id}"><circle cx="${r}" cy="${r}" r="${r}"/></clipPath></defs>
            <g clip-path="url(#${id})"><svg x="${(size - w) / 2}" y="0" width="${w}" height="${size}" viewBox="${f[0]}" preserveAspectRatio="none">${f[1]}</svg></g>
            <circle cx="${r}" cy="${r}" r="${r - 0.5}" fill="none" stroke="rgba(0,0,0,.12)"/>
        </svg>`;
    }

    /* ---------------- Slots page filter chips: one colour per chip ---------------- */

    // City chips are keyed by level id, language chips by language code.
    // Anything not listed uses FALLBACK (map pin / chat bubble on grey).
    const FILTER_STYLES = {
        city: {
            all: { icon: "pin", tint: "#F2F1EE", ink: "#444444" },
            "695c763e2d652e065db71030": { icon: "laptop", tint: "#EEF0FB", ink: "#343C82" },   // Online
            "69870890d9adda8b3d791661": { icon: "pagoda", tint: "#E8F3EE", ink: "#2E5E4E" },   // Bangkok
            "67eab5b337cd4b56a080743f": { icon: "mountain", tint: "#FFF4E2", ink: "#8A4B00" }  // Chiang Mai
        },
        lang: {
            all: { icon: "chat", tint: "#F3EEF5", ink: "#5A3D66" },
            th: { flag: "th", tint: "#FDEBEC", ink: "#A3291E" },
            en: { flag: "en", tint: "#EEF0FB", ink: "#343C82" },
            zh: { flag: "zh", tint: "#FFF4E2", ink: "#8A4B00" }
        },
        level: { all: { icon: "trend", tint: "#F3EEF5", ink: "#5A3D66" } },
        platform: { all: { icon: "laptop", tint: "#EEF0FB", ink: "#343C82" } },
        FALLBACK: {
            city: { icon: "pin", tint: "#F2F1EE", ink: "#444444" },
            lang: { icon: "chat", tint: "#F2F1EE", ink: "#444444" },
            level: { icon: "trend", tint: "#F3EEF5", ink: "#5A3D66" },
            platform: { icon: "laptop", tint: "#EEF0FB", ink: "#343C82" }
        }
    };

    function filterStyle(kind, key) {
        return FILTER_STYLES[kind][key] || FILTER_STYLES.FALLBACK[kind];
    }

    // <button aria-pressed> with a 22px icon circle (or round flag) and the label.
    function filterChipHtml(kind, key, label, selected) {
        const st = filterStyle(kind, key);
        const iconHtml = st.flag && FLAGS[st.flag]
            ? flagCircleHtml(st.flag, 22)
            : `<span class="hs-fchip-ic" aria-hidden="true">${icon(st.icon, 13, 2.2)}</span>`;
        return `<button type="button" class="hs-fchip" data-${kind}="${esc(key)}" aria-pressed="${selected}"
            style="--chip-tint:${st.tint};--chip-ink:${st.ink}">${iconHtml}<span>${esc(label)}</span></button>`;
    }

    /* ---------------- Bottom sheets ---------------- */

    let overlay = null;
    let returnFocusEl = null;

    function focusables() {
        return [...overlay.querySelectorAll("a[href], button:not([disabled]), input, textarea, [tabindex]:not([tabindex='-1'])")]
            .filter(el => !el.closest("[hidden]"));
    }

    function onKeydown(e) {
        if (!overlay || overlay.hidden) return;
        if (e.key === "Escape") {
            e.preventDefault();
            closeSheet();
        } else if (e.key === "Tab") {
            const list = focusables();
            if (!list.length) return;
            const first = list[0], last = list[list.length - 1];
            const sheet = overlay.querySelector(".hs-sheet");
            if (e.shiftKey && (document.activeElement === first || document.activeElement === sheet)) {
                e.preventDefault(); last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault(); first.focus();
            }
        }
    }

    function getOverlay() {
        if (overlay) return overlay;
        overlay = document.createElement("div");
        overlay.className = "hs-overlay";
        overlay.hidden = true;
        overlay.innerHTML = `<div class="hs-sheet" role="dialog" aria-modal="true" aria-labelledby="hsSheetTitle" tabindex="-1"></div>`;
        overlay.addEventListener("click", e => {
            if (e.target === overlay || e.target.closest("[data-hs-close]")) closeSheet();
            const why = e.target.closest("[data-hs-why]");
            if (why) { e.preventDefault(); openWhySheet(); }
        });
        document.body.appendChild(overlay);
        return overlay;
    }

    // Opening a sheet while another is open swaps the content and keeps the
    // original trigger, so focus still goes back there on close.
    // className: extra class for a sheet with its own look.
    function openSheet(html, trigger, className = "") {
        const el = getOverlay();
        if (el.hidden) {
            returnFocusEl = trigger || document.activeElement;
            document.addEventListener("keydown", onKeydown);
            document.body.classList.add("hs-scroll-lock");
        }
        const sheet = el.querySelector(".hs-sheet");
        sheet.className = `hs-sheet ${className}`.trim();
        sheet.innerHTML = `<div class="hs-grab" aria-hidden="true"></div>${html}`;
        el.hidden = false;
        sheet.scrollTop = 0;
        sheet.focus();
    }

    function closeSheet() {
        if (!overlay || overlay.hidden) return;
        overlay.hidden = true;
        document.removeEventListener("keydown", onKeydown);
        document.body.classList.remove("hs-scroll-lock");
        if (returnFocusEl && document.contains(returnFocusEl) && returnFocusEl.focus) returnFocusEl.focus();
        returnFocusEl = null;
    }

    function sheetHeadHtml(title) {
        return `
            <div class="hs-sheet-head">
                <h2 class="hs-sheet-title" id="hsSheetTitle">${esc(title)}</h2>
                <button type="button" class="hs-close" data-hs-close aria-label="${esc(COPY.close)}">${icon("close", 20, 2)}</button>
            </div>`;
    }

    let upcomingCount = null;
    function setUpcomingCount(n) { upcomingCount = n; }

    function openHostSheet(trigger) {
        // Same chips, colors and links as the old "Host Anything, Anytime!" card.
        const chips = C.NUDGE.chips.map(chip => {
            const href = chip.category
                ? `${LINKS.bringIdea}?category=${encodeURIComponent(chip.category)}`
                : LINKS.bringIdea;
            const style = chip.tint ? `background:${chip.tint};color:${chip.ink}` : `color:${chip.ink}`;
            return `<a class="hn-chip${chip.tint ? "" : " hn-chip--else"}" href="${href}" style="${style}">${C.icon(chip.icon, 15, 2)}<span>${esc(chip.label)}</span></a>`;
        }).join("");

        openSheet(`
            ${sheetHeadHtml(COPY.hostSheetTitle)}
            <a class="hs-option hs-option--weekly" href="${slotsUrl(currentLevelId())}">
                <span class="hs-option-icon hs-option-icon--white">${icon("chat", 22, 1.9)}</span>
                <span class="hs-option-body">
                    <span class="hs-option-title">${esc(COPY.weeklyTitle)}</span>
                    <span class="hs-option-text">${esc(COPY.weeklyText)}</span>
                    ${upcomingCount ? `<span class="hs-pill">${esc(COPY.upcomingSlots(upcomingCount))}</span>` : ""}
                </span>
            </a>
            <div class="hs-option hs-option--own">
                <span class="hs-option-icon hs-option-icon--orange">${icon("plus", 22, 2.4)}</span>
                <span class="hs-option-body">
                    <span class="hs-option-title">${esc(COPY.ownTitle)}</span>
                    <span class="hs-option-text">${esc(COPY.ownText)}</span>
                    <span class="hs-chips">${chips}</span>
                </span>
            </div>
            <button type="button" class="hs-textlink" data-hs-why>${esc(COPY.whyLink)}</button>`, trigger);
    }

    function openWhySheet(trigger) {
        const onSlotsPage = /host-slots\.html$/.test(location.pathname);
        const rows = REASONS.map(r => `
            <li class="hs-reason" style="background:${r.tint}">
                <span class="hs-reason-icon" style="color:${r.iconInk}">${icon(r.icon, 20, 1.9)}</span>
                <span>
                    <span class="hs-reason-title" style="color:${r.ink}">${esc(r.title)}</span>
                    <span class="hs-reason-text">${esc(r.text)}</span>
                </span>
            </li>`).join("");

        openSheet(`
            ${sheetHeadHtml(COPY.whyTitle)}
            <p class="hs-sheet-sub">${esc(COPY.whySub)}</p>
            <ul class="hs-reasons">${rows}</ul>
            <div class="hs-need">
                <h3 class="hs-need-title">${esc(COPY.needTitle)}</h3>
                <p class="hs-need-text">${esc(COPY.needText)}</p>
            </div>
            ${onSlotsPage
                ? `<button type="button" class="btn-primary hs-sheet-cta" data-hs-close>${esc(COPY.seeOpenSlots)}</button>`
                : `<a class="btn-primary hs-sheet-cta" href="${slotsUrl(currentLevelId())}">${esc(COPY.seeOpenSlots)}</a>`}`, trigger);
    }

    // The city / mode picked on home, so the slots page opens on it.
    function currentLevelId() {
        try { return localStorage.getItem("lastSelectedLocation") || ""; } catch (e) { return ""; }
    }

    /* ---------------- Date tiles (slots page, claim page) ---------------- */

    function dateTileHtml(d, { tag = "span", href = "", label = "", foot = "", cls = "", tz } = {}) {
        const p = dayParts(d, tz);
        const attrs = tag === "a"
            ? ` href="${href}" aria-label="${esc(label)}"`
            : label ? ` role="img" aria-label="${esc(label)}"` : ` aria-hidden="true"`;
        return `<${tag} class="hs-tile ${cls}"${attrs}>
                    <span class="hs-tile-wd">${esc(p.weekday)}</span>
                    <span class="hs-tile-day">${esc(p.day)}</span>
                    ${foot ? `<span class="hs-tile-foot">${esc(foot)}</span>` : ""}
                </${tag}>`;
    }

    function tileLabel(s, options) {
        const d = startOf(s);
        const ll = langLevel(s.languages, options);
        const tz = zoneFor(s);
        return tr("hsTileLabel", { what: [ll.lang, ll.level].filter(Boolean).join(" "), date: dayParts(d, tz).long, time: timeText(d, tz) });
    }

    /* ---------------- Open slots that already have a topic ---------------- */

    // false for placeholder titles ("Topic TBD", "Topic TBD (English Intermediate+🇬🇧)", …).
    function hasRealTopic(s) {
        const title = String(s?.title || "").trim();
        return !!title && !/^topic\s*[:\-]?\s*(tbd|tba|to be (announced|decided|confirmed))\b/i.test(title);
    }

    // A real description, not the office's placeholder text.
    function realDescription(s) {
        const text = String(s?.fullDescription || s?.description || "").trim();
        return text && !/^(na|n\/a|tbd|tba)$/i.test(text) && !/^details tbd\b/i.test(text) ? text : "";
    }

    // The normal event card (title, photo, description …) with only the host spot open:
    // "With You?" on the left, "Host this" next to the usual Join button.
    function decorateOpenSlotCard(card, s) {
        const footer = card.querySelector(".event-footer");
        if (!footer) return;
        footer.insertAdjacentHTML("afterbegin", `
            <span class="hs-open-who">
                <span class="hs-open-plus" aria-hidden="true">${icon("plus", 14, 2.4)}</span>
                <span>${esc(COPY.with)} <strong>${esc(COPY.you)}</strong></span>
            </span>`);
        const action = footer.querySelector(".session-action");
        const actions = document.createElement("span");
        actions.className = "hs-open-actions";
        actions.innerHTML = `<a class="hs-host-btn" href="${claimUrl(s.id || s._id)}" aria-label="${esc(tileLabel(s, s.options))}">${esc(COPY.hostThis)}</a>`;
        if (action) { action.before(actions); actions.appendChild(action); } else footer.appendChild(actions);
        // "Open to host" on its own line under the title, so the title keeps its room.
        const titleRow = card.querySelector(".event-title")?.closest(".event-row");
        if (titleRow) titleRow.insertAdjacentHTML("afterend", `<div class="event-row hs-open-pillrow"><span class="hs-open-pill">${esc(COPY.openToHost)}</span></div>`);
    }

    /* ---------------- Day list: "Topic: you choose" card (3c) ---------------- */

    // Same rows as buildEventCard (js/event-card.js), with the host row replaced.
    function openSlotCardHtml(s, { isOnline, viewer }) {
        const readableDateTime = `${Utils.formatDate(s.date)} · ${s.shortTime} (${Utils.sessionZoneName(s)})`;
        const place = isOnline
            ? `🌐 ${t("tabOnline")} · ${esc(platformLabel(s.online, s.options) || "Tencent")}`
            : s.location ? `📍 ${esc(s.location)}` : "";

        return `
            <div class="hs-open-card">
                <div class="event-row">
                    <div class="hs-open-title">${esc(COPY.topicYouChoose)}</div>
                    <span class="hs-open-pill">${esc(COPY.openToHost)}</span>
                </div>
                ${renderLanguageChips(s.languages, s.options)}
                <div class="event-row">${readableDateTime}</div>
                ${place ? `<div class="event-row"><div class="event-location">${place}</div></div>` : ""}
                <div class="hs-open-footer">
                    <span class="hs-open-who">
                        <span class="hs-open-plus" aria-hidden="true">${icon("plus", 14, 2.4)}</span>
                        <span>${esc(COPY.with)} <strong>${esc(COPY.you)}</strong></span>
                    </span>
                    <span class="hs-open-actions">
                        <a class="hs-host-btn" href="${claimUrl(s.id)}" onclick="event.stopPropagation()">${esc(COPY.hostThis)}</a>
                        ${renderSessionActionHtml(s, viewer)}
                    </span>
                </div>
            </div>`;
    }

    /* ---------------- Host invite message (You're hosting → More) ---------------- */

    // Sessions have their own IANA timezone when in person; online ones don't.
    const CITY_TIMEZONES = { "hong kong": "Asia/Hong_Kong", chengdu: "Asia/Shanghai", guangzhou: "Asia/Shanghai" };
    const TZ_LABELS = { "Asia/Bangkok": "ICT", "Asia/Hong_Kong": "HKT", "Asia/Shanghai": "CST", "Asia/Chongqing": "CST" };

    function sessionTimeZone(s) {
        // Same rule as the rest of the site (js/utils.js), when it's loaded.
        if (window.Utils && Utils.sessionTimeZone && !(s.online || s.type === "online")) {
            const z = Utils.sessionTimeZone(s);
            if (z) return z;
        }
        const tz = s.timezone || CITY_TIMEZONES[String(s.city || s.levelName || s.level || "").toLowerCase()] || "Asia/Bangkok";
        try {
            new Intl.DateTimeFormat("en-US", { timeZone: tz });
            return tz;
        } catch (e) {
            return "Asia/Bangkok"; // unknown timezone name
        }
    }

    function tzLabel(tz, date) {
        if (TZ_LABELS[tz]) return TZ_LABELS[tz];
        const part = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" })
            .formatToParts(date).find(p => p.type === "timeZoneName");
        return part ? part.value : tz;
    }

    // "Street food you can't live without (Thai Beginner 🇹🇭)" → "Street food you can't live without".
    // Only a final ( … ) group; if that leaves nothing, keep the whole title.
    function stripTitleSuffix(title) {
        const full = String(title || "").trim();
        return full.replace(/\s*\([^()]*\)\s*$/, "").trim() || full;
    }

    // "7:00–8:00 PM", or "11:00 AM–12:30 PM" when AM/PM differ. In the session's timezone.
    // Chinese / Thai use the 24-hour clock: "19:00–20:00".
    function timeRangeText(start, end, tz) {
        if (locale() !== "en-US") {
            const f = d => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
            return `${f(start)}–${f(end)}`;
        }
        const fmt = d => {
            const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(d);
            const get = type => parts.find(p => p.type === type)?.value || "";
            return { time: `${get("hour")}:${get("minute")}`, period: get("dayPeriod").toUpperCase() };
        };
        const a = fmt(start), b = fmt(end);
        return a.period === b.period
            ? `${a.time}–${b.time} ${b.period}`
            : `${a.time} ${a.period}–${b.time} ${b.period}`;
    }

    // Public session page (same as Copy link) with the invite's utm_source.
    function inviteUrl(sessionId) {
        return new URL(`event-detail.html?sessionId=${encodeURIComponent(sessionId)}&utm_source=host_invite`, location.href).href;
    }

    // A name that's fine to send to friends: some members' names are their phone number or email.
    function publicName(person) {
        const name = String(person?.profile?.displayName || person?.displayName || person?.name || "").trim();
        const hidden = !name || name === "Unknown" || name.includes("@") || /^[+\d][\d\s().-]{5,}$/.test(name);
        return hidden ? "" : name;
    }

    // "Melly, Pim and Ann"
    function nameList(names) {
        if (locale() === "th-TH" && names.length > 1) return `${names.slice(0, -1).join(", ")} และ ${names[names.length - 1]}`;
        const lang = locale() === "en-US" ? "en-GB" : locale(); // en-GB: no comma before "and"
        try { return new Intl.ListFormat(lang, { type: "conjunction" }).format(names); } catch (e) { return names.join(", "); }
    }

    // "Melly, Pim and Ann will be there!" Up to 5 names, then "and 3 others". "" when no one can be named.
    const NAMES_MAX = 5;
    function goingText(attendees) {
        const list = attendees || [];
        const names = list.map(publicName).filter(Boolean).slice(0, NAMES_MAX);
        if (!names.length) return "";
        const more = list.length - names.length;
        return tr("hsInviteGoing", { names: nameList(more ? [...names, trCount("hsInviteOneMore", "hsInviteMore", more)] : names) });
    }

    // Who's booked, for the message. Never holds up sharing: [] on any error or after 3 s.
    async function attendeesOf(sessionId) {
        const { BASE_URL, API_KEY } = window.CONFIG;
        const load = fetch(`${BASE_URL}/reading-sessions/${encodeURIComponent(sessionId)}/attendees`, { headers: { "X-API-KEY": API_KEY } })
            .then(res => res.json()).then(json => (Array.isArray(json?.data) ? json.data : [])).catch(() => []);
        return Promise.race([load, new Promise(done => setTimeout(done, 3000, []))]);
    }

    // Plain-text invite (no markdown), in the site language. Never includes the meeting link, room
    // number or password: those are only for booked members.
    // zone: { tz, place } from ShareZone.pick (the friends' country); else the session's zone.
    // who: { hosting: false } when the person sharing isn't the host; attendees: GET /:id/attendees rows.
    function buildInviteMessage(s, options, zone, { hosting = true, attendees = [] } = {}) {
        const tz = zone?.tz || zoneFor(s) || "Asia/Bangkok"; // online: the host's device time; in person: the city's
        const start = new Date(s.startTimeISO || s.startTime);
        const end = new Date(start.getTime() + (s.durationMins || 60) * 60000);
        const date = new Intl.DateTimeFormat(locale(), { timeZone: tz, weekday: "short", month: "short", day: "numeric" }).format(start);

        let placeLine;
        if (s.online || s.type === "online") {
            const platform = platformLabel(s.online, options || s.options);
            placeLine = platform ? `💻 ${tr("tabOnline")} · ${platform}` : `💻 ${tr("tabOnline")}`;
        } else {
            const location = String(s.location || "").trim();
            const city = String(s.city || s.levelName || (typeof s.level === "string" ? s.level : "") || "").trim();
            placeLine = !location
                ? `📍 ${city}`
                : city && !location.toLowerCase().includes(city.toLowerCase())
                    ? `📍 ${location}, ${city}`
                    : `📍 ${location}`;
        }

        const noTopic = !s.title || Utils.isPlaceholderTitle(s.title);
        const title = noTopic ? tr("hsInviteSession") : stripTitleSuffix(s.title);
        const hosts = hosting ? [] : (s.hosts || []).map(publicName).filter(Boolean);
        const hello = hosting ? tr("hsInviteHello", { title })
            : !hosts.length ? tr("hsInviteHelloNoHost", { title })
            : tr(hosts.length > 1 ? "hsInviteHelloGuests" : "hsInviteHelloGuest", { host: nameList(hosts), title });
        const going = goingText(attendees);

        return [
            hello,
            "",
            ...(noTopic ? [] : [`💬 ${String(s.title).trim()}`]),
            `🗓 ${date} · ${timeRangeText(start, end, tz)} (${zone?.tz && window.Utils ? Utils.getTimeZoneName(tz, zone.place) : window.Utils && Utils.sessionZoneName ? Utils.sessionZoneName(s) : tzLabel(tz, start)})`,
            placeLine,
            "",
            tr("hsInviteRsvp", { url: inviteUrl(s._id || s.id) }),
            ...(going ? ["", going] : [])
        ].join("\n");
    }

    /* ---------------- After booking: suggest a same-day slot to host (artboard 7) ---------------- */

    const HOUR_MS = 60 * 60 * 1000;
    const endOf = s => startOf(s).getTime() + (s.durationMins || 60) * 60000;

    // One open slot to host on the booked session's day, or null.
    // Same local date and level, not overlapping, not already booked/waitlisted/hosting,
    // at least 2 hours away. Fluent/native language first, then "right after yours"
    // (within 60 min of the booked one ending), then the soonest.
    function pickHostSuggestion(booked, daySessions, profile, options) {
        const bStart = startOf(booked).getTime(), bEnd = endOf(booked);
        const tz = zoneFor(booked);
        const day = dayKeyIn(startOf(booked), tz);
        const minStart = Date.now() + 2 * HOUR_MS;
        const fluent = new Set((profile?.languages || []).filter(l => l.role === "fluent").map(l => l.code));
        const bookedPlace = placeText(booked, options);

        const scored = (daySessions || [])
            .filter(s => isOpenSlot(s)
                && s._id !== booked._id
                && dayKeyIn(startOf(s), tz) === day
                && (endOf(s) <= bStart || startOf(s).getTime() >= bEnd)
                && (s.myStatus ?? "none") === "none"
                && startOf(s).getTime() >= minStart)
            .map(s => {
                const st = startOf(s).getTime();
                const rightAfter = st >= bEnd && st - bEnd <= HOUR_MS;
                const fluentLang = (s.languages || []).some(l => fluent.has(l.language));
                return { s, st, fluentLang, rightAfter, samePlaceAfter: rightAfter && placeText(s, options) === bookedPlace };
            })
            .sort((a, b) => (b.fluentLang - a.fluentLang) || (b.rightAfter - a.rightAfter) || (a.st - b.st));
        return scored[0] || null;
    }

    async function getData(url) {
        const res = await fetch(url, { headers: { "X-API-KEY": window.CONFIG.API_KEY } });
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`${url} failed: ${res.status}`);
        return (await res.json()).data;
    }

    // Loads what the picker needs. Resolves to { s, samePlaceAfter, options } or null.
    // Logged out → null. Any failure → null (the section just doesn't show).
    async function loadHostSuggestion(sessionId) {
        const userId = localStorage.getItem("userId");
        if (!userId) return null;
        const { BASE_URL } = window.CONFIG;
        const withUser = url => `${url}${url.includes("?") ? "&" : "?"}userId=${encodeURIComponent(userId)}`;
        try {
            const optionsPromise = typeof eventOptions !== "undefined" && eventOptions
                ? Promise.resolve(eventOptions)
                : (typeof loadSessionOptions === "function" ? loadSessionOptions().catch(() => null) : Promise.resolve(null));
            const [booked, profile, options] = await Promise.all([
                getData(`${BASE_URL}/reading-sessions/${encodeURIComponent(sessionId)}?locale=en_US`),
                getData(`${BASE_URL}/users/${encodeURIComponent(userId)}/profile`).catch(() => null),
                optionsPromise
            ]);
            if (!booked) return null;
            const levelId = booked.levelId || booked.level?._id;
            if (!levelId) return null;
            // The API's days are UTC; ask for one day either side, then keep the local date.
            const d = startOf(booked);
            const iso = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
            const from = new Date(d); from.setDate(from.getDate() - 1);
            const to = new Date(d); to.setDate(to.getDate() + 1);
            const params = new URLSearchParams({ fromDate: iso(from), toDate: iso(to), level: levelId });
            const day = await getData(withUser(`${BASE_URL}/reading-sessions?${params}`));
            const pick = pickHostSuggestion(booked, day || [], profile, options);
            return pick ? { s: pick.s, samePlaceAfter: pick.samePlaceAfter, options } : null;
        } catch (err) {
            console.error("Host suggestion failed", err);
            return null;
        }
    }

    function bookedHostSectionHtml({ s, samePlaceAfter, options }) {
        const d = startOf(s);
        const tz = zoneFor(s);
        const p = dayParts(d, tz);
        const ll = langLevel(s.languages, options);
        const where = samePlaceAfter ? tr("bkRightAfter") : placeText(s, options);
        return `
            <hr class="sp-divider">
            <div class="bk-host">
                <div class="bk-host-head">
                    <span class="bk-host-icon" aria-hidden="true">${icon("chat", 16, 2)}</span>
                    <div>
                        <h3 class="bk-host-title">${esc(tr("bkHostTitle"))}</h3>
                        <p class="bk-host-sub">${esc(tr("bkHostSub"))}</p>
                    </div>
                </div>
                <div class="bk-slot">
                    <span class="bk-tile" aria-hidden="true">
                        <span class="hs-tile-wd">${esc(p.weekday)}</span>
                        <span class="hs-tile-day">${esc(p.day)}</span>
                    </span>
                    <span class="bk-slot-body">
                        <span class="bk-slot-title">${esc(ll.lang)} ${levelTagHtml(ll.levels, options)}</span>
                        <span class="bk-slot-sub">${esc([timeText(d, tz), where].filter(Boolean).join(" · "))}</span>
                    </span>
                    <a class="hs-host-btn bk-host-btn" href="${claimUrl(s._id)}" aria-label="${esc(tileLabel(s, options))}">${esc(COPY.host)}</a>
                </div>
            </div>`;
    }

    /* ---------------- Event page: "No host yet. You?" (1C) ---------------- */

    function openPillHtml() {
        return `<span class="hs-detail-pill">${esc(COPY.openToHost)}</span>`;
    }

    // s: the event page's session (startTimeISO, languages, options).
    function detailHostCardHtml(s) {
        const d = startOf(s);
        const ll = langLevel(s.languages, s.options);
        const tz = zoneFor(s);
        const aria = tr("hsHostThisSessionAria", { what: [ll.lang, ll.level].filter(Boolean).join(" "), date: dayParts(d, tz).long, time: timeText(d, tz) });
        return `
            <div class="hs-detail-card">
                <div class="hs-detail-row">
                    <span class="hs-detail-plus" aria-hidden="true">${icon("plus", 20, 2.4)}</span>
                    <div>
                        <h3 class="hs-detail-title">${esc(tr("hsNoHostTitle"))}</h3>
                        <p class="hs-detail-text">${esc(tr("hsNoHostText"))}</p>
                    </div>
                </div>
                <div class="hs-detail-btns">
                    <a class="hs-detail-host" href="${claimUrl(s.id || s._id)}" aria-label="${esc(aria)}">${esc(tr("hsHostThisSession"))}</a>
                    <button type="button" class="hs-detail-why" aria-haspopup="dialog" onclick="HostSlots.openWhySheet(this)">${esc(COPY.whyHost)}</button>
                </div>
            </div>`;
    }

    window.HostSlots = {
        openPillHtml, detailHostCardHtml, hasRealTopic, realDescription, decorateOpenSlotCard,
        // Host forms: is this the slot's placeholder text (js/utils.js)? realDescription stays as is
        // for the event page, which still shows members the placeholder on an open slot.
        isPlaceholderDescription: text => (window.Utils && Utils.isPlaceholderDescription
            ? Utils.isPlaceholderDescription(text) : !String(text ?? "").trim()),
        pickHostSuggestion, loadHostSuggestion, bookedHostSectionHtml,
        buildInviteMessage, attendeesOf, stripTitleSuffix, sessionTimeZone, tr, trCount, locale, cityLabel,
        COPY, REASONS, LINKS,
        isOpenSlot, startOf, langLevel, levelTagHtml,
        zoneFor, zonedParts, dayKeyIn, zoneShort, zoneLabel, placeText, platformLabel, scheduleKey, flagHtml, flagCircleHtml,
        FILTER_STYLES, filterChipHtml,
        dayParts, timeText, dateTileHtml, tileLabel, icon, esc,
        claimUrl, slotsUrl, loginUrl,
        openSheet, openHostSheet, openWhySheet, closeSheet, setUpcomingCount,
        openSlotCardHtml
    };
})();
