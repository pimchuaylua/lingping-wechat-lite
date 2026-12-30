/**
 * member-row.js
 * One member row, shared by the Add co-host search (js/cohost-picker.js) and
 * "Invite Lingping friends" (js/invite-card.js):
 *   [44px avatar] [name / note] [action slot]
 *
 *   MemberRow.html(person, opts)    → row HTML
 *     person: { id, name, pic }
 *     opts.classes   { row, person, text, name, note } (defaults mr-*; the co-host sheet passes its ch-* ones)
 *     opts.profile   { type: "button" | "link" | "none", href, label, attr }  how the avatar/name open the profile
 *     opts.nameHtml  name markup (default: the escaped name), e.g. with the matched prefix in bold
 *     opts.tagHtml   markup beside the name (e.g. a level); wraps under a long name
 *     opts.noteHtml  note markup (escaped by the caller)
 *     opts.action    action-slot markup (Invite / Add / status…)
 *     opts.after     markup under the row text (e.g. an error line)
 *     opts.attrs     extra attributes on the row element
 *   MemberRow.avatarHtml(person, size, cls)   photo with the initial underneath (initial shows if the photo fails)
 *   MemberRow.highlight(name, query)          escaped name with the matched prefix in <b>
 */
(function () {
    // [background, text]: each person always gets the same pair (hash of their id).
    const AVATAR_COLORS = [
        ["#f7d9b5", "#7a4a12"],
        ["#cfe2f7", "#1d4f86"],
        ["#d8edd5", "#2e6b33"],
        ["#f6b55e", "#5a3300"],
        ["#e6dcf7", "#4b3a86"],
        ["#f7d0d6", "#8a2b3c"]
    ];

    const esc = str => String(str ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

    function colorFor(id) {
        let h = 0;
        for (const ch of String(id || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
        return AVATAR_COLORS[h % AVATAR_COLORS.length];
    }

    function avatarHtml(person, size, cls = "mr-avatar") {
        const [bg, fg] = colorFor(person.id);
        const initial = esc((person.name || "?").trim().charAt(0).toUpperCase() || "?");
        const style = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px;background:${bg};color:${fg};`;
        // Broken photo URLs fall back to the initial.
        const img = person.pic ? `<img src="${esc(person.pic)}" alt="" onerror="this.remove()">` : "";
        return `<span class="${cls}" style="${style}" aria-hidden="true">${initial}${img}</span>`;
    }

    // "Plo" + "Ploy" → "<b>Plo</b>y". Matches the start of the name, else the start of
    // a later word ("Ben" in "Anna Ben"); no match → just the escaped name.
    function highlight(name, query) {
        const n = String(name || ""), q = String(query || "").trim();
        if (!q) return esc(n);
        const lower = n.toLocaleLowerCase(), ql = q.toLocaleLowerCase();
        let at = lower.startsWith(ql) ? 0 : -1;
        if (at < 0) {
            const m = new RegExp(`(^|\\s)${ql.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u").exec(lower);
            if (m) at = m.index + m[1].length;
        }
        if (at < 0) return esc(n);
        return `${esc(n.slice(0, at))}<b>${esc(n.slice(at, at + q.length))}</b>${esc(n.slice(at + q.length))}`;
    }

    const DEFAULT_CLASSES = { row: "mr-row", person: "mr-person", text: "mr-text", name: "mr-name", note: "mr-note", avatar: "mr-avatar" };

    function html(person, opts = {}) {
        const c = { ...DEFAULT_CLASSES, ...(opts.classes || {}) };
        const avatar = opts.avatar ?? avatarHtml(person, 44, c.avatar);
        const p = opts.profile || { type: "none" };
        const label = p.label ? ` aria-label="${esc(p.label)}"` : "";
        const avatarWrap = p.type === "button"
            ? `<button type="button" class="${c.person}" ${p.attr || ""}${label}>${avatar}</button>`
            : p.type === "link"
                ? `<a class="${c.person}" href="${esc(p.href)}" tabindex="-1" aria-hidden="true">${avatar}</a>`
                : avatar;
        // As a link, the name is the one focusable profile link (the avatar link above is skipped).
        const nameInner = opts.nameHtml ?? esc(person.name);
        const name = p.type === "link"
            ? `<a class="${c.name}" href="${esc(p.href)}"${label}>${nameInner}</a>`
            : `<div class="${c.name}">${nameInner}</div>`;
        const textAttr = p.type === "button" && p.textAttr ? ` ${p.textAttr}` : "";
        return `
                <div class="${c.row}"${opts.attrs ? " " + opts.attrs : ""}>
                    ${avatarWrap}
                    <div class="${c.text}"${textAttr}>
                        ${opts.tagHtml ? `<div class="mr-name-line">${name}${opts.tagHtml}</div>` : name}
                        <div class="${c.note}">${opts.noteHtml ?? ""}</div>
                        ${opts.after || ""}
                    </div>
                    ${opts.action || ""}
                </div>`;
    }

    window.MemberRow = { html, avatarHtml, highlight, colorFor, esc };
})();
