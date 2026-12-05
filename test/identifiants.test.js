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
	mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
});
afterEach(() => {
	mock.timers.reset();
	mock.restoreAll();
});

const { default: Client } = await import("../lib/client.js");
const { lireIdentifiants, relireConfig, SESSION_TERMINEE } = await import("../lib/identifiants.js");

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
		relireIdentifiants: relectures ? async () => relectures[appels++] ?? null : undefined,
	});
	let journal = { fins: [], suspendu: [], appels: () => appels };
	client.addEventListener("fin", (e) => journal.fins.push(e.detail));
	client.addEventListener("suspendu", (e) => journal.suspendu.push(e.detail));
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

test("config.json injoignable à la reconnexion : on garde les identifiants, on se reconnecte", async () => {
	let { journal } = nouveauClient([null]);
	let ws1 = FakeWebSocket.derniere;
	jusquAuSasl(ws1);
	accueil(ws1);
	await attendre();
	ws1.fermer(1006);
	mock.timers.tick(10 * 1000);
	await attendre();
	assert.equal(journal.appels(), 1);
	let ws2 = FakeWebSocket.derniere;
	assert.notEqual(ws2, ws1);
	jusquAuSasl(ws2);
	assert.equal(ws2.motDePasse(), "mdp-de-la-page");
});

test("compte suspendu entre-temps : écran de suspension, aucune reconnexion", async () => {
	let { client, journal } = nouveauClient([{ suspendu: { message: "Ton compte est suspendu." } }]);
	let ws1 = FakeWebSocket.derniere;
	jusquAuSasl(ws1);
	accueil(ws1);
	await attendre();
	ws1.fermer(1006);
	mock.timers.tick(10 * 1000);
	await attendre();
	assert.deepEqual(journal.suspendu, [{ message: "Ton compte est suspendu." }]);
	assert.equal(FakeWebSocket.derniere, ws1, "aucune nouvelle connexion");
	assert.equal(client.autoReconnect, false);
	mock.timers.tick(15 * 60 * 1000);
	await attendre();
	assert.equal(FakeWebSocket.toutes.length, 1);
});

test("session du site terminée : écran de fin, aucune reconnexion", async () => {
	let { journal } = nouveauClient([{ sansSession: true }]);
	let ws1 = FakeWebSocket.derniere;
	jusquAuSasl(ws1);
	accueil(ws1);
	await attendre();
	ws1.fermer(1006);
	mock.timers.tick(10 * 1000);
	await attendre();
	assert.equal(journal.fins.length, 1);
	assert.equal(journal.fins[0].message, SESSION_TERMINEE);
	assert.equal(journal.fins[0].reconnecter, false);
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

test("lireIdentifiants : les quatre réponses", () => {
	assert.deepEqual(
		lireIdentifiants(200, { server: { saslPlain: { username: "Kahen", password: "p" } } }),
		{ saslPlain: { username: "Kahen", password: "p" } },
	);
	assert.deepEqual(lireIdentifiants(200, { server: { url: "/socket" } }), { sansSession: true });
	assert.equal(lireIdentifiants(403, { error: "suspended", expiresAt: null }).suspendu.message.startsWith("Ton compte est suspendu"), true);
	assert.equal(lireIdentifiants(500, null), null);
	assert.equal(lireIdentifiants(429, { error: "rate_limited" }), null);
	assert.equal(lireIdentifiants(403, { error: "autre" }), null);
});

test("relireConfig : sans cache, et une panne rend null", async () => {
	let vu = null;
	let r = await relireConfig(async (url, options) => {
		vu = { url, options };
		return { status: 200, json: async () => ({ server: { saslPlain: { username: "K", password: "p" } } }) };
	});
	assert.deepEqual(r, { saslPlain: { username: "K", password: "p" } });
	assert.equal(vu.url, "./config.json");
	assert.equal(vu.options.cache, "no-store");
	assert.equal(await relireConfig(async () => {
		throw new Error("réseau"); 
	}), null);
});
