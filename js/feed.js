/**
 * feed.js
 * Public Feed browsing (list view) logic for index.html's "Feed" tab.
 * GET /feed — read-only, most-recent-N across all users. No server-side
 * city filter yet, so city filtering happens client-side on the fetched page.
 */

(function () {
    let feedPosts = [];
    let feedLimit = 20;
    let feedSelectedCity = "";
    let feedLevels = null; // null = not fetched yet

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

    function buildPhotosHtml(photoUrls, postId) {
        if (!photoUrls || !photoUrls.length) return "";

        if (photoUrls.length === 1) {
            return `<div class="feed-photo-single">
                <img src="${escapeHtml(photoUrls[0])}" loading="lazy" onclick="openFeedPhotoViewer(event, '${escapeHtml(postId)}', 0)">
            </div>`;
        }

        // Standard social layout: 2 side by side, 3 = one big + two stacked,
        // 4+ = 2x2 with a "+N" overlay on the last tile.
        const shown = photoUrls.slice(0, 4);
        const extra = photoUrls.length - shown.length;

        return `<div class="feed-photo-grid feed-photo-grid-${shown.length}">
            ${shown.map((url, i) => `
                <div class="feed-photo-tile">
                    <img src="${escapeHtml(url)}" loading="lazy" onclick="openFeedPhotoViewer(event, '${escapeHtml(postId)}', ${i})">
                    ${(i === shown.length - 1 && extra > 0) ? `<div class="feed-photo-more">+${extra}</div>` : ""}
                </div>
            `).join("")}
        </div>`;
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

    // Fixed one-to-one assignment per city/platform, as requested — no
    // hashing/randomness. Anything outside this known set (a future city)
    // falls back to a hash of the name so it still gets a stable color.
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

    function buildPostCard(post) {
        const author = post.author || {};
        const avatar = initialAvatar(author.displayName);
        const place = placeFromLevel(post.session?.level);
        const pillColor = place ? pillColorFor(place) : null;
        const rel = relativeTime(post.createdAt);

        const sessionRow = sessionCardHtml(post.session, "");

        return `
            <div class="feed-card" data-post-id="${escapeHtml(post._id)}">
                <div class="feed-card-header">
                    <a class="feed-avatar-link" href="view-profile.html?userId=${encodeURIComponent(author._id || "")}" onclick="event.stopPropagation()">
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
                <div class="feed-body feed-body-clamped">${Mentions.html(post.thoughts, post.mentions, s => linkify(escapeHtml(s)))}</div>
                <button type="button" class="feed-more-btn" hidden data-i18n="more">More</button>
                ${buildPhotosHtml(post.photoUrls, post._id)}
                ${sessionRow}
                <!-- Reactions and replies (js/feed-interactions.js) -->
                <div data-fi-summary></div>
                <div data-fi-actions></div>
                <div data-fi-preview></div>
            </div>
        `;
    }

    function getCities() {
        const set = new Set();

        if (feedLevels && feedLevels.length) {
            feedLevels.forEach(l => {
                const place = placeFromLevel(l.name);
                if (place) set.add(place);
            });
        } else {
            // Levels haven't loaded yet (or failed) — fall back to whatever
            // places show up in the posts already on screen.
            feedPosts.forEach(p => {
                const place = placeFromLevel(p.session?.level);
                if (place) set.add(place);
            });
        }

        return [...set].sort((a, b) => {
            if (a === "English Classes") return 1;
            if (b === "English Classes") return -1;
            return a.localeCompare(b);
        });
    }

    async function fetchLevels() {
        if (feedLevels !== null) return;
        try {
            const { BASE_URL, API_KEY } = window.CONFIG;
            const res = await fetch(`${BASE_URL}/levels`, {
                headers: { "X-API-KEY": API_KEY }
            });
            if (!res.ok) throw new Error("Failed to load levels");
            const json = await res.json();
            feedLevels = Array.isArray(json.data) ? json.data : [];
            renderFeedCityOptions();
        } catch (err) {
            console.error("Failed to load levels:", err);
        }
    }

    function renderFeedCityOptions() {
        const panel = document.getElementById("lpFeedCityListPanel");
        const sidebar = document.getElementById("lpFeedSidebarList");
        if (!panel && !sidebar) return;

        const cities = getCities();

        if (panel) {
            panel.innerHTML = `
                <div class="lp-feed-city-item ${feedSelectedCity === "" ? "lp-feed-city-item--active" : ""}" data-city="">
                    <span data-i18n="allCities">All cities</span>
                </div>
                ${cities.map(c => `
                    <div class="lp-feed-city-item ${feedSelectedCity === c ? "lp-feed-city-item--active" : ""}" data-city="${escapeHtml(c)}">
                        ${escapeHtml(c)}
                    </div>
                `).join("")}
            `;

            panel.querySelectorAll(".lp-feed-city-item").forEach(item => {
                item.addEventListener("click", () => selectFeedCity(item.getAttribute("data-city")));
            });

            if (typeof applyTranslations === "function") applyTranslations(panel);
        }

        if (sidebar) {
            sidebar.innerHTML = `
                <div class="lp-feed-sidebar-item ${feedSelectedCity === "" ? "lp-feed-sidebar-item--active" : ""}" data-city="">
                    <span class="lp-feed-sidebar-pin">📍</span>
                    <span data-i18n="allCities">All cities</span>
                </div>
                ${cities.map(c => `
                    <div class="lp-feed-sidebar-item ${feedSelectedCity === c ? "lp-feed-sidebar-item--active" : ""}" data-city="${escapeHtml(c)}">
                        <span class="lp-feed-sidebar-dot" style="background:${pillColorFor(c).text}"></span>
                        <span>${escapeHtml(c)}</span>
                    </div>
                `).join("")}
            `;

            sidebar.querySelectorAll(".lp-feed-sidebar-item").forEach(item => {
                item.addEventListener("click", () => selectFeedCity(item.getAttribute("data-city")));
            });

            if (typeof applyTranslations === "function") applyTranslations(sidebar);
        }
    }

    function selectFeedCity(city) {
        feedSelectedCity = city;
        const label = document.getElementById("lpFeedCityLabel");
        if (city) {
            label.removeAttribute("data-i18n");
            label.textContent = city;
        } else {
            label.setAttribute("data-i18n", "allCities");
            label.textContent = window.t ? t("allCities") : "All cities";
        }
        document.getElementById("lpFeedCityListPanel")?.classList.remove("lp-feed-citylist--open");
        renderFeedList();
    }

    window.toggleFeedCityDrop = function () {
        document.getElementById("lpFeedCityListPanel")?.classList.toggle("lp-feed-citylist--open");
    };

    document.addEventListener("click", (e) => {
        const wrap = document.getElementById("lpFeedCityWrap");
        if (wrap && !wrap.contains(e.target)) {
            document.getElementById("lpFeedCityListPanel")?.classList.remove("lp-feed-citylist--open");
        }
    });

    function renderFeedList() {
        const list = document.getElementById("feedList");
        if (!list) return;

        const filtered = feedSelectedCity
            ? feedPosts.filter(p => placeFromLevel(p.session?.level) === feedSelectedCity)
            : feedPosts;

        renderFeedCityOptions();

        if (!filtered.length) {
            const cityLabel = feedSelectedCity || (window.t ? t("allCities") : "All cities");
            const emptyText = window.t
                ? t("feedEmpty").replace("{city}", cityLabel)
                : `No posts yet in ${cityLabel}. Be the first to share!`;

            list.innerHTML = `
                <div class="feed-empty">
                    <div class="feed-empty-text">${escapeHtml(emptyText)}</div>
                    <a href="share-to-feed.html" class="feed-empty-share-btn" data-i18n="share">Share</a>
                </div>
            `;
            document.getElementById("feedLoadMoreWrap").hidden = true;
            if (typeof applyTranslations === "function") applyTranslations(list);
            return;
        }

        list.innerHTML = filtered.map(buildPostCard).join("");

        // Summary row, Like / Reply / Share and the reply preview on each card.
        if (window.FeedInteractions) {
            list.querySelectorAll(".feed-card").forEach(card => {
                const post = feedPosts.find(p => p._id === card.getAttribute("data-post-id"));
                if (post) FeedInteractions.mountCard(card, post, { mode: "feed" });
            });
        }

        list.querySelectorAll(".feed-card").forEach(card => {
            card.addEventListener("click", (e) => {
                if (e.target.closest(".feed-session-row")) return;
                if (e.target.closest(".fi-edit")) {
                    // Come back to the same place in the feed.
                    try { sessionStorage.setItem("feedScrollY", String(window.scrollY)); } catch (err) { }
                    return;
                }
                const id = card.getAttribute("data-post-id");
                const post = feedPosts.find(p => p._id === id);
                if (!post) return;

                if (e.target.closest(".feed-more-btn")) {
                    card.querySelector(".feed-body").classList.remove("feed-body-clamped");
                    e.target.closest(".feed-more-btn").hidden = true;
                    return;
                }

                // Buttons and links inside the card handle themselves.
                if (e.target.closest("button, a")) return;

                localStorage.setItem("selectedFeedPost", JSON.stringify(post));
                try { sessionStorage.setItem("feedScrollY", String(window.scrollY)); } catch (err) { }
                window.location.href = `feed-detail.html?postId=${encodeURIComponent(post._id)}`;
            });
        });

        // Only show "More" on posts whose text actually overflows the clamp.
        list.querySelectorAll(".feed-body-clamped").forEach(bodyEl => {
            if (bodyEl.scrollHeight > bodyEl.clientHeight + 1) {
                bodyEl.nextElementSibling.hidden = false;
            }
        });

        document.getElementById("feedLoadMoreWrap").hidden = feedPosts.length < feedLimit;

        if (typeof applyTranslations === "function") applyTranslations(list);

        // Back from a post: return to the same place in the feed.
        try {
            const y = sessionStorage.getItem("feedScrollY");
            if (y !== null) {
                sessionStorage.removeItem("feedScrollY");
                requestAnimationFrame(() => window.scrollTo(0, Number(y) || 0));
            }
        } catch (err) { }
    }

    function renderFeedSkeleton() {
        const list = document.getElementById("feedList");
        if (!list) return;
        list.innerHTML = Array.from({ length: 3 }).map(() => `
            <div class="feed-card feed-skeleton">
                <div class="feed-card-header">
                    <div class="feed-skel-avatar"></div>
                    <div class="feed-skel-lines">
                        <div class="feed-skel-line" style="width:40%"></div>
                        <div class="feed-skel-line" style="width:60%"></div>
                    </div>
                </div>
                <div class="feed-skel-line" style="width:90%; height:14px; margin-top:12px;"></div>
                <div class="feed-skel-line" style="width:70%; height:14px; margin-top:8px;"></div>
            </div>
        `).join("");
    }

    async function fetchFeed(limit) {
        const { BASE_URL, API_KEY } = window.CONFIG;
        // userId fills myReaction on each post. TODO: replace with JWT.
        const uid = localStorage.getItem("userId");
        const res = await fetch(`${BASE_URL}/feed?limit=${limit}${uid ? `&userId=${encodeURIComponent(uid)}` : ""}`, {
            headers: { "X-API-KEY": API_KEY }
        });
        if (!res.ok) throw new Error("Failed to load feed");
        const json = await res.json();
        return Array.isArray(json.data) ? json.data : [];
    }

    async function loadFeedList() {
        try {
            feedPosts = await fetchFeed(feedLimit);
            renderFeedList();
        } catch (err) {
            console.error("Failed to load feed:", err);
            const list = document.getElementById("feedList");
            if (list) {
                list.innerHTML = `
                    <div class="feed-error">
                        <div class="feed-error-text" data-i18n="feedError">Couldn't load the feed.</div>
                        <button class="feed-retry-btn" onclick="retryFeed()" data-i18n="retry">Retry</button>
                    </div>
                `;
                if (typeof applyTranslations === "function") applyTranslations(list);
            }
        }
    }

    window.loadMoreFeed = function () {
        feedLimit += 20;
        loadFeedList();
    };

    window.retryFeed = function () {
        renderFeedSkeleton();
        loadFeedList();
    };

    /* ---------------- Unread indicator (localStorage "seen" tracking) ---------------- */

    // Scoped per-userId so switching accounts on a shared browser doesn't
    // inherit another account's seen state.
    function getFeedSeenKey() {
        const userId = localStorage.getItem("userId") || "guest";
        return `feedLastSeenAt_${userId}`;
    }

    // Cached from the most recent checkFeedUnread() fetch; used by
    // markFeedSeen() as the "seen up to" cursor.
    let feedNewestCreatedAt = null;

    const UNREAD_BADGE_CAP = 9; // shown as "9+" once the count reaches this

    // One dot on the desktop Feed tab, one on the phone bottom bar.
    function showFeedUnreadDot(count) {
        document.querySelectorAll(".lp-feed-unread-dot").forEach(dot => {
            dot.textContent = count > UNREAD_BADGE_CAP ? `${UNREAD_BADGE_CAP}+` : String(count);
            dot.hidden = false;
        });
    }

    function hideFeedUnreadDot() {
        document.querySelectorAll(".lp-feed-unread-dot").forEach(dot => { dot.hidden = true; });
    }

    // Runs once per page load, independent of initFeedTab()/loadFeedList(),
    // so the dot can appear while the user is still on the Events tab.
    // Fetches a small page of recent posts (rather than just the newest one)
    // so it can count how many are actually unseen, not just detect "any".
    // UNREAD_BADGE_CAP + 1 is enough to tell "exactly N" apart from "9+".
    async function checkFeedUnread() {
        try {
            const posts = await fetchFeed(UNREAD_BADGE_CAP + 1);
            if (!posts.length) return;

            feedNewestCreatedAt = posts[0].createdAt;

            const userId = localStorage.getItem("userId");
            const lastSeenAt = localStorage.getItem(getFeedSeenKey());

            const unseenCount = posts.filter(p =>
                p.author?._id !== userId && // own posts never count as unread
                (!lastSeenAt || new Date(p.createdAt) > new Date(lastSeenAt))
            ).length;

            if (unseenCount > 0) {
                showFeedUnreadDot(unseenCount);
            }
        } catch (err) {
            // Fail silently — a network hiccup should never block page load
            // or show a false dot.
            console.error("Failed to check feed unread state:", err);
        }
    }

    // Exposed for index.html's setBrowseTab() to call every time the user
    // switches to the Feed tab (not just the first time).
    window.markFeedSeen = function () {
        hideFeedUnreadDot();
        const seenAt = feedNewestCreatedAt || new Date().toISOString();
        localStorage.setItem(getFeedSeenKey(), seenAt);
    };

    /* ---------------- Desktop: compose bar avatar ---------------- */

    async function renderComposeAvatar() {
        const el = document.getElementById("lpFeedComposeAvatar");
        if (!el) return;

        const name = localStorage.getItem("username");
        const avatar = initialAvatar(name);
        el.textContent = avatar.letter;
        el.style.background = avatar.bg;

        const userId = localStorage.getItem("userId");
        if (!userId) return;

        try {
            const { BASE_URL, API_KEY } = window.CONFIG;
            const res = await fetch(`${BASE_URL}/users/${userId}/profile`, {
                headers: { "X-API-KEY": API_KEY }
            });
            if (!res.ok) return;
            const json = await res.json();
            const profilePic = json?.data?.profilePic;
            if (profilePic) {
                el.innerHTML = `<img src="${escapeHtml(profilePic)}" alt="">`;
                el.style.background = "";
            }
        } catch (err) {
            console.error("Failed to load profile photo for compose avatar:", err);
        }
    }

    /* ---------------- Desktop: "Coming up" events widget ---------------- */

    let comingUpEvents = null; // null = not fetched yet

    function fmtISODate(d) {
        return d.toISOString().slice(0, 10);
    }

    function renderComingUp() {
        const list = document.getElementById("lpFeedComingUpList");
        if (!list) return;

        if (!comingUpEvents || !comingUpEvents.length) {
            list.innerHTML = `<div class="lp-feed-comingup-empty" data-i18n="noSessions">No upcoming sessions</div>`;
            if (typeof applyTranslations === "function") applyTranslations(list);
            return;
        }

        list.innerHTML = comingUpEvents.map(s => {
            const start = new Date(s.startTime);
            const place = s.type === "online" ? (window.t ? t("tabOnline") : "Online") : (s.location || "");
            const meta = `${Utils.formatDate(start)} · ${Utils.formatTime(start)}${place ? " · " + escapeHtml(place) : ""}`;
            return `
                <a class="lp-feed-comingup-item" href="event-detail.html?sessionId=${encodeURIComponent(s._id)}">
                    ${s.photoUrl
                        ? `<img class="lp-feed-comingup-thumb" src="${escapeHtml(s.photoUrl)}" loading="lazy">`
                        : `<div class="lp-feed-comingup-thumb"></div>`
                    }
                    <div class="lp-feed-comingup-text">
                        <div class="lp-feed-comingup-title">${escapeHtml(s.title || "")}</div>
                        <div class="lp-feed-comingup-meta">${meta}</div>
                    </div>
                </a>
            `;
        }).join("");
    }

    async function fetchComingUp() {
        if (comingUpEvents !== null) return;
        try {
            const { BASE_URL, API_KEY } = window.CONFIG;
            const from = new Date();
            const to = new Date(from.getTime() + 14 * 24 * 60 * 60 * 1000);
            const params = new URLSearchParams({ fromDate: fmtISODate(from), toDate: fmtISODate(to) });

            const res = await fetch(`${BASE_URL}/reading-sessions?${params}`, {
                headers: { "X-API-KEY": API_KEY }
            });
            if (res.status === 404) {
                comingUpEvents = [];
            } else {
                if (!res.ok) throw new Error("Failed to load upcoming events");
                const json = await res.json();
                const raw = Array.isArray(json.data) ? json.data : [];
                const now = Date.now();
                comingUpEvents = raw
                    .filter(s => new Date(s.startTime).getTime() >= now)
                    .slice(0, 5);
            }
        } catch (err) {
            console.error("Failed to load upcoming events:", err);
            comingUpEvents = [];
        }
        renderComingUp();
    }

    // Back from a post (page restored from the back/forward cache): refetch so new
    // reactions and replies show, keeping the scroll position.
    window.addEventListener("pageshow", e => {
        if (!e.persisted || !feedPosts.length) return;
        try { sessionStorage.setItem("feedScrollY", String(window.scrollY)); } catch (err) { }
        loadFeedList();
    });

    window.initFeedTab = function () {
        renderFeedSkeleton();
        fetchLevels();
        loadFeedList();
        renderComposeAvatar();
        fetchComingUp();
    };

    /* ---------------- Full-screen photo viewer (tap to maximize) ---------------- */

    let viewerPhotoUrls = [];
    let viewerIndex = 0;

    function renderFeedPhotoViewer() {
        const track = document.getElementById("feedPhotoViewerTrack");
        track.innerHTML = viewerPhotoUrls.map(url => `
            <div class="feed-viewer-slide">
                <img src="${escapeHtml(url)}">
            </div>
        `).join("");
        track.style.transform = `translateX(-${viewerIndex * 100}%)`;
    }

    window.openFeedPhotoViewer = function (event, postId, index) {
        event.stopPropagation();
        const post = feedPosts.find(p => p._id === postId);
        if (!post || !post.photoUrls || !post.photoUrls.length) return;

        viewerPhotoUrls = post.photoUrls;
        viewerIndex = index;
        renderFeedPhotoViewer();
        document.getElementById("feedPhotoViewer").hidden = false;
    };

    window.closeFeedPhotoViewer = function () {
        document.getElementById("feedPhotoViewer").hidden = true;
    };

    (function initFeedPhotoViewerSwipe() {
        const viewer = document.getElementById("feedPhotoViewer");
        if (!viewer) return;

        let touchStartX = null;
        viewer.addEventListener("touchstart", (e) => { touchStartX = e.touches[0].clientX; });
        viewer.addEventListener("touchend", (e) => {
            if (touchStartX === null) return;
            const dx = e.changedTouches[0].clientX - touchStartX;
            if (Math.abs(dx) > 40) {
                if (dx < 0 && viewerIndex < viewerPhotoUrls.length - 1) viewerIndex++;
                else if (dx > 0 && viewerIndex > 0) viewerIndex--;
                renderFeedPhotoViewer();
            }
            touchStartX = null;
        });
    })();

    checkFeedUnread(); // runs once, unconditionally, on every index.html load
})();
