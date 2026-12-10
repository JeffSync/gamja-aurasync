/*
 * D-084 : dans le t'Chat, l'equipe voit les services. Le critere est le
 * `+o` de sa propre connexion (381, 221, MODE sur soi), le predicat meme du
 * mur des services (deploy/unrealircd/verrou-services.conf du depot
 * aurasync, groupe equipe-services). Pour un utilisateur, rien ne change :
 * ni bouton sur la fiche d'un service, ni conversation, et les notices des
 * services restent dans l'onglet serveur masque (D-012).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

globalThis.window = globalThis.window || {};
globalThis.window.innerWidth = 1280;
globalThis.window.innerHeight = 800;
globalThis.fetch = () => new Promise(() => {});
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window.localStorage = globalThis.localStorage;

const { State, SERVER_BUFFER } = await import("../state.js");
const { HOTE_SERVICES } = await import("../lib/accueil.js");
const { contenuFiche, TEXTES } = await import("../lib/fiche.js");
const { default: App } = await import("../components/app.js");
const { default: NickMenu } = await import("../components/nick-menu.js");

const cm = (s) => s.toLowerCase();

/* Un t'Chat minimal : les methodes reelles d'App sur un etat en memoire. */
function tchat({ echo = true } = {}) {
	globalThis.document = { hasFocus: () => false, hidden: true };
	let client = {
		nick: "Jeff", cm, params: {},
		isMyNick: (n) => cm(n) === "jeff",
		isChannel: (n) => n.startsWith("#"),
		isupport: { statusMsg: () => null, membershipModes: () => [] },
		serverPrefix: { name: "irc.aurasync.fr" },
		caps: { enabled: new Set(echo ? ["echo-message"] : []) },
		send() {},
	};
	let state = State.create();
	let [sid, u] = State.createServer(state);
	state = { ...state, ...u };
	let app = Object.create(App.prototype);
	Object.assign(app, {
		state, clients: new Map([[sid, client]]),
		bufferStore: { get: () => null, put: () => false },
		setState(f, cb) {
			this.state = { ...this.state, ...(typeof f === "function" ? f(this.state) : f) };
			if (cb) {
				cb();
			}
		},
		updateDocumentTitle() {},
		sendReadReceipt() {},
		notifier: { montrer() {}, permission: () => "denied", fermer() {}, fermerSiLu() {} },
		propositionNotifFaite: true,
		createBuffer(serverID, name) {
			if (!State.getBuffer(this.state, { server: serverID, name })) {
				let [, upd] = State.createBuffer(this.state, name, serverID, client);
				this.state = { ...this.state, ...upd };
			}
		},
	});
	let t = 0;
	/* Comme App.handleMessage : routage, etat, puis chaque conversation. */
	function recoit(msg) {
		msg.tags = { time: new Date(Date.UTC(2026, 11, 10, 15, 0, t++)).toISOString(), ...(msg.tags || {}) };
		let dest = app.routeMessage(sid, msg);
		app.setState((s) => State.handleMessage(s, msg, sid, client));
		for (let name of dest) {
			app.handleChatMessage(sid, name, msg);
		}
	}
	const buf = (name) => State.getBuffer(app.state, { server: sid, name }) || undefined;
	const oper = () => app.state.servers.get(sid).oper;
	const textes = (name) => (buf(name) ? buf(name).messages.filter((m) => m.command === "PRIVMSG" || m.command === "NOTICE").map((m) => m.params[1]) : null);
	return { app, sid, client, recoit, buf, oper, textes };
}

const SERVICE = { user: "services", host: HOTE_SERVICES };
const notice = (de, texte, prefix = SERVICE) => ({
	command: "NOTICE", prefix: { name: de, ...prefix }, params: ["Jeff", texte],
});
const echo = (vers, texte, command = "PRIVMSG") => ({
	command, prefix: { name: "Jeff", user: "jeff", host: "masque.aurasync.fr" }, params: [vers, texte],
});
const devientOper = () => ({ command: "381", prefix: { name: "irc.aurasync.fr" }, params: ["Jeff", "You are now an IRC Operator"] });
const mode = (cible, modes, de = "Jeff") => ({ command: "MODE", prefix: { name: de }, params: [cible, modes] });

/* 1. Son propre +o */

test("+o : faux à la création, vrai après 381, suivi par 221 et par MODE sur soi", () => {
	let { recoit, oper } = tchat();
	assert.equal(oper(), false, "une connexion neuve n'est pas +o");
	recoit(devientOper());
	assert.equal(oper(), true, "381");
	recoit(mode("Jeff", "-o"));
	assert.equal(oper(), false, "MODE Jeff -o");
	recoit(mode("Jeff", "+o", "irc.aurasync.fr"));
	assert.equal(oper(), true, "MODE Jeff +o");
	recoit(mode("Jeff", "+iwx-o"));
	assert.equal(oper(), false, "+iwx-o : la dernière lettre o compte, avec son signe");
	recoit(mode("Jeff", "-x+so"));
	assert.equal(oper(), true);
	recoit(mode("Jeff", "+iwx"));
	assert.equal(oper(), true, "un MODE sans o ne touche pas au +o");
	recoit({ command: "221", prefix: { name: "irc.aurasync.fr" }, params: ["Jeff", "+iwx"] });
	assert.equal(oper(), false, "221 donne la liste entière : sans o, pas +o");
	recoit({ command: "221", prefix: { name: "irc.aurasync.fr" }, params: ["Jeff", "+iortx"] });
	assert.equal(oper(), true, "221 +iortx, la connexion de Jeff au lot 2b");
});

test("+o : le MODE d'un autre pseudo ou d'un salon n'y touche pas ; 001 le remet à faux", () => {
	let { recoit, oper } = tchat();
	recoit(mode("Bob", "+o", "irc.aurasync.fr"));
	assert.equal(oper(), false, "MODE Bob +o");
	recoit(devientOper());
	recoit(mode("Bob", "-o", "irc.aurasync.fr"));
	recoit(mode("#aide", "-o", "Bob"));
	assert.equal(oper(), true);
	recoit({ command: "001", prefix: { name: "irc.aurasync.fr" }, params: ["Jeff", "Bienvenue"] });
	assert.equal(oper(), false, "une nouvelle inscription repart sans +o");
});

test("+o : perdu à la déconnexion (app.js le remet à faux avec le compte)", () => {
	let src = readFileSync(new URL("../components/app.js", import.meta.url), "utf8");
	let bloc = /case Client\.Status\.DISCONNECTED:\s*\n\s*this\.setServerState\(serverID, \{([^}]*)\}\)/.exec(src);
	assert.ok(bloc, "le bloc DISCONNECTED");
	assert.match(bloc[1], /account: null/);
	assert.match(bloc[1], /oper: false/);
});

/* 2. Un utilisateur : rien ne change */

test("utilisateur : la notice d'un service reste dans l'onglet masqué, sans conversation", () => {
	let { recoit, buf, textes } = tchat();
	recoit(notice("PseudoSync", "Ce pseudo est enregistré."));
	assert.equal(buf("PseudoSync"), undefined);
	assert.deepEqual(textes(SERVER_BUFFER), ["Ce pseudo est enregistré."]);
});

test("écho d'un message à une personne : pas de conversation ouverte (Gamja d'origine)", () => {
	let { recoit, buf } = tchat();
	recoit(echo("Bob", "salut"));
	assert.equal(buf("Bob"), undefined);
});

test("sans écho du serveur (pas d'echo-message, ou message non transmis) : rien ne s'ouvre", () => {
	let { app, sid, buf } = tchat({ echo: false });
	// privmsg() sans echo-message : la copie locale, qui ne prouve rien
	app.handleChatMessage(sid, "OperSync", { ...echo("OperSync", "HELP"), tags: { time: "2026-12-10T15:00:00.000Z" } });
	assert.equal(buf("OperSync"), undefined);
	// privmsg() apres un shun (D-059) : marque non transmis
	app.handleChatMessage(sid, "OperSync", { ...echo("OperSync", "HELP"), tags: { time: "2026-12-10T15:00:01.000Z" }, nonTransmis: true });
	assert.equal(buf("OperSync"), undefined);
});

/* 3. L'equipe : l'echo ouvre, la reponse arrive */

test("écho d'un message à un service : sa conversation s'ouvre et garde la ligne envoyée", () => {
	// Sans +o : l'echo seul prouve que le mur a laisse passer (D-084, point 2)
	let { recoit, buf, textes } = tchat();
	recoit(echo("OperSync", "HELP"));
	assert.ok(buf("OperSync"), "conversation ouverte");
	assert.deepEqual(textes("OperSync"), ["HELP"]);
	// La reponse y va : la conversation existe
	recoit(notice("OperSync", "Commandes disponibles :"));
	assert.deepEqual(textes("OperSync"), ["HELP", "Commandes disponibles :"]);
	assert.equal(buf(SERVER_BUFFER), undefined, "rien dans l'onglet masqué");
});

test("écho : chaque service, sans tenir compte de la casse ; ni un salon ni soi", () => {
	for (let nom of ["PseudoSync", "salonsync", "OPERSYNC", "MemoSync", "BotSync", "HostSync"]) {
		let { recoit, buf } = tchat();
		recoit(echo(nom, "HELP"));
		assert.ok(buf(nom), nom);
	}
	let { recoit, buf } = tchat();
	recoit(echo("PseudoSyncX", "HELP"));
	assert.equal(buf("PseudoSyncX"), undefined, "un pseudo qui commence comme un service");
	recoit(echo("OperSync", "HELP", "NOTICE"));
	assert.equal(buf("OperSync"), undefined, "une NOTICE envoyée n'ouvre rien (le t'Chat n'en envoie pas)");
});

test("+o : la notice spontanée d'un service ouvre sa conversation", () => {
	let { recoit, buf, textes } = tchat();
	recoit(devientOper());
	recoit(notice("MemoSync", "Tu as 1 nouveau mémo."));
	assert.ok(buf("MemoSync"));
	assert.deepEqual(textes("MemoSync"), ["Tu as 1 nouveau mémo."]);
	assert.deepEqual(textes(SERVER_BUFFER), [], "aucune notice dans l'onglet masqué (le 381 y est, comme avant)");
});

test("+o : la notice d'un faux service (autre hôte) ne crée rien", () => {
	let { recoit, buf, textes } = tchat();
	recoit(devientOper());
	recoit(notice("OperSync", "faux", { user: "x", host: "masque.aurasync.fr" }));
	recoit(notice("OperSync", "faux 2", { user: "x", host: HOTE_SERVICES + ".evil.example" }));
	recoit(notice("OperSync", "faux 3", { user: "x" }));
	assert.equal(buf("OperSync"), undefined);
	assert.deepEqual(textes(SERVER_BUFFER), ["faux", "faux 2", "faux 3"]);
});

test("+o : une notice du serveur ou adressée à un salon garde son chemin", () => {
	let { recoit, buf, textes } = tchat();
	recoit(devientOper());
	recoit({ command: "NOTICE", prefix: { name: "irc.aurasync.fr" }, params: ["Jeff", "*** snote"] });
	assert.deepEqual(textes(SERVER_BUFFER), ["*** snote"]);
	recoit({ command: "NOTICE", prefix: { name: "AuraBot", ...SERVICE }, params: ["#aide", "au salon"] });
	assert.equal(buf("AuraBot"), undefined);
});

test("-o en cours de session : la conversation ouverte reçoit encore, une nouvelle reste masquée", () => {
	let { recoit, buf, textes } = tchat();
	recoit(devientOper());
	recoit(echo("OperSync", "STATS"));
	recoit(mode("Jeff", "-o"));
	recoit(notice("OperSync", "Accès refusé."));
	assert.deepEqual(textes("OperSync"), ["STATS", "Accès refusé."]);
	recoit(notice("PseudoSync", "Ce pseudo est enregistré."));
	assert.equal(buf("PseudoSync"), undefined);
	assert.deepEqual(textes(SERVER_BUFFER), ["Ce pseudo est enregistré."]);
});

/* 4. La fiche d'un service */

const FICHE_SERVICE = { kind: "service", pseudo: "OperSync", libelle: "Gère le réseau" };

test("fiche d'un service : « Message privé » seulement si la connexion est +o", () => {
	let sans = contenuFiche("OperSync", { fiche: FICHE_SERVICE });
	assert.deepEqual(sans.actions, [], "cas 9 de D-053, inchangé");
	assert.deepEqual(contenuFiche("OperSync", { fiche: FICHE_SERVICE, oper: false }).actions, []);
	let avec = contenuFiche("OperSync", { fiche: FICHE_SERVICE, oper: true });
	assert.deepEqual(avec.actions, ["query"]);
	assert.deepEqual({ ...avec, actions: [] }, sans, "le reste de la fiche ne bouge pas : ni lien, ni mention, ni modération");
});

test("fiche : le +o ne change rien aux autres cas", () => {
	for (let fiche of [
		{ kind: "profil", pseudo: "Kahen", displayName: "Kahen L.", role: "member" },
		{ kind: "profil", pseudo: "Jeff", moi: true, role: "founder" },
		{ kind: "bloque_par_moi", pseudo: "Kahen" },
		{ kind: "temporaire", pseudo: "Guest1234" },
		{ kind: "indisponible", pseudo: "Kahen" },
	]) {
		assert.deepEqual(contenuFiche(fiche.pseudo, { fiche, oper: true }), contenuFiche(fiche.pseudo, { fiche }), fiche.kind);
	}
	assert.deepEqual(contenuFiche("OperSync", { fiche: null, oper: true }), contenuFiche("OperSync", { fiche: null }), "en chargement");
});

function noeuds(v, acc = []) {
	if (Array.isArray(v)) {
		v.forEach((x) => noeuds(x, acc));
	} else if (v && typeof v === "object") {
		if (typeof v.type === "function") {
			let C = v.type;
			noeuds(C.prototype && C.prototype.render ? new C(v.props).render() : C(v.props), acc);
		} else {
			acc.push(v);
			noeuds(v.props && v.props.children, acc);
		}
	} else if (typeof v === "string") {
		acc.push(v);
	}
	return acc;
}

test("fiche rendue : le bouton du service paraît avec le +o, disparaît avec -o", () => {
	let rendre = (oper) => noeuds(new NickMenu({
		nick: "OperSync", x: 300, y: 200, selfMembership: "", targetMembership: "", muet: null,
		etat: { fiche: FICHE_SERVICE, oper }, onAction() {}, onClose() {},
	}).render()).filter((n) => typeof n === "string");
	assert.ok(rendre(true).includes(TEXTES.message), "+o : « Message privé »");
	assert.ok(!rendre(false).includes(TEXTES.message), "-o : aucun bouton");
});

test("app.js passe le +o de la connexion à la fiche", () => {
	let src = readFileSync(new URL("../components/app.js", import.meta.url), "utf8");
	let bloc = /let etatFiche = \{([^}]*)\};/.exec(src);
	assert.ok(bloc, "etatFiche");
	assert.match(bloc[1], /oper:/);
});
