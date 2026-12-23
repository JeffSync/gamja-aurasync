/*
 * Identifiants frais pour chaque reconnexion (D-081, lot 2b).
 *
 * Le mot de passe technique que config.json livre (GET /api/irc/gamja-config)
 * est renouvele a chaque remise et perime deux minutes plus tard : celui de
 * la page n'est plus bon a la reconnexion suivante. Le t'Chat relit donc
 * config.json avant chaque reconnexion automatique, et une seule fois apres
 * un refus SASL (904), avant d'afficher l'ecran de fin.
 *
 * Une panne n'est pas une reponse : on n'apprend rien, on ne se connecte pas
 * (le mot de passe en main serait refuse), et lib/client.js relit plus tard.
 *
 * Module pur, sans DOM : teste par test/identifiants.test.js.
 */

import { refusSuspension } from "./suspension.js";

/* Sans reponse au bout de ce delai, la relecture est une panne. */
export const DELAI_RELECTURE = 20 * 1000;

/* Ecran de fin quand la session du site a pris fin (forme des fins de lib/connexion.js). */
export const FIN_SESSION = {
	titre: "Session terminée",
	message: "Ta session sur AuraSync a pris fin. Reconnecte-toi pour revenir dans le t'Chat.",
	bouton: "Se reconnecter",
};

/*
 * La reponse de config.json lue pour une reconnexion :
 * - { saslPlain: { username, password } } : les identifiants frais ;
 * - { fin } : compte suspendu (D-067), l'ecran de fin, on ne se reconnecte pas ;
 * - { sansIdentifiants: true } : 200 sans identifiants (relireConfig tranche) ;
 * - { panne: true } : tout le reste (5xx, 429, corps illisible).
 */
export function lireIdentifiants(statut, corps) {
	let refus = refusSuspension(statut, corps);
	if (refus) {
		return refus;
	}
	if (statut !== 200 || !corps || typeof corps !== "object") {
		return { panne: true };
	}
	let sasl = corps.server && corps.server.saslPlain;
	if (sasl && typeof sasl.username === "string" && typeof sasl.password === "string") {
		return { saslPlain: { username: sasl.username, password: sasl.password } };
	}
	return { sansIdentifiants: true };
}

/*
 * Relit config.json, sans cache : { saslPlain }, { fin } ou { panne: true }.
 * `chercher` est fetch (injecte pour les tests). Ne rejette jamais.
 *
 * L'API repond 200 sans identifiants dans deux cas : plus de session, ou les
 * services du t'Chat injoignables. /api/auth/me les departage : seul son 401
 * dit que la session a pris fin ; sinon, c'est une panne.
 */
export async function relireConfig(chercher, url = "./config.json") {
	let coupe = new AbortController();
	let minuterie = setTimeout(() => coupe.abort(), DELAI_RELECTURE);
	let options = { cache: "no-store", credentials: "same-origin", signal: coupe.signal };
	try {
		let resp = await chercher(url, options);
		let lu = lireIdentifiants(resp.status, await resp.json().catch(() => null));
		if (!lu.sansIdentifiants) {
			return lu;
		}
		let session = await chercher("/api/auth/me", options);
		return session.status === 401 ? { fin: FIN_SESSION } : { panne: true };
	} catch {
		return { panne: true };
	} finally {
		clearTimeout(minuterie);
	}
}

/* Un refus SASL qui merite une relecture : 904 seulement (mot de passe refuse). */
export function refusMotDePasse(err) {
	return Boolean(err && err.msg && err.msg.command === "904");
}
