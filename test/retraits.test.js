/*
 * Ce qui a ete retire du client d'origine, et ne doit pas revenir avec une
 * reprise de gamja : OAuth 2.0, les formulaires de compte (connexion,
 * inscription, code), l'envoi de fichiers a l'adresse que le serveur annonce.
 *
 * Les identifiants ne viennent que du site, par config.json : le t'Chat ne
 * demande, n'enregistre et n'envoie ailleurs aucun mot de passe.
 */

import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";

const RACINE = new URL("../", import.meta.url);
const lire = (f) => readFileSync(new URL(f, RACINE), "utf8");
const SOURCES = ["main.js", "state.js", "store.js", "commands.js", "keybindings.js", "index.html", "style.css", "aurasync-theme.css",
	...["components", "lib"].flatMap((d) => readdirSync(new URL(d, RACINE)).map((f) => `${d}/${f}`))];

test("aucun reste d'OAuth 2.0, des formulaires de compte ni de l'envoi de fichiers", () => {
	for (let f of ["lib/oauth2.js", "components/auth-form.js", "components/register-form.js", "components/verify-form.js"]) {
		assert.ok(!existsSync(new URL(f, RACINE)), `${f} est revenu`);
	}
	for (let f of SOURCES) {
		assert.doesNotMatch(lire(f), /oauth|account-registration|registerAccount|verifyAccount|AuthForm|RegisterForm|VerifyForm|filehost|composer-upload/i, f);
	}
});

test("aucun champ de mot de passe, d'adresse e-mail ou de fichier", () => {
	// network-form.js : les reseaux d'un bouncer, garde ; notre serveur n'en annonce pas
	for (let f of SOURCES.filter((f) => f !== "components/network-form.js" && !f.endsWith(".css"))) {
		assert.doesNotMatch(lire(f), /type="(password|email|username|file)"/, f);
	}
});

/* Un serveur qui annonce tout ce que le client ne sait plus faire. */
class FauxWebSocket {
	static OPEN = 1;
	static dernier = null;
	readyState = 0;
	ecouteurs = {};
	envoyes = [];
	constructor() {
		FauxWebSocket.dernier = this;
	}
	addEventListener(type, fn) {
		(this.ecouteurs[type] ||= []).push(fn);
	}
	emettre(type, event) {
		for (let fn of this.ecouteurs[type] || []) {
			fn(event);
		}
	}
	send(l) {
		this.envoyes.push(l.trim());
	}
	close() {
		this.readyState = 3;
	}
}

beforeEach(() => {
	globalThis.window = { addEventListener: () => {}, removeEventListener: () => {} };
	globalThis.WebSocket = FauxWebSocket;
	Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
	mock.method(console, "log", () => {});
	mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
});
afterEach(() => {
	mock.timers.reset();
	mock.restoreAll();
});

test("le serveur annonce l'inscription et OAuth : ni demandee, ni employe", async () => {
	let { default: Client } = await import("../lib/client.js");
	let client = new Client({
		url: "/socket", nick: "Kahen", username: "Kahen", realname: "Kahen",
		saslPlain: null, saslOauthBearer: { token: "jeton" },
	});
	let ws = FauxWebSocket.dernier;
	ws.readyState = 1;
	ws.emettre("open", {});
	ws.emettre("message", { data: ":irc.aurasync.fr CAP * LS :sasl=PLAIN,OAUTHBEARER draft/account-registration=email-required message-tags" });
	let demande = ws.envoyes.find((l) => l.startsWith("CAP REQ"));
	assert.match(demande, /message-tags/);
	assert.doesNotMatch(demande, /account-registration/);
	assert.ok(!ws.envoyes.some((l) => l.startsWith("AUTHENTICATE")), ws.envoyes.join(" / "));
	client.disconnect();
});
