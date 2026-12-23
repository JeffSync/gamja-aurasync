/*
 * D-081 § 2, lot 2b : le KLINE de 60 s qu'un geste de securite pose sur le
 * compte (mot de passe change ou reinitialise, « deconnecter tous mes
 * appareils », compte supprime) n'est pas une suspension. Motif fixe de
 * l'API : « Deconnexion de securite » (services/tchat-securite.ts).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { DECONNEXION_SECURITE, translateClosing } from "../lib/irc-errors.js";
import { finServeur } from "../lib/connexion.js";
import { motifDepart } from "../lib/evenements.js";

const fin = (raison) => "Closing Link: Kahen[1.2.3.4] (" + raison + ")";

test("la personne coupée : déconnexion de sécurité, ni « suspendu » ni « banni »", () => {
	for (let raison of ["Banned (K-Lined): Deconnexion de securite", "Banned (K-Lined): Deconnexion de securite [ID: 1a2b3c]"]) {
		assert.equal(translateClosing(fin(raison)), DECONNEXION_SECURITE, raison);
		assert.equal(translateClosing(raison), DECONNEXION_SECURITE, raison);
	}
	assert.doesNotMatch(DECONNEXION_SECURITE, /suspendu|banni/);
});

test("écran de fin, sans reconnexion automatique (le KLINE refuserait pendant une minute)", () => {
	let f = finServeur(fin("Banned (K-Lined): Deconnexion de securite"));
	assert.deepEqual(f, { titre: "Déconnexion de sécurité", message: DECONNEXION_SECURITE, bouton: "Se reconnecter" });
});

test("les autres personnes : rien de dit, surtout pas « suspendu »", () => {
	assert.equal(motifDepart("QUIT", "Banned (K-Lined): Deconnexion de securite [ID: 1a2b3c]", "Kahen"), null);
	assert.equal(motifDepart("QUIT", "Banned (K-Lined): Deconnexion de securite", "Kahen"), null);
});

test("un autre K-Line garde son sens", () => {
	assert.match(translateClosing(fin("Banned (K-Lined): Spam")), /^Ton accès au t'Chat est suspendu/);
	assert.equal(motifDepart("QUIT", "Banned (K-Lined): Spam", "Kahen"), "accès au t'Chat suspendu");
	/* Le motif seul, pas son préfixe : rien d'autre ne se fait passer pour lui */
	assert.match(translateClosing(fin("Banned (K-Lined): Deconnexion de securite et spam")), /^Ton accès au t'Chat est suspendu/);
});

test("texte : forme neutre, tutoiement, jamais « IRC » ni « membre »", () => {
	assert.match(DECONNEXION_SECURITE, /déconnecté\(e\)/);
	assert.doesNotMatch(DECONNEXION_SECURITE, /\bIRC\b|membre|\bvous\b|\bvotre\b/i);
	assert.match(DECONNEXION_SECURITE, /t'Chat/);
});
