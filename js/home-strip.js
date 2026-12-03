/**
 * home-strip.js
 * "Coming up at Lingping" on the home page (H-B): one sideways strip with the
 * specials and a "Host a discussion" card, replacing the old Specials row and
 * the big hosting card.
 *
 *   HomeStrip.load(levelId)  fetch + render into #homeStrip for the selected
 *                            mode/city (same level as the day list).
 *
 * Order: first special, the host card (when there are any upcoming open
 * slots), then the other specials, soonest first; 6 cards at most. Nothing
 * to show → the whole strip (heading included) is hidden.
 * Needs js/host-slots.js (isOpenSlot, links, icons).
 */
(function () {
    const MAX_CARDS = 6;

    const esc = v => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const STAR = '<svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/></svg>';

    function tx(key, fallback) {
        const text = window.t ? t(key) : key;
        return text && text !== key ? text : fallback;
    }

    function withUser(url) {
        const userId = localStorage.getItem("userId");
        return userId ? `${url}&userId=${encodeURIComponent(userId)}` : url;
    }

    async function getList(params) {
        const { BASE_URL, API_KEY } = window.CONFIG;
        const res = await fetch(withUser(`${BASE_URL}/reading-sessions?${new URLSearchParams(params)}`), { headers: { "X-API-KEY": API_KEY } });
        if (res.status === 404) return []; // no sessions
        if (!res.ok) throw new Error(`GET /reading-sessions failed: ${res.status}`);
        const json = await res.json();
        return Array.isArray(json.data) ? json.data : [];
    }

    /* ---------------- text ---------------- */

    const firstName = h => String(h?.profile?.displayName || h?.displayName || "").trim().split(/\s+/)[0];

    // 1 host → "Pleng", 2 → "Pleng & Sia", 3+ → "Pleng +2"
    function hostNames(hosts) {
        const names = (hosts || []).map(firstName).filter(Boolean);
        if (names.length <= 1) return names[0] || "";
        if (names.length === 2) return `${names[0]} & ${names[1]}`;
        return `${names[0]} +${names.length - 1}`;
    }

    // "Wed 8 PM" / "Wed 8:30 PM"; Chinese / Thai: "周三 20:00" / "พ. 20:00".
    // Online: the device's time; in person: the city's time (HostSlots.zoneFor).
    function whenText(s) {
        const d = new Date(s.startTime);
        const timeZone = HostSlots.zoneFor(s);
        const loc = HostSlots.locale();
        if (loc !== "en-US") {
            return `${d.toLocaleDateString(loc, { weekday: "short", timeZone })} ${d.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit", timeZone })}`;
        }
        const day = d.toLocaleDateString("en-US", { weekday: "short", timeZone });
        const time = d.toLocaleTimeString("en-US", HostSlots.zonedParts(d, timeZone).minute ? { hour: "numeric", minute: "2-digit", timeZone } : { hour: "numeric", timeZone });
        return `${day} ${time}`;
    }

    /* ---------------- cards ---------------- */

    // One host photo (their initial underneath, shown if the photo is missing or fails).
    function hostAvatarHtml(host) {
        const pic = host?.profile?.profilePic || "";
        const initial = esc((Array.from(firstName(host))[0] || "").toUpperCase());
        return `<span class="hb-avatar"><span>${initial}</span>${pic ? `<img src="${esc(pic)}" alt="" loading="lazy" onerror="this.remove()">` : ""}</span>`;
    }

    function specialCardHtml(s) {
        const hosts = (s.hosts || []).slice(0, 2); // the first 2 hosts, overlapping
        const names = hostNames(s.hosts);
        const label = s.specialLabel || tx("specialTag", "Special");
        return `
            <a class="hb-card" href="event-detail.html?sessionId=${encodeURIComponent(s._id)}">
                <span class="hb-photo">
                    ${s.photoUrl ? `<img src="${esc(s.photoUrl)}" alt="" loading="lazy" onerror="this.remove()">` : ""}
                    <span class="hb-tag">${STAR}<span>${esc(label)}</span></span>
                    ${hosts.length ? `<span class="hb-avatars" aria-hidden="true">${hosts.map(hostAvatarHtml).join("")}</span>` : ""}
                </span>
                <span class="hb-title">${esc(s.title)}</span>
                <span class="hb-sub">${esc([names, whenText(s)].filter(Boolean).join(" · "))}</span>
            </a>`;
    }

    function hostCardHtml(count, levelId) {
        return `
            <a class="hb-card" href="${HostSlots.slotsUrl(levelId)}">
                <span class="hb-host">
                    <span class="hb-host-plus" aria-hidden="true">${HostSlots.icon("plus", 18, 2.6)}</span>
                    <span class="hb-host-count">${esc(HostSlots.trCount("hbOpenSlotsOne", "hbOpenSlotsMany", count))}</span>
                </span>
                <span class="hb-title">${esc(HostSlots.tr("hbHostTitle"))}</span>
                <span class="hb-sub">${esc(HostSlots.tr("hbHostSub"))}</span>
            </a>`;
    }

    /* ---------------- load ---------------- */

    let request = 0;

    async function load(levelId) {
        const el = document.getElementById("homeStrip");
        if (!el) return;
        const seq = ++request;

        const [specialsRaw, futureRaw] = await Promise.all([
            // special=true: next 30 days, soonest first (backend).
            getList({ special: "true", level: levelId }).catch(err => { console.error(err); return []; }),
            // status=future: every upcoming session for this mode/city, for the open slots.
            getList({ level: levelId, status: "future" }).catch(err => { console.error(err); return []; })
        ]);
        if (seq !== request) return; // the location changed meanwhile

        const now = Date.now();
        const specials = specialsRaw
            .filter(s => s.isSpecial === true && !s.canceledAt && new Date(s.startTime).getTime() > now)
            .sort((a, b) => new Date(a.startTime) - new Date(b.startTime));

        const open = futureRaw.filter(HostSlots.isOpenSlot);
        HostSlots.setUpcomingCount(open.length); // the Host sheet's "N upcoming slots" pill

        const cards = [];
        if (specials[0]) cards.push(specialCardHtml(specials[0]));
        // Every upcoming open slot, however far ahead (same count as the slots page).
        if (open.length) cards.push(hostCardHtml(open.length, levelId));
        specials.slice(1).forEach(s => { if (cards.length < MAX_CARDS) cards.push(specialCardHtml(s)); });

        el.hidden = !cards.length;
        el.innerHTML = cards.length ? `
            <h2 class="hb-heading" id="homeStripTitle">${esc(HostSlots.tr("hbHeading"))}</h2>
            <div class="hb-scroller">${cards.join("")}</div>` : "";
    }

    window.HomeStrip = { load };
})();
