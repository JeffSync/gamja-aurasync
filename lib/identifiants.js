/*
 * Identifiants frais pour chaque reconnexion (D-081, lot 2b).
 *
 * Le mot de passe technique que config.json livre (GET /api/irc/gamja-config)
 * est renouvele a chaque remise et perime deux minutes plus tard : celui de
 * la page n'est plus bon a la reconnexion suivante. Le t'Chat relit donc
 * config.json avant chaque reconnexion automatique, et une seule fois apres
 * un refus SASL (904), avant d'afficher l'ecran de fin.
 *
 * Module pur, sans DOM : teste par test/identifiants.test.js.
 */

import { refusSuspension } from "./suspension.js";

export const SESSION_TERMINEE = "Ta session sur le site a pris fin. Reconnecte-toi au site, puis recharge le t'Chat.";

/*
 * La reponse de config.json lue pour une reconnexion :
 * - { suspendu: { message } } : compte suspendu (D-067), on ne se reconnecte pas ;
 * - { saslPlain: { username, password } } : les identifiants frais ;
 * - { sansSession: true } : 200 sans identifiants, la session du site a pris
 *   fin (deconnexion, « deconnecter tous mes appareils », expiration) ;
 * - null : reponse inutilisable (API injoignable, 5xx, 429) : on garde les
 *   identifiants qu'on a, le serveur jugera.
 */
export function lireIdentifiants(statut, corps) {
	let refus = refusSuspension(statut, corps);
	if (refus) {
		return refus;
	}
	if (statut !== 200 || !corps || typeof corps !== "object") {
		return null;
	}
	let sasl = corps.server && corps.server.saslPlain;
	if (sasl && typeof sasl.username === "string" && typeof sasl.password === "string") {
		return { saslPlain: { username: sasl.username, password: sasl.password } };
	}
	return { sansSession: true };
}

/*
 * Relit config.json, sans cache. `chercher` est fetch (injecte pour les
 * tests). Ne rejette jamais : une panne rend null.
 */
export async function relireConfig(chercher, url = "./config.json") {
	try {
		let resp = await chercher(url, { cache: "no-store", credentials: "same-origin" });
		let corps = await resp.json().catch(() => null);
		return lireIdentifiants(resp.status, corps);
	} catch {
		return null;
	}
}

/* Ecran de fin quand la session du site a pris fin (lib/connexion.js, forme des fins). */
export function finSession() {
	return { reconnecter: false, message: SESSION_TERMINEE, bouton: "Recharger" };
}

/* Un refus SASL qui merite une relecture : 904 seulement (mot de passe refuse). */
export function refusMotDePasse(err) {
	return Boolean(err && err.msg && err.msg.command === "904");
}
