/*
 * Decisions de connexion du t'Chat, sans DOM : teste par
 * test/connexion.test.js. lib/client.js et components/app.js les appliquent.
 *
 * - fin annoncee par un ERROR du serveur : definitive (kill, ban reseau,
 *   flood, identification refusee…) ou simple coupure (Ping timeout…) ;
 * - quand se reconnecter : calendrier, et connect-flood du serveur ;
 * - pseudo deja pris a l'enregistrement : combien d'essais (D-033 : le
 *   pseudo est celui du compte, on ne le change jamais) ;
 * - sanction depuis le menu pseudo : motif obligatoire (D-058, D-059).
 */

import { translateClosing, raisonFin } from "./irc-errors.js";
import { MESSAGE_BANNI, MESSAGE_SUSPENDU, finSuspension } from "./suspension.js";
import { commandesMuet } from "./mutisme.js";
import { DUREE_PAR_DEFAUT, masqueBan } from "./ban.js";
import { RESTREINT } from "./shun.js";

export const MAX_ESSAIS_PSEUDO = 3;
export const DELAI_ESSAI_PSEUDO = 3000;
export const DEJA_CONNECTE = "Tu es déjà connecté(e) au t'Chat dans un autre onglet.";

/*
 * Fins que le serveur annonce mais qui ne sont qu'une coupure : on se
 * reconnecte. Textes d'UnrealIRCd 6.2.7 (ircd.c, socket.c, send.c). Toute
 * autre fin est definitive : un ban ou un kill ne doit pas boucler.
 */
const COUPURES = [
	/^Ping timeout/,
	/^Registration Timeout/,
	/^Read error/,
	/^Write error/,
	/^Connection closed/,
	/^Connection reset by peer/,
];

/* Titres de l'ecran de fin, par raison ; « Connexion fermée » sinon. */
const TITRES = [
	[/^Banned \(K-Lined\): Deconnexion de securite/, "Déconnexion de sécurité"],
	[/^(Banned \(|[GKZ]-?Lined|You are not welcome on this|Throttled|Too many)/, "Connexion refusée"],
	[/^Account required to connect/, "Connexion impossible"],
];

/*
 * Une fin est ce que montre l'ecran de fin (components/ecran.js) :
 * { titre, message, bouton }. Message traduit (D-056) ; bouton null : aucune
 * reconnexion proposee (compte suspendu, D-067).
 *
 * Fin annoncee par un ERROR : null pour une simple coupure, la fermeture qui
 * suit relance la connexion.
 */
export function finServeur(texte) {
	let raison = raisonFin(texte);
	if (COUPURES.some((motif) => motif.test(raison))) {
		return null;
	}
	let message = translateClosing(texte);
	if (message === MESSAGE_SUSPENDU || message === MESSAGE_BANNI) {
		return finSuspension(message);
	}
	let titre = TITRES.find(([motif]) => motif.test(raison));
	return { titre: titre ? titre[1] : "Connexion fermée", message, bouton: "Se reconnecter" };
}

/*
 * Identification SASL refusee. `err` (IRCError 904…) est traduite a
 * l'affichage, par displayError.
 */
export function finIdentification(err) {
	return { titre: "Connexion impossible", message: err, bouton: "Se reconnecter" };
}

/*
 * La toute premiere connexion abandonnee sans que le serveur l'ait refusee par
 * un ERROR (SASL absent, adresse refusee…). `message` : deja traduit.
 */
export function finEchec(message) {
	return { titre: "Connexion impossible", message, bouton: "Réessayer" };
}

/* Pseudo encore pris apres tous les essais. */
export function finPseudoPris() {
	return { titre: "Déjà connecté(e)", message: DEJA_CONNECTE, bouton: "Réessayer" };
}

/*
 * Shun reconnu a la connexion (lib/shun.js, shunInscription) : ecran de fin,
 * sans reconnexion automatique, qui ne ferait que boucler.
 */
export function finRestreint() {
	return { titre: "Activité restreinte", message: RESTREINT, bouton: "Réessayer" };
}

/*
 * config.json n'a pas livre d'identifiants a l'ouverture de la page : session
 * expiree, le plus souvent. Le bouton mene a la page du t'Chat du site, qui
 * demande de se connecter ou rouvre le t'Chat.
 */
export const SANS_IDENTIFIANTS = {
	titre: "Connexion impossible",
	message: "Le t'Chat n'a pas pu t'identifier : ta session sur AuraSync a peut-être expiré.",
	bouton: "Rouvrir le t'Chat",
	adresse: "/tchat",
};

/*
 * Delai avant la reconnexion automatique numero `essai` (0 pour la
 * premiere) depuis le dernier enregistrement reussi : 10 s, 30 s, puis
 * double a chaque essai, plafond 10 min. Le connect-flood d'UnrealIRCd
 * refuse une 4e connexion d'une meme IP en 60 s (conf.c : 3 par 60 s,
 * « Throttled ») : ce calendrier n'en fait jamais plus de 3 par 60 s,
 * premiere connexion comprise. Le compteur ne repart a zero qu'au 001 : une
 * connexion ouverte puis refusee avant l'enregistrement ne le remet pas a
 * zero.
 */
export const DELAI_RECONNEXION_MIN = 10 * 1000;
export const DELAI_RECONNEXION_MAX = 10 * 60 * 1000;

export function delaiReconnexion(essai) {
	if (essai <= 0) {
		return DELAI_RECONNEXION_MIN;
	}
	return Math.min(30 * 1000 * 2 ** (essai - 1), DELAI_RECONNEXION_MAX);
}

/*
 * Le meme connect-flood, quand le calendrier ne s'applique pas (retour du
 * reseau, relecture apres un 904, coupures de suite) : combien attendre avant
 * la connexion suivante. `ouvertures` : instants des trois dernieres. 66 s :
 * le serveur compte 60 s a la seconde pres et n'oublie qu'au passage suivant,
 * toutes les 5 s (connect-flood.c).
 */
export const FENETRE_CONNEXIONS = 66 * 1000;

export function attenteConnexion(ouvertures, maintenant) {
	if (ouvertures.length < 3) {
		return 0;
	}
	return Math.max(0, ouvertures[ouvertures.length - 3] + FENETRE_CONNEXIONS - maintenant);
}

/*
 * Une connexion qui ne repond pas ne se ferme pas d'elle-meme : le navigateur
 * attend la reponse a l'ouverture aussi longtemps que le serveur se tait. Sans
 * ouverture, puis sans 001, dans ces delais, on l'abandonne et le calendrier
 * reprend. 45 s pour s'enregistrer : le serveur ferme de lui-meme vers 40 s
 * (Registration Timeout), ce delai ne sert que si meme sa fermeture n'arrive
 * pas. Ensemble, moins que les deux minutes du mot de passe (D-081).
 */
export const DELAI_OUVERTURE = 15 * 1000;
export const DELAI_ENREGISTREMENT = 45 * 1000;

/*
 * 433 a l'enregistrement : delai avant de redemander le meme pseudo, ou
 * null quand les essais sont epuises. `essais` : essais deja faits.
 */
export function reessaiPseudo(essais) {
	return essais < MAX_ESSAIS_PSEUDO ? DELAI_ESSAI_PSEUDO : null;
}

/*
 * Pseudo encore pris apres ces essais : par notre propre connexion d'avant
 * la coupure, que le serveur garde jusqu'a son ping (cable debranche, reseau
 * change), ou par un autre onglet ? Cette page a deja ete connectee : la
 * premiere, tant que le calendrier n'a pas laisse passer quatre minutes, le
 * double du delai de ping. Au-dela, un autre onglet.
 */
export const MAX_ESSAIS_ANCIENNE = 4;

export function ancienneConnexion({ dejaConnecte, essais }) {
	return dejaConnecte && essais < MAX_ESSAIS_ANCIENNE;
}

/* Le motif d'une sanction : texte non vide (D-058). */
export function motifValide(motif) {
	return typeof motif === "string" && motif.trim().length > 0;
}

/*
 * Messages a envoyer pour une sanction du menu pseudo, motif compris.
 * null sans motif : rien ne part. MODE ne porte pas de motif : c'est le
 * KICK qui le livre au membre, ou une NOTICE pour le mutisme (D-059).
 * `cible` : statut du membre vise dans le salon (« + », « % »…).
 */
export function commandesSanction(action, salon, pseudo, motif, cible, options = {}) {
	if (!motifValide(motif)) {
		return null;
	}
	motif = motif.trim();
	switch (action) {
	case "kick":
		return [{ command: "KICK", params: [salon, pseudo, motif] }];
	case "ban": {
		// D-068, point 5 : le compte, pour une duree (~time:N:~account:X).
		// Le KICK d'abord, comme AuraBot : la ligne du ban le retrouve juste
		// avant elle et en reprend le motif (lib/ban.js, kickDuBan).
		let masque = masqueBan(options.compte || pseudo, options.duree || DUREE_PAR_DEFAUT);
		if (!masque) {
			return null;
		}
		return [
			{ command: "KICK", params: [salon, pseudo, motif] },
			{ command: "MODE", params: [salon, "+b", masque] },
		];
	}
	case "mute":
		return commandesMuet(salon, pseudo, motif, cible);
	}
	return null;
}

/* Actions du menu pseudo qui demandent un motif. */
export function demandeMotif(action) {
	return action === "kick" || action === "ban" || action === "mute";
}
