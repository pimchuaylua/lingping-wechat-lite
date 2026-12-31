/**
 * feed-interactions.js
 * Reactions and replies on Feed posts (Phase 1), shared by the Feed tab
 * (js/feed.js) and the post detail page (js/feed-detail.js).
 *
 *   FeedInteractions.REACTIONS               the 5 types, in order (one place)
 *   FeedInteractions.reactionSummary(post)   "You, Mai and 13 others" (pure, tested)
 *   FeedInteractions.topReactions(counts)    up to 2 keys, highest first, ties in REACTIONS order
 *   FeedInteractions.mountCard(cardEl, post, { mode, onReply, onRepliesLink })
 *       fills the card's [data-fi-summary] / [data-fi-actions] / [data-fi-preview] slots
 *       and wires the Like/react button (tap opens the reaction picker),
 *       Reply and Share.
 *   FeedInteractions.replyEl(reply, opts)    one reply bubble (text via textContent only)
 *   FeedInteractions.openReactorsSheet(post, trigger)  "who reacted" sheet (tap the summary)
 *   FeedInteractions.api                     getReplies / postReply (+ reactions, used internally)
 *   FeedInteractions.editLinkHtml(post)      pencil link to the edit page, only on the viewer's own posts
 *   FeedInteractions.toast(text) / goToLogin()
 *
 * Backend (no JWT yet: userId goes in the query on GET/DELETE, in the body on PUT/POST):
 *   PUT    /learnings/:id/reaction { userId, type }  → { myReaction, reactionCounts, reactionTotal }
 *   DELETE /learnings/:id/reaction?userId=           → same, myReaction null
 *   GET    /learnings/:id/reactions?type=&limit=&cursor= → { items:[{user,type,createdAt}], nextCursor, reactionCounts?, reactionTotal? }
 *   GET    /learnings/:id/replies?limit=&cursor=&parentReplyId=
 *   POST   /learnings/:id/replies { userId, text, parentReplyId } → 201 + the reply
 * Errors: { status:false, result:{ error: CODE } }; 401 LOGIN_REQUIRED.
 */
(function () {
    // Stroke icons (viewBox 0 0 24 24).
    const ICON_PATHS = {
        heart: "M12 21s-7.5-4.6-9.3-9.5C1.4 7.9 3.8 4.5 7.3 4.5c2 0 3.5 1 4.7 2.6 1.2-1.6 2.7-2.6 4.7-2.6 3.5 0 5.9 3.4 4.6 7-1.8 4.9-9.3 9.5-9.3 9.5z",
        bulb: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3z",
        sparkle: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18.5 15.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z",
        thought: "M7.5 15.5a3.8 3.8 0 0 1-.6-7.5 5 5 0 0 1 9.4-1.2 4.4 4.4 0 0 1 .7 8.7zM8 19h.01M5 21.5h.01",
        search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20.5 20.5l-4.5-4.5",
        reply: "M20 12a8 8 0 0 1-11.7 7.1L4 20l1-4.1A8 8 0 1 1 20 12z",
        send: "M5 12h14M13 6l6 6-6 6",
        pencil: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
        share: "M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13"
    };

    // The 5 reactions, in order. Labels come from translations.js (frNice …).
    const REACTIONS = [
        { key: "nice", labelKey: "frNice", label: "Nice!", color: "#B45F17", icon: "heart", fill: true },
        { key: "learned", labelKey: "frLearned", label: "Learned", color: "#1F6FB2", icon: "bulb" },
        { key: "wow", labelKey: "frWow", label: "Wow", color: "#7A4FC2", icon: "sparkle" },
        { key: "thoughtful", labelKey: "frThoughtful", label: "Thoughtful", color: "#0F6F6D", icon: "thought" },
        { key: "curious", labelKey: "frCurious", label: "Curious", color: "#8A6A00", icon: "search" }
    ];
    const byKey = Object.fromEntries(REACTIONS.map(r => [r.key, r]));

    /* ---------------- small helpers ---------------- */

    function tr(key, fallback, vars) {
        let text = fallback;
        if (typeof window.t === "function") {
            const v = window.t(key);
            if (v && v !== key) text = v;
        }
        return vars ? String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : text;
    }
    const reactionLabel = r => tr(r.labelKey, r.label);

    const esc = v => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

    function svg(name, { size = 20, stroke = 1.9, fill = "none", color = "currentColor" } = {}) {
        return `<svg aria-hidden="true" focusable="false" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill}" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"><path d="${ICON_PATHS[name]}"/></svg>`;
    }

    // White icon in a coloured circle (summary + picker).
    function reactionCircle(r, size, iconSize) {
        return `<span class="fi-rcircle" style="width:${size}px;height:${size}px;background:${r.color}">${svg(r.icon, { size: iconSize, stroke: 2, fill: r.fill ? "#fff" : "none", color: "#fff" })}</span>`;
    }

    function relativeTime(iso) {
        const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
        if (diffSec < 60) return tr("frNow", "now");
        const m = Math.floor(diffSec / 60);
        if (m < 60) return `${m}m`;
        const h = Math.floor(m / 60);
        if (h < 24) return `${h}h`;
        const d = Math.floor(h / 24);
        if (d < 7) return `${d}d`;
        return `${Math.floor(d / 7)}w`;
    }

    // Initial on a colour picked by hashing the user id (same palette as the co-host picker).
    const AVATAR_COLORS = [["#f7d9b5", "#7a4a12"], ["#cfe2f7", "#1d4f86"], ["#d8edd5", "#2e6b33"], ["#f6dcc0", "#6b3f0f"], ["#e6dcf7", "#4b3a86"], ["#f7d0d6", "#8a2b3c"]];
    function avatarEl(user, size) {
        const wrap = document.createElement("span");
        wrap.className = "fi-avatar";
        wrap.style.width = wrap.style.height = `${size}px`;
        wrap.setAttribute("aria-hidden", "true");
        let h = 0;
        for (const ch of String(user?._id || user?.displayName || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
        const [bg, ink] = AVATAR_COLORS[h % AVATAR_COLORS.length];
        wrap.style.background = bg;
        wrap.style.color = ink;
        wrap.style.fontSize = `${Math.round(size * 0.42)}px`;
        wrap.textContent = (Array.from(String(user?.displayName || "?").trim())[0] || "?").toUpperCase();
        if (user?.profilePic) {
            const img = document.createElement("img");
            img.src = user.profilePic;
            img.alt = "";
            img.loading = "lazy";
            img.onerror = () => img.remove(); // falls back to the initial underneath
            wrap.appendChild(img);
        }
        return wrap;
    }

    let toastEl = null, toastTimer = null;
    function toast(text) {
        if (!toastEl) {
            toastEl = document.createElement("div");
            toastEl.className = "feed-toast";
            toastEl.setAttribute("role", "status");
            document.body.appendChild(toastEl);
        }
        toastEl.textContent = text;
        requestAnimationFrame(() => toastEl.classList.add("show"));
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2400);
    }

    const userId = () => localStorage.getItem("userId") || "";
    function goToLogin() {
        location.href = `login.html?returnUrl=${encodeURIComponent(location.href)}`;
    }

    /* ---------------- API ---------------- */

    class ApiError extends Error {
        constructor(status, code, message) { super(message || code || `HTTP ${status}`); this.status = status; this.code = code; }
    }

    async function call(method, path, { query, body } = {}) {
        const { BASE_URL, API_KEY } = window.CONFIG;
        const qs = query ? "?" + new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== "")) : "";
        const res = await fetch(`${BASE_URL}${path}${qs}`, {
            method,
            headers: { "X-API-KEY": API_KEY, ...(body ? { "Content-Type": "application/json" } : {}) },
            body: body ? JSON.stringify(body) : undefined
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || json.status === false) {
            throw new ApiError(res.status, json?.result?.error || json?.code, json?.message);
        }
        return json.data;
    }

    const api = {
        setReaction: (id, type) => call("PUT", `/learnings/${encodeURIComponent(id)}/reaction`, { body: { userId: userId(), type } }),
        removeReaction: id => call("DELETE", `/learnings/${encodeURIComponent(id)}/reaction`, { query: { userId: userId() } }),
        getReactions: (id, { type, limit = 30, cursor } = {}) =>
            call("GET", `/learnings/${encodeURIComponent(id)}/reactions`, { query: { type, limit, cursor } }),
        getReplies: (id, { limit = 20, cursor, parentReplyId } = {}) =>
            call("GET", `/learnings/${encodeURIComponent(id)}/replies`, { query: { limit, cursor, parentReplyId, userId: userId() } }),
        postReply: (id, text, parentReplyId) =>
            call("POST", `/learnings/${encodeURIComponent(id)}/replies`, { body: { userId: userId(), text, ...(parentReplyId ? { parentReplyId } : {}) } }),
        ApiError
    };

    /* ---------------- reaction maths ---------------- */

    function normalize(post) {
        const counts = {};
        REACTIONS.forEach(r => { counts[r.key] = Math.max(0, Number(post.reactionCounts?.[r.key]) || 0); });
        post.reactionCounts = counts;
        post.reactionTotal = Math.max(0, Number(post.reactionTotal) || 0);
        post.myReaction = byKey[post.myReaction] ? post.myReaction : null;
        post.replyCount = Math.max(0, Number(post.replyCount) || 0);
        post.previewReplies = Array.isArray(post.previewReplies) ? post.previewReplies : [];
        post.topReactions = topReactions(counts);
        return post;
    }

    // Up to 2 keys with count > 0, highest first; ties keep REACTIONS order.
    function topReactions(counts) {
        return REACTIONS
            .map((r, i) => ({ key: r.key, n: Number(counts?.[r.key]) || 0, i }))
            .filter(x => x.n > 0)
            .sort((a, b) => b.n - a.n || a.i - b.i)
            .slice(0, 2)
            .map(x => x.key);
    }

    // The line next to the reaction icons.
    //   reacted:     "You, Mai and 13 others" / "You and Mai" / "You"
    //   not reacted: "Mai and 13 others" / "Mai"
    function reactionSummary(post) {
        const total = Math.max(0, Number(post?.reactionTotal) || 0);
        if (!total) return "";
        const name = post.reactionPreviewName;
        const mine = !!post.myReaction;
        const others = n => tr(n === 1 ? "frOtherOne" : "frOthers", n === 1 ? "1 other" : "{n} others", { n });
        if (mine) {
            if (total === 1) return tr("frYou", "You");
            if (!name) return tr("frYouAndRest", "You and {rest}", { rest: others(total - 1) });
            if (total === 2) return tr("frYouAndName", "You and {name}", { name });
            return tr("frYouNameRest", "You, {name} and {rest}", { name, rest: others(total - 2) });
        }
        if (!name) return tr(total === 1 ? "frPeopleOne" : "frPeople", total === 1 ? "1 person" : "{n} people", { n: total });
        if (total === 1) return name;
        return tr("frNameAndRest", "{name} and {rest}", { name, rest: others(total - 1) });
    }

    /* ---------------- card parts ---------------- */

    function summaryHtml(post) {
        if (!post.reactionTotal && !post.replyCount) return "";
        // Tapping the icons + names opens "who reacted".
        const left = post.reactionTotal
            ? `<button type="button" class="fi-summary-left" data-fi-reactors aria-haspopup="dialog"
                    aria-label="${esc(tr("frSeeReactions", "See who reacted"))}: ${esc(reactionSummary(post))}">
                    <span class="fi-stack" aria-hidden="true">${post.topReactions.map(k => reactionCircle(byKey[k], 20, 12)).join("")}</span>
                    <span class="fi-summary-text">${esc(reactionSummary(post))}</span>
               </button>`
            : `<span></span>`;
        const right = post.replyCount
            ? `<a class="fi-replies-link" href="${detailUrl(post)}" data-fi-replies>${esc(tr(post.replyCount === 1 ? "frReplyOne" : "frReplies", post.replyCount === 1 ? "1 reply" : "{n} replies", { n: post.replyCount }))}</a>`
            : "";
        return `<div class="fi-summary">${left}${right}</div>`;
    }

    function actionsHtml(post) {
        const r = post.myReaction ? byKey[post.myReaction] : null;
        const reactBtn = r
            ? `<button type="button" class="fi-action fi-react" data-fi-react aria-pressed="true" aria-haspopup="true" style="color:${r.color}">${svg(r.icon, { fill: r.fill ? r.color : "none", color: r.color, stroke: 2 })}<span>${esc(reactionLabel(r))}</span></button>`
            : `<button type="button" class="fi-action fi-react" data-fi-react aria-pressed="false" aria-haspopup="true">${svg("heart", { color: "#555" })}<span>${esc(tr("frLike", "Like"))}</span></button>`;
        return `<div class="fi-actions">
            ${reactBtn}
            <button type="button" class="fi-action" data-fi-reply>${svg("reply")}<span>${esc(tr("frReply", "Reply"))}</span></button>
            <button type="button" class="fi-action" data-fi-share>${svg("share")}<span>${esc(tr("share", "Share"))}</span></button>
        </div>`;
    }

    function detailUrl(post, extra = {}) {
        const q = new URLSearchParams({ postId: post._id, ...extra });
        return `feed-detail.html?${q}`;
    }

    // One reply: avatar + grey bubble (name, Author tag, text) + time and "Reply".
    // Text always goes in via textContent.
    function replyEl(reply, { size = 32, clamp = false, onReply, child = false } = {}) {
        const row = document.createElement("div");
        row.className = `fi-reply${child ? " fi-reply--child" : ""}`;
        row.dataset.replyId = reply._id;
        row.appendChild(avatarEl(reply.user, size));

        const main = document.createElement("div");
        main.className = "fi-reply-main";
        const bubble = document.createElement("div");
        bubble.className = "fi-bubble";
        const name = document.createElement("div");
        name.className = "fi-bubble-name";
        name.textContent = reply.user?.displayName || tr("frMember", "Lingping member");
        if (reply.isAuthor) {
            const tag = document.createElement("span");
            tag.className = "fi-author-tag";
            tag.textContent = tr("frAuthor", "Author");
            name.appendChild(tag);
        }
        const text = document.createElement("div");
        text.className = `fi-bubble-text${clamp ? " fi-clamp" : ""}`;
        if (reply.replyTo?.displayName) {
            const at = document.createElement("span");
            at.className = "fi-at";
            at.textContent = `@${reply.replyTo.displayName} `;
            text.appendChild(at);
        }
        text.appendChild(document.createTextNode(reply.text || ""));
        bubble.append(name, text);

        const meta = document.createElement("div");
        meta.className = "fi-reply-meta";
        const time = document.createElement("span");
        time.textContent = relativeTime(reply.createdAt);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "fi-reply-btn";
        btn.textContent = tr("frReply", "Reply");
        btn.addEventListener("click", e => { e.stopPropagation(); onReply && onReply(reply); });
        meta.append(time, btn);

        main.append(bubble, meta);
        row.appendChild(main);
        return row;
    }

    /* ---------------- optimistic reactions ---------------- */

    const requestSeq = new Map(); // postId → latest request number

    async function applyReaction(post, type, rerender) {
        if (!userId()) return goToLogin();
        const before = JSON.parse(JSON.stringify({ myReaction: post.myReaction, reactionCounts: post.reactionCounts, reactionTotal: post.reactionTotal }));
        const prev = post.myReaction;
        const next = type && type !== prev ? type : null; // same type again = remove

        if (prev) post.reactionCounts[prev] = Math.max(0, post.reactionCounts[prev] - 1);
        if (next) post.reactionCounts[next] += 1;
        post.reactionTotal = Math.max(0, post.reactionTotal + (next ? 1 : 0) - (prev ? 1 : 0));
        post.myReaction = next;
        post.topReactions = topReactions(post.reactionCounts);
        rerender();

        const seq = (requestSeq.get(post._id) || 0) + 1;
        requestSeq.set(post._id, seq);
        try {
            const data = next ? await api.setReaction(post._id, next) : await api.removeReaction(post._id);
            if (requestSeq.get(post._id) !== seq) return; // a newer tap is in flight
            Object.assign(post, { myReaction: data.myReaction ?? null, reactionCounts: data.reactionCounts, reactionTotal: data.reactionTotal });
            normalize(post);
            rerender();
        } catch (err) {
            if (requestSeq.get(post._id) !== seq) return;
            if (err.status === 401) return goToLogin();
            Object.assign(post, before);
            normalize(post);
            rerender();
            toast(tr("frSaveError", "Couldn't save. Try again."));
        }
    }

    /* ---------------- reaction picker ---------------- */

    let picker = null; // { el, trigger, close }

    function closePicker(returnFocus = true) {
        if (!picker) return;
        const { el, trigger, cleanup } = picker;
        picker = null;
        cleanup();
        el.remove();
        trigger?.setAttribute("aria-expanded", "false");
        if (returnFocus && trigger && document.contains(trigger)) trigger.focus();
    }

    function openPicker(trigger, cardEl, post, rerender) {
        closePicker(false);
        const el = document.createElement("div");
        el.className = "fi-picker";
        el.setAttribute("role", "menu");
        el.setAttribute("aria-label", tr("frChooseReaction", "Choose a reaction"));
        el.innerHTML = REACTIONS.map(r => `
            <button type="button" class="fi-pick${post.myReaction === r.key ? " is-current" : ""}" role="menuitemradio"
                aria-checked="${post.myReaction === r.key}" aria-label="${esc(reactionLabel(r))}" data-key="${r.key}">
                ${reactionCircle(r, 36, 20)}<span class="fi-pick-label">${esc(reactionLabel(r))}</span>
            </button>`).join("");
        document.body.appendChild(el);

        // Just above the button, kept inside the card's left/right edges.
        const b = trigger.getBoundingClientRect();
        const c = (cardEl || trigger).getBoundingClientRect();
        const w = el.offsetWidth, h = el.offsetHeight;
        let left = b.left + b.width / 2 - w / 2;
        left = Math.max(c.left + 4, Math.min(left, c.right - w - 4));
        left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
        let top = b.top - h - 8;
        if (top < 8) top = b.bottom + 8;
        el.style.left = `${left + window.scrollX}px`;
        el.style.top = `${top + window.scrollY}px`;

        const onPick = e => {
            const btn = e.target.closest("[data-key]");
            if (!btn) return;
            e.stopPropagation();
            const key = btn.dataset.key;
            closePicker();
            applyReaction(post, key, rerender);
        };
        // Taps on the button itself are handled by its click (which closes the picker).
        const onOutside = e => { if (!el.contains(e.target) && !trigger.contains(e.target)) closePicker(false); };
        const onKey = e => {
            if (e.key === "Escape") { e.preventDefault(); closePicker(); return; }
            const items = [...el.querySelectorAll("[data-key]")];
            const i = items.indexOf(document.activeElement);
            if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
            if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
            if (e.key === "Tab") { e.preventDefault(); closePicker(); }
        };
        const onScroll = () => closePicker(false);
        el.addEventListener("click", onPick);
        setTimeout(() => document.addEventListener("pointerdown", onOutside, true), 0);
        document.addEventListener("keydown", onKey, true);
        window.addEventListener("scroll", onScroll, { passive: true, once: true });

        trigger.setAttribute("aria-expanded", "true");
        picker = {
            el, trigger,
            cleanup() {
                document.removeEventListener("pointerdown", onOutside, true);
                document.removeEventListener("keydown", onKey, true);
                window.removeEventListener("scroll", onScroll);
            }
        };
        (el.querySelector(".is-current") || el.querySelector("[data-key]")).focus({ preventScroll: true });
    }

    // Tap (or Enter / Space) opens the picker: pick a reaction to set it, pick your
    // current one again to remove it. Logged out → login.
    function bindReactButton(btn, cardEl, post, rerender) {
        btn.addEventListener("click", e => {
            e.stopPropagation();
            if (!userId()) return goToLogin();
            if (picker && picker.trigger === btn) return closePicker(); // tap again closes it
            openPicker(btn, cardEl, post, rerender);
        });
        btn.addEventListener("contextmenu", e => e.preventDefault());
    }

    /* ---------------- "Who reacted" sheet ---------------- */

    // Bottom sheet: tabs "All 14 · Nice! 6 · …", then people newest first (photo with a
    // small reaction badge, name → profile). More load as you scroll. Esc / outside / ✕ close.
    let sheet = null;

    function closeReactorsSheet() {
        if (!sheet) return;
        const { overlay, trigger, cleanup } = sheet;
        sheet = null;
        cleanup();
        overlay.remove();
        document.body.classList.remove("fi-sheet-open");
        if (trigger && document.contains(trigger)) trigger.focus();
    }

    function openReactorsSheet(post, trigger, rerenderCard) {
        closePicker(false);
        closeReactorsSheet();
        const overlay = document.createElement("div");
        overlay.className = "fi-sheet-overlay";
        overlay.innerHTML = `
            <div class="fi-sheet" role="dialog" aria-modal="true" aria-labelledby="fiSheetTitle" tabindex="-1">
                <div class="fi-sheet-grab" aria-hidden="true"></div>
                <div class="fi-sheet-head">
                    <h2 class="fi-sheet-title" id="fiSheetTitle">${esc(tr("frReactionsTitle", "Reactions"))}</h2>
                    <button type="button" class="fi-sheet-close" aria-label="${esc(tr("hsClose", "Close"))}"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
                </div>
                <div class="fi-tabs" role="tablist" aria-label="${esc(tr("frReactionsTitle", "Reactions"))}"></div>
                <div class="fi-sheet-list" role="tabpanel" aria-live="polite"></div>
            </div>`;
        document.body.appendChild(overlay);
        document.body.classList.add("fi-sheet-open");
        const panel = overlay.querySelector(".fi-sheet");
        const tabsEl = overlay.querySelector(".fi-tabs");
        const listEl = overlay.querySelector(".fi-sheet-list");

        // Per tab: loaded people, cursor, done, busy.
        const tabs = new Map();
        let counts = { ...post.reactionCounts };
        let total = post.reactionTotal;
        let active = "all";

        function renderTabs() {
            const entries = [["all", tr("frAllTab", "All {n}", { n: total })],
                ...REACTIONS.filter(r => counts[r.key] > 0).map(r => [r.key, `${reactionLabel(r)} ${counts[r.key]}`])];
            tabsEl.innerHTML = entries.map(([key, label]) =>
                `<button type="button" role="tab" class="fi-tab" data-tab="${key}" aria-selected="${key === active}" tabindex="${key === active ? 0 : -1}">${esc(label)}</button>`).join("");
        }

        function rowEl(item) {
            const r = byKey[item.type];
            const a = document.createElement("a");
            a.className = "fi-person";
            a.href = `view-profile.html?userId=${encodeURIComponent(item.user?._id || "")}`;
            const av = document.createElement("span");
            av.className = "fi-person-ava";
            av.appendChild(avatarEl(item.user, 40));
            if (r) av.insertAdjacentHTML("beforeend", `<span class="fi-person-badge" style="background:${r.color}" title="${esc(reactionLabel(r))}">${svg(r.icon, { size: 10, stroke: 2.4, fill: r.fill ? "#fff" : "none", color: "#fff" })}</span>`);
            const name = document.createElement("span");
            name.className = "fi-person-name";
            name.textContent = item.user?.displayName || tr("frMember", "Lingping member");
            a.append(av, name);
            if (r) {
                const sr = document.createElement("span");
                sr.className = "fi-sr";
                sr.textContent = `, ${reactionLabel(r)}`;
                a.appendChild(sr);
            }
            return a;
        }

        function renderList() {
            const st = tabs.get(active);
            listEl.innerHTML = "";
            st.items.forEach(item => listEl.appendChild(rowEl(item)));
            if (st.error) {
                const box = document.createElement("div");
                box.className = "fi-sheet-status";
                box.innerHTML = `<p>${esc(tr("frReactorsError", "Couldn't load reactions."))}</p><button type="button" class="fi-load-more">${esc(tr("hsTryAgain", "Try again"))}</button>`;
                box.querySelector("button").addEventListener("click", () => { st.error = false; loadMore(); });
                listEl.appendChild(box);
            } else if (st.busy) {
                listEl.insertAdjacentHTML("beforeend", `<p class="fi-sheet-status">${esc(tr("hsLoading", "Loading…"))}</p>`);
            } else if (st.done && !st.items.length) {
                listEl.insertAdjacentHTML("beforeend", `<p class="fi-sheet-status">${esc(tr("ppNoReactions", "No reactions yet"))}</p>`);
            }
        }

        async function loadMore() {
            const key = active;
            const st = tabs.get(key);
            if (st.busy || st.done || st.error) return;
            st.busy = true;
            renderList();
            try {
                const data = await api.getReactions(post._id, { type: key === "all" ? undefined : key, cursor: st.cursor || undefined });
                st.items.push(...(data.items || []));
                st.cursor = data.nextCursor || null;
                st.done = !st.cursor;
                if (data.reactionCounts) {
                    // Fresh numbers for the tabs, and the card behind if they moved.
                    counts = { ...counts, ...data.reactionCounts };
                    total = Number(data.reactionTotal) || 0;
                    if (total !== post.reactionTotal || REACTIONS.some(r => counts[r.key] !== post.reactionCounts[r.key])) {
                        Object.assign(post, { reactionCounts: { ...counts }, reactionTotal: total });
                        normalize(post);
                        rerenderCard && rerenderCard();
                    }
                    renderTabs();
                }
            } catch (err) {
                console.error("Failed to load reactions", err);
                st.error = true;
            }
            st.busy = false;
            if (active === key) {
                renderList();
                // Short list that doesn't fill the sheet: keep going.
                if (!st.done && !st.error && listEl.scrollHeight <= listEl.clientHeight + 40) loadMore();
            }
        }

        function selectTab(key, focus) {
            active = key;
            if (!tabs.has(key)) tabs.set(key, { items: [], cursor: null, done: false, busy: false, error: false });
            renderTabs();
            listEl.scrollTop = 0;
            renderList();
            loadMore();
            if (focus) tabsEl.querySelector(`[data-tab="${key}"]`)?.focus();
        }

        tabsEl.addEventListener("click", e => {
            const t = e.target.closest("[data-tab]");
            if (t) selectTab(t.dataset.tab);
        });
        tabsEl.addEventListener("keydown", e => {
            const all = [...tabsEl.querySelectorAll("[data-tab]")];
            const i = all.findIndex(b => b.dataset.tab === active);
            if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                e.preventDefault();
                const next = all[(i + (e.key === "ArrowRight" ? 1 : -1) + all.length) % all.length];
                selectTab(next.dataset.tab, true);
            }
        });
        listEl.addEventListener("scroll", () => {
            if (listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 120) loadMore();
        });
        overlay.addEventListener("click", e => { if (e.target === overlay) closeReactorsSheet(); });
        overlay.querySelector(".fi-sheet-close").addEventListener("click", closeReactorsSheet);
        const onKey = e => {
            if (e.key === "Escape") { e.preventDefault(); closeReactorsSheet(); return; }
            if (e.key !== "Tab") return;
            const f = [...panel.querySelectorAll("button, a[href]")].filter(el => !el.disabled && el.offsetParent !== null && el.tabIndex !== -1);
            if (!f.length) return;
            const first = f[0], last = f[f.length - 1];
            if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        };
        document.addEventListener("keydown", onKey);

        sheet = { overlay, trigger, cleanup: () => document.removeEventListener("keydown", onKey) };
        selectTab("all");
        panel.focus();
    }

    /* ---------------- mount on a card ---------------- */

    // mode "feed": Reply / replies link / previews open the detail page.
    // mode "detail": onReply(replyOrNull) and onRepliesLink() are called instead.
    function mountCard(cardEl, post, { mode = "feed", onReply, onRepliesLink } = {}) {
        normalize(post);
        const summarySlot = cardEl.querySelector("[data-fi-summary]");
        const actionsSlot = cardEl.querySelector("[data-fi-actions]");
        const previewSlot = cardEl.querySelector("[data-fi-preview]");

        const openDetail = extra => {
            localStorage.setItem("selectedFeedPost", JSON.stringify(post));
            try { sessionStorage.setItem("feedScrollY", String(window.scrollY)); } catch (e) { }
            location.href = detailUrl(post, extra);
        };

        function render() {
            if (summarySlot) summarySlot.innerHTML = summaryHtml(post);
            if (actionsSlot) {
                actionsSlot.innerHTML = actionsHtml(post);
                bindReactButton(actionsSlot.querySelector("[data-fi-react]"), cardEl, post, render);
                actionsSlot.querySelector("[data-fi-reply]").addEventListener("click", e => {
                    e.stopPropagation();
                    if (mode === "detail") onReply && onReply(null);
                    else openDetail({ reply: "1" });
                });
                actionsSlot.querySelector("[data-fi-share]").addEventListener("click", e => {
                    e.stopPropagation();
                    if (typeof openPostShare === "function") openPostShare(post);
                });
            }
            summarySlot?.querySelector("[data-fi-reactors]")?.addEventListener("click", e => {
                e.stopPropagation();
                openReactorsSheet(post, e.currentTarget, render);
            });
            const link = summarySlot?.querySelector("[data-fi-replies]");
            if (link) link.addEventListener("click", e => {
                e.stopPropagation();
                if (mode === "detail") { e.preventDefault(); onRepliesLink && onRepliesLink(); }
                else { e.preventDefault(); openDetail(); }
            });
        }

        function renderPreview() {
            if (!previewSlot) return;
            previewSlot.innerHTML = "";
            const replies = post.previewReplies.slice(0, 2);
            if (!replies.length) return;
            const list = document.createElement("div");
            list.className = "fi-preview";
            replies.forEach(r => {
                const el = replyEl(r, {
                    size: 28, clamp: true,
                    onReply: rep => openDetail({ reply: "1", replyTo: rep._id, replyToName: rep.user?.displayName || "" })
                });
                el.querySelector(".fi-bubble").addEventListener("click", e => { e.stopPropagation(); openDetail(); });
                list.appendChild(el);
            });
            if (post.replyCount > replies.length) {
                const all = document.createElement("a");
                all.className = "fi-view-all";
                all.href = detailUrl(post);
                all.textContent = tr("frViewAll", "View all {n} replies", { n: post.replyCount });
                all.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); openDetail(); });
                list.appendChild(all);
            }
            previewSlot.appendChild(list);
        }

        render();
        if (mode === "feed") renderPreview();
        return { render, post };
    }

    /* ---------------- editing your own post ---------------- */

    function editLinkHtml(post) {
        const me = userId();
        if (!me || !post?._id || post.author?._id !== me) return "";
        const label = esc(tr("editPost", "Edit post"));
        return `<a class="fi-edit" href="share-to-feed.html?postId=${encodeURIComponent(post._id)}" aria-label="${label}" title="${label}">${svg("pencil", { size: 18 })}</a>`;
    }

    // Back from saving an edit to a page the browser kept in memory: reload it so
    // the old text doesn't show. (The Feed tab already refetches by itself.)
    const loadedAt = Date.now();
    window.addEventListener("pageshow", e => {
        if (!e.persisted || window.initFeedTab) return;
        let editedAt = 0;
        try { editedAt = Number(sessionStorage.getItem("feedPostEditedAt")) || 0; } catch (err) { }
        if (editedAt > loadedAt) location.reload();
    });

    window.FeedInteractions = {
        REACTIONS, reactionSummary, topReactions, normalize,
        mountCard, replyEl, avatarEl, relativeTime, svg, openReactorsSheet, closeReactorsSheet,
        api, editLinkHtml, toast, goToLogin, closePicker, tr
    };
})();
