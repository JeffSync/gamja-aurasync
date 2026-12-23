/*
 * D-081, lot 2b : le t'Chat relit config.json avant chaque reconnexion
 * automatique, et une seule fois apres un 904. lib/client.js face a un faux
 * WebSocket (forme de test/client-fin.test.js), et lib/identifiants.js seul.
 */

import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";

class FakeWebSocket {
	static OPEN = 1;
	static toutes = [];
	readyState = 0;
	envoyes = [];
	ecouteurs = {};

	constructor(url) {
		this.url = url;
		FakeWebSocket.toutes.push(this);
	}
	static get derniere() {
		return FakeWebSocket.toutes[FakeWebSocket.toutes.length - 1];
	}
	addEventListener(type, fn) {
		(this.ecouteurs[type] ||= []).push(fn);
	}
	emettre(type, event) {
		for (let fn of this.ecouteurs[type] || []) {
			fn(event);
		}
	}
	send(raw) {
		this.envoyes.push(raw);
	}
	/* Comme un navigateur : close() finit par emettre « close ». */
	close() {
		if (this.readyState === 3) {
			return;
		}
		this.readyState = 3;
		queueMicrotask(() => this.emettre("close", { code: 1000 }));
	}
	ouvrir() {
		this.readyState = 1;
		this.emettre("open", {});
	}
	recevoir(raw) {
		if (this.readyState !== 1) {
			return;
		}
		this.emettre("message", { data: raw });
	}
	fermer(code) {
		this.readyState = 3;
		this.emettre("close", { code });
	}
	/* Le mot de passe du AUTHENTICATE PLAIN envoye, ou null. */
	motDePasse() {
		let ligne = this.envoyes.find((l) => l.startsWith("AUTHENTICATE ") && l !== "AUTHENTICATE PLAIN");
		if (!ligne) {
			return null;
		}
		return atob(ligne.slice("AUTHENTICATE ".length)).split("\0")[2];
	}
}

beforeEach(() => {
	FakeWebSocket.toutes = [];
	globalThis.window = { addEventListener: () => {}, removeEventListener: () => {} };
	globalThis.WebSocket = FakeWebSocket;
	Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
	mock.method(console, "log", () => {});
	mock.method(console, "info", () => {});
	mock.method(console, "error", () => {});
	mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
});
afterEach(() => {
	mock.timers.reset();
	mock.restoreAll();
});

const { default: Client } = await import("../lib/client.js");
const { lireIdentifiants, relireConfig, FIN_SESSION, DELAI_RELECTURE } = await import("../lib/identifiants.js");

const attendre = async () => {
	for (let i = 0; i < 5; i++) {
		await new Promise((resolve) => globalThis.setImmediate(resolve));
	}
};

/* Le serveur jusqu'au SASL : CAP LS, ACK, AUTHENTICATE +. */
function jusquAuSasl(ws) {
	ws.ouvrir();
	ws.recevoir(":irc.aurasync.fr CAP * LS :sasl=PLAIN");
	ws.recevoir(":irc.aurasync.fr CAP * ACK :sasl");
	ws.recevoir("AUTHENTICATE +");
}
function accueil(ws) {
	ws.recevoir(":irc.aurasync.fr 903 Kahen :SASL authentication successful");
	ws.recevoir(":irc.aurasync.fr 001 Kahen :Bienvenue");
}

function nouveauClient(relectures) {
	let appels = 0;
	let client = new Client({
		url: "/socket", nick: "Kahen", username: "Kahen", realname: "Kahen",
		saslPlain: { username: "Kahen", password: "mdp-de-la-page" },
		relireIdentifiants: relectures ? async () => relectures[appels++] : undefined,
	});
	let journal = { fins: [], erreurs: [], appels: () => appels };
	client.addEventListener("fin", (e) => journal.fins.push(e.detail));
	client.addEventListener("error", (e) => journal.erreurs.push(e.detail.message));
	return { client, journal };
}

test("reconnexion après une coupure : config.json relu, le SASL porte le mot de passe frais", async () => {
	let { client, journal } = nouveauClient([{ saslPlain: { username: "Kahen", password: "mdp-frais" } }]);
	let ws1 = FakeWebSocket.derniere;
	jusquAuSasl(ws1);
	assert.equal(ws1.motDePasse(), "mdp-de-la-page");
	accueil(ws1);
	await attendre();
	ws1.fermer(1006);
	mock.timers.tick(10 * 1000);
	await attendre();
	assert.equal(journal.appels(), 1, "config.json relu une fois");
	let ws2 = FakeWebSocket.derniere;
	assert.notEqual(ws2, ws1, "reconnecté");
	jusquAuSasl(ws2);
	assert.equal(ws2.motDePasse(), "mdp-frais");
	assert.equal(client.params.saslPlain.password, "mdp-frais");
});

const PERDUE = "Connexion perdue, reconnexion…";

test("config.json en panne à la reconnexion : ni connexion ni écran de fin, la bannière, puis une relecture au calendrier", async () => {
	let { client, journal } = nouveauClient([{ panne: true }, { panne: true }, { saslPlain: { username: "Kahen", password: "mdp-frais" } }]);
	let ws1 = FakeWebSocket.derniere;
	jusquAuSasl(ws1);
	accueil(ws1);
	await attendre();
	ws1.fermer(1006);
	mock.timers.tick(10 * 1000);
	await attendre();
	assert.equal(journal.appels(), 1);
	mock.timers.tick(30 * 1000 - 1);
	await attendre();
	assert.equal(journal.appels(), 1, "30 s avant la deuxième");
	mock.timers.tick(1);
	await attendre();
	assert.equal(journal.appels(), 2);
	assert.equal(FakeWebSocket.toutes.length, 1, "jamais de connexion avec le mot de passe périmé");
	assert.deepEqual(journal.erreurs, [PERDUE, PERDUE, PERDUE], "la bannière revient à chaque échec");
	assert.deepEqual(journal.fins, []);
	assert.equal(client.status, Client.Status.DISCONNECTED);
	mock.timers.tick(60 * 1000);
	await attendre();
	let ws2 = FakeWebSocket.derniere;
	jusquAuSasl(ws2);
	assert.equal(ws2.motDePasse(), "mdp-frais");
});

test("904, puis la relecture en panne : la relecture unique n'est pas consommée", async () => {
	let { journal } = nouveauClient([{ panne: true }, { saslPlain: { username: "Kahen", password: "mdp-frais" } }]);
	let ws1 = FakeWebSocket.derniere;
	jusquAuSasl(ws1);
	ws1.recevoir(":irc.aurasync.fr 904 Kahen :SASL authentication failed");
	await attendre();
	assert.equal(journal.appels(), 1, "tout de suite après le 904");
	assert.equal(FakeWebSocket.toutes.length, 1);
	assert.deepEqual(journal.erreurs, ["Le t'Chat ne répond pas, nouvel essai…"], "la bannière, dès que ça dure");
	mock.timers.tick(10 * 1000);
	await attendre();
	let ws2 = FakeWebSocket.derniere;
	assert.notEqual(ws2, ws1);
	jusquAuSasl(ws2);
	assert.equal(ws2.motDePasse(), "mdp-frais");
	accueil(ws2);
	await attendre();
	assert.deepEqual(journal.fins, []);
});

test("réseau revenu pendant une relecture : seule la dernière compte (elle a remplacé le mot de passe de l'autre)", async () => {
	let liberer = [];
	let client = new Client({
		url: "/socket", nick: "Kahen", username: "Kahen", realname: "Kahen",
		saslPlain: { username: "Kahen", password: "mdp-de-la-page" },
		relireIdentifiants: () => new Promise((resolve) => liberer.push(resolve)),
	});
	let ws1 = FakeWebSocket.derniere;
	jusquAuSasl(ws1);
	accueil(ws1);
	await attendre();
	ws1.fermer(1006);
	mock.timers.tick(10 * 1000);
	client.handleOnline();
	assert.equal(liberer.length, 2);
	liberer[0]({ saslPlain: { username: "Kahen", password: "remplace" } });
	await attendre();
	assert.equal(FakeWebSocket.toutes.length, 1);
	liberer[1]({ saslPlain: { username: "Kahen", password: "dernier" } });
	await attendre();
	assert.equal(FakeWebSocket.toutes.length, 2);
	jusquAuSasl(FakeWebSocket.derniere);
	assert.equal(FakeWebSocket.derniere.motDePasse(), "dernier");
});

const SUSPENDU = { titre: "Compte suspendu", message: "Ton compte est suspendu.", bouton: null };

test("compte suspendu entre-temps : écran de suspension, aucune reconnexion", async () => {
	let { client, journal } = nouveauClient([{ fin: SUSPENDU }]);
	let ws1 = FakeWebSocket.derniere;
	jusquAuSasl(ws1);
	accueil(ws1);
	await attendre();
	ws1.fermer(1006);
	mock.timers.tick(10 * 1000);
	await attendre();
	assert.deepEqual(journal.fins, [SUSPENDU]);
	assert.equal(FakeWebSocket.derniere, ws1, "aucune nouvelle connexion");
	assert.equal(client.autoReconnect, false);
	mock.timers.tick(15 * 60 * 1000);
	await attendre();
	assert.equal(FakeWebSocket.toutes.length, 1);
});

test("session du site terminée : écran de fin, aucune reconnexion", async () => {
	let { journal } = nouveauClient([{ fin: FIN_SESSION }]);
	let ws1 = FakeWebSocket.derniere;
	jusquAuSasl(ws1);
	accueil(ws1);
	await attendre();
	ws1.fermer(1006);
	mock.timers.tick(10 * 1000);
	await attendre();
	assert.deepEqual(journal.fins, [FIN_SESSION]);
	assert.equal(FakeWebSocket.toutes.length, 1);
});

test("904 : une relecture, reconnexion immédiate avec le mot de passe frais, sans écran de fin", async () => {
	let { journal } = nouveauClient([{ saslPlain: { username: "Kahen", password: "mdp-frais" } }]);
	let ws1 = FakeWebSocket.derniere;
	jusquAuSasl(ws1);
	ws1.recevoir(":irc.aurasync.fr 904 Kahen :SASL authentication failed");
	await attendre();
	mock.timers.tick(0);
	await attendre();
	assert.equal(journal.appels(), 1);
	assert.deepEqual(journal.fins, []);
	let ws2 = FakeWebSocket.derniere;
	assert.notEqual(ws2, ws1, "reconnecté sans attendre le calendrier");
	jusquAuSasl(ws2);
	assert.equal(ws2.motDePasse(), "mdp-frais");
});

test("904 deux fois de suite : une seule relecture, puis l'écran de fin", async () => {
	let { client, journal } = nouveauClient([
		{ saslPlain: { username: "Kahen", password: "mdp-frais" } },
		{ saslPlain: { username: "Kahen", password: "jamais-demande" } },
	]);
	let ws1 = FakeWebSocket.derniere;
	jusquAuSasl(ws1);
	ws1.recevoir(":irc.aurasync.fr 904 Kahen :SASL authentication failed");
	await attendre();
	mock.timers.tick(0);
	await attendre();
	let ws2 = FakeWebSocket.derniere;
	jusquAuSasl(ws2);
	ws2.recevoir(":irc.aurasync.fr 904 Kahen :SASL authentication failed");
	await attendre();
	mock.timers.tick(15 * 60 * 1000);
	await attendre();
	assert.equal(journal.appels(), 1, "une seule relecture");
	assert.equal(journal.fins.length, 1);
	assert.equal(FakeWebSocket.toutes.length, 2);
	assert.equal(client.autoReconnect, false);
});

test("après un 903, un nouveau 904 a droit à sa relecture", async () => {
	let { journal } = nouveauClient([
		{ saslPlain: { username: "Kahen", password: "mdp-2" } },
		{ saslPlain: { username: "Kahen", password: "mdp-3" } },
		{ saslPlain: { username: "Kahen", password: "mdp-4" } },
	]);
	let ws1 = FakeWebSocket.derniere;
	jusquAuSasl(ws1);
	ws1.recevoir(":irc.aurasync.fr 904 Kahen :SASL authentication failed");
	await attendre();
	mock.timers.tick(0);
	await attendre();
	let ws2 = FakeWebSocket.derniere;
	jusquAuSasl(ws2);
	accueil(ws2);
	await attendre();
	mock.timers.tick(60 * 1000); // hors de la limite de 3 connexions en 66 s
	ws2.fermer(1006);
	mock.timers.tick(10 * 1000);
	await attendre();
	let ws3 = FakeWebSocket.derniere;
	assert.equal(ws3.url, "/socket");
	jusquAuSasl(ws3);
	assert.equal(ws3.motDePasse(), "mdp-3");
	ws3.recevoir(":irc.aurasync.fr 904 Kahen :SASL authentication failed");
	await attendre();
	mock.timers.tick(0);
	await attendre();
	assert.equal(journal.appels(), 3);
	assert.deepEqual(journal.fins, []);
	let ws4 = FakeWebSocket.derniere;
	jusquAuSasl(ws4);
	assert.equal(ws4.motDePasse(), "mdp-4");
});

test("page quittée pendant la relecture : aucune reconnexion", async () => {
	let liberer;
	let client = new Client({
		url: "/socket", nick: "Kahen", username: "Kahen", realname: "Kahen",
		saslPlain: { username: "Kahen", password: "mdp-de-la-page" },
		relireIdentifiants: () => new Promise((resolve) => {
			liberer = resolve; 
		}),
	});
	let ws1 = FakeWebSocket.derniere;
	jusquAuSasl(ws1);
	accueil(ws1);
	await attendre();
	ws1.fermer(1006);
	mock.timers.tick(10 * 1000);
	await attendre();
	client.disconnect();
	liberer({ saslPlain: { username: "Kahen", password: "mdp-frais" } });
	await attendre();
	assert.equal(FakeWebSocket.toutes.length, 1);
});

test("lireIdentifiants : une réponse, ou une panne", () => {
	let corps = { server: { url: "/socket", saslPlain: { username: "Kahen", password: "p" } } };
	assert.deepEqual(lireIdentifiants(200, corps), { saslPlain: { username: "Kahen", password: "p" }, config: corps });
	assert.deepEqual(lireIdentifiants(200, { server: { url: "/socket" } }), { sansIdentifiants: true });
	assert.equal(lireIdentifiants(403, { error: "suspended", expiresAt: null }).fin.titre, "Compte suspendu");
	let pannes = [[500, null], [502, null], [503, {}], [429, { error: "rate_limited" }], [403, { error: "autre" }], [404, null], [200, null]];
	for (let [statut, corps] of pannes) {
		assert.deepEqual(lireIdentifiants(statut, corps), { panne: true }, `${statut} ${JSON.stringify(corps)}`);
	}
});

/* Un site : { chemin: reponse ou fonction } ; note les demandes. */
function site(reponses) {
	let vus = [];
	let chercher = async (url, options) => {
		vus.push({ url, options });
		let r = reponses[url];
		if (typeof r === "function") {
			return r(options);
		}
		return { status: r[0], json: async () => r[1] };
	};
	return { chercher, vus };
}
const SANS = [200, { server: { url: "/socket" } }];

test("relireConfig : sans cache ; requête rejetée ou corps illisible, une panne", async () => {
	let ok = site({ "./config.json": [200, { server: { saslPlain: { username: "K", password: "p" } } }] });
	assert.deepEqual((await relireConfig(ok.chercher)).saslPlain, { username: "K", password: "p" });
	assert.equal(ok.vus.length, 1);
	assert.equal(ok.vus[0].options.cache, "no-store");
	assert.equal(ok.vus[0].options.credentials, "same-origin");
	let rejet = () => Promise.reject(new TypeError("Failed to fetch"));
	assert.deepEqual(await relireConfig(site({ "./config.json": rejet }).chercher), { panne: true });
	let html = () => ({ status: 200, json: () => Promise.reject(new SyntaxError("Unexpected token <")) });
	assert.deepEqual(await relireConfig(site({ "./config.json": html }).chercher), { panne: true });
});

test("relireConfig, 200 sans identifiants : la session a pris fin seulement si /api/auth/me dit 401", async () => {
	let finie = site({ "./config.json": SANS, "/api/auth/me": [401, {}] });
	assert.deepEqual(await relireConfig(finie.chercher), { fin: FIN_SESSION });
	for (let r of [[200, { pseudo: "Kahen" }], [502, null], [429, null], () => Promise.reject(new TypeError("Failed to fetch"))]) {
		assert.deepEqual(await relireConfig(site({ "./config.json": SANS, "/api/auth/me": r }).chercher), { panne: true }, String(r));
	}
});

test("relireConfig : une réponse qui ne vient jamais est une panne au bout du délai", async () => {
	let muet = (options) => new Promise((_, reject) => {
		options.signal.addEventListener("abort", () => reject(options.signal.reason));
	});
	let lu = null;
	relireConfig(site({ "./config.json": muet }).chercher).then((r) => {
		lu = r;
	});
	await attendre();
	mock.timers.tick(DELAI_RELECTURE - 1);
	await attendre();
	assert.equal(lu, null);
	mock.timers.tick(1);
	await attendre();
	assert.deepEqual(lu, { panne: true });
});
