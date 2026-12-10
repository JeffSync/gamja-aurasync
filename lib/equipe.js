/*
 * L'equipe et les services du t'Chat (D-084). Module pur, sans DOM :
 * teste par test/equipe.test.js.
 *
 * Les services sont fermes aux utilisateurs par le mur de D-054 (le
 * spamfilter de deploy/unrealircd/verrou-services.conf, depot aurasync) :
 * seul le groupe equipe-services passe, c'est-a-dire aujourd'hui une
 * connexion `+o`. Le t'Chat s'ouvre aux services exactement quand le
 * serveur laisse passer :
 * 1. il suit le `+o` de sa propre connexion (381, 221, MODE sur soi) ;
 * 2. l'echo d'un message a un service ouvre sa conversation. Le serveur
 *    n'envoie l'echo que si le message a passe le mur : un utilisateur
 *    recoit un 531, jamais d'echo ;
 * 3. une NOTICE d'un service (hote des services) va dans sa conversation
 *    si la connexion est `+o` (si la conversation existe deja, elle y
 *    allait deja). Sinon, l'onglet serveur masque, comme avant (D-012) ;
 * 4. la fiche d'un service propose le message prive si la connexion est
 *    `+o` (lib/fiche.js).
 *
 * Ce n'est pas une barriere de securite : un client trafique qui se
 * croirait `+o` n'obtiendrait qu'un 531. Le mur et le verrou d'Anope
 * restent les seules barrieres.
 */

import { HOTE_SERVICES } from "./accueil.js";
import { RPL_YOUREOPER, RPL_UMODEIS, RPL_WELCOME } from "./irc.js";

/*
 * Les destinations du mur, dans le meme ordre que sa regle
 * (verrou-services.conf). Les anciens noms (D-061) n'existent plus sur le
 * reseau (ban nick : 401) ; ils restent ici sans risque, comme dans le mur.
 */
export const SERVICES = [
	"NickServ", "ChanServ", "MemoServ", "BotServ", "HostServ", "OperServ",
	"PseudoSync", "SalonSync", "MemoSync", "BotSync", "HostSync", "OperSync",
	"Global", "AuraBot",
];

const SERVICES_MIN = new Set(SERVICES.map((s) => s.toLowerCase()));

export function estService(nom) {
	return typeof nom === "string" && SERVICES_MIN.has(nom.toLowerCase());
}

/* L'hote des services, que personne d'autre ne peut porter (lib/accueil.js). */
export function deServices(msg) {
	return Boolean(msg && msg.prefix && (msg.prefix.host || "").toLowerCase() === HOTE_SERVICES);
}

/*
 * Le `+o` de sa connexion apres `msg`. `oper` : la valeur d'avant ;
 * `estMoi(pseudo)`. Renvoie la meme valeur si `msg` n'y touche pas.
 */
export function operApres(oper, msg, estMoi) {
	switch (msg.command) {
	case RPL_WELCOME:
		return false;
	case RPL_YOUREOPER:
		return true;
	case RPL_UMODEIS:
		// La liste entiere des modes : « +iortx »
		return /^\+[^-]*o/.test(msg.params[1] || "");
	case "MODE": {
		if (!estMoi(msg.params[0])) {
			return oper;
		}
		let ajout = true;
		for (let c of msg.params[1] || "") {
			if (c === "+" || c === "-") {
				ajout = c === "+";
			} else if (c === "o") {
				oper = ajout;
			}
		}
		return oper;
	}
	}
	return oper;
}

/*
 * L'echo de son propre message a un service (point 2) : un PRIVMSG venu du
 * serveur, de soi, adresse a un service. La copie locale d'un client sans
 * echo-message ne passe pas par ici (App.privmsg l'envoie directement a
 * handleChatMessage) : elle ne prouve rien.
 */
export function echoVersService(msg, estMoi) {
	return msg.command === "PRIVMSG" && Boolean(msg.prefix) && estMoi(msg.prefix.name)
		&& !estMoi(msg.params[0]) && estService(msg.params[0]);
}

/* Une NOTICE d'un service, adressee a soi, qui va dans sa conversation (point 3). */
export function noticeVersConversation(msg, { estMoi, oper }) {
	return msg.command === "NOTICE" && oper === true && estMoi(msg.params[0]) && deServices(msg);
}
