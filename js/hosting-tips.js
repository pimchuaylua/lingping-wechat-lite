/**
 * hosting-tips.js: the 10 hosting tips, on "You're all set. Enjoy!" (js/hosting-done.js) and
 * on a host's own event page (js/event-page.js).
 *
 *   HostingTips.first  { title, feels, text, chips, picture }   tip 1, the yellow card
 *   HostingTips.more   [{ title, text, icon }]                  tips 2 to 10, in order
 *   HostingTips.html({ button, open })  the tips, for inside an element with class hdn-tips.
 *     button  true → tips 2 to 10 are hidden behind a "Show 10 tips" button; else all show, no button
 *     open    with the button: true → start with all of them showing
 *   HostingTips.bind(el, onToggle)      makes that button work; onToggle(open) is optional
 *
 * Styles: assets/hosting-done.css (.hdn-tips). Needs js/host-content.js, js/host-slots.js.
 *
 * Tips 4 to 10 and most of tip 1 are the hosting guide's own texts (js/host-content.js,
 * GUIDE.tips.discussion), so edit those there. The rest is below, in en / zh / th.
 */
(function () {
    const D = HostContent.GUIDE.tips.discussion;
    const pick = texts => texts[HostContent.lang] || texts.en;

    const RELAX = {
        en: "Just relax. It's a good conversation, not a class!",
        zh: "放轻松，这是一次愉快的聊天，不是上课！",
        th: "ทำตัวสบายๆ นะ เรามาคุยกันสนุกๆ ไม่ใช่มาเรียน!"
    };
    const INTRODUCE = {
        en: { title: "Introduce ourselves", text: "Then welcome new members." },
        zh: { title: "大家先自我介绍一下", text: "然后欢迎新会员。" },
        th: { title: "แนะนำตัวกันก่อน", text: "แล้วต้อนรับสมาชิกใหม่" }
    };
    const WHY = {
        en: { title: "Share why you chose the topic", text: "Just a bit is enough. This makes it personal and keeps everyone engaged." },
        zh: { title: "说说你为什么选这个话题", text: "简单说几句就好。这样更亲切，大家也会更投入。" },
        th: { title: "เล่าว่าทำไมถึงเลือกหัวข้อนี้", text: "เล่าสั้นๆ ก็พอ จะได้รู้สึกเป็นกันเอง และทุกคนมีส่วนร่วม" }
    };

    const PICTURE_ALT = {
        en: "Three friends sitting close together in front of a globe, saying hello in Chinese, English and Thai",
        zh: "三位朋友紧挨着坐在地球前，用中文、英文和泰文打招呼",
        th: "เพื่อนสามคนนั่งใกล้กันหน้าลูกโลก ทักทายเป็นภาษาจีน อังกฤษ และไทย"
    };
    const PICTURE = `<img class="hdn-first-pic" src="assets/hosting-tips-friends.svg?v=202612301" width="1600" height="1195" alt="${pick(PICTURE_ALT)}">`;

    // Original drawings, decorative.
    const TIP_ICONS = {
      // Introduce yourself
      2: { bg: '#EEF0FB', accent: '#AAB5F0', ink: '#343C82',
        fill: 'M14.500 2.500h5A1.500 1.500 0 0 1 21 4v4a1.500 1.500 0 0 1-1.500 1.500h-2L15 11.500v-2h-.500A1.500 1.500 0 0 1 13 8V4a1.500 1.500 0 0 1 1.500-1.500z',
        line: 'M11.7 10a3.2 3.2 0 1 1-6.4 0a3.2 3.2 0 1 1 6.4 0zM2.500 20.500c.4-3.600 2.700-5.300 6-5.300s5.600 1.700 6 5.300' },
      // Share why you chose the topic
      3: { bg: '#FDEBEC', accent: '#F2A69F', ink: '#A3291E',
        fill: 'M12 14.800s-4.200-2.400-4.200-5.200a2.200 2.200 0 0 1 4.200-1a2.200 2.200 0 0 1 4.200 1c0 2.800-4.200 5.200-4.200 5.200z',
        line: 'M5 4h14a2 2 0 0 1 2 2v9.500a2 2 0 0 1-2 2h-6l-4.500 3.500v-3.500H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z' },
      // Use the session language as much as you can
      4: { bg: '#E3F1EA', accent: '#94CDB3', ink: '#2E5E4E',
        fill: 'M12.500 15.500H14a3 3 0 0 0 3-3V9h2.500A1.500 1.500 0 0 1 21 10.500v6.500a1.500 1.500 0 0 1-1.500 1.500V21l-3-2.500H14a1.500 1.500 0 0 1-1.500-1.500z',
        line: 'M4 3h9a1.500 1.500 0 0 1 1.500 1.500v7A1.500 1.500 0 0 1 13 13H8.500l-3 2.500V13H4a1.500 1.500 0 0 1-1.500-1.500v-7A1.500 1.500 0 0 1 4 3zM6.300 10.500l2.200-5 2.200 5M7.200 8.800h2.600' },
      // Stay curious: a conversation, not a Q&A
      5: { bg: '#FFF4DB', accent: '#F7A84A', ink: '#8A4B00',
        fill: 'M17.0 10.5a6.5 6.5 0 1 1-13.0 0a6.5 6.5 0 1 1 13.0 0z',
        line: 'M17.0 10.5a6.5 6.5 0 1 1-13.0 0a6.5 6.5 0 1 1 13.0 0zM15.300 15.300L20.500 20.500M8.600 9a1.900 1.900 0 1 1 2.700 1.700c-.6.300-.8.600-.8 1.200M10.500 14v.01' },
      // Give everyone a turn
      6: { bg: '#F3EAF6', accent: '#CFB0DE', ink: '#5A3D66',
        fill: 'M14.8 5a2.8 2.8 0 1 1-5.6 0a2.8 2.8 0 1 1 5.6 0zM8.0 17a2.8 2.8 0 1 1-5.6 0a2.8 2.8 0 1 1 5.6 0zM21.6 17a2.8 2.8 0 1 1-5.6 0a2.8 2.8 0 1 1 5.6 0z',
        line: 'M16.500 6.200a8 8 0 0 1 3.500 5.300M15 20a8 8 0 0 1-6 0M4 11.500a8 8 0 0 1 3.500-5.300' },
      // Keep it to one conversation
      7: { bg: '#EEF0FB', accent: '#AAB5F0', ink: '#343C82',
        fill: 'M8.5 18.5a2.5 2.5 0 1 1-5.0 0a2.5 2.5 0 1 1 5.0 0zM14.5 19a2.5 2.5 0 1 1-5.0 0a2.5 2.5 0 1 1 5.0 0zM20.5 18.5a2.5 2.5 0 1 1-5.0 0a2.5 2.5 0 1 1 5.0 0z',
        line: 'M5 2.500h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-5.500L12 14l-1.500-2.500H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2zM7.500 7h9' },
      // Let it flow, but stay on topic
      8: { bg: '#E3F1EA', accent: '#94CDB3', ink: '#2E5E4E',
        fill: 'M12 3v8.500h6z',
        line: 'M12 3v11M5 14h14l-2 3.500H7zM3 21c1.500-1.200 3-1.200 4.500 0s3 1.200 4.500 0 3-1.200 4.500 0 3 1.200 4.500 0' },
      // Keep it respectful
      9: { bg: '#FDEBEC', accent: '#F2A69F', ink: '#A3291E',
        fill: 'M12 15.500s-4-2.300-4-5a2.100 2.100 0 0 1 4-1a2.100 2.100 0 0 1 4 1c0 2.700-4 5-4 5z',
        line: 'M12 2.800l7.500 2.800v5.900c0 4.500-3 7.700-7.500 9.500-4.500-1.800-7.500-5-7.500-9.500V5.600z' },
      // Connection over perfection
      10: { bg: '#FFF4DB', accent: '#F7A84A', ink: '#8A4B00',
        fill: 'M12 6.800a6 6 0 0 1 0 10.400a6 6 0 0 1 0-10.400z',
        line: 'M15 12a6 6 0 1 1-12 0a6 6 0 1 1 12 0zM21 12a6 6 0 1 1-12 0a6 6 0 1 1 12 0z' },
    };
    const icon = n => {
        const { bg, accent, ink, fill, line } = TIP_ICONS[n];
        return `<span class="hdn-tip-icon" style="background:${bg}" aria-hidden="true"><svg width="27" height="27" viewBox="0 0 24 24"><path d="${fill}" fill="${accent}"/><path d="${line}" fill="none" stroke="${ink}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;
    };

    const { tr, esc } = HostSlots;
    const moreLabel = open => open ? tr("hdnShowLess") : tr("hdnShowTips", { n: HostingTips.more.length + 1 });

    function html({ button = false, open = false } = {}) {
        const { first, more } = HostingTips;
        const hidden = button && !open ? " hidden" : "";
        const tip = t => `
            <li class="hdn-tip">
                ${t.icon}
                <div><h3 class="hdn-tip-title">${esc(t.title)}</h3><p class="hdn-tip-text">${esc(t.text)}</p></div>
            </li>`;
        return `
                <div class="hdn-first">
                    ${first.picture}
                    <div class="hdn-first-body">
                        <h3 class="hdn-first-title">${esc(first.title)}</h3>
                        <p class="hdn-first-text"><strong>${esc(first.feels)}</strong> ${esc(first.text)}</p>
                        <ul class="hdn-pills">${first.chips.map(c => `<li>${esc(c)}</li>`).join("")}</ul>
                    </div>
                </div>
                <ul class="hdn-list"${hidden}>${more.map(tip).join("")}</ul>
                ${button ? `<button type="button" class="hdn-more" aria-expanded="${open}">${esc(moreLabel(open))}</button>` : ""}`;
    }

    function bind(el, onToggle) {
        const button = el.querySelector(".hdn-more");
        if (!button) return;
        button.addEventListener("click", () => {
            const open = button.getAttribute("aria-expanded") !== "true";
            button.setAttribute("aria-expanded", String(open));
            button.textContent = moreLabel(open);
            el.querySelector(".hdn-list").hidden = !open;
            if (!open) button.scrollIntoView({ block: "center" }); // it moved up with the tips gone
            onToggle?.(open);
        });
    }

    const feels = D.feelsLike;
    window.HostingTips = {
        html, bind,
        // The text carries on from the bold words: "A great session feels like… a relaxed conversation".
        first: { title: pick(RELAX), feels: feels.title, text: feels.text.charAt(0).toLowerCase() + feels.text.slice(1), chips: feels.chips, picture: PICTURE },
        // checklist[0] ("Welcome everyone warmly") is only in the guide.
        more: [pick(INTRODUCE), pick(WHY), ...D.checklist.slice(1)].map((tip, i) => ({ ...tip, icon: icon(i + 2) }))
    };
})();
