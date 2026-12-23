/*
 * Ecrans plein cadre (components/ecran.js, lot 10b-bis) : une seule mise en
 * page, le bouton de chaque situation, aucun bouton de reconnexion pour un
 * compte suspendu (D-067), et ce que lit un lecteur d'ecran. Puis les gestes
 * de l'interface pendant une coupure : rien ne leve, rien n'est perdu.
 */

import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import App from "../components/app.js";
import Composer from "../components/composer.js";
import Ecran from "../components/ecran.js";
import { finServeur, finPseudoPris, SANS_IDENTIFIANTS } from "../lib/connexion.js";
import { finSuspension, MESSAGE_SUSPENDU, MESSAGE_BANNI } from "../lib/suspension.js";
import { ENVOI_IMPOSSIBLE } from "../lib/irc-errors.js";

const lire = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");

beforeEach(() => {
	mock.method(console, "error", () => {});
});
afterEach(() => {
	mock.restoreAll();
});

/* Les noeuds d'un rendu, a plat. */
function noeuds(vnode, liste = []) {
	if (Array.isArray(vnode)) {
		vnode.forEach((v) => noeuds(v, liste));
	} else if (vnode && typeof vnode === "object") {
		liste.push(vnode);
		noeuds(vnode.props.children, liste);
	}
	return liste;
}
const rendu = (props) => noeuds(new Ecran(props).render.call({ props, carte: { current: null } }));
const actions = (liste) => liste.filter((n) => n.type === "a" || n.type === "button")
	.map((n) => [n.type, n.props.class, n.props.children, n.props.href]);

test("fin de connexion : le bouton recharge, le lien revient au site", () => {
	assert.deepEqual(actions(rendu(finPseudoPris())), [
		["button", "ecran-bouton", "Réessayer", undefined],
		["a", "ecran-lien", "Revenir à AuraSync", "/"],
	]);
});

test("compte suspendu ou banni : aucun bouton de reconnexion (D-067), d'où que vienne le refus", () => {
	let gline = (motif) => finServeur(`Closing Link: Kahen[1.2.3.4] (Banned (G-Lined): ${motif} [ID: 4e5f])`);
	assert.deepEqual(gline("Compte suspendu"), finSuspension(MESSAGE_SUSPENDU));
	assert.deepEqual(gline("Compte banni"), finSuspension(MESSAGE_BANNI));
	for (let fin of [gline("Compte suspendu"), gline("Compte banni")]) {
		assert.deepEqual(actions(rendu(fin)), [["a", "ecran-bouton", "Revenir à AuraSync", "/"]]);
	}
});

test("aucun identifiant : le bouton mène à la page du t'Chat du site", () => {
	assert.deepEqual(actions(rendu(SANS_IDENTIFIANTS)), [
		["a", "ecran-bouton", "Rouvrir le t'Chat", "/tchat"],
		["a", "ecran-lien", "Revenir à AuraSync", "/"],
	]);
});

test("lecteur d'écran : la carte porte le titre et le message, et reçoit le focus ; le logo est nommé", () => {
	let liste = rendu(finPseudoPris());
	let carte = liste.find((n) => n.props.role === "alertdialog");
	let id = (nom) => liste.find((n) => n.props.id === carte.props[nom]).props.children;
	assert.equal(id("aria-labelledby"), "Déjà connecté(e)");
	assert.equal(id("aria-describedby"), finPseudoPris().message);
	assert.equal(liste.find((n) => n.props.role === "img").props["aria-label"], "t'Chat AuraSync");
	let focus = 0;
	Ecran.prototype.componentDidMount.call({ carte: { current: { focus: () => focus++ } } });
	assert.equal(focus, 1);
});

test("une seule mise en page : tout écran d'app.js est un <Ecran>, la page sans JavaScript en a les classes", () => {
	let app = lire("components/app.js");
	assert.equal((app.match(/id="connect"/g) || []).length, 1, "le fond seul, pendant la lecture de config.json");
	let page = lire("index.html");
	for (let classe of ["ecran", "ecran-logo", "ecran-bouton"]) {
		assert.match(page, new RegExp(`class="${classe}"`));
		assert.match(lire("aurasync-theme.css"), new RegExp(`\\.${classe} \\{`));
	}
	// D-086 point 5 : les styles de l'ancien ecran sont partis avec lui
	assert.doesNotMatch(lire("style.css"), /#connect|noscript|error-text/);
});

/* ── Gestes pendant une coupure ─────────────────────────────────────── */

const coupe = () => {
	throw new Error(ENVOI_IMPOSSIBLE);
};
function appCoupee() {
	let buf = { id: 2, server: 1, name: "#aide", type: "channel" };
	let client = {
		status: "disconnected", send: coupe, who: async () => coupe(), monitor: coupe,
		addEventListener() {}, removeEventListener() {}, cm: (s) => s.toLowerCase(),
	};
	let app = Object.create(App.prototype);
	app.state = { buffers: new Map([[2, buf]]), activeBuffer: 2, dialogData: { action: "kick", nick: "Jeff", bufferId: 2 } };
	app.clients = new Map([[1, client]]);
	app.endOfHistory = new Map();
	app.setState = (maj) => Object.assign(app.state, typeof maj === "function" ? maj(app.state) : maj);
	return { app, client };
}

test("message pendant une coupure : la bannière le dit, le texte reste dans la saisie", () => {
	let { app } = appCoupee();
	app.privmsg = coupe;
	assert.equal(app.handleComposerSubmit("bonjour"), false);
	assert.equal(app.state.error, ENVOI_IMPOSSIBLE);
	assert.equal(app.handleComposerSubmit("/me salue"), false, "une commande aussi");
	assert.equal(app.handleComposerSubmit("/inconnue"), true, "une erreur de frappe s'efface comme avant");

	let saisie = (parti) => {
		let c = { props: { onSubmit: () => parti }, state: { text: "bonjour" } };
		c.setState = (maj) => Object.assign(c.state, maj);
		Composer.prototype.handleSubmit.call(c, { preventDefault() {} });
		return c.state.text;
	};
	assert.equal(saisie(false), "bonjour");
	assert.equal(saisie(true), "");
});

test("Liste des salons pendant une coupure : la bannière, pas de chargement sans fin", () => {
	let { app } = appCoupee();
	app.openChannelList();
	assert.equal(app.state.error, ENVOI_IMPOSSIBLE);
	assert.equal(app.state.chanList, undefined);
});

test("menu d'un pseudo pendant une coupure : la bannière, aucune exception", () => {
	let { app, client } = appCoupee();
	app.handleNickMenuAction("voice", "Jeff", app.state.buffers.get(2), client);
	assert.equal(app.state.error, ENVOI_IMPOSSIBLE);
});

test("détails d'un salon ou d'une personne pendant une coupure : rien n'est demandé, rien n'échoue", async () => {
	let { app } = appCoupee();
	app.whoUserBuffer("Jeff", 1);
	await app.whoChannelBuffer("#aide", 1);
	assert.equal(app.state.error, undefined);
});

test("sanction pendant une coupure : la fenêtre reste, avec son motif", () => {
	let { app } = appCoupee();
	app.state.servers = new Map();
	app.state.dialog = "motif";
	app.state.dialogData = { action: "kick", nick: "Jeff", channel: "#aide", server: 1 };
	app.handleMotifSubmit("spam", undefined);
	assert.equal(app.state.error, ENVOI_IMPOSSIBLE);
	assert.equal(app.state.dialog, "motif");
});

test("« Partir » pendant une coupure : la reconnexion ne rejoint plus ce salon", () => {
	let { app, client } = appCoupee();
	client.params = { autojoin: ["#AuraSync", "#aide"] };
	client.unmonitor = () => {};
	app.selection = { retirer() {} };
	app.bufferStore = { put() {}, clear() {} };
	app.expulsionsAuto = new Map();
	app.switchBuffer = () => {};
	app.close(2);
	assert.deepEqual(client.params.autojoin, ["#AuraSync"]);
});

test("fin de connexion avant le premier salon : le titre de la page, sans exception", () => {
	let app = Object.create(App.prototype);
	app.baseTitle = "t'Chat — AuraSync";
	app.state = { buffers: new Map(), servers: new Map(), bouncerNetworks: new Map(), activeBuffer: null };
	globalThis.document = { title: "" };
	try {
		app.updateDocumentTitle();
		assert.equal(document.title, "t'Chat — AuraSync");
		assert.equal(app.computeWindowHash(), "#");
	} finally {
		delete globalThis.document;
	}
});
