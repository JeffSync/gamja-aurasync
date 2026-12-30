/*
 * La fiche d'un pseudo (D-066, point 8, variante A) et les messages prives
 * (point 5). Module pur, sans DOM : teste par test/fiche.test.js.
 *
 * La fiche vient de GET /api/irc/users/:pseudo/card, servie a la meme
 * origine avec le cookie de session. Son champ `kind` decide de tout
 * l'affichage, cas par cas comme au §6.3 de l'analyse
 * (docs/journal/2026-11-06-tchat-apparence-analyse.md, depot aurasync) :
 * profil, bloque_par_moi, indisponible, service, temporaire.
 *
 * L'API ne renvoie jamais d'e-mail, de date d'inscription ni de compteurs.
 * Le WHOIS, lui, vient du serveur du t'Chat et se montre a tous, comme sur
 * un reseau classique (point 8 revise le 7 novembre) : components/whois-panel.js.
 */

import { insigneDe } from "./insigne.js";

export const URL_FICHE = "/api/irc/users/";
export const DUREE_CACHE = 5 * 60 * 1000;

/*
 * « Role reseau » de la fiche : tire du role sur le site (champ `role` de
 * /card), le meme pour tous les lecteurs (troisieme retouche du 7 novembre).
 * Le 313 du serveur n'est plus lu pour cette ligne.
 */
export const ROLES_RESEAU = {
	founder: "Administrateur du réseau",
	administrator: "Administrateur du réseau",
	operator: "Opérateur du réseau",
	moderator: "Modérateur du réseau",
};

export function roleReseau(role) {
	return Object.prototype.hasOwnProperty.call(ROLES_RESEAU, role) ? ROLES_RESEAU[role] : null;
}

export const TEXTES = {
	monProfil: "Mon profil",
	voirProfil: "Voir le profil",
	message: "Message privé",
	mentionner: "Mentionner",
	bloque: "Tu as bloqué cette personne",
	indisponible: "Aucun profil AuraSync à ce nom",
	service: "Service du t'Chat",
	temporaire: "Pseudo temporaire",
	chargement: "Chargement de la fiche…",
	erreur: "Fiche indisponible pour le moment",
	whois: "Sur le t'Chat",
};

/*
 * Le genre (lot 8.2 ; D-077, note du 13 novembre, 9 h 55) : le symbole apres
 * le titre de la fiche, dessine comme sur la carte de profil du site
 * (apps/web/src/lib/components/SymboleGenre.svelte du depot aurasync ;
 * test/fiche.test.js compare). ♂ en cyan, ♀ en violet : les caracteres
 * eux-memes, suivis de U+FE0E, jamais un emoji. « Aura » : la silhouette de
 * lumiere, deux traits superposes (un large et flou, un fin), degrade cyan
 * vers violet, qui respire ; immobile sous mouvement reduit (CSS).
 *
 * L'API n'envoie `genre` que si le lecteur peut le voir (memes regles que le
 * site) : absent, ou une valeur inconnue, la fiche n'affiche rien.
 */
export const GENRES = {
	homme: { libelle: "Homme", caractere: "\u2642\uFE0E" },
	femme: { libelle: "Femme", caractere: "\u2640\uFE0E" },
	aura: { libelle: "Aura", caractere: null },
};

export const SILHOUETTE_AURA = {
	trace: "M12 2.8a3.3 3.3 0 0 1 2.1 5.9c3.1 1.3 5 4.6 5.1 10.1H4.8c.1-5.5 2-8.8 5.1-10.1A3.3 3.3 0 0 1 12 2.8z",
	degrade: ["#a5f3fc", "#67e8f9", "#c4b5fd"],
	traits: [
		{ largeur: "3.6", opacite: ".85", flou: ".9" },
		{ largeur: "1.9", opacite: ".95", flou: ".25" },
	],
};

export function genreDe(fiche) {
	if (!fiche || fiche.kind !== "profil" || !Object.prototype.hasOwnProperty.call(GENRES, fiche.genre)) {
		return null;
	}
	return { genre: fiche.genre, ...GENRES[fiche.genre] };
}

/* Initiale d'un pseudo, en capitale ; « ? » s'il n'y a pas de lettre. */
export function initiale(nom) {
	let m = /[\p{L}\p{N}]/u.exec(nom || "");
	return m ? m[0].toUpperCase() : "?";
}

/*
 * L'avatar a montrer : une image servie a la meme origine (/uploads/…), ou
 * l'initiale sur le degrade du site, ou l'initiale sur fond neutre, ou
 * l'icone d'un service. Une adresse d'une autre origine n'est jamais
 * chargee : la CSP l'interdirait, et rien ne doit partir vers un tiers.
 */
export function avatarDe(fiche, pseudo) {
	let lettre = initiale(fiche && fiche.pseudo ? fiche.pseudo : pseudo);
	if (!fiche) {
		return { genre: "neutre", lettre };
	}
	switch (fiche.kind) {
	case "profil":
		if (typeof fiche.avatarUrl === "string" && /^\/uploads\/[^?#]+$/.test(fiche.avatarUrl) && !fiche.avatarUrl.includes("..")) {
			return { genre: "image", src: fiche.avatarUrl, lettre };
		}
		return { genre: "degrade", lettre };
	case "temporaire":
		return { genre: "degrade", lettre };
	case "service":
		return { genre: "service", lettre };
	default:
		// bloque_par_moi, indisponible, ou une reponse inconnue
		return { genre: "neutre", lettre };
	}
}

/*
 * L'anneau du profil du site (av-aura) autour de l'avatar de 64 px : pour
 * une photo ou l'initiale sur degrade, pas pour un fond neutre (bloque,
 * indisponible) ni pour un service.
 */
export function avecAnneau(avatar) {
	return avatar.genre === "image" || avatar.genre === "degrade";
}

/*
 * Le contenu de la fiche, cas par cas (§6.3). `etat` : { fiche, chargement,
 * erreur, oper } ; `oper` : le +o de sa propre connexion (D-084). Renvoie
 * le titre, le genre, la ligne @pseudo, l'insigne du role, la note,
 * le lien du profil, les actions et le droit a la moderation.
 *
 * Actions : "query" (Message prive), "mention" (Mentionner).
 */
export function contenuFiche(pseudo, etat) {
	let fiche = etat && etat.fiche;
	let base = {
		titre: pseudo,
		pseudo: "@" + pseudo,
		role: null,
		roleReseau: null,
		note: null,
		sousNote: null,
		lien: null,
		actions: ["query", "mention"],
		moderation: true,
		avatar: avatarDe(null, pseudo),
		genre: null,
	};
	if (!fiche) {
		// En attendant la reponse, ou si elle a echoue : rien sur la personne
		return { ...base, note: etat && etat.erreur ? TEXTES.erreur : TEXTES.chargement };
	}
	let avatar = avatarDe(fiche, pseudo);
	let lienProfil = (texte) => ({ texte, href: "/profil/" + encodeURIComponent(fiche.pseudo || pseudo) });

	switch (fiche.kind) {
	case "profil": {
		let titre = fiche.displayName || fiche.pseudo;
		let role = insigneDe(fiche.role);
		// Ni « Profil prive » (troisieme retouche) ni statut (seconde retouche)
		let note = null;
		let sousNote = null;
		let reseau = roleReseau(fiche.role);
		let genre = genreDe(fiche);
		if (fiche.moi) {
			// Cas 1 : moi. Mon profil, et rien d'autre.
			return {
				...base, titre, pseudo: "@" + fiche.pseudo, role, roleReseau: reseau, note, sousNote, avatar, genre,
				lien: lienProfil(TEXTES.monProfil), actions: [], moderation: false,
			};
		}
		// Cas 2, 3, 6 et 8
		return {
			...base, titre, pseudo: "@" + fiche.pseudo, role, roleReseau: reseau, note, sousNote, avatar, genre,
			lien: lienProfil(TEXTES.voirProfil),
		};
	}
	case "bloque_par_moi":
		// Cas 4 : on reste adressable (D-050), mais pas de message prive propose
		return {
			...base, pseudo: "@" + fiche.pseudo, note: TEXTES.bloque, avatar,
			lien: lienProfil(TEXTES.voirProfil), actions: ["mention"],
		};
	case "service":
		// Cas 9 : ni lien, ni message prive, ni mention, ni moderation (D-053).
		// D-084 : le message prive, pour une connexion +o, celle que le mur
		// des services laisse passer (lib/equipe.js).
		return {
			...base, note: TEXTES.service, sousNote: fiche.libelle || null, avatar,
			actions: etat.oper === true ? ["query"] : [], moderation: false,
		};
	case "temporaire":
		// Cas 10
		return { ...base, note: TEXTES.temporaire, avatar, actions: ["mention"] };
	default:
		// Cas 5 et 7, et toute reponse inconnue : rien ne trahit un blocage
		return { ...base, note: TEXTES.indisponible, avatar, actions: ["mention"] };
	}
}

/*
 * Cache des fiches en memoire, cinq minutes par pseudo (sans tenir compte
 * de la casse). Une requete en cours est partagee ; un echec n'est pas
 * garde. `options.fetch` et `options.now` servent aux tests.
 */
export function creerCacheFiches(options = {}) {
	let fetchFn = options.fetch || ((...args) => globalThis.fetch(...args));
	let now = options.now || (() => Date.now());
	let entrees = new Map();

	function cle(pseudo) {
		return pseudo.toLowerCase();
	}

	return {
		/* La fiche gardee et encore fraiche, ou null. */
		lire(pseudo) {
			let e = entrees.get(cle(pseudo));
			if (!e || !e.reponse || now() - e.t > DUREE_CACHE) {
				return null;
			}
			return e.reponse;
		},
		/* { card, equipe } ; rejette si la route ne repond pas 200. */
		charger(pseudo) {
			let k = cle(pseudo);
			let e = entrees.get(k);
			if (e && e.reponse && now() - e.t <= DUREE_CACHE) {
				return Promise.resolve(e.reponse);
			}
			if (e && e.enCours) {
				return e.enCours;
			}
			let enCours = Promise.resolve(fetchFn(URL_FICHE + encodeURIComponent(pseudo) + "/card", {
				credentials: "same-origin",
				headers: { Accept: "application/json" },
			})).then((res) => {
				if (!res.ok) {
					throw new Error("Fiche : HTTP " + res.status);
				}
				return res.json();
			}).then((corps) => {
				if (!corps || !corps.card || typeof corps.card.kind !== "string") {
					throw new Error("Fiche : réponse illisible");
				}
				let reponse = { card: corps.card, equipe: corps.equipe === true };
				entrees.set(k, { reponse, t: now() });
				return reponse;
			}).catch((err) => {
				entrees.delete(k);
				throw err;
			});
			entrees.set(k, { enCours });
			return enCours;
		},
		vider() {
			entrees.clear();
		},
	};
}

/*
 * Messages prives (point 5, variante A) : l'heure du dernier message RECU
 * dans la conversation, 0 s'il n'y en a pas. Un message recu est un PRIVMSG
 * ou un NOTICE dont l'auteur est la personne de la conversation. `cm` :
 * comparaison des pseudos sans casse, celle du serveur.
 */
export function dernierRecu(buf, cm) {
	let egal = cm || ((s) => s.toLowerCase());
	let nom = egal(buf.name);
	let messages = buf.messages || [];
	for (let i = messages.length - 1; i >= 0; i--) {
		let msg = messages[i];
		if ((msg.command === "PRIVMSG" || msg.command === "NOTICE") && msg.prefix && egal(msg.prefix.name) === nom) {
			let t = Date.parse(msg.tags && msg.tags.time);
			return Number.isNaN(t) ? 0 : t;
		}
	}
	return 0;
}

/* Le plus recent en haut ; a egalite, l'ordre d'ouverture. */
export function trierPrives(buffers, cm) {
	return buffers
		.map((buf, i) => ({ buf, i, t: dernierRecu(buf, cm) }))
		.sort((a, b) => b.t - a.t || a.i - b.i)
		.map((e) => e.buf);
}
