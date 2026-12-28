"use strict";
// The About box: what it says, its buttons and where the link buttons lead. The support line and the
// two link labels are the support card of onque.io, in each language of the app. Nothing here opens
// anything: main.js opens a link only for the button that was pressed.

const DONATE_URL = "https://ko-fi.com/emmanuelferron";
const ISSUES_URL = "https://github.com/OnQue-Tools/CallTime/issues";
const SUPPORT_MAIL = "support@onque.io";

const TEXT = {
  en: {
    line: "Free to use. If it saved your show, help me build the next one.",
    donate: "Support these tools",
    request: "Request a feature or report a problem",
  },
  de: {
    line: "Kostenlos. Wenn es deine Show gerettet hat, hilf mir, das nächste Tool zu bauen.",
    donate: "Diese Tools unterstützen",
    request: "Funktion wünschen oder Problem melden",
  },
  fr: {
    line: "Gratuit. S'il a sauvé votre show, aidez-moi à créer le prochain outil.",
    donate: "Soutenir ces outils",
    request: "Demander une fonction ou signaler un problème",
  },
  he: {
    line: "חינם לשימוש. אם זה הציל לך את המופע, אפשר לעזור לי לבנות את הכלי הבא.",
    donate: "לתמוך בכלים האלה",
    request: "לבקש תכונה או לדווח על בעיה",
  },
  it: {
    line: "Gratis. Se ti ha salvato lo show, aiutami a creare il prossimo strumento.",
    donate: "Sostieni questi strumenti",
    request: "Richiedi una funzione o segnala un problema",
  },
  nl: {
    line: "Gratis te gebruiken. Heeft het je show gered? Help me dan de volgende tool te bouwen.",
    donate: "Steun deze tools",
    request: "Vraag een functie aan of meld een probleem",
  },
  pt: {
    line: "Grátis. Se salvou o seu show, ajude-me a criar a próxima ferramenta.",
    donate: "Apoie estas ferramentas",
    request: "Pedir um recurso ou relatar um problema",
  },
  es: {
    line: "Gratis. Si te salvó el show, ayúdame a crear la próxima herramienta.",
    donate: "Apoya estas herramientas",
    request: "Pedir una función o informar de un problema",
  },
};

// The texts for a language of the app; English for one this list does not have.
function aboutText(lang) {
  return Object.prototype.hasOwnProperty.call(TEXT, lang) ? TEXT[lang] : TEXT.en;
}

// Where each button leads, by its place in the box; Close (the last) leads nowhere.
const LINKS = [DONATE_URL, ISSUES_URL, `mailto:${SUPPORT_MAIL}`];
const CLOSE = LINKS.length;

// The options for dialog.showMessageBox.
function aboutBox(version, lang) {
  const t = aboutText(lang);
  // The box lays its text out left to right: a right-to-left mark after a Hebrew line keeps the full
  // stop at the line's own end.
  const line = t === TEXT.he ? `${t.line}\u200F` : t.line;
  return {
    type: "info",
    title: "About CallTime",
    message: `CallTime  v${version}`,
    detail: [
      "Professional countdown timer for live events.",
      "onque.io",
      line,
      "NDI® is a registered trademark of Vizrt NDI AB. ndi.video",
    ].join("\n\n"),
    buttons: [t.donate, t.request, SUPPORT_MAIL, "Close"],
    defaultId: CLOSE,
    cancelId: CLOSE,
  };
}

// The address for the button that was pressed, or null for Close and anything else.
function aboutLink(response) {
  return Number.isInteger(response) && response >= 0 && response < LINKS.length ? LINKS[response] : null;
}

module.exports = { DONATE_URL, ISSUES_URL, SUPPORT_MAIL, TEXT, aboutText, aboutBox, aboutLink };
