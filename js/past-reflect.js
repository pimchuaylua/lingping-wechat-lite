/**
 * past-reflect.js: reflection bits on Past Sessions (past-sessions.html).
 *
 *   PastReflect.sectionHtml(session)  the card's reflect footer, from session.myReflect
 *   PastReflect.loadBanner(el)        "You got 3 kudos this month" (GET /kudos/received/summary)
 *
 * myReflect = { canReflect, rated, reflection, positiveTags (labels, 4–5 stars
 * only), kudosTo (names), reflectionMentions } or null (hosted, or reflections switched off).
 * Stars and 1–3 star tags never reach this page.
 */
(function () {
    function tr(key, en, vars) {
        let s = typeof t === "function" ? t(key) : "";
        if (!s || s === key) s = en;
        return String(s).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? vars[k] : m));
    }

    function esc(v) {
        return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    function joinNames(names) {
        if (names.length <= 1) return names[0] || "";
        return `${names.slice(0, -1).join(", ")}${tr("rfAnd", " and ")}${names[names.length - 1]}`;
    }

    const shorten = (text, max = 60) => {
        const chars = Array.from(text);
        return chars.length > max ? `${chars.slice(0, max).join("").trimEnd()}…` : text;
    };

    const STAR = `<svg width="32" height="32" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2.8l2.75 5.57 6.15.9-4.45 4.33 1.05 6.12L12 16.83 6.5 19.72l1.05-6.12L3.1 9.27l6.15-.9z" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
    const HEART = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20.8 5.6a5.2 5.2 0 0 0-7.4 0L12 7l-1.4-1.4a5.2 5.2 0 1 0-7.4 7.4L12 21.8l8.8-8.8a5.2 5.2 0 0 0 0-7.4z"/></svg>`;

    function reflectUrl(sessionId, rating) {
        return `reflect.html?sessionId=${encodeURIComponent(sessionId)}&source=past_sessions${rating ? `&rating=${rating}` : ""}`;
    }

    function sectionHtml(session) {
        const r = session.myReflect;
        if (!r) return "";
        const id = session._id;
        const tags = (r.positiveTags || []).map(l => window.ReflectLabels ? ReflectLabels.fromEnglish(l) : l);
        const kudosTo = r.kudosTo || [];

        // Something to show: their reflection, positive tags, who they thanked.
        if (r.reflection || tags.length || kudosTo.length) {
            const line = [
                tags.join(", "),
                kudosTo.length ? tr("prKudosTo", "kudos to {names}", { names: joinNames(kudosTo) }) : ""
            ].filter(Boolean).join(" · ");
            return `
                <div class="pr-section">
                    <div class="pr-box">
                        ${r.reflection ? `
                            <p class="pr-box-label">${esc(tr("prYourReflection", "Your reflection"))}</p>
                            <p class="pr-box-text">${Mentions.html(r.reflection, r.reflectionMentions)}</p>` : ""}
                        ${line ? `<p class="pr-box-line">${esc(line)}</p>` : ""}
                    </div>
                    ${r.canReflect ? `<a class="pr-link" href="${esc(reflectUrl(id))}">${esc(tr("prEdit", "Edit"))}</a>` : ""}
                </div>`;
        }

        if (!r.canReflect) return "";

        // Not rated yet: the stars, same as the home card.
        if (!r.rated) {
            const stars = [1, 2, 3, 4, 5].map(n => {
                const aria = n === 1 ? tr("rcStarAria1", "Rate it 1 star") : tr("rcStarAriaN", "Rate it {n} stars", { n });
                return `<a class="pr-star" href="${esc(reflectUrl(id, n))}" aria-label="${esc(aria)}">${STAR}</a>`;
            }).join("");
            return `
                <div class="pr-rate">
                    <p class="pr-rate-title">${esc(tr("rfFeelTitle", "How did you feel?"))}</p>
                    <div class="pr-stars">${stars}</div>
                    <p class="pr-rate-sub">${esc(tr("prTapStar", "Tap a star to reflect and thank people · 1 min"))}</p>
                </div>`;
        }

        // Rated, but nothing else to show (skipped the rest): pick it up again.
        return `
            <div class="pr-section pr-section-btn">
                <a class="pr-reflect-btn" href="${esc(reflectUrl(id))}">${esc(tr("prReflect", "Reflect"))}</a>
            </div>`;
    }

    async function loadBanner(el) {
        const userId = localStorage.getItem("userId");
        if (!el || !userId) return;
        const { BASE_URL, API_KEY } = window.CONFIG;
        let data = null;
        try {
            const res = await fetch(`${BASE_URL}/kudos/received/summary?userId=${encodeURIComponent(userId)}`, { headers: { "X-API-KEY": API_KEY } });
            if (res.ok) data = (await res.json())?.data || null;
        } catch (e) { /* no banner */ }
        const n = data?.thisMonthCount || 0;
        // past-sessions.html#kudos (the profile's "Read your notes") opens the
        // list even when none came this month.
        const wantList = location.hash === "#kudos";
        if (n <= 0 && !wantList) { el.hidden = true; return; }

        const latest = data.latest;
        let sub = "";
        if (latest?.fromName) {
            const tagText = latest.tag && window.ReflectLabels ? ReflectLabels.kudos(latest.tag, latest.tagLabel) : latest.tagLabel;
            sub = latest.note && !tagText
                ? tr("prKudosNote", "“{note}” from {name}", { note: shorten(latest.note), name: latest.fromName })
                : tagText
                ? tr("prKudosFrom", "“{tag}” from {name}", { tag: tagText, name: latest.fromName })
                : tr("prKudosFromName", "From {name}", { name: latest.fromName });
            if (n > 1) sub += tr("prAndMore", ", and {n} more", { n: n - 1 });
        }
        el.innerHTML = `
            <span class="pr-banner-ic">${HEART}</span>
            <div class="pr-banner-text">
                <p class="pr-banner-title">${esc(n <= 0 ? tr("prKudosAll", "Kudos you received") : n === 1 ? tr("prKudosMonth1", "You got 1 kudos this month") : tr("prKudosMonth", "You got {n} kudos this month", { n }))}</p>
                ${sub ? `<p class="pr-banner-sub">${esc(sub)}</p>` : ""}
            </div>
            <button type="button" class="pr-see-all" aria-expanded="false" aria-controls="kudosList">${esc(tr("prSeeAll", "See all"))}</button>`;
        el.hidden = false;

        const list = document.createElement("div");
        list.className = "pr-kudos-list";
        list.id = "kudosList";
        list.hidden = true;
        el.after(list);

        const btn = el.querySelector(".pr-see-all");
        let loaded = false;
        btn.addEventListener("click", async () => {
            const open = list.hidden;
            list.hidden = !open;
            btn.setAttribute("aria-expanded", String(open));
            btn.textContent = open ? tr("prShowLess", "Show less") : tr("prSeeAll", "See all");
            if (open && !loaded) {
                loaded = true;
                list.innerHTML = `<p class="pr-kudos-msg">${esc(tr("loading", "Loading..."))}</p>`;
                try {
                    const res = await fetch(`${BASE_URL}/kudos/received?userId=${encodeURIComponent(userId)}`, { headers: { "X-API-KEY": API_KEY } });
                    if (!res.ok) throw new Error(`HTTP ${res.status}`);
                    list.innerHTML = kudosListHtml((await res.json())?.data || []);
                } catch (e) {
                    loaded = false;
                    list.innerHTML = `<p class="pr-kudos-msg">${esc(tr("prKudosLoadFailed", "Couldn't load your kudos."))}</p>`;
                }
            }
        });
        if (wantList) { btn.click(); el.scrollIntoView({ block: "start" }); }
    }

    const TINTS = ["#F7B267", "#F6D7B0", "#CFE3F7", "#D6EBD3", "#E9D6F2", "#F8D3D0"];
    function avatar(person) {
        if (person?.profilePic) return `<img class="pr-kudos-av" src="${esc(person.profilePic)}" alt="" width="32" height="32" loading="lazy">`;
        const name = (person?.displayName || "?").trim();
        return `<span class="pr-kudos-av" style="background:${TINTS[(name.codePointAt(0) || 0) % TINTS.length]}" aria-hidden="true">${esc((Array.from(name)[0] || "?").toUpperCase())}</span>`;
    }

    function sessionDate(iso) {
        const d = new Date(iso);
        if (!Number.isFinite(d.getTime())) return "";
        const lang = window.getSiteLanguage ? getSiteLanguage() : "en";
        const locale = lang === "zh" ? "zh-CN" : lang === "th" ? "th-TH" : "en-US";
        return d.toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric" });
    }

    // Kudos, session and date on the left; who sent it on the right.
    function kudosListHtml(items) {
        if (!items.length) return `<p class="pr-kudos-msg">${esc(tr("prNoKudos", "No kudos yet."))}</p>`;
        return `<ul class="pr-kudos-ul">${items.map(k => {
            const where = [k.session?.title, k.session ? sessionDate(k.session.startTime) : ""].filter(Boolean).join(" · ");
            const from = k.from?.displayName || tr("prSomeone", "Someone");
            return `
                <li class="pr-kudos-item">
                    <div class="pr-kudos-main">
                        ${k.tags?.length ? `<p class="pr-kudos-tags">${esc(k.tags.map((key, i) => window.ReflectLabels ? ReflectLabels.kudos(key, k.tagLabels?.[i] || key) : (k.tagLabels?.[i] || key)).join(", "))}</p>` : ""}
                        ${where ? `<p class="pr-kudos-where">${esc(where)}</p>` : ""}
                        ${k.note ? `<p class="pr-kudos-note">\u201C${esc(k.note)}\u201D</p>` : ""}
                    </div>
                    <div class="pr-kudos-from">${avatar(k.from)}<span>${esc(from)}</span></div>
                </li>`;
        }).join("")}</ul>`;
    }

    window.PastReflect = { sectionHtml, loadBanner };
})();
