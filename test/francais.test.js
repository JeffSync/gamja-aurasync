/*
 * Aide et formulaires en français (lot 7 de l'audit : 09 C1, 02 C8).
 *
 * - La fenêtre « Aide » (/help) et les formulaires repris de gamja
 *   (rejoindre un salon, serveur, connexion, inscription, vérification)
 *   étaient restés en anglais, comme les raccourcis clavier et quelques
 *   messages du fil.
 * - Le lien des sources (AGPL, D-006) visait gamja d'origine, sur Codeberg ;
 *   il vise maintenant le fork servi, public :
 *   https://github.com/JeffSync/gamja-aurasync (relevé du 9 décembre : son
 *   master est la révision de /srv/gamja).
 * - Vocabulaire de CLAUDE.md : jamais « IRC » ni « membre » visibles, la
 *   forme é(e) quand un mot s'accorde avec la personne.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
/* Le code sans ses commentaires : seul compte ce qui peut s'afficher. */
const sansCommentaires = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const ANGLAIS = {
	"components/help.js": ["About", "is licensed under", "Source code is available", "on Codeberg", "Key bindings", "<h3>Commands</h3>", "Automatically complete nickname or channel", "Middle mouse click", "Close buffer"],
	"keybindings.js": ["Mark all messages as read", "Jump to next buffer with activity", "Jump to the previous buffer", "Jump to the next buffer", "Switch to a buffer"],
	"components/join-form.js": ["Channel:", ">Join<"],
	"components/network-form.js": ["Remove network", "Auto-join channel", "Hostname:", "Advanced options", "Port:", "Network name:", "Nickname:", "Username:", "Real name:", "Server password:", "\"None\"", "Add network", "Save network"],
	"components/auth-form.js": ["Username:", "Password:", ">Login<"],
	"components/register-form.js": ["E-mail:", "(optional)", "Password:", ">Register<"],
	"components/verify-form.js": ["Your account", "has been created", "Verification code:", "Verify account"],
	"components/buffer.js": ["A new account has been created", "you are now authenticated as", "verify it", "an account on this server", " account\"", "You are unauthenticated", ">login<", ">register<", "if you have"],
	"components/app.js": ["title=\"Login to", "Creating account…", "title=\"Register a new", "Verifying account…", "title=\"Verify "],
};

for (let [fichier, chaines] of Object.entries(ANGLAIS)) {
	test(`${fichier} : plus d'anglais visible`, () => {
		let code = sansCommentaires(lire(fichier));
		let restes = chaines.filter((c) => code.includes(c));
		assert.deepEqual(restes, [], `${fichier} : ${restes.join(" | ")}`);
	});
}

test("aide : le lien des sources vise le fork servi, sous AGPL, en français", () => {
	let aide = sansCommentaires(lire("components/help.js"));
	assert.match(aide, /href="https:\/\/github\.com\/JeffSync\/gamja-aurasync"/);
	assert.doesNotMatch(aide, /codeberg\.org/);
	assert.match(aide, /href="https:\/\/www\.gnu\.org\/licenses\/agpl-3\.0\.fr\.html"/);
	assert.match(aide, /<h3>À propos<\/h3>/);
	assert.match(aide, /<h3>Raccourcis clavier<\/h3>/);
	assert.match(aide, /<h3>Commandes<\/h3>/);
});

test("vocabulaire : ni « IRC » ni « membre » dans le texte de ces fichiers", () => {
	for (let fichier of Object.keys(ANGLAIS)) {
		let code = sansCommentaires(lire(fichier));
		// Texte visible : chaînes et gabarits ; les identifiants (irc.js, member-list…) ne comptent pas
		let textes = [...code.matchAll(/"([^"\n]*)"|`([^`]*)`/g)].map((m) => m[1] ?? m[2]);
		for (let t of textes) {
			assert.doesNotMatch(t, /\bIRC\b/, `${fichier} : « IRC » dans ${JSON.stringify(t.slice(0, 80))}`);
			assert.doesNotMatch(t, /\b[Mm]embres?\b/, `${fichier} : « membre » dans ${JSON.stringify(t.slice(0, 80))}`);
		}
	}
});
