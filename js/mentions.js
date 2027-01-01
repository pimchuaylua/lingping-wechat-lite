/**
 * mentions.js: "@Name" mentions in posts.
 *
 *   Mentions.html(text, mentions, format)   post text as HTML, each @Name a bold link to the
 *                                           profile. `format` escapes the text in between.
 *   Mentions.picker(textarea, list, opts)   the "People from this session" list under a textarea
 *       opts: { people: [{ _id, displayName, profilePic, isHost }], avatar(person), onChange() }
 *             `mentions`: who the text in the box already mentions (coming back to it)
 *       → { mentioned(), isOpen(), refresh() }
 *
 * mentions = [{ userId, name }] as the API returns them. Where a name sits in the
 * text follows the same rules as the backend (src/learnings/utils/mentions.ts).
 */
(function () {
    const WORD = /[\p{Script=Latin}\p{N}_]/u;
    const BEFORE = /[\p{Script=Latin}\p{N}_/]/u; // "me@Guy" and "x.com/@Guy" aren't mentions
    const QUERY_MAX = 40;

    function tr(key, en) {
        const s = typeof t === "function" ? t(key) : "";
        return !s || s === key ? en : s;
    }

    function esc(v) {
        return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    // Every "@Name": [{ start, end, people }], `people` being everyone with that
    // name. The longest name wins ("@Ann Lee" over "@Ann"); "@Ann" isn't found in
    // "@Anna", but Thai and Chinese have no spaces, so there any next letter is fine.
    function places(text, mentions) {
        const sorted = (mentions || []).filter(m => m.name).sort((a, b) => b.name.length - a.name.length);
        const out = [];
        let at = sorted.length ? text.indexOf("@") : -1;
        while (at !== -1) {
            let from = at + 1;
            if (!(at && BEFORE.test(text[at - 1]))) {
                const fits = sorted.filter(m => {
                    if (!text.startsWith(m.name, at + 1)) return false;
                    const next = Array.from(text.slice(at + 1 + m.name.length, at + 3 + m.name.length))[0];
                    return !(next && WORD.test(Array.from(m.name).pop()) && WORD.test(next));
                });
                if (fits.length) {
                    from = at + 1 + fits[0].name.length;
                    out.push({ start: at, end: from, people: fits.filter(m => m.name === fits[0].name) });
                }
            }
            at = text.indexOf("@", from);
        }
        return out;
    }

    function html(text, mentions, format = esc) {
        const value = String(text || "");
        const used = new Set();
        let out = "";
        let from = 0;
        places(value, mentions).forEach(p => {
            // People sharing a name take its places in the order they were mentioned.
            const who = p.people.find(m => !used.has(m.userId)) || p.people[0];
            used.add(who.userId);
            out += `${format(value.slice(from, p.start))}<a class="mention" href="view-profile.html?userId=${encodeURIComponent(who.userId)}">${esc(value.slice(p.start, p.end))}</a>`;
            from = p.end;
        });
        return out + format(value.slice(from));
    }

    function picker(ta, list, { people, avatar, onChange, mentions = [] }) {
        const all = people.map(p => ({ userId: p._id, name: p.displayName, person: p }));
        let picks = [];      // { start, userId } chosen from the list: tells same names apart
        let last = ta.value;
        let open = null;     // { at, matches, active }
        let dismissed = -1;  // the "@" closed with Escape

        // The same names again, in the order they were mentioned.
        places(ta.value, all).forEach(p => {
            const who = mentions.find(m => p.people.some(x => x.userId === m.userId) && !picks.some(k => k.userId === m.userId));
            if (who) picks.push({ start: p.start, userId: who.userId });
        });

        // Move the picks along with an edit; drop any it went through.
        function follow() {
            const now = ta.value;
            if (now === last) return;
            let head = 0;
            while (head < last.length && head < now.length && last[head] === now[head]) head++;
            let tail = 0;
            while (tail < last.length - head && tail < now.length - head && last[last.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
            const cut = last.length - tail;
            const shift = now.length - last.length;
            const nameOf = id => all.find(p => p.userId === id).name;
            picks = picks
                .filter(k => k.start + 1 + nameOf(k.userId).length <= head || k.start >= cut)
                .map(k => k.start >= cut ? { ...k, start: k.start + shift } : k);
            if (dismissed >= cut) dismissed += shift;
            last = now;
        }

        // Who the text mentions, in order, once each. A name typed by hand counts
        // when only one person has it.
        function mentioned() {
            follow();
            const out = [];
            places(ta.value, all).forEach(p => {
                const pick = picks.find(k => k.start === p.start);
                const who = pick ? p.people.find(m => m.userId === pick.userId) : p.people.length === 1 ? p.people[0] : null;
                if (who && !out.some(m => m.userId === who.userId)) out.push({ userId: who.userId, name: who.name });
            });
            return out;
        }

        function find() {
            const caret = ta.selectionStart;
            if (caret !== ta.selectionEnd) return null;
            const before = ta.value.slice(0, caret);
            const at = before.lastIndexOf("@");
            if (at === -1 || at === dismissed || (at && BEFORE.test(before[at - 1]))) return null;
            if (picks.some(k => k.start === at)) return null;
            const query = before.slice(at + 1).toLowerCase();
            if (query.length > QUERY_MAX || /\n|^\s/.test(query)) return null;
            const matches = all.filter(p => {
                const name = p.name.toLowerCase();
                return name.startsWith(query) || name.split(/\s+/).some(w => w.startsWith(query));
            });
            return matches.length ? { at, matches, active: 0 } : null;
        }

        function draw() {
            list.hidden = !open;
            if (!open) {
                list.innerHTML = "";
                ta.removeAttribute("aria-activedescendant");
                return;
            }
            list.innerHTML = `
                <p class="mention-h" id="${list.id}H">${esc(tr("mentionPeople", "People from this session"))}</p>
                <div class="mention-options" role="listbox" aria-labelledby="${list.id}H">
                    ${open.matches.map((m, i) => `
                        <div class="mention-option" role="option" id="${list.id}${i}" data-i="${i}" aria-selected="${i === open.active}">
                            ${avatar(m.person)}
                            <span class="mention-name">${esc(m.name)}</span>
                            ${m.person.isHost ? `<span class="mention-role">${esc(tr("mentionHost", "Host"))}</span>` : ""}
                        </div>`).join("")}
                </div>`;
            ta.setAttribute("aria-activedescendant", `${list.id}${open.active}`);
            list.querySelector('[aria-selected="true"]').scrollIntoView({ block: "nearest" });
        }

        // Above a phone's keyboard: bring the text box up when the list is cut off.
        function makeRoom() {
            const visible = window.visualViewport ? visualViewport.height : innerHeight;
            if (list.getBoundingClientRect().bottom > visible - 84) window.scrollBy(0, ta.getBoundingClientRect().top - 12);
        }

        function refresh() {
            follow();
            const was = open;
            open = find();
            if (open && was && was.at === open.at) {
                const same = open.matches.indexOf(was.matches[was.active]);
                if (same > 0 && open.matches.length === was.matches.length) open.active = same;
            }
            draw();
            if (open && !was) makeRoom();
            onChange();
        }

        function pick(i) {
            follow();
            const { at, matches } = open;
            const who = matches[i];
            const end = ta.selectionStart;
            const gap = ta.value[end] === " " ? 1 : 0;
            const insert = `@${who.name} `;
            if (ta.maxLength > 0 && ta.value.length - (end + gap - at) + insert.length > ta.maxLength) return;
            ta.setRangeText(insert, at, end + gap, "end");
            follow();
            picks.push({ start: at, userId: who.userId });
            ta.focus();
            refresh();
        }

        ta.setAttribute("aria-autocomplete", "list");
        ta.setAttribute("aria-controls", list.id);
        ta.addEventListener("input", refresh);
        ta.addEventListener("click", refresh);
        ta.addEventListener("keyup", e => {
            if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) refresh();
        });
        ta.addEventListener("keydown", e => {
            if (!open || e.isComposing) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                const n = open.matches.length;
                open.active = (open.active + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
                draw();
            } else if (e.key === "Enter") {
                pick(open.active);
            } else if (e.key === "Escape") {
                dismissed = open.at;
                refresh();
            } else return;
            e.preventDefault();
        });
        list.addEventListener("mousedown", e => e.preventDefault()); // keep the keyboard up
        list.addEventListener("click", e => {
            const option = e.target.closest("[data-i]");
            if (option && open) pick(Number(option.dataset.i));
        });

        return {
            mentioned,
            isOpen: () => !!open,
            refresh
        };
    }

    window.Mentions = { html, picker };
})();
