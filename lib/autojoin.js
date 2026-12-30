/*
 * Salons rejoints a la connexion (D-065).
 *
 * La liste vient du config.json servi par l'API : #AuraSync puis les salons
 * choisis sur /tchat, enregistres sur le compte. Elle gagne toujours, meme
 * avec une connexion memorisee : le t'Chat ne rejoint plus les salons de sa
 * memoire (gamja_buffers), ni ceux d'un ?channels= ou d'un #salon dans
 * l'adresse. Les conversations privees de la session, elles, sont rouvertes.
 *
 * Un salon rejoint pour cette fois, sans rien changer aux salons du compte,
 * passe par une cle a usage unique du navigateur, posee par le site juste
 * avant l'ouverture et effacee ici a la lecture : #addictions, que le compte
 * ne retient jamais (article 9 du RGPD), et un salon nomme dans une
 * publication ou un commentaire (D-099).
 *
 * Apres une coupure, la reconnexion automatique rejoint les salons ou la
 * session etait (D-086 point 3), sans rien ecrire : ce ne sont pas ceux de la
 * memoire du navigateur. Un rechargement repart du config.json.
 */

export const ONE_SHOT_KEY = "aurasync_tchat_ouverture";

/* Un nom de salon, et un seul : ni blanc, ni virgule, ni caractere de
 * controle, qui feraient d'un JOIN deux salons ou deux commandes. La cle ne
 * vient que de nos pages ; qui entre ou non, le serveur seul en juge. */
const NOM_DE_SALON = new RegExp("^#[^\\s,\\p{Cc}]{1,31}$", "u");

/* Casse ASCII seule, comme UnrealIRCd pour les noms de salon. */
function asciiLower(s) {
	return s.replace(/[A-Z]/g, (c) => c.toLowerCase());
}

/* L'autojoin du config.json : tableau ou chaine, chaines seulement. */
export function configAutojoin(value) {
	if (typeof value === "string") {
		return value ? [value] : [];
	}
	if (Array.isArray(value)) {
		return value.filter((c) => typeof c === "string" && c);
	}
	return [];
}

/*
 * Lit et efface la cle a usage unique. `getStorage` rend le stockage ;
 * il peut lever (navigation privee, stockage bloque). Ne rend que des noms de
 * salon bien formes, accents composes comme le serveur les ecrit.
 */
export function takeOneShot(getStorage) {
	let raw;
	try {
		let storage = getStorage();
		raw = storage.getItem(ONE_SHOT_KEY);
		storage.removeItem(ONE_SHOT_KEY);
	} catch {
		return [];
	}
	let list;
	try {
		list = JSON.parse(raw);
	} catch {
		return [];
	}
	if (!Array.isArray(list)) {
		return [];
	}
	return list.filter((c) => typeof c === "string").map((c) => c.normalize("NFC")).filter((c) => NOM_DE_SALON.test(c));
}

/* Les salons de la connexion : ceux du config.json, puis ceux de la cle. */
export function connectAutojoin(fromConfig, oneShot) {
	let seen = new Set(fromConfig.map(asciiLower));
	return fromConfig.concat(oneShot.filter((c) => !seen.has(asciiLower(c))));
}

/*
 * Tampons de la memoire a rouvrir a la connexion : les conversations
 * privees seulement. Les salons viennent du compte, pas de la memoire.
 */
export function buffersToRestore(buffers, isChannel) {
	let names = [];
	for (let buf of buffers) {
		if (buf.name === "*" || buf.closed || isChannel(buf.name)) {
			continue;
		}
		names.push(buf.name);
	}
	return names;
}

/*
 * Autojoin de la reconnexion, a l'instant de la coupure (D-086 point 3) : la
 * liste qui attend encore, puis les salons rejoints sur ce serveur. Un salon
 * quitte (/part, tampon ferme) ou dont on a ete expulse(e) (joined: false)
 * n'en est pas. Une tentative echouee avant le 001 ne rejoint rien : la liste
 * qui attend reste, sinon elle serait perdue a la coupure suivante.
 */
export function autojoinAfterDisconnect(pending, buffers, serverID) {
	let list = pending.slice();
	let seen = new Set(list.map(asciiLower));
	for (let buf of buffers) {
		if (buf.server !== serverID || !buf.joined || seen.has(asciiLower(buf.name))) {
			continue;
		}
		seen.add(asciiLower(buf.name));
		list.push(buf.name);
	}
	return list;
}
