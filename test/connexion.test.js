/*
 * Tests de lib/connexion.js : fins de connexion, reconnexion, pseudo deja
 * pris (D-033), motif des sanctions (D-058). Sans dependance.
 */

import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import {
	finServeur, finPseudoPris, finRestreint, reessaiPseudo, motifValide, SANS_IDENTIFIANTS,
	commandesSanction, demandeMotif, delaiReconnexion, MAX_ESSAIS_PSEUDO, DELAI_ESSAI_PSEUDO, DEJA_CONNECTE,
	DELAI_RECONNEXION_MIN, DELAI_RECONNEXION_MAX, attenteConnexion, FENETRE_CONNEXIONS,
	ancienneConnexion, MAX_ESSAIS_ANCIENNE,
} from "../lib/connexion.js";
import { RESTREINT } from "../lib/shun.js";
import { FIN_SESSION } from "../lib/identifiants.js";
import { REPLI_FIN } from "../lib/irc-errors.js";

beforeEach(() => {
	mock.method(console, "error", () => {});
});
afterEach(() => {
	mock.restoreAll();
});

const fin = (raison) => "Closing Link: Kahen[1.2.3.4] (" + raison + ")";

/* Titres de l'ecran de fin, d'apres la raison (lot 10b-bis). */
const TITRE = (raison) => {
	if (/^Banned \(G-Lined\): Compte suspendu(?: \[|$)/.test(raison)) {
		return "Compte suspendu";
	}
	if (/^Banned \(G-Lined\): Compte banni(?: \[|$)/.test(raison)) {
		return "Compte banni";
	}
	if (/^Banned/.test(raison)) {
		return "Connexion refusée";
	}
	return /^Account required/.test(raison) ? "Connexion impossible" : "Connexion fermée";
};

/* [raison de l'ERROR, message attendu] : fins definitives. */
const DEFINITIVES = [
	/* Cas A : /kill Kahen test de déconnexion */
	["Killed by Jeff (test de déconnexion)", "Tu as été déconnecté(e) par l'équipe : test de déconnexion"],
	["Killed by Jeff ()", "Tu as été déconnecté(e) par l'équipe : motif non précisé"],
	/* banned_client (quit.c, 6.2.7), AKILL d'Anope en G-Line */
	["Banned (G-Lined): [Jeff] spam répété (ID: 5f3a) [ID: 1a2b3c]", "Ton accès au t'Chat est suspendu : spam répété"],
	["Banned (G-Lined): insultes", "Ton accès au t'Chat est suspendu : insultes"],
	/* GLINE ~account: de l'API a la suspension d'un compte (D-075) */
	["Banned (G-Lined): Compte suspendu [ID: 4e5f]", "Ton compte est suspendu. Tu ne peux pas accéder au t'Chat pour le moment."],
	["Banned (G-Lined): Compte suspendu", "Ton compte est suspendu. Tu ne peux pas accéder au t'Chat pour le moment."],
	["Banned (G-Lined): Compte banni [ID: 4e60]", "Ton compte est banni. Tu ne peux plus accéder au t'Chat."],
	/* Le meme motif dans un autre bannissement, ou prolonge : traduction generique */
	["Banned (K-Lined): Compte suspendu", "Ton accès au t'Chat est suspendu : Compte suspendu"],
	["Banned (G-Lined): Compte suspendu pour spam", "Ton accès au t'Chat est suspendu : Compte suspendu pour spam"],
	["Banned (K-Lined): insultes [ID: 9z]", "Ton accès au t'Chat est suspendu : insultes"],
	["Banned (Z-Lined): proxy ouvert", "Ton accès au t'Chat est suspendu : proxy ouvert"],
	["Banned (G-Lined) [ID: 1a2b3c]", "Ton accès au t'Chat est suspendu : motif non précisé"],
	["Banned (G-Lined)", "Ton accès au t'Chat est suspendu : motif non précisé"],
	/* Flood, identification exigee (authprompt) */
	["Excess Flood", "Tu as été déconnecté(e) : trop de messages envoyés d'un coup."],
	["Max SendQ exceeded", "Tu as été déconnecté(e) : trop de messages envoyés d'un coup."],
	["Account required to connect", "Le t'Chat n'a pas pu t'identifier : ta session sur AuraSync a peut-être expiré."],
	["Killed by NickServ (Services nickname-enforcer kill)", "Tu as été déconnecté(e) : ce pseudo appartient à un autre compte."],
];

test("fin définitive : un titre, le message traduit, « Se reconnecter » sauf compte suspendu ou banni (D-067)", () => {
	for (let [raison, message] of DEFINITIVES) {
		let titre = TITRE(raison);
		let bouton = titre.startsWith("Compte ") ? null : "Se reconnecter";
		assert.deepEqual(finServeur(fin(raison)), { titre, message, bouton }, raison);
	}
	assert.equal(finServeur(fin("Throttled: Reconnecting too fast - Email x for more information.")).titre, "Connexion refusée");
	assert.equal(finServeur(fin("Banned (K-Lined): Deconnexion de securite")).titre, "Déconnexion de sécurité");
});

test("fin inconnue : définitive, repli français", () => {
	assert.deepEqual(finServeur(fin("Something brand new")), { titre: "Connexion fermée", message: REPLI_FIN, bouton: "Se reconnecter" });
});

test("simple coupure annoncée par le serveur : pas une fin", () => {
	for (let raison of ["Ping timeout: 180 seconds", "Registration Timeout", "Read error", "Write error: Broken pipe", "Connection closed", "Connection reset by peer"]) {
		assert.equal(finServeur(fin(raison)), null, raison);
	}
});

test("pseudo déjà pris : 3 essais à quelques secondes, puis l'écran", () => {
	assert.equal(MAX_ESSAIS_PSEUDO, 3);
	assert.ok(DELAI_ESSAI_PSEUDO >= 1000 && DELAI_ESSAI_PSEUDO <= 10000);
	assert.equal(reessaiPseudo(0), DELAI_ESSAI_PSEUDO);
	assert.equal(reessaiPseudo(1), DELAI_ESSAI_PSEUDO);
	assert.equal(reessaiPseudo(2), DELAI_ESSAI_PSEUDO);
	assert.equal(reessaiPseudo(3), null);
	assert.equal(reessaiPseudo(4), null);
	assert.deepEqual(finPseudoPris(), { titre: "Déjà connecté(e)", message: DEJA_CONNECTE, bouton: "Réessayer" });
	assert.equal(DEJA_CONNECTE, "Tu es déjà connecté(e) au t'Chat dans un autre onglet.");
});

test("motif d'une sanction : obligatoire (D-058)", () => {
	assert.equal(motifValide("spam"), true);
	assert.equal(motifValide(""), false);
	assert.equal(motifValide("   "), false);
	assert.equal(motifValide(undefined), false);
	assert.equal(commandesSanction("kick", "#aide", "Kahen", ""), null);
	assert.equal(commandesSanction("ban", "#aide", "Kahen", "  "), null);
});

test("sanction : le motif part dans le KICK", () => {
	assert.deepEqual(commandesSanction("kick", "#aide", "Kahen", " spam répété "), [
		{ command: "KICK", params: ["#aide", "Kahen", "spam répété"] },
	]);
	// D-068, lot C : le KICK d'abord (la ligne du ban en reprend le motif),
	// puis le ban du compte, 1 heure par defaut
	assert.deepEqual(commandesSanction("ban", "#aide", "Kahen", "insultes"), [
		{ command: "KICK", params: ["#aide", "Kahen", "insultes"] },
		{ command: "MODE", params: ["#aide", "+b", "~time:60:~account:Kahen"] },
	]);
	for (let [duree, masque] of [["1h", "~time:60:~account:Kahen2"], ["24h", "~time:1440:~account:Kahen2"],
		["7j", "~time:10080:~account:Kahen2"], ["sans-fin", "~account:Kahen2"]]) {
		let msgs = commandesSanction("ban", "#aide", "Kahen", "insultes", "", { duree, compte: "Kahen2" });
		assert.deepEqual(msgs[1], { command: "MODE", params: ["#aide", "+b", masque] }, duree);
		assert.deepEqual(msgs[0], { command: "KICK", params: ["#aide", "Kahen", "insultes"] }, "le KICK vise le pseudo");
	}
	assert.equal(commandesSanction("ban", "#aide", "Kahen", "insultes", "", { duree: "3j" }), null, "durée inconnue : rien ne part");
	assert.equal(commandesSanction("voice", "#aide", "Kahen", "x"), null);
});

test("actions qui demandent un motif", () => {
	assert.ok(demandeMotif("kick"));
	assert.ok(demandeMotif("ban"));
	/* D-059 : le mutisme aussi. */
	assert.ok(demandeMotif("mute"));
	for (let action of ["voice", "devoice", "op", "deop", "unmute", "whois", "query"]) {
		assert.ok(!demandeMotif(action), action);
	}
});

test("aucun texte de fin ne contient « IRC » ni d'anglais connu", () => {
	let fins = [...DEFINITIVES.map(([r]) => finServeur(fin(r))), finPseudoPris(), finRestreint(), SANS_IDENTIFIANTS, FIN_SESSION];
	for (let s of fins.flatMap((f) => [f.titre, f.message, f.bouton || ""])) {
		assert.doesNotMatch(s, /IRC|Killed|Banned|Lined|Closing/i, s);
		assert.doesNotMatch(s, /membre|\bvous\b|\bvotre\b/i, s);
		// Un bouton est toujours a cote : ne pas demander en plus de recharger
		assert.doesNotMatch(s, /recharge/i, s);
	}
});

test("shun à la connexion : écran de fin, pas de reconnexion, « Réessayer »", () => {
	assert.deepEqual(finRestreint(), { titre: "Activité restreinte", message: RESTREINT, bouton: "Réessayer" });
});

test("reconnexion : 10 s, 30 s, puis double, plafond 10 min", () => {
	let delais = Array.from({ length: 12 }, (_, i) => delaiReconnexion(i));
	assert.deepEqual(delais.slice(0, 6), [10000, 30000, 60000, 120000, 240000, 480000]);
	assert.equal(delais[0], DELAI_RECONNEXION_MIN);
	assert.ok(delais.slice(6).every((d) => d === DELAI_RECONNEXION_MAX));
	assert.equal(DELAI_RECONNEXION_MAX, 10 * 60 * 1000);
	for (let i = 1; i < delais.length; i++) {
		assert.ok(delais[i] >= delais[i - 1], "jamais plus court que le précédent");
	}
});

test("reconnexion : jamais plus de 3 connexions en 60 s (connect-flood d'UnrealIRCd)", () => {
	/* Instants des connexions : la premiere, puis chaque essai apres son delai. */
	let instants = [0];
	for (let i = 0; i < 40; i++) {
		instants.push(instants[instants.length - 1] + delaiReconnexion(i));
	}
	for (let i = 0; i + 3 < instants.length; i++) {
		assert.ok(instants[i + 3] - instants[i] >= 60000, "4 connexions en moins de 60 s à partir de la n°" + i);
	}
});

test("connect-flood hors calendrier : la 4e connexion attend que la 1re ait 66 s", () => {
	assert.equal(attenteConnexion([], 1000), 0);
	assert.equal(attenteConnexion([0, 5000], 6000), 0);
	assert.equal(attenteConnexion([0, 5000, 9000], 10000), FENETRE_CONNEXIONS - 10000);
	assert.equal(attenteConnexion([0, 5000, 9000], FENETRE_CONNEXIONS), 0);
	assert.equal(attenteConnexion([0, 5000, 9000], 10 * FENETRE_CONNEXIONS), 0, "jamais négatif");
	// Le serveur compte 60 s et oublie au passage suivant, toutes les 5 s
	assert.ok(FENETRE_CONNEXIONS >= 65 * 1000);
});

test("pseudo pris : l'ancienne connexion de cette page, le temps que le serveur la lâche", () => {
	assert.equal(ancienneConnexion({ dejaConnecte: false, essais: 0 }), false, "première connexion : un autre onglet");
	assert.equal(ancienneConnexion({ dejaConnecte: true, essais: 0 }), true);
	assert.equal(ancienneConnexion({ dejaConnecte: true, essais: MAX_ESSAIS_ANCIENNE - 1 }), true);
	assert.equal(ancienneConnexion({ dejaConnecte: true, essais: MAX_ESSAIS_ANCIENNE }), false, "ensuite, un autre onglet");
	// Les essais couvrent quatre minutes : deux delais de ping (UnrealIRCd, 120 s par defaut)
	let duree = 0;
	for (let i = 0; i < MAX_ESSAIS_ANCIENNE; i++) {
		duree += delaiReconnexion(i) + MAX_ESSAIS_PSEUDO * DELAI_ESSAI_PSEUDO;
	}
	assert.ok(duree >= 240 * 1000, String(duree));
});
