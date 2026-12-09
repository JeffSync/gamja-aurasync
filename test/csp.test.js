/*
 * La CSP du t'Chat, figée directive par directive (lot 7 de l'audit : 06 C4,
 * 11 C2 ; forme de la garde G02 de l'audit 11).
 *
 * C'est la seule CSP du t'Chat : une balise <meta> d'index.html, que Parcel
 * recopie dans dist/index.html. Nginx n'en pose pas sur /tchat-app/ (il n'y
 * met que frame-ancestors, deploy/nginx/aurasync.fr du dépôt aurasync).
 *
 * Tout changement rougit : balise retirée ou doublée, script-src ajouté,
 * frame-src ou object-src retirés, hôte ajouté à default-src, connect-src
 * rouvert. La changer exige de changer ce test, sciemment.
 *
 * connect-src 'self' : le client ne joint que /socket, /tchat-app/config.json
 * et /api/irc/…, tous de même origine. Avec « * », un script qui tournerait
 * dans la page envoyait config.json (le mot de passe technique) et les
 * messages à n'importe quel hôte (06 C4). Une navigation de la page reste
 * possible : aucune directive ne la bloque.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const racine = new URL("../", import.meta.url);
const ATTENDUE = {
	"default-src": ["'self'"],
	"frame-src": ["'none'"],
	"object-src": ["'none'"],
	"connect-src": ["'self'"],
	"base-uri": ["'none'"],
	"form-action": ["'self'"],
};

function politique(html, fichier) {
	let balises = [...html.matchAll(/<meta\s+http-equiv="?Content-Security-Policy"?\s+content="([^"]*)"/gi)];
	assert.equal(balises.length, 1, `${fichier} : une seule balise CSP attendue, ${balises.length} trouvée(s)`);
	assert.equal(
		[...html.matchAll(/Content-Security-Policy/gi)].length, 1,
		`${fichier} : « Content-Security-Policy » ailleurs que dans la balise`,
	);
	let p = {};
	for (let d of balises[0][1].split(";").map((s) => s.trim()).filter(Boolean)) {
		let [nom, ...valeurs] = d.split(/\s+/);
		assert.ok(!Object.prototype.hasOwnProperty.call(p, nom.toLowerCase()), `${fichier} : directive ${nom} en double`);
		p[nom.toLowerCase()] = valeurs;
	}
	return p;
}

test("CSP du t'Chat (index.html) : exactement la politique attendue", () => {
	assert.deepEqual(politique(readFileSync(new URL("index.html", racine), "utf8"), "index.html"), ATTENDUE);
});

test("CSP du t'Chat : le build (dist/index.html) porte la même politique", { skip: !existsSync(new URL("dist/index.html", racine)) }, () => {
	assert.deepEqual(politique(readFileSync(new URL("dist/index.html", racine), "utf8"), "dist/index.html"), ATTENDUE);
});
