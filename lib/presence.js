/*
 * La presence (D-049 ; D-087, note du 25 decembre 2026, 14 h 23, point 7) :
 * la fenetre du t'Chat la signale comme le site, avec le meme reglage,
 * « Apparaître en ligne », et la meme regle : dix minutes au plus apres que
 * l'onglet est cache (lib/presence.ts du site).
 *
 * - Le reglage se lit avant chaque signal : coupe, rien ne part. Change sur
 *   le site, ici ou sur un autre appareil, il est suivi au tour d'apres, en
 *   une minute au plus.
 * - Un navigateur ralentit les minuteurs d'un onglet cache, jusqu'a un reveil
 *   par minute, ou les fige : la duree se lit a l'horloge au moment
 *   d'envoyer, jamais en comptant les tours. La periode est un peu sous la
 *   minute, pour que chaque reveil en trouve un a faire.
 * - Rien ici ne gene le t'Chat : aucun message, aucune exception, une seule
 *   demande a la fois. API en panne : le tour suivant, au meme rythme.
 *   Session finie (401) : plus rien, jusqu'au retour sur l'onglet.
 *
 * Module sans dependance : teste par test/presence.test.js.
 */

const PERIODE = 55 * 1000;
export const CACHE_MAX = 10 * 60 * 1000;
/* Sans reponse au bout de ce delai, c'est une panne. */
const DELAI = 20 * 1000;

/* `chercher` est fetch (injecte pour les tests). Rend de quoi arreter. */
export function tenirPresence(chercher) {
	let cacheDepuis = document.hidden ? Date.now() : null;
	let dernier = -Infinity;
	let enVol = false;
	let minuterie;

	let tropLongtempsCache = () => cacheDepuis !== null && Date.now() - cacheDepuis >= CACHE_MAX;
	let suspendre = () => {
		clearInterval(minuterie);
		dernier = -Infinity;
	};

	async function battre() {
		if (tropLongtempsCache()) {
			suspendre();
			return;
		}
		if (enVol) {
			return;
		}
		enVol = true;
		dernier = Date.now();
		try {
			let options = { cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(DELAI) };
			let moi = await chercher("/api/auth/me", options);
			if (moi.status === 401) {
				suspendre();
			} else if (moi.ok) {
				let { user } = await moi.json();
				// Relue : une page figee entre les deux demandes se reveille bien plus tard
				if (user.onlineVisible === true && !tropLongtempsCache()) {
					await chercher("/api/presence/heartbeat", { ...options, method: "POST" });
				}
			}
		} catch {
			// Panne ou delai passe : au tour suivant
		} finally {
			enVol = false;
		}
	}

	function reprendre() {
		clearInterval(minuterie);
		minuterie = setInterval(battre, PERIODE);
		battre();
	}

	function changer() {
		cacheDepuis = document.hidden ? (cacheDepuis ?? Date.now()) : null;
		// Passer d'un onglet a l'autre n'envoie rien de plus
		if (cacheDepuis === null && Date.now() - dernier >= PERIODE) {
			reprendre();
		}
	}

	reprendre();
	document.addEventListener("visibilitychange", changer);
	return () => {
		clearInterval(minuterie);
		document.removeEventListener("visibilitychange", changer);
	};
}
