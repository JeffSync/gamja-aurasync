/*
 * lib/client.js face a un faux WebSocket : ordre reel des evenements d'un
 * kill (ERROR puis fermeture 1006), d'une coupure seule, d'un pseudo deja
 * pris a l'enregistrement, et du QUIT a la sortie de page. Aussi : la
 * liste des bans du menu pseudo (D-059), le shun a la connexion et le
 * calendrier des reconnexions.
 */

import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";

class FakeWebSocket {
	static OPEN = 1;
	static derniere = null;
	readyState = 0;
	envoyes = [];
	ecouteurs = {};

	constructor(url) {
		this.url = url;
		FakeWebSocket.derniere = this;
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
	close() {
		this.readyState = 3;
	}
	/* Cote serveur. */
	ouvrir() {
		this.readyState = 1;
		this.emettre("open", {});
	}
	recevoir(raw) {
		/* WHATWG : un message recu apres close() n'est pas delivre. */
		if (this.readyState !== 1) {
			return;
		}
		this.emettre("message", { data: raw });
	}
	fermer(code) {
		this.readyState = 3;
		this.emettre("close", { code });
	}
}

let fenetre;
beforeEach(() => {
	fenetre = { ecouteurs: {} };
	globalThis.window = {
		addEventListener: (type, fn) => {
			fenetre.ecouteurs[type] = fn;
		},
		removeEventListener: (type) => {
			delete fenetre.ecouteurs[type];
		},
	};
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
const { displayError } = await import("../lib/irc-errors.js");

function nouveauClient() {
	let client = new Client({ url: "/socket", nick: "Kahen", username: "Kahen", realname: "Kahen" });
	let journal = { erreurs: [], fins: [] };
	client.addEventListener("error", (e) => journal.erreurs.push(e.detail.message));
	client.addEventListener("fin", (e) => journal.fins.push(e.detail));
	let ws = FakeWebSocket.derniere;
	ws.ouvrir();
	return { client, ws, journal };
}

test("A. kill : l'ERROR reste, la fermeture 1006 ne l'écrase pas, pas de reconnexion", () => {
	let { client, ws, journal } = nouveauClient();
	ws.recevoir("ERROR :Closing Link: Kahen[1.2.3.4] (Killed by Jeff (test de déconnexion))");
	ws.fermer(1006);
	assert.deepEqual(journal.fins, [{ titre: "Connexion fermée", message: "Tu as été déconnecté(e) par l'équipe : test de déconnexion", bouton: "Se reconnecter" }]);
	assert.deepEqual(journal.erreurs, []);
	assert.equal(client.autoReconnect, false);
	mock.timers.tick(15 * 60 * 1000);
	assert.equal(FakeWebSocket.derniere, ws, "aucune nouvelle connexion");
});

test("A. G-line : le 465 qui précède ne coupe pas avant l'ERROR et son motif", () => {
	let { ws, journal } = nouveauClient();
	ws.recevoir(":irc.aurasync.fr 465 Kahen :You are not welcome on this network. G-Lined: insultes. Email x");
	ws.recevoir("ERROR :Closing Link: Kahen[1.2.3.4] (Banned (G-Lined): insultes [ID: 1a])");
	ws.fermer(1006);
	assert.equal(journal.fins.length, 1);
	assert.equal(journal.fins[0].message, "Ton accès au t'Chat est suspendu : insultes");
	assert.deepEqual(journal.erreurs, []);
});

test("A. identification refusée : écran de fin traduit, pas de reconnexion", async () => {
	let client = new Client({
		url: "/socket", nick: "Kahen", username: "Kahen", realname: "Kahen",
		saslPlain: { username: "Kahen", password: "x" },
	});
	let fins = [];
	client.addEventListener("fin", (e) => fins.push(e.detail));
	let ws = FakeWebSocket.derniere;
	ws.ouvrir();
	ws.recevoir(":irc.aurasync.fr CAP * LS :sasl=PLAIN");
	ws.recevoir(":irc.aurasync.fr CAP * ACK :sasl");
	ws.recevoir("AUTHENTICATE +");
	ws.recevoir(":irc.aurasync.fr 904 Kahen :SASL authentication failed");
	await new Promise((resolve) => globalThis.setImmediate(resolve));
	assert.equal(fins.length, 1);
	assert.equal(fins[0].titre, "Connexion impossible");
	assert.equal(displayError(fins[0].message), "Le t'Chat n'a pas pu t'identifier. Réessaie dans un instant.");
	assert.equal(client.autoReconnect, false);
});

test("B. coupure sans ERROR : bannière de reconnexion, nouvelle connexion avec délai", () => {
	let { client, ws, journal } = nouveauClient();
	ws.fermer(1006);
	assert.deepEqual(journal.erreurs, ["Le t'Chat ne répond pas, nouvel essai…"], "jamais connecté(e) : rien n'est « perdu »");
	assert.deepEqual(journal.fins, []);
	assert.equal(client.autoReconnect, true);
	mock.timers.tick(10 * 1000);
	assert.notEqual(FakeWebSocket.derniere, ws, "reconnecte");
});

test("B. Ping timeout annoncé : reconnexion aussi", () => {
	let { ws, journal } = nouveauClient();
	ws.recevoir("ERROR :Closing Link: Kahen[1.2.3.4] (Ping timeout: 180 seconds)");
	ws.fermer(1006);
	assert.deepEqual(journal.fins, []);
	mock.timers.tick(10 * 1000);
	assert.notEqual(FakeWebSocket.derniere, ws);
});

test("C. 433 à l'enregistrement : même pseudo redemandé 3 fois, puis l'écran", () => {
	let { client, ws, journal } = nouveauClient();
	let nicks = () => ws.envoyes.filter((l) => l.startsWith("NICK "));
	assert.deepEqual(nicks(), ["NICK Kahen"]);
	for (let i = 1; i <= 3; i++) {
		ws.recevoir(":irc.aurasync.fr 433 * Kahen :Nickname is already in use.");
		assert.deepEqual(journal.fins, []);
		mock.timers.tick(3000);
		assert.deepEqual(nicks(), Array(i + 1).fill("NICK Kahen"), "jamais un autre pseudo (D-033)");
	}
	ws.recevoir(":irc.aurasync.fr 433 * Kahen :Nickname is already in use.");
	assert.deepEqual(journal.fins, [{ titre: "Déjà connecté(e)", message: "Tu es déjà connecté(e) au t'Chat dans un autre onglet.", bouton: "Réessayer" }]);
	assert.deepEqual(journal.erreurs, []);
	assert.equal(client.autoReconnect, false);
});

test("C. 433 puis pseudo libéré : connexion normale", () => {
	let { client, ws, journal } = nouveauClient();
	ws.recevoir(":irc.aurasync.fr 433 * Kahen :Nickname is already in use.");
	mock.timers.tick(3000);
	ws.recevoir(":irc.aurasync.fr 001 Kahen :Welcome");
	assert.equal(client.status, Client.Status.REGISTERED);
	assert.deepEqual(journal.fins, []);
});

test("C. sortie de page : QUIT envoyé, l'ERROR qui répond ne fait rien", () => {
	let { client, ws, journal } = nouveauClient();
	client.quit();
	assert.ok(ws.envoyes.includes("QUIT"));
	ws.recevoir("ERROR :Closing Link: Kahen[1.2.3.4] (Quit: Kahen)");
	ws.fermer(1000);
	assert.deepEqual(journal.fins, []);
	assert.deepEqual(journal.erreurs, []);
	assert.equal(client.autoReconnect, false);
});

test("liste des bans : masques lus, lignes du salon seulement", async () => {
	let { client, ws } = nouveauClient();
	ws.recevoir(":irc.aurasync.fr 001 Kahen :Welcome");
	let promesse = client.fetchBanList("#aide");
	assert.ok(ws.envoyes.some((l) => /^(@\S+ )?MODE #aide \+b$/.test(l)), ws.envoyes.join("|"));
	ws.recevoir(":irc.aurasync.fr 367 Kahen #jeux ~quiet:Lola!*@* Jeff 1761480000");
	ws.recevoir(":irc.aurasync.fr 367 Kahen #aide ~quiet:Toto!*@* Jeff 1761480000");
	ws.recevoir(":irc.aurasync.fr 367 Kahen #aide *!*@5.6.7.8 Jeff 1761480000");
	ws.recevoir(":irc.aurasync.fr 368 Kahen #jeux :End of Channel Ban List");
	ws.recevoir(":irc.aurasync.fr 368 Kahen #aide :End of Channel Ban List");
	assert.deepEqual(await promesse, ["~quiet:Toto!*@*", "*!*@5.6.7.8"]);
});

const S = ":irc.aurasync.fr";
const microtaches = () => new Promise((resolve) => globalThis.setImmediate(resolve));

/* Connexion identifiee par SASL, jusqu'au 903 et au CAP END qui suit. */
async function connexionSasl(params = {}) {
	let client = new Client({
		url: "/socket", nick: "Kahen", username: "Kahen", realname: "Kahen",
		saslPlain: { username: "Kahen", password: "x" }, ...params,
	});
	let journal = { erreurs: [], fins: [] };
	client.addEventListener("error", (e) => journal.erreurs.push(displayError(e.detail)));
	client.addEventListener("fin", (e) => journal.fins.push(e.detail));
	let ws = FakeWebSocket.derniere;
	ws.ouvrir();
	ws.recevoir(S + " CAP * LS :sasl=PLAIN");
	ws.recevoir(S + " CAP * ACK :sasl");
	ws.recevoir("AUTHENTICATE +");
	ws.recevoir(S + " 900 Kahen Kahen!Kahen@x Kahen :You are now logged in as Kahen");
	ws.recevoir(S + " 903 Kahen :SASL authentication successful");
	await microtaches();
	assert.ok(ws.envoyes.includes("CAP END"), ws.envoyes.join("|"));
	return { client, ws, journal };
}

test("shun sur le compte, après F5 : 451 au CAP END → écran de fin, aucune reconnexion", async () => {
	let { client, ws, journal } = await connexionSasl();
	/* Transmis a l'app, le 451 y deviendrait « Action impossible… » (irc-errors.js). */
	let transmis = [];
	client.addEventListener("message", (e) => transmis.push(e.detail.message.command));
	ws.recevoir(S + " 451 Kahen :You have not registered");
	assert.ok(!transmis.includes("451"), "le 451 ne va pas jusqu'à l'app");
	assert.deepEqual(journal.fins, [{ titre: "Activité restreinte", message: "Ton activité sur le t'Chat est restreinte : motif non précisé.", bouton: "Réessayer" }]);
	assert.deepEqual(journal.erreurs, [], "ni « Action impossible… » ni « Connexion perdue… »");
	assert.equal(client.autoReconnect, false);
	ws.fermer(1000);
	assert.deepEqual(journal.erreurs, []);
	mock.timers.tick(60 * 60 * 1000);
	assert.equal(FakeWebSocket.derniere, ws, "aucune nouvelle connexion");
});

test("simple lenteur : 903, rien pendant 35 s, puis 001 → connexion normale", async () => {
	let { client, ws, journal } = await connexionSasl();
	mock.timers.tick(35 * 1000);
	ws.recevoir(S + " 001 Kahen :Welcome");
	assert.equal(client.status, Client.Status.REGISTERED);
	assert.deepEqual(journal.fins, []);
	assert.deepEqual(journal.erreurs, []);
});

test("451 avant le 903 : pas de conclusion", () => {
	let client = new Client({
		url: "/socket", nick: "Kahen", username: "Kahen", realname: "Kahen",
		saslPlain: { username: "Kahen", password: "x" },
	});
	let fins = [];
	client.addEventListener("fin", (e) => fins.push(e.detail));
	let ws = FakeWebSocket.derniere;
	ws.ouvrir();
	ws.recevoir(S + " 451 Kahen :You have not registered");
	assert.deepEqual(fins, []);
});

test("903 sur la connexion d'avant : un 451 avant le nouveau 903 ne conclut rien", async () => {
	let { ws, journal } = await connexionSasl();
	ws.recevoir(S + " 001 Kahen :Welcome");
	ws.fermer(1006);
	mock.timers.tick(10 * 1000);
	let ws2 = FakeWebSocket.derniere;
	assert.notEqual(ws2, ws);
	ws2.ouvrir();
	ws2.recevoir(S + " 451 Kahen :You have not registered");
	assert.deepEqual(journal.fins, []);
});

test("451 après le 001 : erreur ordinaire, pas d'écran de fin", async () => {
	let { ws, journal } = await connexionSasl();
	ws.recevoir(S + " 001 Kahen :Welcome");
	ws.recevoir(S + " 451 Kahen :You have not registered");
	assert.deepEqual(journal.fins, []);
});

test("pas de PING avant le 001 (UnrealIRCd y répondrait 451)", async () => {
	let { ws } = await connexionSasl({ ping: 5 });
	mock.timers.tick(30 * 1000);
	assert.ok(!ws.envoyes.some((l) => l.startsWith("PING")), ws.envoyes.join("|"));
	ws.recevoir(S + " 001 Kahen :Welcome");
	mock.timers.tick(5 * 1000);
	assert.ok(ws.envoyes.some((l) => l.startsWith("PING")));
});

/* Avance d'une seconde a la fois jusqu'a une nouvelle connexion ; renvoie l'attente en ms. */
function attenteReconnexion(ws, max = 20 * 60 * 1000) {
	for (let t = 1000; t <= max; t += 1000) {
		mock.timers.tick(1000);
		if (FakeWebSocket.derniere !== ws) {
			return t;
		}
	}
	return null;
}

test("Registration Timeout répétés : délai croissant, plafond 10 min, jamais 4 connexions en 60 s", () => {
	nouveauClient();
	let attentes = [];
	for (let i = 0; i < 9; i++) {
		let ws = FakeWebSocket.derniere;
		if (i > 0) {
			ws.ouvrir();
		}
		ws.recevoir("ERROR :Closing Link: Kahen[1.2.3.4] (Registration Timeout)");
		ws.fermer(1006);
		attentes.push(attenteReconnexion(ws));
	}
	assert.deepEqual(attentes, [10, 30, 60, 120, 240, 480, 600, 600, 600].map((s) => s * 1000));
	let instants = [0];
	for (let attente of attentes) {
		instants.push(instants[instants.length - 1] + attente);
	}
	for (let i = 0; i + 3 < instants.length; i++) {
		assert.ok(instants[i + 3] - instants[i] >= 60000);
	}
});

test("le compteur ne repart à zéro qu'au 001", () => {
	let { ws } = nouveauClient();
	ws.fermer(1006);
	assert.equal(attenteReconnexion(ws), 10000);
	ws = FakeWebSocket.derniere;
	ws.ouvrir();
	ws.fermer(1006);
	assert.equal(attenteReconnexion(ws), 30000, "connexion ouverte mais pas enregistrée");
	ws = FakeWebSocket.derniere;
	ws.ouvrir();
	ws.recevoir(":irc.aurasync.fr 001 Kahen :Welcome");
	mock.timers.tick(60 * 1000);
	ws.fermer(1006);
	assert.equal(attenteReconnexion(ws), 10000, "après un 001, une coupure repart de 10 s");
});

/* ── Lot 10b-bis : ce qui reste vrai pendant une coupure ─────────────────── */

test("coupure : le pseudo et la syntaxe du serveur restent, les capacités non ; tout repart à neuf à l'ouverture", () => {
	let { client, ws } = nouveauClient();
	ws.recevoir(S + " CAP * LS :echo-message");
	ws.recevoir(S + " CAP * ACK :echo-message");
	ws.recevoir(S + " 001 Kahen :Welcome");
	ws.recevoir(S + " 005 Kahen PREFIX=(ohv)@%+ CHANTYPES=# TOPICLEN=300 :are supported by this server");
	ws.fermer(1006);
	assert.equal(client.status, Client.Status.DISCONNECTED);
	assert.equal(client.nick, "Kahen", "app.js le cherche parmi les personnes du salon affiché");
	assert.equal(client.isMyNick("Kahen"), true);
	assert.equal(client.isupport.topicLen(), 300);
	assert.equal(client.isServer("irc.aurasync.fr"), true);
	assert.equal(client.caps.enabled.size, 0, "plus rien à demander au serveur");
	mock.timers.tick(10 * 1000);
	FakeWebSocket.derniere.ouvrir();
	assert.equal(client.isupport.topicLen(), 360, "la syntaxe de la connexion d'avant ne sert pas à la nouvelle");
	assert.equal(client.isServer("irc.aurasync.fr"), false);
});

test("rien ne part avant le 001 que l'enregistrement, ni pendant une coupure", async () => {
	const REFUS = /^Error: Impossible pour l'instant : connexion perdue, reconnexion…$/;
	let { client, ws, journal } = await connexionSasl();
	let avant = ws.envoyes.length;
	// Un WHO parti ici recevrait un 451, lu comme une restriction du compte
	assert.throws(() => client.send({ command: "WHO", params: ["#aide"] }), REFUS);
	await assert.rejects(client.whois("Jeff"), REFUS);
	assert.equal(ws.envoyes.length, avant);
	ws.recevoir(S + " 001 Kahen :Welcome");
	client.send({ command: "WHO", params: ["#aide"] });
	assert.equal(ws.envoyes.length, avant + 1);
	ws.fermer(1006);
	assert.throws(() => client.send({ command: "PRIVMSG", params: ["#aide", "x"] }), REFUS);
	assert.deepEqual(journal.fins, []);
});

test("hors ligne : la coupure est dite tout de suite, sans attendre la fermeture du navigateur", () => {
	let { client, ws, journal } = nouveauClient();
	ws.recevoir(S + " 001 Kahen :Welcome");
	navigator.onLine = false;
	fenetre.ecouteurs.offline();
	assert.equal(client.status, Client.Status.DISCONNECTED);
	assert.deepEqual(journal.erreurs, ["Connexion perdue, reconnexion…"]);
	ws.fermer(1006);
	assert.deepEqual(journal.erreurs, ["Connexion perdue, reconnexion…"], "la vraie fermeture, plus tard, ne compte pas deux fois");
	mock.timers.tick(15 * 60 * 1000);
	assert.equal(FakeWebSocket.derniere, ws, "aucun essai hors ligne");
	navigator.onLine = true;
	fenetre.ecouteurs.online();
	assert.notEqual(FakeWebSocket.derniere, ws, "dès le retour du réseau");
});

test("retours du réseau à répétition : jamais 4 connexions en 60 s", () => {
	nouveauClient();
	let instants = [0];
	let t = 0;
	for (let i = 0; i < 6; i++) {
		let ws = FakeWebSocket.derniere;
		if (i > 0) {
			ws.ouvrir();
		}
		ws.recevoir(S + " 001 Kahen :Welcome");
		navigator.onLine = false;
		fenetre.ecouteurs.offline();
		mock.timers.tick(1000);
		t += 1000;
		navigator.onLine = true;
		fenetre.ecouteurs.online();
		while (FakeWebSocket.derniere === ws && t < 1e6) {
			mock.timers.tick(1000);
			t += 1000;
		}
		instants.push(t);
	}
	assert.deepEqual(instants.slice(0, 3), [0, 1000, 2000], "les premières sans attendre");
	for (let i = 0; i + 3 < instants.length; i++) {
		assert.ok(instants[i + 3] - instants[i] > 60000, instants.join(", "));
	}
});

test("433 après une coupure : l'ancienne connexion encore au serveur, on réessaie ; quatre minutes plus tard, l'écran", () => {
	let { client, ws, journal } = nouveauClient();
	ws.recevoir(S + " 001 Kahen :Welcome");
	ws.fermer(1006);
	for (let essai = 1; essai <= 4; essai++) {
		assert.ok(attenteReconnexion(ws) !== null, "essai " + essai);
		ws = FakeWebSocket.derniere;
		ws.ouvrir();
		for (let i = 0; i < 4; i++) {
			ws.recevoir(S + " 433 * Kahen :Nickname is already in use.");
			mock.timers.tick(3000);
		}
		if (essai < 4) {
			assert.deepEqual(journal.fins, [], "essai " + essai);
			ws.fermer(1000);
		}
	}
	assert.equal(journal.fins.length, 1);
	assert.equal(journal.fins[0].titre, "Déjà connecté(e)");
	assert.equal(client.autoReconnect, false);
});

test("join : un salon ferme par la porte du serveur (448) rend la main, avec sa phrase", async () => {
	let { client, ws } = nouveauClient();
	ws.recevoir(S + " 001 Kahen :Welcome");
	let issue = null;
	client.join("#équipe").then(() => (issue = "entre"), (err) => (issue = displayError(err)));
	ws.recevoir(S + " 448 Kahen #ailleurs :Cannot join channel: Ce salon est sur invitation.");
	await microtaches();
	assert.equal(issue, null, "le refus d'un autre salon n'est pas le sien");
	ws.recevoir(S + " 448 Kahen #équipe :Cannot join channel: Ce salon est sur invitation.");
	await microtaches();
	assert.equal(issue, "Ce salon est sur invitation.");
});
