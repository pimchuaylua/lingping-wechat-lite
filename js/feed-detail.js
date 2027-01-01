/**
 * feed-detail.js
 * Post detail view, addressed by feed-detail.html?postId=<id>.
 * Uses the post cached in localStorage ("selectedFeedPost", set by feed.js
 * on card tap) when it matches, avoiding a network round-trip. Otherwise
 * (e.g. a shared link) fetches GET /feed/:id.
 * Reactions, the reply thread and the reply composer: js/feed-interactions.js
 * (FeedInteractions) + the thread code at the end of this file.
 *   &m=<userId>                 opened from the mention email
 *   ?reply=1                    focus the composer on arrival
 *   &replyTo=<id>&replyToName=  start with "Replying to <name>"
 */

(async function () {
    const body = document.getElementById("feedDetailBody");
    const postId = new URLSearchParams(window.location.search).get("postId");
    countMentionOpened(postId);
    const post = await loadPost(postId);

    if (!post) {
        body.innerHTML = `
            <div class="feed-empty">
                <div class="feed-empty-text" data-i18n="feedPostNotFound">This post could not be found.</div>
            </div>
        `;
        if (typeof applyTranslations === "function") applyTranslations(body);
        return;
    }


    // From the "… mentioned you in a post!" email: ?m= is who it was sent to (they may
    // not be logged in here). Taken out of the address, so a shared link doesn't count.
    function countMentionOpened(id) {
        const url = new URL(location.href);
        const mentionedId = url.searchParams.get("m");
        if (!id || !mentionedId) return;
        url.searchParams.delete("m");
        history.replaceState(history.state, "", url);
        const { BASE_URL, API_KEY } = window.CONFIG;
        fetch(`${BASE_URL}/reflect/events`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-API-KEY": API_KEY },
            body: JSON.stringify({ event: "mention_post_opened", userId: mentionedId, postId: id })
        }).catch(err => console.error(err));
    }

    async function loadPost(id) {
        let cached = null;
        try {
            cached = JSON.parse(localStorage.getItem("selectedFeedPost") || "null");
        } catch (err) {
            cached = null;
        }

        // No postId = legacy link from before posts had their own URL.
        if (!id) return cached;
        if (cached && cached._id === id) return cached; // fresh counts are fetched right after

        return fetchPost(id);
    }

    // userId fills myReaction. TODO: replace with JWT.
    async function fetchPost(id) {
        const { BASE_URL, API_KEY } = window.CONFIG;
        const uid = localStorage.getItem("userId");
        try {
            const res = await fetch(`${BASE_URL}/feed/${encodeURIComponent(id)}${uid ? `?userId=${encodeURIComponent(uid)}` : ""}`, {
                headers: { "X-API-KEY": API_KEY }
            });
            if (!res.ok) return null;
            const json = await res.json();
            return json.data || null;
        } catch (err) {
            console.error("Failed to load post:", err);
            return null;
        }
    }

    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function linkify(escapedText) {
        return escapedText.replace(
            /(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g,
            (url) => `<a href="${url}" target="_blank" rel="noopener">${url}</a>`
        );
    }

    function relativeTime(iso) {
        const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
        if (diffSec < 60) return "now";
        const diffMin = Math.floor(diffSec / 60);
        if (diffMin < 60) return `${diffMin}m`;
        const diffHr = Math.floor(diffMin / 60);
        if (diffHr < 24) return `${diffHr}h`;
        const diffDay = Math.floor(diffHr / 24);
        if (diffDay < 7) return `${diffDay}d`;
        return `${Math.floor(diffDay / 7)}w`;
    }

    const AVATAR_TINTS = ["#FDE9C8", "#DCE9FF", "#E9D8FD", "#D8F5E3", "#FFE0E0"];

    function initialAvatar(name) {
        const letter = (name || "?").trim().charAt(0).toUpperCase() || "?";
        return { letter, bg: AVATAR_TINTS[letter.charCodeAt(0) % AVATAR_TINTS.length] };
    }

    /** Author line, in priority order:
     * 1. "Name is at <Venue>" (linked) — session has a location name AND an http(s) map URL
     * 2. "Name is in <City>" — the city the poster was in (post.city, e.g. "Wuhan, China")
     * 3. just the name */
    function authorLineHtml(post) {
        const tr = (key, fallback) => (window.t && t(key) !== key) ? t(key) : fallback;
        const name = escapeHtml(post.author?.displayName || "Lingping member");
        const place = (post.session?.location || "").trim();
        const url = (post.session?.locationUrl || "").trim();
        const city = (post.city || "").trim();

        if (place && /^https?:\/\//i.test(url)) {
            return `<div class="feed-author feed-author-with-place">${name} <span class="feed-author-at">${escapeHtml(tr("isAt", "is at"))}</span> <a class="feed-author-place" href="${escapeHtml(url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${escapeHtml(place)}</a></div>`;
        }
        if (city) {
            return `<div class="feed-author feed-author-with-place">${name} <span class="feed-author-at">${escapeHtml(tr("isIn", "is in"))}</span> <span class="feed-author-place">${escapeHtml(city)}</span></div>`;
        }
        return `<div class="feed-author">${name}</div>`;
    }

    /** Compact "From session" card under the post text → the past-session page. */
    function sessionCardHtml(session, extraClass) {
        if (!session) return "";
        const tr = (key, fallback) => (window.t && t(key) !== key) ? t(key) : fallback;
        const lang = window.getSiteLanguage ? getSiteLanguage() : "en";
        const start = session.startTime ? new Date(session.startTime) : null;
        const dateLabel = start && !isNaN(start)
            ? start.toLocaleDateString(lang === "zh" ? "zh-CN" : lang === "th" ? "th-TH" : "en-US", { weekday: "short", month: "short", day: "numeric" })
            : "";
        const fromLine = [tr("fromSession", "From session"), dateLabel].filter(Boolean).join(" · ");
        const thumb = session.photoUrl
            ? `<img class="feed-session-thumb" src="${escapeHtml(session.photoUrl)}" alt="" loading="lazy">`
            : `<span class="feed-session-thumb feed-session-thumb-empty"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg></span>`;
        return `<a class="feed-session-row ${extraClass || ""}" href="past-session.html?sessionId=${encodeURIComponent(session._id)}" onclick="event.stopPropagation()">
            ${thumb}
            <span class="feed-session-text">
                <span class="feed-session-from">${escapeHtml(fromLine)}</span>
                <span class="feed-session-title">${escapeHtml(session.title || "")}</span>
            </span>
            <svg class="feed-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M9 6l6 6-6 6"/></svg>
        </a>`;
    }

    function placeFromLevel(level) {
        if (!level) return "";
        const parts = level.split(":");
        return parts.length > 1 ? parts[1].trim() : "";
    }

    const LOCATION_PILL_COLORS = [
        { bg: "#DCE9FF", text: "#1E4E8C" }, // blue (Phuket)
        { bg: "#CFF4F7", text: "#0E7490" }, // teal-blue (Online — distinct shade from Phuket's blue)
        { bg: "#DCF5E3", text: "#1F7A3F" }, // green (Chiang Mai)
        { bg: "#FFE4C4", text: "#C2540A" }, // orange (Bangkok)
        { bg: "#E9D8FD", text: "#6B21A8" }, // purple (Hong Kong)
        { bg: "#FDE2F3", text: "#BE185D" }  // pink (Chengdu — the "relax" color)
    ];

    const KNOWN_PLACE_COLORS = {
        "Chiang Mai": LOCATION_PILL_COLORS[2],
        "Bangkok": LOCATION_PILL_COLORS[3],
        "Phuket": LOCATION_PILL_COLORS[0],
        "Hong Kong": LOCATION_PILL_COLORS[4],
        "Chengdu": LOCATION_PILL_COLORS[5],
        "Online": LOCATION_PILL_COLORS[1]
    };

    function pillColorFor(place) {
        if (KNOWN_PLACE_COLORS[place]) return KNOWN_PLACE_COLORS[place];
        let hash = 0;
        for (let i = 0; i < place.length; i++) hash = (hash * 31 + place.charCodeAt(i)) | 0;
        return LOCATION_PILL_COLORS[Math.abs(hash) % LOCATION_PILL_COLORS.length];
    }

    const author = post.author || {};
    const avatar = initialAvatar(author.displayName);
    const place = placeFromLevel(post.session?.level);
    const pillColor = place ? pillColorFor(place) : null;
    const rel = relativeTime(post.createdAt);
    const photoUrls = post.photoUrls || [];

    const photosHtml = photoUrls.length
        ? `<div class="feed-detail-photos">
            ${photoUrls.map((url, i) => `
                <div class="feed-detail-photo" data-index="${i}">
                    <img src="${escapeHtml(url)}" loading="lazy">
                </div>
            `).join("")}
        </div>`
        : "";

    const sessionRow = sessionCardHtml(post.session, "feed-detail-session-row");

    const FI = window.FeedInteractions;
    const authorName = author.displayName || FI.tr("frMember", "Lingping member");
    document.getElementById("feedDetailTitle").textContent = FI.tr("frPostTitle", "{name}'s post", { name: authorName });
    document.getElementById("feedDetailTitle").removeAttribute("data-i18n");
    document.title = `${FI.tr("frPostTitle", "{name}'s post", { name: authorName })} | Lingping Club`;

    body.innerHTML = `
        <div class="feed-card feed-detail-card">
            <div class="feed-card-header">
                <a class="feed-avatar-link" href="view-profile.html?userId=${encodeURIComponent(author._id || "")}">
                    ${author.profilePic
                        ? `<img class="feed-avatar" src="${escapeHtml(author.profilePic)}" alt="${escapeHtml(author.displayName || "")}">`
                        : `<div class="feed-avatar feed-avatar-initial" style="background:${avatar.bg}">${avatar.letter}</div>`
                    }
                </a>
                <div class="feed-card-headertext">
                    ${authorLineHtml(post)}
                    <div class="feed-meta">${rel}</div>
                </div>
                ${place ? `<div class="feed-location-pill" style="background:${pillColor.bg};color:${pillColor.text}"><span class="feed-location-pin">📍</span>${escapeHtml(place)}</div>` : ""}
                ${window.FeedInteractions ? FeedInteractions.editLinkHtml(post) : ""}
            </div>
            <div class="feed-body feed-detail-text">${Mentions.html(post.thoughts, post.mentions, s => linkify(escapeHtml(s)))}</div>
            ${photosHtml}
            ${sessionRow}
            <div data-fi-summary></div>
            <div data-fi-actions></div>
        </div>
        <section class="fi-thread" id="replyThread" aria-label="Replies"></section>
    `;

    if (typeof applyTranslations === "function") applyTranslations(body);

    /* ---------------- Full-screen photo viewer (swipe) ---------------- */

    let currentPhotoIndex = 0;

    function renderViewer() {
        const track = document.getElementById("feedViewerTrack");
        track.innerHTML = photoUrls.map(url => `
            <div class="feed-viewer-slide">
                <img src="${escapeHtml(url)}">
            </div>
        `).join("");
        track.style.transform = `translateX(-${currentPhotoIndex * 100}%)`;
    }

    window.openPhotoViewer = function (index) {
        currentPhotoIndex = index;
        renderViewer();
        document.getElementById("feedPhotoViewer").hidden = false;
    };

    window.closePhotoViewer = function () {
        document.getElementById("feedPhotoViewer").hidden = true;
    };

    body.querySelectorAll(".feed-detail-photo").forEach(el => {
        el.addEventListener("click", () => openPhotoViewer(Number(el.getAttribute("data-index"))));
    });

    let touchStartX = null;
    const viewer = document.getElementById("feedPhotoViewer");
    viewer.addEventListener("touchstart", (e) => { touchStartX = e.touches[0].clientX; });
    viewer.addEventListener("touchend", (e) => {
        if (touchStartX === null) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        if (Math.abs(dx) > 40) {
            if (dx < 0 && currentPhotoIndex < photoUrls.length - 1) currentPhotoIndex++;
            else if (dx > 0 && currentPhotoIndex > 0) currentPhotoIndex--;
            renderViewer();
        }
        touchStartX = null;
    });
})();


/* ---------------- Reactions, reply thread and composer ---------------- */
(function () {
    const FI = window.FeedInteractions;
    const params = new URLSearchParams(location.search);
    const postId = params.get("postId");
    const body = document.getElementById("feedDetailBody");
    const thread = () => document.getElementById("replyThread");
    const composer = document.getElementById("replyComposer");
    const input = document.getElementById("replyInput");
    const sendBtn = document.getElementById("replySend");
    const foot = document.getElementById("replyFoot");
    const replyingRow = document.getElementById("replyingRow");
    const MAX = 1000, COUNT_FROM = 900;

    let post = null;
    let card = null;           // FeedInteractions.mountCard handle
    let replyingTo = null;     // { _id, name, topId }
    let sending = false;
    let nextCursor = null;
    const tops = new Map();    // top-level reply id → { item, childrenEl, moreBtn, cursor, shown }

    // Wait for the post card above to render, then attach.
    const ready = setInterval(() => {
        const cardEl = body.querySelector(".feed-detail-card");
        if (!cardEl) {
            if (body.querySelector(".feed-empty")) clearInterval(ready);
            return;
        }
        clearInterval(ready);
        start(cardEl);
    }, 30);

    async function start(cardEl) {
        try { post = JSON.parse(localStorage.getItem("selectedFeedPost") || "null"); } catch (e) { post = null; }
        if (!post || (postId && post._id !== postId)) post = { _id: postId };
        card = FI.mountCard(cardEl, post, { mode: "detail", onReply: () => startReply(null), onRepliesLink: () => thread().scrollIntoView({ behavior: "smooth" }) });

        // Fresh counts and myReaction for this viewer.
        const { BASE_URL, API_KEY } = window.CONFIG;
        const uid = localStorage.getItem("userId");
        fetch(`${BASE_URL}/feed/${encodeURIComponent(post._id)}${uid ? `?userId=${encodeURIComponent(uid)}` : ""}`, { headers: { "X-API-KEY": API_KEY } })
            .then(r => (r.ok ? r.json() : null))
            .then(json => {
                if (!json?.data) return;
                Object.assign(post, json.data);
                FI.normalize(post);
                card.render();
                localStorage.setItem("selectedFeedPost", JSON.stringify(post));
            })
            .catch(() => { });

        setUpComposer();
        loadThread();

        if (params.get("replyTo")) startReply({ _id: params.get("replyTo"), user: { displayName: params.get("replyToName") || "" } });
        else if (params.get("reply") === "1") setTimeout(() => input.focus(), 50);
    }

    /* ---------- thread ---------- */

    async function loadThread(cursor) {
        const el = thread();
        const loadMore = el.querySelector(".fi-load-more");
        if (loadMore) loadMore.disabled = true;
        try {
            const data = await FI.api.getReplies(post._id, { limit: 20, cursor });
            if (!cursor) el.innerHTML = "";
            loadMore?.remove();
            (data.items || []).forEach(item => el.appendChild(topItemEl(item)));
            nextCursor = data.nextCursor || null;
            if (nextCursor) {
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = "fi-load-more";
                btn.textContent = FI.tr("frLoadMore", "Load more replies");
                btn.addEventListener("click", () => loadThread(nextCursor));
                el.appendChild(btn);
            }
            showEmptyIfNeeded();
        } catch (err) {
            console.error("Failed to load replies", err);
            if (loadMore) loadMore.disabled = false;
            if (!cursor) el.innerHTML = `<p class="fi-empty">${FI.tr("frRepliesError", "Couldn't load replies.")}</p>`;
        }
    }

    function showEmptyIfNeeded() {
        const el = thread();
        const has = el.querySelector(".fi-thread-item");
        el.querySelector(".fi-empty")?.remove();
        if (!has) {
            const p = document.createElement("p");
            p.className = "fi-empty";
            p.textContent = FI.tr("frNoReplies", "No replies yet. Start the conversation!");
            el.prepend(p);
        }
    }

    function topItemEl(item) {
        const wrap = document.createElement("div");
        wrap.className = "fi-thread-item";
        wrap.appendChild(FI.replyEl(item, { size: 32, onReply: r => startReply(r, item._id) }));
        const childrenEl = document.createElement("div");
        childrenEl.className = "fi-children";
        wrap.appendChild(childrenEl);
        const state = { item, childrenEl, moreBtn: null, cursor: item.moreChildrenCursor || null, shown: 0 };
        tops.set(item._id, state);
        (item.children || []).forEach(child => addChild(state, child));
        updateMore(state);
        return wrap;
    }

    function addChild(state, child) {
        state.childrenEl.appendChild(FI.replyEl(child, { size: 24, child: true, onReply: r => startReply(r, state.item._id) }));
        state.shown += 1;
        return state.childrenEl.lastChild;
    }

    function updateMore(state) {
        const left = (state.item.childCount || 0) - state.shown;
        if (left <= 0) { state.moreBtn?.remove(); state.moreBtn = null; return; }
        if (!state.moreBtn) {
            state.moreBtn = document.createElement("button");
            state.moreBtn.type = "button";
            state.moreBtn.className = "fi-more-children";
            state.moreBtn.addEventListener("click", () => loadMoreChildren(state));
        }
        state.moreBtn.textContent = FI.tr(left === 1 ? "frMoreRepliesOne" : "frMoreReplies", left === 1 ? "View 1 more reply" : "View {n} more replies", { n: left });
        state.childrenEl.appendChild(state.moreBtn);
    }

    async function loadMoreChildren(state) {
        state.moreBtn.disabled = true;
        try {
            const data = await FI.api.getReplies(post._id, { parentReplyId: state.item._id, cursor: state.cursor, limit: 20 });
            const have = new Set([...state.childrenEl.querySelectorAll(".fi-reply")].map(e => e.dataset.replyId));
            (data.items || []).filter(c => !have.has(c._id)).forEach(c => addChild(state, c));
            state.cursor = data.nextCursor || null;
            if (!state.cursor) state.shown = Math.max(state.shown, state.item.childCount || 0);
        } catch (err) {
            console.error(err);
            FI.toast(FI.tr("frRepliesError", "Couldn't load replies."));
        }
        if (state.moreBtn) state.moreBtn.disabled = false;
        updateMore(state);
    }

    /* ---------- composer ---------- */

    function placeholderFor(name) {
        return FI.tr("frReplyTo", "Reply to {name}…", { name: name || (post.author?.displayName || FI.tr("frMember", "Lingping member")) });
    }

    function setUpComposer() {
        composer.hidden = false;
        input.placeholder = placeholderFor();
        document.getElementById("replyInputLabel").textContent = placeholderFor();
        // Enter always adds a new line (phones and desktop); the send button sends.
        input.addEventListener("input", () => { autoGrow(); updateFoot(); });
        document.getElementById("replyingCancel").addEventListener("click", () => { clearReplying(); input.focus(); });
        composer.addEventListener("submit", e => { e.preventDefault(); send(); });
        updateFoot();
        setTimeout(syncLangPill, 300); // the pill is added on DOMContentLoaded
        window.addEventListener("resize", syncLangPill);
    }

    // translate.js's floating language button sits bottom-right; keep it above the composer.
    function syncLangPill() {
        const pill = document.getElementById("lpLangFloat");
        if (pill && !composer.hidden) pill.style.bottom = `${composer.offsetHeight + 12}px`;
    }

    function autoGrow() {
        input.style.height = "auto";
        input.style.height = `${Math.min(input.scrollHeight + 2, parseFloat(getComputedStyle(input).maxHeight) || 140)}px`;
        syncLangPill();
    }

    function updateFoot(error) {
        const len = input.value.length;
        const trimmed = input.value.trim();
        sendBtn.disabled = sending || !trimmed || len > MAX;
        foot.innerHTML = "";
        if (error) {
            const e = document.createElement("span");
            e.className = "fi-composer-error";
            e.textContent = error;
            foot.appendChild(e);
        }
        if (len > COUNT_FROM) {
            const c = document.createElement("span");
            c.className = `fi-count${len > MAX ? " is-over" : ""}`;
            c.textContent = `${len} / ${MAX}`;
            foot.appendChild(c);
        }
        syncLangPill();
    }

    // reply = the reply tapped (top-level or child); topId = its top-level reply.
    function startReply(reply, topId) {
        if (!localStorage.getItem("userId")) return FI.goToLogin();
        if (!reply) { clearReplying(); input.focus(); return; }
        const name = reply.user?.displayName || "";
        replyingTo = { _id: reply._id, name, topId: topId || reply._id };
        document.getElementById("replyingText").innerHTML = "";
        const label = FI.tr("frReplyingTo", "Replying to {name}", { name: "\u0000" }).split("\u0000");
        const t = document.getElementById("replyingText");
        t.append(document.createTextNode(label[0] || ""));
        const b = document.createElement("b");
        b.textContent = name;
        t.append(b, document.createTextNode(label[1] || ""));
        replyingRow.hidden = false;
        syncLangPill();
        input.placeholder = placeholderFor(name);
        input.focus();
    }

    function clearReplying() {
        replyingTo = null;
        replyingRow.hidden = true;
        syncLangPill();
        input.placeholder = placeholderFor();
    }

    async function send() {
        const text = input.value.trim();
        if (!text || input.value.length > MAX || sending) return updateFoot();
        if (!localStorage.getItem("userId")) return FI.goToLogin();
        sending = true;
        updateFoot();
        try {
            const reply = await FI.api.postReply(post._id, text, replyingTo?._id);
            let added;
            if (replyingTo && tops.has(replyingTo.topId)) {
                // Nested: the server keeps one level, so it goes under the top-level reply that holds the tapped one.
                const state = tops.get(replyingTo.topId);
                state.item.childCount = (state.item.childCount || 0) + 1;
                state.moreBtn?.remove(); state.moreBtn = null;
                added = addChild(state, reply);
                updateMore(state);
            } else {
                thread().querySelector(".fi-empty")?.remove();
                const loadMore = thread().querySelector(".fi-load-more");
                added = topItemEl({ ...reply, childCount: 0, children: [] });
                thread().insertBefore(added, loadMore || null);
                if (!replyingTo) {
                    // Keep the feed card's preview in step (newest 2 top-level replies).
                    post.previewReplies = [...(post.previewReplies || []), reply].slice(-2);
                }
            }
            post.replyCount = (post.replyCount || 0) + 1;
            card.render();
            localStorage.setItem("selectedFeedPost", JSON.stringify(post));

            input.value = "";
            autoGrow();
            clearReplying();
            added.scrollIntoView({ behavior: "smooth", block: "center" });
            added.classList.add("fi-highlight");
            setTimeout(() => added.classList.remove("fi-highlight"), 1700);
            sending = false;
            updateFoot();
        } catch (err) {
            sending = false;
            if (err.status === 401) return FI.goToLogin();
            const messages = {
                REPLY_EMPTY: FI.tr("frErrEmpty", "Write something first."),
                REPLY_TOO_LONG: FI.tr("frErrTooLong", "Replies can be up to 1000 characters."),
                REPLY_PARENT_INVALID: FI.tr("frErrParent", "That reply isn't available anymore.")
            };
            if (err.code === "REPLY_PARENT_INVALID") clearReplying();
            updateFoot(messages[err.code] || FI.tr("frErrSend", "Couldn't send. Try again."));
            // The typed text stays in the box.
        }
    }
})();
