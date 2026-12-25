/*
 * La presence signalee par la fenetre du t'Chat (D-087, lot 12b-4) :
 * lib/presence.js, avec une horloge et un site simules.
 */

import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tenirPresence, CACHE_MAX } from "../lib/presence.js";

const MINUTE = 60 * 1000;
const MOI = "GET /api/auth/me";
const SIGNAL = "POST /api/presence/heartbeat";

let ecouteurs;
let arreter;
beforeEach(() => {
	mock.timers.enable({ apis: ["setInterval", "Date"], now: 1e12 });
	ecouteurs = new Set();
	globalThis.document = {
		hidden: false,
		addEventListener: (type, fn) => type === "visibilitychange" && ecouteurs.add(fn),
		removeEventListener: (type, fn) => ecouteurs.delete(fn),
	};
});
afterEach(() => {
	arreter();
	mock.timers.reset();
	delete globalThis.document;
});

const pause = () => new Promise((ok) => globalThis.setImmediate(ok));
function montrer(vu) {
	document.hidden = !vu;
	ecouteurs.forEach((fn) => fn());
	return pause();
}
/* Le temps passe par pas d'une seconde : chaque demande a le temps de finir. */
async function passer(ms) {
	for (let t = 0; t < ms; t += 1000) {
		mock.timers.tick(1000);
		await pause();
	}
}
/* Le site : `etat.moi` et `etat.signal` sont des statuts, ou une fonction qui leve ou attend. */
function site(etat = {}) {
	let s = { visible: true, moi: 200, signal: 200, demandes: [], ...etat };
	s.chercher = async (url, options = {}) => {
		let cle = `${options.method || "GET"} ${url}`;
		s.demandes.push([cle, Date.now()]);
		assert.ok(options.signal instanceof AbortSignal, "une demande sans délai");
		let rep = cle === MOI ? s.moi : s.signal;
		let status = typeof rep === "function" ? await rep() : rep;
		return { status, ok: status < 300, json: async () => ({ user: { id: "x", onlineVisible: s.visible } }) };
	};
	s.compter = (cle) => s.demandes.filter(([c]) => c === cle).length;
	s.signaux = () => s.compter(SIGNAL);
	arreter = tenirPresence(s.chercher);
	return pause().then(() => s);
}

test("présence : un signal tout de suite, puis environ un par minute, le réglage lu avant chacun", async () => {
	let s = await site();
	assert.deepEqual(s.demandes.map(([c]) => c), [MOI, SIGNAL]);
	await passer(10 * MINUTE);
	assert.equal(s.signaux(), 11);
	assert.equal(s.compter(MOI), 11);
	let quand = s.demandes.filter(([c]) => c === SIGNAL).map(([, t]) => t);
	assert.ok(quand.slice(1).every((t, i) => t - quand[i] < 2 * MINUTE), "la clé vit 2 minutes");
});

test("présence : réglage coupé, aucun signal ; changé, suivi en une minute au plus", async () => {
	let s = await site({ visible: false });
	await passer(5 * MINUTE);
	assert.equal(s.signaux(), 0);
	s.visible = true;
	await passer(MINUTE);
	assert.equal(s.signaux(), 1);
	s.visible = false;
	await passer(5 * MINUTE);
	assert.equal(s.signaux(), 1);
});

test("présence : dix minutes après que l'onglet est caché, plus rien ; au retour, aussitôt", async () => {
	let s = await site();
	await passer(3 * MINUTE);
	await montrer(false);
	let cacheA = Date.now();
	await passer(60 * MINUTE);
	let dernier = s.demandes.at(-1)[1] - cacheA;
	assert.ok(dernier < CACHE_MAX && dernier >= CACHE_MAX - MINUTE, `dernier signal ${dernier / MINUTE} min après`);
	let avant = s.demandes.length;
	await montrer(true);
	assert.equal(s.demandes.length, avant + 2, "reprise immédiate");
	await passer(2 * MINUTE);
	assert.equal(s.demandes.length, avant + 6, "un seul minuteur");
});

test("présence : ouvert dans un onglet caché, dix minutes aussi", async () => {
	document.hidden = true;
	let s = await site();
	await passer(60 * MINUTE);
	assert.ok(s.demandes.at(-1)[1] - 1e12 < CACHE_MAX);
	assert.ok(s.signaux() > 5);
});

test("présence : aller et venir entre les onglets n'envoie rien de plus, ni ne repousse la fin", async () => {
	let s = await site();
	for (let i = 0; i < 20; i++) {
		await montrer(false);
		await montrer(true);
	}
	assert.equal(s.signaux(), 1);
	await montrer(false);
	await passer(5 * MINUTE);
	await montrer(false);
	await passer(6 * MINUTE);
	assert.ok(s.demandes.at(-1)[1] - 1e12 < CACHE_MAX);
});

/* Un navigateur qui ne reveille l'onglet cache qu'une fois par minute, ou pas du tout. */
test("présence : minuteurs ralentis ou figés, la règle tient", async () => {
	mock.timers.reset();
	for (let reveils of [[...Array(90).keys()].map((i) => (i + 1) * MINUTE), [45 * MINUTE, 46 * MINUTE, 300 * MINUTE]]) {
		let maintenant = 1e12;
		let minuteurs = new Map();
		let [vraiSet, vraiClear, vraieDate] = [globalThis.setInterval, globalThis.clearInterval, Date.now];
		globalThis.setInterval = (fn, ms) => {
			let id = Symbol("minuteur");
			minuteurs.set(id, { fn, ms, du: maintenant + ms });
			return id;
		};
		globalThis.clearInterval = (id) => minuteurs.delete(id);
		Date.now = () => maintenant;
		try {
			document.hidden = false;
			let s = await site();
			await montrer(false);
			for (let r of reveils) {
				maintenant = 1e12 + r + 137;
				for (let m of [...minuteurs.values()]) {
					if (m.du <= maintenant) {
						m.du += m.ms * Math.ceil((maintenant - m.du + 1) / m.ms);
						m.fn();
						await pause();
					}
				}
			}
			let quand = s.demandes.filter(([c]) => c === SIGNAL).map(([, t]) => t - 1e12);
			assert.ok(quand.at(-1) < CACHE_MAX, `un signal ${quand.at(-1) / MINUTE} min après`);
			if (reveils.length === 90) {
				assert.equal(quand.length, 10, "un par réveil, jusqu'à la neuvième minute");
				assert.ok(quand.slice(1).every((t, i) => t - quand[i] < 2 * MINUTE), "la clé tient entre deux réveils");
			}
			assert.equal(minuteurs.size, 0, "le minuteur est arrêté");
			arreter();
			// Figee trois minutes puis revenue : le minuteur en retard est remplace, pas double
			s = await site();
			await montrer(false);
			maintenant += 3 * MINUTE;
			await montrer(true);
			assert.deepEqual([s.signaux(), minuteurs.size], [2, 1]);
			arreter();
		} finally {
			globalThis.setInterval = vraiSet;
			globalThis.clearInterval = vraiClear;
			Date.now = vraieDate;
		}
	}
});

test("présence : figée entre la lecture et le signal, elle ne signale pas au réveil", async () => {
	let ouvrir;
	let s = await site({ moi: () => new Promise((ok) => (ouvrir = () => ok(200))) });
	await montrer(false);
	mock.timers.setTime(1e12 + CACHE_MAX);
	ouvrir();
	await pause();
	assert.equal(s.signaux(), 0);
});

test("présence : session finie, plus aucune demande ; un essai au retour sur l'onglet", async () => {
	let s = await site({ moi: 401 });
	await passer(30 * MINUTE);
	assert.equal(s.demandes.length, 1);
	await montrer(false);
	await montrer(true);
	assert.equal(s.demandes.length, 2);
	s.moi = 200;
	await montrer(false);
	await montrer(true);
	assert.equal(s.signaux(), 1, "reconnecté(e)");
});

test("présence : API en panne, le même rythme, une demande à la fois, aucune exception", async () => {
	let leve = () => Promise.reject(new TypeError("Failed to fetch"));
	for (let panne of [{ moi: 500 }, { moi: 429 }, { moi: leve }, { signal: 502 }, { signal: leve }]) {
		let s = await site(panne);
		await passer(10 * MINUTE);
		assert.equal(s.compter(MOI), 11, JSON.stringify(panne));
		arreter();
	}
	let s = await site({ moi: () => new Promise(() => {}) });
	await passer(10 * MINUTE);
	assert.equal(s.demandes.length, 1, "une demande sans réponse n'en empile pas d'autres");
});

test("présence : arrêtée, plus rien", async () => {
	let s = await site();
	arreter();
	await passer(5 * MINUTE);
	await montrer(true);
	assert.equal(s.signaux(), 1);
	assert.equal(ecouteurs.size, 0);
});

test("présence : l'application la lance après la première réponse de config.json, et seulement avec une session", () => {
	let app = readFileSync(new URL("../components/app.js", import.meta.url), "utf8");
	assert.match(app, /premiereConfig\([\s\S]*?this\.handleConfig\([^\n]*\n[^\n]*\n\t\t\tif \(lu\.config\) \{\n\t\t\t\tthis\.arreterPresence = tenirPresence\(chercher\);/);
	assert.equal(app.match(/tenirPresence\(/g).length, 1);
	// Ni secret ni adresse dans un depot public
	let source = readFileSync(new URL("../lib/presence.js", import.meta.url), "utf8");
	assert.doesNotMatch(source, /https?:|\d+\.\d+\.\d+\.\d+|console\./);
});
