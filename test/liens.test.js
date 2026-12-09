/*
 * Liens des messages (lot 7 de l'audit, 06 C6) : lib/linkify.js.
 *
 * - file: n'est jamais un lien ;
 * - irc: et ircs: ne sont des liens que sans hôte (un salon du t'Chat,
 *   irc:///#salon) : irc://irc.x06.test/#piege ouvrait au clic le client
 *   du système sur un serveur tiers ;
 * - un forçage de direction (U+202E…) ne déborde plus : le texte qui le
 *   porte est isolé dans un <bdi>, et le texte affiché d'un lien en est
 *   retiré (« http://x06.test/[U+202E]exe.gnp » s'affichait « …/png.exe »).
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { default: linkify } = await import("../lib/linkify.js");

const BIDI = /[\u202A-\u202E\u2066-\u2069]/;

/* Les nœuds rendus : chaînes, et éléments { type, href, texte, enfants }. */
function rendu(texte) {
	return linkify(texte, () => {}).flat(Infinity).filter((n) => n !== "" && n !== null && n !== undefined).map(function vu(n) {
		if (typeof n === "string") {
			return n;
		}
		let enfants = [n.props.children].flat(Infinity).filter((c) => c !== "" && c !== null && c !== undefined);
		return { type: n.type, href: n.props.href, enfants: enfants.map(vu) };
	});
}
const texteDe = (n) => (typeof n === "string" ? n : n.enfants.map(texteDe).join(""));
const liens = (noeuds) => noeuds.flatMap((n) => (typeof n === "string" ? [] : n.type === "a" ? [n] : liens(n.enfants)));

test("file: n'est pas un lien, le texte reste", () => {
	let r = rendu("voir file:///etc/passwd");
	assert.deepEqual(liens(r), []);
	assert.equal(r.map(texteDe).join(""), "voir file:///etc/passwd");
});

test("irc:// et ircs:// vers un hôte : pas de lien, le texte reste", () => {
	let texte = "irc://irc.x06.test/#piege ircs://irc.x06.test:6697/#piege2";
	let r = rendu(texte);
	assert.deepEqual(liens(r), []);
	assert.equal(r.map(texteDe).join(""), texte);
});

test("salon du t'Chat : toujours un lien (irc:/// sans hôte)", () => {
	assert.deepEqual(liens(rendu("viens sur #AuraSync")).map((a) => a.href), ["irc:///#AuraSync"]);
	assert.deepEqual(liens(rendu("irc:///#AuraSync")).map((a) => a.href), ["irc:///#AuraSync"]);
});

test("http, https, mailto, geo : des liens, comme avant", () => {
	let r = rendu("https://www.aurasync.fr/fil http://x06.test/ mailto:a@b.fr geo:0,0");
	assert.deepEqual(liens(r).map((a) => a.href), ["https://www.aurasync.fr/fil", "http://x06.test/", "mailto:a@b.fr", "geo:0,0"]);
});

test("forçage de direction dans une adresse : le texte affiché du lien n'en porte pas", () => {
	let [a] = liens(rendu("http://x06.test/\u202Eexe.gnp"));
	assert.ok(a, "lien attendu");
	assert.equal(texteDe(a), "http://x06.test/exe.gnp");
	assert.doesNotMatch(texteDe(a), BIDI);
});

test("forçage de direction dans le texte : isolé dans un <bdi>, le lien qui suit n'est pas dedans", () => {
	let r = rendu("fichier\u202Egnp.exe http://x06.test/");
	let bdi = r.filter((n) => typeof n !== "string" && n.type === "bdi");
	assert.equal(bdi.length, 1, JSON.stringify(r));
	assert.equal(texteDe(bdi[0]), "fichier\u202Egnp.exe", "le <bdi> porte le texte, sans les espaces autour");
	assert.equal(r.map(texteDe).join(""), "fichier\u202Egnp.exe http://x06.test/");
	assert.deepEqual(liens(bdi[0].enfants), []);
	assert.deepEqual(liens(r).map((a) => a.href), ["http://x06.test/"]);
	// Aucun caractère de direction hors d'un <bdi>
	for (let n of r) {
		if (typeof n === "string") {
			assert.doesNotMatch(n, BIDI);
		}
	}
});

test("texte ordinaire : rendu tel quel, sans <bdi>", () => {
	assert.deepEqual(rendu("bonjour à toutes et à tous"), ["bonjour à toutes et à tous"]);
});
