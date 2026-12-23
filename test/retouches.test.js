/*
 * Lot 10b-ter : l'adresse d'un salon accentue, le logo du menu charge avant une
 * coupure, la croix du salon pendant une coupure.
 */

import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import App from "../components/app.js";
import BufferHeader from "../components/buffer-header.js";
import { createSelection } from "../lib/selection.js";
import { BufferType, ServerStatus } from "../state.js";

const lire = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");

/* L'adresse de la page, comme un navigateur : le fragment est encode. */
function fausseFenetre(hash = "") {
	let url = new URL("http://localhost/" + hash);
	return {
		get location() {
			return {
				get hash() {
					return url.hash; 
				}, 
			};
		},
		set location(v) {
			url = new URL(v, url);
		},
	};
}

function application(noms, hash) {
	globalThis.window = fausseFenetre(hash);
	let app = Object.create(App.prototype);
	let buffers = new Map(noms.map((name, i) => [i + 1, {
		id: i + 1, name, server: 1, type: name.startsWith("#") ? BufferType.CHANNEL : BufferType.NICK,
	}]));
	app.state = { buffers, activeBuffer: 1, servers: new Map([[1, { cm: (s) => s.toLowerCase() }]]), bouncerNetworks: new Map() };
	app.switchBuffer = (id) => {
		app.state.activeBuffer = id;
		app.updateWindowHash();
	};
	app.actif = () => buffers.get(app.state.activeBuffer).name;
	return app;
}

let erreurs;
let fenetre;
beforeEach(() => {
	fenetre = globalThis.window;
	erreurs = [];
	mock.method(console, "error", (...a) => erreurs.push(a.join(" ")));
	mock.method(console, "warn", () => {});
});
afterEach(() => {
	mock.restoreAll();
	globalThis.window = fenetre;
});

const NOMS = ["#AuraSync", "#équipe", "#île-de-france", "#100%", "#a%20b", "[Zoé]`x", "日本"];

test("adresse : chaque nom y est écrit comme le navigateur le rend, et se relit", () => {
	for (let i = 1; i <= NOMS.length; i++) {
		let app = application(NOMS);
		app.state.activeBuffer = i;
		app.updateWindowHash();
		assert.equal(window.location.hash, app.computeWindowHash(), NOMS[i - 1]);
		// Le retour arriere : un autre salon affiche, l'ancienne adresse
		app.state.activeBuffer = i === 1 ? 2 : 1;
		app.handleWindowHashChange();
		assert.equal(app.actif(), NOMS[i - 1]);
	}
	assert.deepEqual(erreurs, []);
});

test("adresse : un lien à la main, accent brut ou encodé, dans les deux casses", () => {
	for (let lien of ["#/#équipe", "#/#%C3%A9quipe", "#/#%c3%a9quipe"]) {
		let app = application(NOMS, lien);
		app.handleWindowHashChange();
		assert.equal(app.actif(), "#équipe", lien);
	}
});

test("adresse mal formée : aucune exception, on reste où l'on est", () => {
	for (let lien of ["#/#%E9quipe", "#/%", "#/%C3", "#/#inconnu%"]) {
		let app = application(NOMS, lien);
		app.handleWindowHashChange();
		assert.equal(app.actif(), "#AuraSync", lien);
	}
	assert.equal(erreurs.length, 4);
});

test("rechargement : l'adresse demandée tient jusqu'à l'arrivée des salons", async () => {
	let app = application(NOMS, "#/#%C3%A9quipe");
	app.initialRoute = { host: undefined, entity: "#équipe" };
	let pong;
	let suivi = app.suivreRouteInitiale({ ping: () => new Promise((ok) => (pong = ok)) });
	assert.ok(app.initialRoute, "switchBuffer du premier salon n'écrase pas l'adresse");
	pong();
	await suivi;
	assert.equal(app.actif(), "#équipe");
	assert.equal(app.initialRoute, null);

	app = application(NOMS, "#/#parti");
	await app.suivreRouteInitiale({ ping: async () => {} });
	assert.equal(app.actif(), "#AuraSync");
	assert.equal(window.location.hash, "#/#AuraSync", "salon introuvable : l'adresse du salon affiché");
});

/* --- La croix --- */

function boutons(status, joined, canPart = true) {
	let vus = [];
	(function voir(v) {
		if (Array.isArray(v)) {
			v.forEach(voir);
		} else if (v && typeof v === "object") {
			if (v.type === "button" && /hdr-quitter|hdr-rejoindre|danger/.test(v.props.class)) {
				vus.push([v.props.class, v.props["aria-label"], typeof v.props.children === "string" ? v.props.children : null]);
			}
			voir(v.props.children);
		}
	})(BufferHeader({ buffer: { id: 2, type: BufferType.CHANNEL, name: "#aide", topic: "Sujet", joined }, server: { status }, canPart }));
	return vus;
}
const CROIX = ["danger hdr-quitter", "Quitter #aide", null];

test("croix du salon : la même, connecté(e) ou non", () => {
	assert.deepEqual(boutons(ServerStatus.REGISTERED, true), [CROIX]);
	for (let etat of [ServerStatus.DISCONNECTED, ServerStatus.CONNECTING, ServerStatus.REGISTERING]) {
		assert.deepEqual(boutons(etat, false), [CROIX], etat);
		assert.deepEqual(boutons(etat, false, false), [], "le dernier salon ne se quitte pas, coupure ou non");
	}
});

test("connecté(e) mais hors du salon : « Rejoindre », et la même croix", () => {
	let rejoindre = ["hdr-rejoindre", undefined, "Rejoindre"];
	assert.deepEqual(boutons(ServerStatus.REGISTERED, false), [rejoindre, CROIX]);
	assert.deepEqual(boutons(ServerStatus.REGISTERED, false, false), [rejoindre, CROIX]);
});

/* --- Un salon ferme pendant la coupure --- */

function compte(panne) {
	let srv = { selection: ["#aide", "#jeux"], panne, puts: 0 };
	let salon = (name) => ({ name, label: name });
	srv.fetch = async (url, init) => {
		if (srv.panne === "reseau") {
			throw new TypeError("Failed to fetch");
		}
		if (init.method === "PUT") {
			srv.puts++;
			if (typeof srv.panne === "number") {
				return { ok: false, status: srv.panne };
			}
			if (srv.panne === "put") {
				throw new TypeError("Failed to fetch");
			}
			srv.selection = JSON.parse(init.body).channels;
			return { ok: true, json: async () => ({ selection: srv.selection }) };
		}
		return { ok: true, json: async () => ({ categories: [{ id: "a", label: "A", channels: ["#aide", "#jeux", "#musique"].map(salon) }], selection: srv.selection }) };
	};
	let attente = [];
	let s = createSelection({
		fetch: srv.fetch, timers: {
			setTimeout: (f) => attente.push(f), clearTimeout: () => {
				attente.length = 0; 
			}, 
		}, 
	});
	let passer = async () => {
		attente.splice(0).forEach((f) => f());
		await s.attendre();
	};
	return { srv, s, passer, attente };
}

test("salon quitté pendant la coupure : la sélection du compte suit au retour", async () => {
	for (let panne of ["reseau", "put", 503, 429]) {
		let { srv, s, passer } = compte(panne);
		s.retirer("#jeux");
		await passer();
		assert.deepEqual(srv.selection, ["#aide", "#jeux"], "la coupure : rien n'est écrit");
		srv.panne = null;
		s.reprendre();
		await passer();
		assert.deepEqual(srv.selection, ["#aide"], String(panne));
	}
});

test("gestes en attente : dans l'ordre, le dernier l'emporte ; rien à reprendre, rien ne part", async () => {
	let { srv, s, passer, attente } = compte("reseau");
	s.reprendre();
	assert.equal(attente.length, 0);
	s.retirer("#jeux");
	await passer();
	srv.panne = null;
	s.ajouter("#jeux");
	s.ajouter("#musique");
	await passer();
	assert.deepEqual([...srv.selection].sort(), ["#aide", "#jeux", "#musique"]);
	s.reprendre();
	assert.equal(attente.length, 0, "écrits : plus rien n'attend");
});

test("sélection refusée par l'API (400) : le geste ne se rejoue pas", async () => {
	let { srv, s, passer, attente } = compte(400);
	s.retirer("#jeux");
	await passer();
	assert.equal(srv.puts, 1);
	s.reprendre();
	assert.equal(attente.length, 0);
});

test("retour de la connexion : les gestes en attente partent", () => {
	let src = lire("components/app.js");
	let i = src.indexOf("case Client.Status.REGISTERED:");
	assert.ok(i > 0 && src.slice(i, src.indexOf("break;", i)).includes("this.selection.reprendre();"));
});

/* --- Ce qui doit etre charge avant la coupure --- */

test("logo du menu et police des titres : chargés sans attendre l'ouverture du menu", () => {
	let css = lire("aurasync-theme.css");
	for (let [, selecteurs, corps] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
		if (selecteurs.includes("#aurasync-logo")) {
			assert.doesNotMatch(corps, /display:\s*none/, "une image masquée par display: none n'est pas chargée");
		}
	}
	assert.match(css, /#buffer-list:not\(\.expand\) #aurasync-logo \{\s*visibility: hidden;/, "ni vu, ni atteint au clavier");
	assert.match(lire("main.js"), /document\.fonts\?\.load\([^)]*Sora Variable/);
});
