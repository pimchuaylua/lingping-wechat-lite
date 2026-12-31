/**
 * learn-and-host.js: "At Lingping, everyone learns, everyone hosts.", the one
 * place for this content. Used by the page before payment
 * (subscriptions/host-agreement.html) and the info panel of the Events page
 * banner (js/host-banner.js). The words are in js/translations.js (ehAgree…).
 *
 *   LearnAndHost.html({ button, titleId, level })
 *     button   HTML of the button on the picture: back, or close
 *     titleId  id for the heading
 *     level    heading level of the title: 1 on a page, 2 in a panel
 *
 * The last line (ehAgreeLine) isn't included: before payment it sits with the
 * checkbox and turns into the error message.
 */
(function () {
    const PICTURE = new URL("../assets/everyone-hosts.svg", document.currentScript.src).href;
    const LEARN_ICON = `<span class="eh-do-icon" aria-hidden="true"><svg width="27" height="27" viewBox="0 0 24 24" fill="none"><path d="M12.5 15.5H14a3 3 0 0 0 3-3V9h2.5A1.5 1.5 0 0 1 21 10.5v6.5a1.5 1.5 0 0 1-1.5 1.5V21l-3-2.500H14a1.5 1.5 0 0 1-1.5-1.5z" fill="#AAB5F0"/><path d="M4 3h9a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 13 13H8.500l-3 2.500V13H4a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 4 3zM6.3 10.500l2.2-5 2.2 5M7.2 8.800h2.6" stroke="#343C82" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;
    const HOST_ICON = `<span class="eh-do-icon" aria-hidden="true"><svg width="27" height="27" viewBox="0 0 24 24" fill="none"><path d="M12 14.800s-4.2-2.4-4.2-5.200a2.2 2.2 0 0 1 4.2-1a2.2 2.2 0 0 1 4.2 1c0 2.8-4.2 5.2-4.2 5.200z" fill="#F7A84A"/><path d="M5 4h14a2 2 0 0 1 2 2v9.500a2 2 0 0 1-2 2h-6l-4.5 3.500v-3.500H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" stroke="#8A4B00" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;

    function html({ button = "", titleId = "", level = 1 } = {}) {
        const h = (n, cls, text, id = "") => `<h${level + n} class="${cls}"${id && ` id="${id}"`}>${text}</h${level + n}>`;
        return `
        <div class="eh-agree-side">
        <div class="eh-agree-top">
            ${button}
            <img src="${PICTURE}" width="166" height="124" alt="Three friends at a café table in front of a globe, saying hello in Chinese, English and Thai">
        </div>
        <div class="eh-agree-head">
            ${h(0, "eh-agree-title", t("ehAgreeTitle"), titleId)}
            <p class="eh-agree-intro">${t("ehAgreeIntro")} <strong>${t("ehIdeas")}</strong></p>
        </div>
        </div>
        <div class="eh-agree-do">
            ${h(1, "eh-agree-both", t("ehAgreeBoth"))}
            <div class="eh-do eh-do--learn">
                ${LEARN_ICON}
                <div>${h(2, "eh-do-title", t("ehLearnTitle"))}<p>${t("ehLearnText")}</p></div>
            </div>
            <div class="eh-do eh-do--host">
                ${HOST_ICON}
                <div>${h(2, "eh-do-title", t("ehHostTitle"))}<p>${t("ehHostText")} <strong>${t("ehHostRule")}</strong></p></div>
            </div>
        </div>`;
    }

    window.LearnAndHost = { html };
})();
