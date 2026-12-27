/**
 * practice-card.js
 * Sessions with no host lead with the conversation and the people who are coming
 * ("Join a great conversation. Help Pim practice Chinese."), or invite someone to
 * start one. Uses `practice` on each session from GET /reading-sessions and
 * /reading-sessions/:id.
 *
 *   getPracticeCard(session)  → { case, headline, line, showInvite }, or null for today's card.
 *                               The one place that decides who sees what.
 *   PracticeCard.renderCard(card, session, { isOnline, viewer })   day-list card (index.html)
 *   PracticeCard.renderHeading(el, session)                        "People you'll meet" (event-page.js)
 *   PracticeCard.beforeBooking(sessionId) / bookedBox(before)      "You're booked!" sheet (booking.js, specials.js)
 *
 * Names come from members: they are only ever written with textContent / setAttribute.
 */
(function () {
    const NAME_MAX = 14;
    // [background, text] behind a first letter.
    const TONES = [["#FFE0B2", "#7A4A0B"], ["#DDE1FA", "#343C82"], ["#D3EADF", "#1F4A3C"], ["#E9DFEE", "#5A3D66"]];
    const INVITE_ICON = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6 7-6s7 2 7 6M19 8v6M16 11h6"/></svg>';

    const CHAT_ICON = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 9h8M8 12.5h5"/></svg>';

    const tr = (key, vars) => HostSlots.tr(key, vars);

    /* ---------------- who sees what ---------------- */

    const shortName = name => {
        const chars = Array.from(String(name || "").trim());
        return chars.length > NAME_MAX ? `${chars.slice(0, NAME_MAX).join("").trimEnd()}…` : chars.join("");
    };

    // Learners only: "Pim" · "Pim and Ann" · "Pim, Ann and 1 friend" · "Pim, Ann and 2 friends"
    function learnerNames(practice) {
        const [a, b] = practice.people.filter(p => p.isLearner).map(p => shortName(p.displayName));
        const n = practice.learnerCount - 2;
        if (!b) return a || "";
        if (n <= 0) return tr("pcNamesTwo", { a, b });
        return tr(n === 1 ? "pcNamesOneMore" : "pcNamesMore", { a, b, n });
    }

    // From the options endpoint, like the language chips.
    function languageName(session) {
        const code = session.practice.language;
        return translatedLangLabel(code, findMeta(session.options?.languages, code)?.label || code);
    }

    // "1 going · 5 seats left" / "8 going · Full"
    function goingLine(session) {
        const left = Number(session.seatsLeft ?? NaN);
        const seats = session.isFull || left <= 0 ? tr("evFull")
            : left === 1 ? tr("evOneSeatLeft")
            : left > 1 ? tr("evSeatsLeft", { n: left }) : "";
        return [tr("evGoing", { n: session.practice.attendingCount }), seats].filter(Boolean).join(" · ");
    }

    function getPracticeCard(session) {
        const practice = session?.practice;
        // An older API (no `practice` field), or it has a host (or is cancelled / already started) → the usual card.
        if (practice === undefined || !HostSlots.isOpenSlot(session)) return null;

        const card = (name, headline, line, showInvite = false) => ({ case: name, headline, line, showInvite });

        if (!practice?.attendingCount) {
            // It already has its topic, or people are coming but `practice` can't say who
            // (a session with no language): "bring a topic, be the first" would be wrong.
            const taken = Number(session.maxParticipants) - Number(session.seatsLeft);
            if (HostSlots.hasRealTopic(session) || taken > 0 || session.myStatus === "booked") return null;
            return card("4", tr("pcStartTitle"), tr("pcStartLine"));
        }

        const language = languageName(session);
        const goodTitle = tr("pcGoodTitle", { language });
        const speaks = practice.viewerRole === "fluent";

        if (session.myStatus === "booked") return card("1", tr("pcInTitle"), tr("pcInLine", { language }), true);

        if (practice.learnerCount > 0) {
            const names = learnerNames(practice), many = practice.learnerCount > 1;
            if (practice.viewerRole === "learning") return card("2A", tr("pcWithTitle", { language, names }), tr(many ? "pcAllLearning" : "pcBothLearning"));
            if (speaks) return card("2B", tr("pcHelpTitle", { language, names }), tr(many ? "pcHelpLineMany" : "pcHelpLine"));
            return card("2C", goodTitle, goingLine(session));
        }
        return speaks
            ? card("3A", goodTitle, tr("pcNoLearners", { language }), true)
            : card("3B", goodTitle, goingLine(session));
    }

    /* ---------------- small pieces ---------------- */

    // "9:00 PM": the viewer's time online, the city's in person.
    const startTime = session => HostSlots.timeText(HostSlots.startOf(session), HostSlots.zoneFor(session));

    function el(tag, cls, text) {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text != null) node.textContent = text;
        return node;
    }

    // Round photo with the first letter underneath, which shows when there's no photo or it fails.
    function face(name, pic, [bg, fg]) {
        const node = el("span", "pc-face");
        node.setAttribute("aria-hidden", "true");
        node.style.background = bg;
        node.style.color = fg;
        node.appendChild(el("span", "", (Array.from(String(name || "").trim())[0] || "?").toUpperCase()));
        if (pic) addPhoto(node, pic);
        return node;
    }

    function addPhoto(node, pic) {
        const img = el("img");
        img.alt = "";
        img.onerror = () => img.remove();
        img.src = pic;
        node.appendChild(img);
    }

    // Each person keeps their colour, unless someone beside them already has it.
    function faces(people) {
        const used = new Set();
        return people.map(p => {
            let i = Array.from(String(p._id)).reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 0) % TONES.length;
            while (used.has(i) && used.size < TONES.length) i = (i + 1) % TONES.length;
            used.add(i);
            return face(p.displayName, p.profilePic, TONES[i]);
        });
    }

    function photoLinks(people) {
        const wrap = el("div", "pc-photos");
        faces(people).forEach((node, i) => {
            const link = el("a", "pc-photo");
            link.href = `view-profile.html?userId=${encodeURIComponent(people[i]._id)}`;
            link.setAttribute("aria-label", tr("chSeeProfile", { name: people[i].displayName }));
            link.appendChild(node);
            wrap.appendChild(link);
        });
        return wrap;
    }

    /* ---------------- the card ---------------- */

    // The flag, language and level of each session language, as in the design.
    function languagePills(session) {
        return groupLanguageLevels(session.languages).map(group => {
            const pill = el("span", "pc-pill");
            pill.innerHTML = HostSlots.flagHtml(group.code);
            pill.appendChild(el("strong", "", translatedLangLabel(group.code, findMeta(session.options?.languages, group.code)?.label || group.code)));
            const level = levelRangeLabel(group.levels, session.options);
            if (level) pill.appendChild(el("span", "pc-level", level));
            return pill;
        });
    }

    function renderCard(card, session, { isOnline, viewer }) {
        const info = getPracticeCard(session);
        const hasTopic = HostSlots.hasRealTopic(session);
        card.className = "card card--practice";
        card.textContent = "";

        const people = session.practice?.people || [];
        const top = el("div", people.length > 1 ? "pc-top pc-top--many" : "pc-top");
        if (people.length) top.appendChild(photoLinks(people));
        else if (info.case === "4") {
            const chat = el("span", "pc-face pc-face--chat");
            chat.setAttribute("aria-hidden", "true");
            chat.innerHTML = CHAT_ICON;
            top.appendChild(chat);
        }
        const words = el("div", "pc-words");
        words.append(el("h3", "pc-headline", info.headline), el("p", "pc-line", info.line));
        top.appendChild(words);
        card.appendChild(top);

        if (info.showInvite) {
            const invite = el("button", "pc-invite");
            invite.type = "button";
            invite.innerHTML = INVITE_ICON;
            invite.appendChild(el("span", "", tr("pcInvite")));
            invite.addEventListener("click", () => inviteFriend(session, info.case));
            card.appendChild(invite);
        }

        const facts = el("div", "pc-facts");
        // A session that already has its topic keeps showing it.
        if (hasTopic) {
            const topic = el("div", "pc-topic");
            topic.appendChild(el("strong", "", session.title));
            if (window.OpenToAll) topic.insertAdjacentHTML("beforeend", OpenToAll.tagHtml(session));
            const cost = formatEventCost(session.cost);
            if (cost) topic.appendChild(el("span", "pc-cost", cost.label));
            facts.appendChild(topic);
        }
        facts.append(...languagePills(session));
        facts.appendChild(el("span", "pc-when", `${Utils.formatDate(session.date)} · ${startTime(session)} (${Utils.sessionZoneName(session)})`));
        const place = isOnline
            ? `${tr("tabOnline")} · ${HostSlots.platformLabel(session.online, session.options) || "Tencent"}`
            : session.location;
        if (place) facts.appendChild(el("span", "pc-place", place));
        card.appendChild(facts);

        const foot = el("div", "pc-foot");
        const note = el("p", "pc-note");
        note.append(el("span", "", tr("pcNoHost")));
        if (!hasTopic) note.append(" ", el("span", "", tr("pcPickTopic")));
        const actions = el("div", "pc-actions");
        const host = el("a", "hs-host-btn", HostSlots.COPY.hostThis);
        host.href = HostSlots.claimUrl(session.id);
        actions.appendChild(host);
        actions.insertAdjacentHTML("beforeend", renderSessionActionHtml(session, viewer)); // the normal booking button
        foot.append(note, actions);
        card.appendChild(foot);
    }

    /* ---------------- Invite a friend ---------------- */

    function inviteText(session, name) {
        return tr(name === "1" ? "pcInviteJoining" : "pcInviteOpen", {
            language: languageName(session),
            day: Utils.formatDate(session.date),
            // Online: friends may be in another time zone, so say whose time it is.
            time: session.online || session.type === "online" ? `${startTime(session)} (${Utils.sessionZoneName(session)})` : startTime(session),
            url: new URL(`event-detail.html?sessionId=${encodeURIComponent(session.id)}`, location.href).href
        });
    }

    async function inviteFriend(session, name) {
        const text = inviteText(session, name);
        if (navigator.share) {
            try {
                await navigator.share({ text });
                return;
            } catch (err) {
                if (err?.name === "AbortError") return; // closed the share sheet
                // Other errors: copy it instead.
            }
        }
        try {
            await navigator.clipboard.writeText(text);
        } catch (err) {
            // No clipboard permission / older browser.
            const tmp = el("textarea");
            tmp.value = text;
            tmp.setAttribute("readonly", "");
            tmp.style.cssText = "position:fixed;opacity:0";
            document.body.appendChild(tmp);
            tmp.select();
            document.execCommand("copy");
            tmp.remove();
        }
        toast(tr("hsInviteCopied"));
    }

    let toastTimer = null;
    function toast(message) {
        let node = document.getElementById("pcToast");
        if (!node) {
            node = el("div", "pc-toast");
            node.id = "pcToast";
            node.setAttribute("role", "status");
            document.body.appendChild(node);
        }
        node.textContent = message;
        node.classList.add("is-on");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => node.classList.remove("is-on"), 2200);
    }

    /* ---------------- event page: top of "People you'll meet" ---------------- */

    function renderHeading(node, session) {
        const info = getPracticeCard(session);
        node.hidden = !info;
        node.textContent = "";
        if (info) node.append(el("h3", "pc-headline", info.headline), el("p", "pc-line", info.line));
    }

    /* ---------------- "You're booked!" sheet ---------------- */

    // Joining turns every case into 1, so booking.js asks before it books.
    // → { title, line, learners }, or null when there's no box to show.
    function beforeBooking(sessionId) {
        // The home page keeps `sessions`, the event page `s`.
        const list = typeof sessions !== "undefined" && Array.isArray(sessions) ? sessions
            : typeof s !== "undefined" && s ? [s] : [];
        const session = list.find(x => x?.id === sessionId);
        const name = getPracticeCard(session)?.case;
        if (name !== "2A" && name !== "2B") return null;
        const vars = { language: languageName(session), names: learnerNames(session.practice) };
        return {
            title: tr(name === "2A" ? "pcBoxWithTitle" : "pcBoxHelpTitle", vars),
            line: tr(name === "2A" ? "pcBoxWithLine" : "pcBoxHelpLine"),
            learners: session.practice.people.filter(p => p.isLearner)
        };
    }

    function bookedBox(before) {
        const box = el("div", "pc-booked");
        const row = el("div", "pc-photos");
        const you = el("span", "pc-face pc-face--you");
        you.setAttribute("aria-hidden", "true");
        you.appendChild(el("span", "", tr("pcYou")));
        row.append(...faces(before.learners), you);
        box.append(row, el("h3", "pc-headline", before.title), el("p", "pc-line", before.line));
        viewerPhoto().then(pic => { if (pic) addPhoto(you, pic); });
        return box;
    }

    async function viewerPhoto() {
        const userId = localStorage.getItem("userId");
        if (!userId) return null;
        try {
            const { BASE_URL, API_KEY } = window.CONFIG;
            const res = await fetch(`${BASE_URL}/users/${encodeURIComponent(userId)}/profile`, { headers: { "X-API-KEY": API_KEY } });
            return res.ok ? (await res.json())?.data?.profilePic || null : null;
        } catch (err) {
            console.error("Failed to load your photo:", err);
            return null;
        }
    }

    window.getPracticeCard = getPracticeCard;
    window.PracticeCard = { getPracticeCard, renderCard, renderHeading, beforeBooking, bookedBox };
})();
