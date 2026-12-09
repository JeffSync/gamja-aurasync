/*
 * Lot 7 de l'audit (9 décembre 2026) : ce que le t'Chat lit dans son adresse.
 *
 * - ?nick= est ignoré (06 C5, 08 C1, 12 C4) : le pseudo vient du compte,
 *   jamais de l'adresse (CGU § 7, D-033). Un lien
 *   /tchat-app/?nick=Equipe_AuraSync faisait parler la personne sous ce nom.
 * - ?debug=1 n'a aucun effet dans le build servi (06 C7) : il affichait
 *   dans la console chaque ligne envoyée, AUTHENTICATE compris (identifiant
 *   et mot de passe technique en base64).
 * - En dehors du build de production, la ligne AUTHENTICATE reste masquée
 *   dans le journal de débogage.
 */

import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { lireAdresse } = await import("../lib/adresse.js");

const APP = readFileSync(new URL("../components/app.js", import.meta.url), "utf8");

test("?nick= : jamais lu, quel que soit le build", () => {
	for (let production of [true, false]) {
		let a = lireAdresse("?nick=Equipe_AuraSync", { production });
		assert.equal(Object.prototype.hasOwnProperty.call(a, "nick"), false, `production=${production}`);
	}
	let a = lireAdresse("?server=&nick=Usurpe06&open=irc%3A%2F%2F%2F%23salon", { production: true });
	assert.deepEqual(Object.keys(a).sort(), ["open", "server"]);
});

test("?channels= : toujours ignoré (D-065)", () => {
	assert.deepEqual(lireAdresse("?channels=%23piege", { production: true }), {});
});

test("server et open : lus comme avant", () => {
	assert.deepEqual(lireAdresse("?server=wss%3A%2F%2Fx%2Fsocket&open=irc%3A%2F%2F%2F%23a", { production: true }), {
		server: "wss://x/socket",
		open: "irc:///#a",
	});
	assert.deepEqual(lireAdresse("", { production: true }), {});
	assert.deepEqual(lireAdresse("?", { production: true }), {});
});

test("?debug= : sans effet dans le build de production, lu ailleurs", () => {
	assert.deepEqual(lireAdresse("?debug=1", { production: true }), {});
	assert.deepEqual(lireAdresse("?debug=0", { production: true }), {});
	assert.deepEqual(lireAdresse("?debug=1", { production: false }), { debug: true });
	assert.deepEqual(lireAdresse("?debug=0", { production: false }), { debug: false });
});

test("app.js : l'adresse ne passe que par lireAdresse, et le pseudo n'en vient jamais", () => {
	assert.doesNotMatch(APP, /queryParams\.nick/, "app.js lit encore ?nick=");
	assert.doesNotMatch(APP, /function parseQueryString/, "app.js garde son propre lecteur d'adresse");
	assert.match(APP, /lireAdresse\(window\.location\.search, \{ production: isProduction\(\) \}\)/);
	// Le seul pseudo affecté après lecture de l'adresse est celui du compte
	let apres = APP.slice(APP.indexOf("lireAdresse(window.location.search"));
	let finHandleConfig = apres.indexOf("this.config = config;");
	assert.ok(finHandleConfig > 0);
	assert.doesNotMatch(apres.slice(0, finHandleConfig), /connectParams\.nick\s*=/);
});

test("app.js : retour d'OAuth 2.0, seuls code, error et error_description sont lus", () => {
	let bloc = APP.slice(APP.indexOf("config.server.auth === \"oauth2\""), APP.indexOf("this.exchangeOauth2Code(queryParams.code)"));
	assert.match(bloc, /let queryParams = parserRecherche\(window\.location\.search\);/);
	let lus = new Set([...APP.matchAll(/queryParams\.([a-zA-Z_]+)/g)].map((m) => m[1]));
	assert.deepEqual([...lus].sort(), ["code", "error", "error_description"]);
});

/* Le journal de débogage du client : AUTHENTICATE masqué. */
class FakeWebSocket {
	static OPEN = 1;
	static derniere = null;
	readyState = 0;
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
	send() {}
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
}

let journal;
beforeEach(() => {
	journal = [];
	globalThis.window = { addEventListener: () => {}, removeEventListener: () => {} };
	globalThis.WebSocket = FakeWebSocket;
	Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
	mock.method(console, "debug", (...args) => journal.push(args.join(" ")));
	mock.method(console, "log", () => {});
	mock.method(console, "info", () => {});
	mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
});
afterEach(() => {
	mock.timers.reset();
	mock.restoreAll();
});

test("journal de débogage : la ligne AUTHENTICATE ne montre ni l'identifiant ni le mot de passe", async () => {
	let { default: Client } = await import("../lib/client.js");
	let client = new Client({
		url: "/socket", nick: "Kahen", username: "Kahen", realname: "Kahen",
		saslPlain: { username: "Kahen", password: "mdp-secret-du-banc" },
	});
	client.debug = true;
	let ws = FakeWebSocket.derniere;
	ws.ouvrir();
	ws.recevoir(":irc.aurasync.fr CAP * LS :sasl=PLAIN");
	ws.recevoir(":irc.aurasync.fr CAP * ACK :sasl");
	ws.recevoir("AUTHENTICATE +");
	let charge = btoa("Kahen\0Kahen\0mdp-secret-du-banc");
	let envoyes = journal.filter((l) => l.startsWith("Sent:"));
	assert.ok(envoyes.some((l) => l === "Sent: AUTHENTICATE PLAIN"), JSON.stringify(envoyes));
	assert.ok(envoyes.some((l) => /^Sent: AUTHENTICATE \(masqué\)$/.test(l)), JSON.stringify(envoyes));
	for (let l of journal) {
		assert.ok(!l.includes(charge), `charge SASL en clair dans le journal : ${l}`);
	}
	client.disconnect();
});
