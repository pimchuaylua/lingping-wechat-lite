/**
 * profile-posts.js
 * The "Posts" section on view-profile.html: one member's feed posts, newest first.
 *
 *   ProfilePosts.mount(sectionEl, { userId, name, isOwn })
 *
 * GET /feed?authorId=<id>&limit=10&cursor=&userId=<viewer>
 *   → { data: [feed items], nextCursor, total (first page only) }
 * Cards are simple (no reaction/reply buttons): top line, text, session chip,
 * photos, reactions + replies. The whole card links to the post page.
 * Reaction colours/icons come from js/feed-interactions.js (REACTIONS).
 */
(function () {
    const PAGE = 10;
    const FI = () => window.FeedInteractions;

    function tr(key, fallback, vars) {
        let text = fallback;
        if (typeof window.t === "function") {
            const v = window.t(key);
            if (v && v !== key) text = v;
        }
        return vars ? String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : text;
    }
    const esc = v => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

    function locale() {
        const lang = window.getSiteLanguage ? window.getSiteLanguage() : "en";
        return lang === "zh" ? "zh-CN" : lang === "th" ? "th-TH" : "en-US";
    }

    // "Dec 3"; with the year when it isn't this year ("Nov 30, 2025").
    function postDate(iso) {
        const d = new Date(iso);
        if (isNaN(d)) return "";
        const opts = { month: "short", day: "numeric" };
        if (d.getFullYear() !== new Date().getFullYear()) opts.year = "numeric";
        return d.toLocaleDateString(locale(), opts);
    }

    function sessionChipHtml(session) {
        if (!session?._id) return "";
        const start = session.startTime ? new Date(session.startTime) : null;
        const date = start && !isNaN(start) ? start.toLocaleDateString(locale(), { weekday: "short", month: "short", day: "numeric" }) : "";
        const from = [tr("fromSession", "From session"), date].filter(Boolean).join(" · ");
        const thumb = session.photoUrl
            ? `<img class="pp-chip-thumb" src="${esc(session.photoUrl)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'pp-chip-thumb'}))">`
            : `<span class="pp-chip-thumb"></span>`;
        return `<a class="pp-chip" href="past-session.html?sessionId=${encodeURIComponent(session._id)}">
            ${thumb}
            <span class="pp-chip-text">
                <span class="pp-chip-from">${esc(from)}</span>
                <span class="pp-chip-title">${esc(session.title || "")}</span>
            </span>
        </a>`;
    }

    // Up to 4 tiles: phones show 3 (the 3rd gets "+N" over n − 3), desktop 4 ("+N" over n − 4).
    function photosHtml(urls, name) {
        const photos = (urls || []).filter(u => typeof u === "string" && u.trim());
        if (!photos.length) return "";
        const alt = tr("ppPhotoAlt", "Photo from {name}'s post", { name });
        const tiles = photos.slice(0, 4).map((url, i) => {
            const moreMobile = i === 2 && photos.length > 3 ? `<span class="pp-more pp-more--m">+${photos.length - 3}</span>` : "";
            const moreDesk = i === 3 && photos.length > 4 ? `<span class="pp-more pp-more--d">+${photos.length - 4}</span>` : "";
            return `<span class="pp-photo${i === 3 ? " pp-photo--4" : ""}"><img src="${esc(url)}" alt="${esc(alt)}" loading="lazy">${moreMobile}${moreDesk}</span>`;
        }).join("");
        return `<div class="pp-photos">${tiles}</div>`;
    }

    function bottomHtml(post) {
        const fi = FI();
        const total = Math.max(0, Number(post.reactionTotal) || 0);
        const replies = Math.max(0, Number(post.replyCount) || 0);
        if (!total && !replies) return `<div class="pp-bottom">${esc(tr("ppNoReactions", "No reactions yet"))}</div>`;
        let reactions = "";
        if (total && fi) {
            const top = (post.topReactions && post.topReactions.length ? post.topReactions : fi.topReactions(post.reactionCounts || {})).slice(0, 2);
            const circles = top.map(k => {
                const r = fi.REACTIONS.find(x => x.key === k);
                return r ? `<span class="pp-rcircle" style="background:${r.color}">${fi.svg(r.icon, { size: 11, stroke: 2.2, fill: r.fill ? "#fff" : "none", color: "#fff" })}</span>` : "";
            }).join("");
            const label = tr(total === 1 ? "ppReactionOne" : "ppReactions", total === 1 ? "1 reaction" : "{n} reactions", { n: total });
            reactions = `<span class="pp-reactions"><span class="pp-stack" aria-hidden="true">${circles}</span><span aria-label="${esc(label)}">${total}</span></span>`;
        }
        const replyText = replies ? `<span>${esc(tr(replies === 1 ? "frReplyOne" : "frReplies", replies === 1 ? "1 reply" : "{n} replies", { n: replies }))}</span>` : "";
        return `<div class="pp-bottom">${reactions}${replyText}</div>`;
    }

    function cardEl(post, name) {
        const article = document.createElement("article");
        article.className = "pp-card";
        const city = String(post.city || "").trim();
        const top = [city, postDate(post.createdAt)].filter(Boolean).join(" · ");
        const snippet = String(post.thoughts || "").trim().slice(0, 80);
        const linkLabel = tr("ppOpenPost", "Open post from {date}", { date: postDate(post.createdAt) }) + (snippet ? `: ${snippet}` : "");
        article.innerHTML = `
            <a class="pp-stretch" href="feed-detail.html?postId=${encodeURIComponent(post._id)}" aria-label="${esc(linkLabel)}"></a>
            <div class="pp-top"><span>${esc(top)}</span>${FI()?.editLinkHtml?.(post) || ""}</div>
            ${String(post.thoughts || "").trim() ? `<p class="pp-text"></p>` : ""}
            ${sessionChipHtml(post.session)}
            ${photosHtml(post.photoUrls, name)}
            ${bottomHtml(post)}`;
        const text = article.querySelector(".pp-text");
        if (text) text.innerHTML = Mentions.html(post.thoughts, post.mentions); // escaped, names linked
        // The post page opens instantly from this cached copy.
        article.querySelector(".pp-stretch").addEventListener("click", () => {
            try { localStorage.setItem("selectedFeedPost", JSON.stringify(post)); } catch (e) { }
        });
        return article;
    }

    function skeletonHtml() {
        return Array.from({ length: 3 }, () => `
            <div class="pp-card pp-skeleton" aria-hidden="true">
                <span class="pp-skel" style="width:40%"></span>
                <span class="pp-skel" style="width:95%;height:14px"></span>
                <span class="pp-skel" style="width:80%;height:14px"></span>
                <span class="pp-skel" style="width:30%"></span>
            </div>`).join("");
    }

    async function fetchPage(authorId, cursor) {
        const { BASE_URL, API_KEY } = window.CONFIG;
        const params = new URLSearchParams({ authorId, limit: String(PAGE) });
        if (cursor) params.set("cursor", cursor);
        const viewer = localStorage.getItem("userId");
        if (viewer) params.set("userId", viewer); // fills myReaction. TODO: replace with JWT.
        const res = await fetch(`${BASE_URL}/feed?${params}`, { headers: { "X-API-KEY": API_KEY } });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || json.status === false) throw new Error(`GET /feed?authorId failed: ${res.status}`);
        return { items: Array.isArray(json.data) ? json.data : [], nextCursor: json.nextCursor || null, total: json.total };
    }

    function mount(section, { userId, name, isOwn }) {
        const displayName = name || tr("frMember", "Lingping member");
        section.innerHTML = `
            <h2 class="pp-heading" id="ppHeading">${esc(tr("ppPosts", "Posts"))}<span class="pp-total" id="ppTotal"></span></h2>
            <div class="pp-list" id="ppList">${skeletonHtml()}</div>
            <div class="pp-foot" id="ppFoot"></div>`;
        section.setAttribute("aria-labelledby", "ppHeading");
        const list = section.querySelector("#ppList");
        const foot = section.querySelector("#ppFoot");
        const totalEl = section.querySelector("#ppTotal");
        let cursor = null;
        let shown = 0;

        function setTotal(n) {
            totalEl.textContent = typeof n === "number" && n > 0 ? ` · ${n}` : "";
        }

        function renderEmpty() {
            setTotal(0);
            list.innerHTML = isOwn
                ? `<div class="pp-card pp-empty"><p>${esc(tr("ppEmptyOwn", "Share what you learned at a session."))}</p>
                       <a class="pp-share" href="share-to-feed.html">${esc(tr("ppShare", "Share a post"))}</a></div>`
                : `<div class="pp-card pp-empty"><p>${esc(tr("ppEmptyOther", "{name} hasn't shared any posts yet.", { name: displayName }))}</p></div>`;
            foot.innerHTML = "";
        }

        function renderMore() {
            foot.innerHTML = "";
            if (!cursor) return;
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "pp-more-btn";
            btn.textContent = tr("ppShowMore", "Show more posts");
            btn.addEventListener("click", () => load(true, btn));
            foot.appendChild(btn);
        }

        async function load(more, btn) {
            if (btn) { btn.disabled = true; btn.setAttribute("aria-busy", "true"); }
            try {
                const page = await fetchPage(userId, more ? cursor : null);
                if (!more) {
                    list.innerHTML = "";
                    setTotal(page.total);
                    if (!page.items.length) return renderEmpty();
                }
                page.items.forEach(post => list.appendChild(cardEl(post, displayName)));
                shown += page.items.length;
                cursor = page.nextCursor;
                renderMore();
            } catch (err) {
                console.error(err);
                if (!more) {
                    list.innerHTML = `<div class="pp-card pp-error"><p>${esc(tr("ppLoadError", "Couldn't load posts."))}</p>
                        <button type="button" class="pp-retry">${esc(tr("hsTryAgain", "Try again"))}</button></div>`;
                    list.querySelector(".pp-retry").addEventListener("click", () => { list.innerHTML = skeletonHtml(); load(false); });
                    foot.innerHTML = "";
                } else {
                    if (btn) { btn.disabled = false; btn.removeAttribute("aria-busy"); }
                    FI()?.toast?.(tr("ppLoadError", "Couldn't load posts."));
                }
            }
        }

        load(false);
    }

    window.ProfilePosts = { mount, postDate };
})();
