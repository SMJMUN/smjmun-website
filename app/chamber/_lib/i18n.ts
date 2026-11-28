"use client";

import { useSyncExternalStore } from "react";

export const LANGS = [
  { code: "en", label: "EN", name: "English" },
  { code: "hi", label: "HI", name: "हिन्दी" },
  { code: "fr", label: "FR", name: "Français" },
  { code: "es", label: "ES", name: "Español" },
  { code: "pt", label: "PT", name: "Português" },
] as const;
export type Lang = (typeof LANGS)[number]["code"];

const D = {
  rollCall: ["Roll Call", "रोल कॉल", "Appel", "Pase de lista", "Chamada"],
  motions: ["Motions", "प्रस्ताव", "Motions", "Mociones", "Moções"],
  documents: ["Documents", "दस्तावेज़", "Documents", "Documentos", "Documentos"],
  gsl: ["General Speakers' List", "सामान्य वक्ता सूची", "Liste générale des orateurs", "Lista general de oradores", "Lista geral de oradores"],
  start: ["Start", "शुरू", "Démarrer", "Iniciar", "Iniciar"],
  pause: ["Pause", "रोकें", "Pause", "Pausa", "Pausar"],
  next: ["Next", "अगला", "Suivant", "Siguiente", "Próximo"],
  yield: ["Yield", "समर्पित", "Céder", "Ceder", "Ceder"],
  readyToSpeak: ["Ready to speak", "बोलने को तैयार", "Prêt à parler", "Listo para hablar", "Pronto para falar"],
  speaking: ["Speaking", "बोल रहे हैं", "Parle", "Hablando", "Falando"],
  upNext: ["Up next", "अगले", "Ensuite", "A continuación", "A seguir"],
  addToList: ["Add to speakers list…", "वक्ता सूची में जोड़ें…", "Ajouter à la liste…", "Añadir a la lista…", "Adicionar à lista…"],
  emptyList: ["Add delegates below to start the list.", "सूची शुरू करने के लिए प्रतिनिधि जोड़ें।", "Ajoutez des délégués pour commencer la liste.", "Añade delegados para empezar la lista.", "Adicione delegados para começar a lista."],
  present: ["Present", "उपस्थित", "Présent", "Presente", "Presente"],
  presentVoting: ["Present and voting", "उपस्थित और मतदान", "Présent et votant", "Presente y votando", "Presente e votando"],
  absent: ["Absent", "अनुपस्थित", "Absent", "Ausente", "Ausente"],
  inFavour: ["In favour", "पक्ष में", "Pour", "A favor", "A favor"],
  against: ["Against", "विपक्ष में", "Contre", "En contra", "Contra"],
  abstain: ["Abstain", "मतदान से विरत", "Abstention", "Abstención", "Abstenção"],
  pass: ["Pass", "पास", "Passe", "Pasa", "Passa"],
  withRights: ["with rights", "अधिकार सहित", "avec droits", "con derechos", "com direitos"],
  voting: ["Voting", "मतदान", "Vote", "Votación", "Votação"],
  passed: ["Passed", "पारित", "Adopté", "Aprobado", "Aprovado"],
  failed: ["Failed", "अस्वीकृत", "Rejeté", "Rechazado", "Rejeitado"],
  vetoed: ["Vetoed", "वीटो", "Veto", "Vetado", "Vetado"],
  chat: ["Chat", "चैट", "Discussion", "Chat", "Chat"],
  everyone: ["Everyone", "सभी", "Tout le monde", "Todos", "Todos"],
  message: ["Message…", "संदेश…", "Message…", "Mensaje…", "Mensagem…"],
  floor: ["Floor", "सदन", "Séance", "Sala", "Plenário"],
  myStatus: ["My status", "मेरी स्थिति", "Mon statut", "Mi estado", "Meu status"],
  waitingRoom: ["Waiting for the chair to let you in…", "अध्यक्ष की अनुमति की प्रतीक्षा…", "En attente de l'accord du président…", "Esperando a que la mesa te admita…", "Aguardando a mesa permitir sua entrada…"],
  castVote: ["Cast your vote", "अपना मत दें", "Votez", "Emite tu voto", "Vote"],
  voted: ["Vote recorded", "मत दर्ज", "Vote enregistré", "Voto registrado", "Voto registrado"],
  timeLeft: ["left", "शेष", "restant", "restante", "restante"],
  settings: ["Settings", "सेटिंग्स", "Paramètres", "Ajustes", "Configurações"],
  scoreboard: ["Scoreboard", "स्कोरबोर्ड", "Classement", "Clasificación", "Placar"],
  sessionCode: ["Session code", "सत्र कोड", "Code de session", "Código de sesión", "Código da sessão"],
  join: ["Join", "जुड़ें", "Rejoindre", "Unirse", "Entrar"],
  unmod: ["Unmoderated Caucus", "अनियंत्रित कॉकस", "Caucus non modéré", "Caucus no moderado", "Caucus não moderado"],
  modCaucus: ["Moderated Caucus", "नियंत्रित कॉकस", "Caucus modéré", "Caucus moderado", "Caucus moderado"],
  raisedBy: ["Raised by", "प्रस्तावक", "Proposé par", "Propuesto por", "Proposto por"],
  endCaucus: ["End caucus", "कॉकस समाप्त", "Terminer le caucus", "Terminar caucus", "Encerrar caucus"],
  extend: ["Extend", "बढ़ाएँ", "Prolonger", "Extender", "Estender"],
  suspended: ["Committee suspended", "समिति स्थगित", "Séance suspendue", "Sesión suspendida", "Sessão suspensa"],
  noDocs: ["No documents yet.", "अभी कोई दस्तावेज़ नहीं।", "Aucun document.", "Aún no hay documentos.", "Nenhum documento ainda."],
  submit: ["Submit", "जमा करें", "Soumettre", "Enviar", "Enviar"],
  rights: ["Rights speakers", "अधिकार वक्ता", "Orateurs avec droits", "Oradores con derechos", "Oradores com direitos"],
  result: ["Result", "परिणाम", "Résultat", "Resultado", "Resultado"],
} satisfies Record<string, [string, string, string, string, string]>;

export type TKey = keyof typeof D;

const IDX: Record<Lang, number> = { en: 0, hi: 1, fr: 2, es: 3, pt: 4 };
let lang: Lang = "en";
const subs = new Set<() => void>();

if (typeof window !== "undefined") {
  try {
    const l = localStorage.getItem("smj-dais:lang") as Lang | null;
    if (l && l in IDX) lang = l;
  } catch {
    /* ignore */
  }
}

export function setLang(l: Lang) {
  lang = l;
  try {
    localStorage.setItem("smj-dais:lang", l);
  } catch {
    /* ignore */
  }
  subs.forEach((s) => s());
}

export function useLang() {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => lang,
    () => "en" as Lang
  );
}

export function useT() {
  const l = useLang();
  return (k: TKey) => D[k][IDX[l]] ?? D[k][0];
}
