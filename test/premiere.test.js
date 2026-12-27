/*
 * La premiere connexion, et toute ouverture qui ne repond pas (lot 10e-bis) :
 * un delai, le calendrier de reconnexion, un mot de passe relu a chaque essai
 * (D-081), l'ecran d'attente sans saisie. lib/client.js face a un faux
 * WebSocket (forme de test/identifiants.test.js), et les rendus.
 */

import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import App from "../components/app.js";
import Attente, { DELAI_AFFICHAGE } from "../components/attente.js";
import Client from "../lib/client.js";
import { DELAI_OUVERTURE, DELAI_ENREGISTREMENT, finEchec } from "../lib/connexion.js";
import { premiereConfig, FIN_SESSION } from "../lib/identifiants.js";

const SANS_REPONSE = "Le t'Chat ne répond pas, nouvel essai…";
const PERDUE = "Connexion perdue, reconnexion…";
const SANS_IDENTIFICATION = "Le t'Chat ne peut pas t'identifier pour le moment. Nouvel essai automatique…";

class FakeWebSocket {
	static OPEN = 1;
	static toutes = [];
	readyState = 0;
	envoyes = [];
	ecouteurs = {};
	constructor() {
		this.ouverteA = Date.now();
		FakeWebSocket.toutes.push(this);
	}
	static get derniere() {
		return FakeWebSocket.toutes[FakeWebSocket.toutes.length - 1];
	}
	addEventListener(type, fn) {
		(this.ecouteurs[type] ||= []).push(fn);
	}
	emettre(type, event) {
		(this.ecouteurs[type] || []).forEach((fn) => fn(event));
	}
	send(raw) {
		this.envoyes.push(raw);
	}
	/* Un serveur muet : l'evenement « close » ne vient pas de lui-meme. */
	close() {
		this.readyState = 3;
	}
	ouvrir() {
		this.readyState = 1;
		this.emettre("open", {});
	}
	recevoir(raw) {
		this.emettre("message", { data: raw });
	}
	accueillir() {
		this.ouvrir();
		this.recevoir(":irc.aurasync.fr CAP * LS :sasl=PLAIN");
		this.recevoir(":irc.aurasync.fr CAP * ACK :sasl");
		this.recevoir("AUTHENTICATE +");
		this.recevoir(":irc.aurasync.fr 903 Kahen :SASL authentication successful");
		this.recevoir(":irc.aurasync.fr 001 Kahen :Bienvenue");
	}
	motDePasse() {
		let ligne = this.envoyes.find((l) => l.startsWith("AUTHENTICATE ") && l !== "AUTHENTICATE PLAIN");
		return ligne ? atob(ligne.slice("AUTHENTICATE ".length)).split("\0")[2] : null;
	}
}

let ecouteurs;
beforeEach(() => {
	FakeWebSocket.toutes = [];
	ecouteurs = {};
	globalThis.window = {
		addEventListener: (type, fn) => {
			ecouteurs[type] = fn;
		},
		removeEventListener: (type) => {
			delete ecouteurs[type];
		},
	};
	globalThis.WebSocket = FakeWebSocket;
	Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
	for (let m of ["log", "info", "error"]) {
		mock.method(console, m, () => {});
	}
	mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
});
afterEach(() => {
	mock.timers.reset();
	mock.restoreAll();
});

const souffler = async () => {
	for (let i = 0; i < 5; i++) {
		await new Promise((resolve) => globalThis.setImmediate(resolve));
	}
};
const avancer = async (ms) => {
	mock.timers.tick(ms);
	await souffler();
};

function entrer() {
	let lectures = 0;
	let client = new Client({
		url: "/socket", nick: "Kahen", username: "Kahen", realname: "Kahen",
		saslPlain: { username: "Kahen", password: "mdp-1" },
		relireIdentifiants: async () => ({ saslPlain: { username: "Kahen", password: `mdp-${++lectures + 1}` } }),
	});
	let erreurs = [];
	client.addEventListener("error", (e) => erreurs.push(e.detail.message));
	return { client, erreurs, ws: FakeWebSocket.derniere };
}

test("/socket ne répond pas : abandon au délai, la bannière, puis un essai avec un mot de passe relu", async () => {
	let { client, erreurs, ws } = entrer();
	await avancer(DELAI_OUVERTURE - 1);
	assert.deepEqual(erreurs, []);
	await avancer(1);
	assert.deepEqual(erreurs, [SANS_REPONSE]);
	assert.equal(ws.readyState, 3, "l'ouverture muette est fermée");
	assert.equal(client.status, Client.Status.DISCONNECTED);
	await avancer(10 * 1000);
	assert.equal(FakeWebSocket.toutes.length, 2);
	FakeWebSocket.derniere.accueillir();
	assert.equal(FakeWebSocket.derniere.motDePasse(), "mdp-2", "jamais celui de la page");
	assert.equal(client.status, Client.Status.REGISTERED);
	// La fermeture de la premiere arrive enfin : elle ne touche pas la seconde
	ws.emettre("close", { code: 1006 });
	assert.equal(client.status, Client.Status.REGISTERED);
	assert.deepEqual(erreurs, [SANS_REPONSE]);
});

test("ouverte, puis plus rien : abandon au délai d'enregistrement, qui part de l'ouverture", async () => {
	let { erreurs, ws } = entrer();
	await avancer(DELAI_OUVERTURE - 1);
	ws.ouvrir();
	await avancer(DELAI_ENREGISTREMENT - 1);
	assert.deepEqual(erreurs, []);
	await avancer(1);
	assert.deepEqual(erreurs, [SANS_REPONSE]);
	assert.ok(DELAI_OUVERTURE + DELAI_ENREGISTREMENT < 2 * 60 * 1000, "moins que la vie du mot de passe (D-081)");
});

test("connecté(e), ou quittée : aucune reconnexion au bout du délai", async () => {
	let { client, erreurs, ws } = entrer();
	ws.accueillir();
	await avancer(20 * 60 * 1000);
	assert.equal(client.status, Client.Status.REGISTERED);
	assert.deepEqual(erreurs, []);

	let autre = entrer();
	autre.client.disconnect();
	assert.equal(autre.client.status, Client.Status.CONNECTING);
	await avancer(20 * 60 * 1000);
	assert.equal(autre.client.status, Client.Status.DISCONNECTED, "même si la fermeture n'arrive jamais");
	assert.deepEqual(autre.erreurs, []);
	assert.equal(FakeWebSocket.toutes.length, 2);
});

test("reconnexion dont l'ouverture ne répond pas : même délai, « connexion perdue »", async () => {
	let { erreurs, ws } = entrer();
	ws.accueillir();
	await avancer(60 * 1000);
	ws.emettre("close", { code: 1006 });
	await avancer(10 * 1000);
	assert.equal(FakeWebSocket.toutes.length, 2);
	await avancer(DELAI_OUVERTURE);
	assert.deepEqual(erreurs, [PERDUE, PERDUE]);
	await avancer(30 * 1000);
	assert.equal(FakeWebSocket.toutes.length, 3);
	FakeWebSocket.derniere.accueillir();
	assert.equal(FakeWebSocket.derniere.motDePasse(), "mdp-3");
});

/* Anope arrete ou delie : UnrealIRCd retire « sasl » de ses capacites, et garde
 * sans un mot, jusqu'a son propre delai, un client qui n'est pas identifie. */
const SANS_SASL = ":irc.aurasync.fr CAP * LS :echo-message server-time";

test("le serveur ne propose plus l'identification : dit aussitôt, puis un essai avec un mot de passe relu", async () => {
	let { client, erreurs, ws } = entrer();
	ws.ouvrir();
	ws.recevoir(SANS_SASL);
	assert.deepEqual(erreurs, [SANS_IDENTIFICATION]);
	assert.equal(ws.readyState, 3, "rien à attendre de cette connexion");
	assert.ok(!ws.envoyes.some((l) => /^CAP (REQ|END)/.test(l)), "ni demande ni entrée sans identification");
	assert.equal(client.status, Client.Status.DISCONNECTED);
	assert.equal(client.autoReconnect, true);
	await avancer(10 * 1000);
	assert.equal(FakeWebSocket.toutes.length, 2);
	FakeWebSocket.derniere.accueillir();
	assert.equal(FakeWebSocket.derniere.motDePasse(), "mdp-2");
	assert.equal(client.status, Client.Status.REGISTERED);
	assert.deepEqual(erreurs, [SANS_IDENTIFICATION]);
});

test("identification absente, puis config.json en panne : la même phrase ; une ouverture muette : l'autre", async () => {
	let { client, erreurs, ws } = entrer();
	let relire = client.params.relireIdentifiants;
	client.params.relireIdentifiants = async () => ({ panne: true });
	ws.ouvrir();
	ws.recevoir(SANS_SASL);
	await avancer(10 * 1000);
	assert.equal(FakeWebSocket.toutes.length, 1);
	assert.deepEqual(erreurs, [SANS_IDENTIFICATION, SANS_IDENTIFICATION]);
	client.params.relireIdentifiants = relire;
	await avancer(30 * 1000);
	assert.equal(FakeWebSocket.toutes.length, 2);
	await avancer(DELAI_OUVERTURE);
	assert.deepEqual(erreurs, [SANS_IDENTIFICATION, SANS_IDENTIFICATION, SANS_REPONSE]);
});

test("identification absente à la reconnexion : la même phrase, et le retour seul", async () => {
	let { client, erreurs, ws } = entrer();
	ws.accueillir();
	await avancer(60 * 1000);
	ws.emettre("close", { code: 1006 });
	await avancer(10 * 1000);
	FakeWebSocket.derniere.ouvrir();
	FakeWebSocket.derniere.recevoir(SANS_SASL);
	assert.deepEqual(erreurs, [PERDUE, SANS_IDENTIFICATION]);
	await avancer(30 * 1000);
	FakeWebSocket.derniere.accueillir();
	assert.equal(client.status, Client.Status.REGISTERED);
});

test("un serveur toujours muet : jamais 4 connexions en 60 s, au plus une toutes les 10 min ensuite", async () => {
	entrer();
	for (let t = 0; t < 60 * 60; t++) {
		await avancer(1000);
	}
	let instants = FakeWebSocket.toutes.map((ws) => ws.ouverteA);
	assert.ok(instants.length >= 8, `${instants.length} essais en une heure`);
	for (let i = 3; i < instants.length; i++) {
		assert.ok(instants[i] - instants[i - 3] > 60 * 1000);
	}
});

test("premiereConfig : une panne à la fois au calendrier, ou dès le retour du réseau ; une fin s'arrête là", async () => {
	let config = { server: { saslPlain: { username: "K", password: "p" } } };
	let suite = [[503, null], [502, null], [503, null], [200, config]];
	let appels = 0, pannes = 0, lu = null;
	premiereConfig(async () => {
		let [status, corps] = suite[appels++];
		return { status, json: async () => corps };
	}, () => pannes++).then((r) => {
		lu = r;
	});
	await souffler();
	assert.deepEqual([appels, pannes], [1, 1], "dite dès le premier échec");
	await avancer(10 * 1000 - 1);
	assert.equal(appels, 1);
	await avancer(1);
	assert.deepEqual([appels, pannes], [2, 2]);
	await avancer(30 * 1000 - 1);
	assert.equal(appels, 2);
	await avancer(1);
	assert.deepEqual([appels, pannes, lu], [3, 3, null]);
	ecouteurs.online();
	await souffler();
	assert.equal(appels, 4, "sans attendre la minute");
	assert.equal(lu.config, config);
	await avancer(10 * 60 * 1000);
	assert.equal(appels, 4);

	// « Réessayer » : tout de suite, et l'ancienne attente ne compte plus
	appels = 1;
	let essayer;
	premiereConfig(async () => {
		let [status, corps] = suite[appels++];
		return { status, json: async () => corps };
	}, (reessayer) => {
		essayer = reessayer;
	});
	await souffler();
	assert.equal(appels, 2);
	essayer();
	await souffler();
	assert.equal(appels, 3);
	await avancer(10 * 1000);
	assert.equal(appels, 3, "l'essai suivant attend son propre délai");

	let demandes = [];
	let fini = await premiereConfig(async (url) => {
		demandes.push(url);
		return url === "/api/auth/me" ? { status: 401 } : { status: 200, json: async () => ({ server: {} }) };
	}, () => assert.fail("pas une panne"));
	assert.equal(fini.fin, FIN_SESSION);
	assert.equal(demandes.length, 2);
});

/* ── Les rendus ─────────────────────────────────────────────────────── */

function noeuds(vnode, liste = []) {
	if (Array.isArray(vnode)) {
		vnode.forEach((v) => noeuds(v, liste));
	} else if (vnode && typeof vnode === "object") {
		liste.push(vnode);
		noeuds(vnode.props.children, liste);
	}
	return liste;
}

function rendreApp(etat) {
	let app = Object.create(App.prototype);
	app.state = { fin: null, error: null, restreint: false, connectForm: false, loading: false, dejaConnecte: false, ...etat };
	return noeuds(app.render());
}

test("avant la première connexion : l'attente, la phrase s'il y a panne, jamais de saisie", () => {
	for (let etat of [{ loading: true, connectForm: true }, { loading: false }]) {
		let calme = rendreApp(etat);
		assert.deepEqual(calme.map((n) => [n.type, n.props.panne]), [[Attente, null]]);
		let panne = rendreApp({ ...etat, error: SANS_IDENTIFICATION });
		assert.deepEqual(panne.map((n) => [n.type, n.props.panne]), [[Attente, SANS_IDENTIFICATION]], "même place, sans bannière en double");
	}
	let fin = finEchec("Refusé.");
	assert.equal(rendreApp({ loading: true, fin })[0].props.titre, "Connexion impossible");
});

test("« Réessayer » : config.json, ou la connexion si elle est tombée ; jamais par-dessus un essai en cours", () => {
	let faits = [];
	let app = Object.create(App.prototype);
	app.dismissError = () => faits.push("phrase effacée");
	app.clients = new Map();
	app.reessayerConfig = () => faits.push("config");
	app.handleReessayer();
	assert.deepEqual(faits.splice(0), ["phrase effacée", "config"]);
	let client = { status: Client.Status.DISCONNECTED, reconnecterFrais: () => faits.push("connexion") };
	app.clients.set(1, client);
	app.handleReessayer();
	assert.deepEqual(faits.splice(0), ["phrase effacée", "connexion"]);
	client.status = Client.Status.CONNECTING;
	app.handleReessayer();
	assert.deepEqual(faits, ["phrase effacée"]);
});

test("l'attente ne paraît qu'au bout d'une seconde, ou aussitôt en panne", () => {
	let rendu = (attente) => noeuds(attente.render());
	let attente = new Attente({ panne: null });
	attente.props = { panne: null };
	attente.setState = (maj) => Object.assign(attente.state, maj);
	attente.componentDidMount();
	assert.equal(rendu(attente).length, 1, "le fond seul");
	mock.timers.tick(DELAI_AFFICHAGE - 1);
	assert.equal(rendu(attente).length, 1);
	let essais = 0;
	attente.props = { panne: SANS_IDENTIFICATION, onReessayer: () => essais++ };
	let enPanne = rendu(attente);
	assert.ok(enPanne.some((n) => n.type === "h1"));
	assert.equal(enPanne.find((n) => n.props.role === "alert").props.children, SANS_IDENTIFICATION);
	let bouton = enPanne.find((n) => n.type === "button");
	assert.equal(bouton.props.children, "Réessayer");
	bouton.props.onClick();
	assert.equal(essais, 1);
	attente.props = { panne: null };
	mock.timers.tick(1);
	let liste = rendu(attente);
	assert.equal(liste.find((n) => n.type === "h1").props.children, "Connexion au t'Chat…");
	assert.ok(!liste.some((n) => n.type === "button" || n.props.role === "alert"));
	assert.equal(liste[0].props["aria-live"], "polite");
});
