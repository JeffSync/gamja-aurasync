/*
 * Ce que le t'Chat lit dans son adresse (/tchat-app/?…), et rien d'autre
 * (lot 7 de l'audit, test/adresse.test.js).
 *
 * - server : l'URL du serveur, que components/app.js n'accepte que si
 *   config.json n'en donne pas (comportement de gamja d'origine) ;
 * - open : un lien irc:// à ouvrir au démarrage ;
 * - debug : hors du build de production seulement. Dans le build servi,
 *   ?debug=1 affichait chaque ligne envoyée dans la console (06 C7).
 *
 * Jamais lus :
 * - nick : le pseudo est celui du compte, sans exception (CGU § 7, D-033).
 *   Un lien /tchat-app/?nick=… faisait parler la personne sous un pseudo
 *   choisi par l'auteur du lien (06 C5, 08 C1) ;
 * - channels : les salons viennent du compte (D-065).
 */

/* Toutes les paires de la recherche, décodées. Seul le retour d'OAuth 2.0
 * (code, error, error_description) la lit directement, dans app.js. */
export function parserRecherche(search) {
	let query = (search || "").replace(/^\?/, "");
	let params = {};
	query.split("&").forEach((s) => {
		if (!s) {
			return;
		}
		let pair = s.split("=");
		params[decodeURIComponent(pair[0])] = decodeURIComponent(pair[1] || "");
	});
	return params;
}

export function lireAdresse(search, { production }) {
	let q = parserRecherche(search);
	let a = {};
	if (typeof q.server === "string") {
		a.server = q.server;
	}
	if (typeof q.open === "string") {
		a.open = q.open;
	}
	if (!production) {
		if (q.debug === "1") {
			a.debug = true;
		} else if (q.debug === "0") {
			a.debug = false;
		}
	}
	return a;
}
