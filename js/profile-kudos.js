/**
 * profile-kudos.js: "Kudos · 26" chips on a profile (view-profile.html).
 *
 *   ProfileKudos.mount(el, { userId, name, isOwn })
 *
 * GET /users/:id/kudos-summary?userId=<viewer> →
 *   { total, items: [{ key, label, count }] (count > 0, highest first), notesCount (owner only, else null) }
 *
 * Public: labels and counts. Who sent them and the notes never show here;
 * the owner gets a link to read them on Past Sessions. Any failure hides the
 * section and leaves the rest of the profile alone.
 */
(function () {
    const KUDOS_ICONS = {
        great_questions: "M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12zM10 9.5a2 2 0 1 1 3 1.7c-.7.4-1 .9-1 1.6M12 15.5v.01",
        great_listener: "M7 10a5 5 0 0 1 10 0c0 3-3 4-3 7a3 3 0 0 1-6 0M10 10a2 2 0 0 1 4 0",
        thoughtful: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z",
        warm_friendly: "M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
        made_me_laugh: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M8.5 14a4 4 0 0 0 7 0M9 9.5v.01M15 9.5v.01",
        patient: "M7 3h10M7 21h10M8 3v3l4 6-4 6v3M16 3v3l-4 6 4 6v3",
        great_explainer: "M3 4h18M5 4v10h14V4M12 14v3M9 21l3-4 3 4"
    };
    const LOCK = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`;

    function tr(key, en, vars) {
        let s = typeof t === "function" ? t(key) : "";
        if (!s || s === key) s = en;
        return String(s).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? vars[k] : m));
    }

    function esc(v) {
        return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    function icon(key) {
        const d = KUDOS_ICONS[key];
        if (!d) return ""; // unknown key: the chip just has no icon
        return `<svg class="pk-ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;
    }

    function label(item) {
        return window.ReflectLabels ? ReflectLabels.kudos(item.key, item.label) : item.label;
    }

    function html(data, { name, isOwn }) {
        const total = data.total || 0;
        const items = (data.items || []).filter(i => i.count > 0);
        const top = items.length ? Math.max(...items.map(i => i.count)) : 0;
        const first = (name || "").trim().split(/\s+/)[0] || name || "";
        const heading = `<h3 class="pk-h" id="pkTitle">${esc(tr("pkTitle", "Kudos"))}${total ? `<span class="pk-total"> · ${total}</span>` : ""}</h3>`;

        const n = isOwn ? data.notesCount || 0 : 0;
        const notes = n > 0
            ? `<a class="pk-notes" href="past-sessions.html#kudos">${LOCK}<span>${esc(n === 1 ? tr("pkNotes1", "Read your 1 note · only you see it") : tr("pkNotes", "Read your {n} notes · only you see these", { n }))}</span></a>`
            : "";

        // Notes without tags aren't counted: the owner still gets the link to them.
        if (!total && notes) return `${heading}${notes}`;
        if (!total) {
            return `${heading}<p class="pk-sub">${esc(tr("pkEmpty", "No kudos yet. People from your sessions can send you kudos after each session."))}</p>`;
        }

        const sub = isOwn
            ? tr("pkSubOwn", "What people say after sessions with you")
            : tr("pkSubOther", "What people say after sessions with {name}", { name: first });
        const chips = items.map(i => {
            const count = i.count === 1 ? tr("pkPerson", "1 person") : tr("pkPeople", "{n} people", { n: i.count });
            return `<li class="pk-chip${i.count === top ? " pk-top" : ""}">${icon(i.key)}<span class="pk-label">${esc(label(i))}</span><span class="pk-count" aria-label="${esc(count)}">${i.count}</span></li>`;
        }).join("");
        return `${heading}<p class="pk-sub">${esc(sub)}</p><ul class="pk-chips">${chips}</ul>${notes}`;
    }

    async function mount(el, { userId, name, isOwn } = {}) {
        if (!el || !userId) return;
        el.hidden = true;
        const { BASE_URL, API_KEY } = window.CONFIG;
        const viewer = localStorage.getItem("userId");
        const url = `${BASE_URL}/users/${encodeURIComponent(userId)}/kudos-summary${viewer ? `?userId=${encodeURIComponent(viewer)}` : ""}`;
        try {
            const res = await fetch(url, { headers: { "X-API-KEY": API_KEY } });
            if (!res.ok) throw new Error(`kudos-summary ${res.status}`);
            const data = (await res.json())?.data || {};
            if (!data.total && !isOwn) return; // visitors: nothing to show, no empty section
            el.innerHTML = `<section class="pk" aria-labelledby="pkTitle">${html(data, { name, isOwn })}</section>`;
            el.hidden = false;
        } catch (err) {
            console.error(err); // never blocks the rest of the profile
        }
    }

    window.ProfileKudos = { mount, KUDOS_ICONS };
})();
