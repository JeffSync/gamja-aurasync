/*
 * Tests de lib/autojoin.js : salons rejoints a la connexion (D-065) et
 * apres une coupure (D-086 point 3).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
	ONE_SHOT_KEY,
	configAutojoin,
	takeOneShot,
	connectAutojoin,
	buffersToRestore,
	autojoinAfterDisconnect,
} from "../lib/autojoin.js";

function memoire(valeurs = {}) {
	let m = new Map(Object.entries(valeurs));
	return {
		m,
		getItem: (k) => (m.has(k) ? m.get(k) : null),
		removeItem: (k) => m.delete(k),
	};
}

test("config.json : tableau ou chaine, chaines seulement", () => {
	assert.deepEqual(configAutojoin(["#AuraSync", "#aide"]), ["#AuraSync", "#aide"]);
	assert.deepEqual(configAutojoin("#AuraSync"), ["#AuraSync"]);
	assert.deepEqual(configAutojoin(""), []);
	assert.deepEqual(configAutojoin(undefined), []);
	assert.deepEqual(configAutojoin(["#AuraSync", 3, null, ""]), ["#AuraSync"]);
});

test("cle a usage unique : lue puis effacee", () => {
	let s = memoire({ [ONE_SHOT_KEY]: JSON.stringify(["#addictions"]) });
	assert.deepEqual(takeOneShot(() => s), ["#addictions"]);
	assert.equal(s.m.has(ONE_SHOT_KEY), false);
	assert.deepEqual(takeOneShot(() => s), []);
});

test("cle a usage unique : tout salon bien forme, accents composes (D-099)", () => {
	let lire = (...noms) => takeOneShot(() => memoire({ [ONE_SHOT_KEY]: JSON.stringify(noms) }));
	assert.deepEqual(lire("#addictions"), ["#addictions"]);
	assert.deepEqual(lire("#jeux", 4, null, "#bien-e\u0302tre"), ["#jeux", "#bien-\u00eatre"]);
	assert.deepEqual(lire("#bourgogne-franche-comt\u00e9"), ["#bourgogne-franche-comt\u00e9"]);
});

test("cle a usage unique : jamais deux salons ni deux commandes dans un nom", () => {
	let pieges = ["#jeux,#aide", "#jeux aide", "#jeux\r\nPRIVMSG #aide :x", "#jeux\n", "#jeux\u0000", "#jeux\u0007", "jeux", "#", "", "0", "&local", `#${"a".repeat(32)}`, "#jeux\u00a0x"];
	for (let piege of pieges) {
		assert.deepEqual(takeOneShot(() => memoire({ [ONE_SHOT_KEY]: JSON.stringify([piege]) })), [], JSON.stringify(piege));
	}
});

test("cle a usage unique : illisible, absente ou stockage bloque", () => {
	let s = memoire({ [ONE_SHOT_KEY]: "{pas du json" });
	assert.deepEqual(takeOneShot(() => s), []);
	assert.equal(s.m.has(ONE_SHOT_KEY), false, "effacee meme illisible");
	assert.deepEqual(takeOneShot(() => memoire({ [ONE_SHOT_KEY]: "\"#addictions\"" })), []);
	assert.deepEqual(takeOneShot(() => memoire()), []);
	assert.deepEqual(takeOneShot(() => {
		throw new Error("SecurityError");
	}), []);
});

test("connexion : le config.json d'abord, puis la cle, sans doublon", () => {
	assert.deepEqual(connectAutojoin(["#AuraSync", "#aide"], ["#addictions"]), ["#AuraSync", "#aide", "#addictions"]);
	assert.deepEqual(connectAutojoin(["#AuraSync"], []), ["#AuraSync"]);
	assert.deepEqual(connectAutojoin(["#AuraSync", "#Addictions"], ["#addictions"]), ["#AuraSync", "#Addictions"]);
});

test("memoire : les conversations privees seulement, jamais un salon", () => {
	let isChannel = (n) => n.startsWith("#");
	let buffers = [
		{ name: "*" },
		{ name: "#jeux" },
		{ name: "#bretagne", closed: false },
		{ name: "Kahen" },
		{ name: "Margaux", closed: true },
		{ name: "#aide", closed: true },
	];
	assert.deepEqual(buffersToRestore(buffers, isChannel), ["Kahen"]);
	assert.deepEqual(buffersToRestore([], isChannel), []);
});

test("app.js : l'autojoin du compte gagne, ?channels= et #salon ignores", () => {
	let src = readFileSync(new URL("../components/app.js", import.meta.url), "utf8");
	assert.ok(!src.includes("queryParams.channels"), "?channels= encore lu");
	assert.ok(!src.includes("handled by store.Buffer"), "connexion memorisee : autojoin encore vide");
	assert.ok(!src.includes("window.location.hash.split"), "#salon de l'adresse encore rejoint");
	assert.ok(!src.includes("withoutChannel"));
	// Sans condition : la connexion memorisee recoit aussi les salons du compte
	assert.match(src, /\(buffersToRestore\)\n\t\tconnectParams\.autojoin = autojoin;\n/);
	assert.match(src, /buffersToRestore\(this\.bufferStore\.list\(client\.params\)/);
	assert.match(src, /takeOneShot\(\(\) => window\.localStorage\)/);
});

/* L'etat des tampons a l'instant de la coupure : serveur 1, sa session. */
const COUPURE = [
	{ server: 1, name: "*", type: "server", joined: false },
	{ server: 1, name: "#AuraSync", type: "channel", joined: true },
	{ server: 1, name: "#banc", type: "channel", joined: false }, // expulse(e) par KICK
	{ server: 1, name: "Kahen", type: "nick", joined: false },
	{ server: 1, name: "#addictions", type: "channel", joined: true }, // cle a usage unique
	{ server: 2, name: "#autre", type: "channel", joined: true }, // autre serveur
];

test("coupure : les salons rejoints a cet instant, sur ce serveur seulement", () => {
	// #aide, quitte par /part, n'a plus de tampon ; #banc n'est plus rejoint
	assert.deepEqual(autojoinAfterDisconnect([], COUPURE, 1), ["#AuraSync", "#addictions"]);
	assert.deepEqual(autojoinAfterDisconnect([], COUPURE.values(), 1), ["#AuraSync", "#addictions"], "un iterable suffit");
	assert.deepEqual(autojoinAfterDisconnect([], [], 1), []);
});

test("coupure : une tentative echouee avant le 001 n'efface pas la liste", () => {
	let premiere = autojoinAfterDisconnect([], COUPURE, 1);
	// A la tentative echouee, plus aucun salon n'est rejoint
	let eteints = COUPURE.map((b) => ({ ...b, joined: false }));
	assert.deepEqual(autojoinAfterDisconnect(premiere, eteints, 1), ["#AuraSync", "#addictions"]);
	// Coupure avant le premier 001 : l'autojoin du config.json attend encore
	assert.deepEqual(autojoinAfterDisconnect(["#AuraSync", "#aide"], [], 1), ["#AuraSync", "#aide"]);
});

test("coupure : sans doublon, casse ASCII des noms de salon", () => {
	let tampons = [{ server: 1, name: "#aurasync", type: "channel", joined: true }];
	assert.deepEqual(autojoinAfterDisconnect(["#AuraSync"], tampons, 1), ["#AuraSync"]);
	let attente = ["#AuraSync"];
	autojoinAfterDisconnect(attente, COUPURE, 1);
	assert.deepEqual(attente, ["#AuraSync"], "la liste recue n'est pas modifiee");
});

test("app.js : la coupure range les salons rejoints avant de les eteindre", () => {
	let src = readFileSync(new URL("../components/app.js", import.meta.url), "utf8");
	let coupure = src.slice(src.indexOf("case Client.Status.DISCONNECTED:"), src.indexOf("case Client.Status.REGISTERED:"));
	let range = coupure.indexOf("client.params.autojoin = autojoinAfterDisconnect(client.params.autojoin, state.buffers.values(), serverID);");
	assert.ok(range > 0, "autojoin non range a la coupure");
	assert.ok(range < coupure.indexOf("joined: false"), "range apres l'extinction des salons");
});
