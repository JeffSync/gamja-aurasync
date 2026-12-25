import * as irc from "../lib/irc.js";
import Client from "../lib/client.js";
import * as oauth2 from "../lib/oauth2.js";
import Buffer from "./buffer.js";
import BufferList from "./buffer-list.js";
import BufferHeader from "./buffer-header.js";
import MemberList from "./member-list.js";
import TeteColonne from "./tete-colonne.js";
import JoinForm from "./join-form.js";
import Help from "./help.js";
import NetworkForm from "./network-form.js";
import AuthForm from "./auth-form.js";
import RegisterForm from "./register-form.js";
import VerifyForm from "./verify-form.js";
import SettingsForm from "./settings-form.js";
import SwitcherForm from "./switcher-form.js";
import Composer from "./composer.js";
import ScrollManager from "./scroll-manager.js";
import Dialog from "./dialog.js";
import Ecran from "./ecran.js";
import Attente from "./attente.js";
import MotifForm, { titreMotif } from "./motif-form.js";
import { html, Component, createRef } from "../lib/index.js";
import { strip as stripANSI } from "../lib/ansi.js";
import { SERVER_BUFFER, BufferType, ReceiptType, ServerStatus, Unread, BufferEventsDisplayMode, State, getServerName, receiptFromMessage, isReceiptBefore, isMessageBeforeReceipt, SettingsContext, reglagesEffectifs } from "../state.js";
import commands from "../commands.js";
import NickMenu from "./nick-menu.js";
import SalonReglages from "./salon-reglages.js";
import {
	DELAI_REBOND, PLUS_DE_RANG, REBOND_STATUT, REBOND_SUJET, envoiMode, guetter, horsCatalogue,
	issueEnvoi, octets, rangSalon, rebondStatut, rebondSujet, sujetAEnvoyer, verrousSalon,
} from "../lib/salon-reglages.js";
import { appliquerListe, commandeAjout, commandesRetrait, lireEntree, listesALire } from "../lib/listes.js";
import ChannelList from "./channel-list.js";
import { translateError, displayError, isRefusal, refusReglageReserve, ENVOI_IMPOSSIBLE, SANS_REPONSE } from "../lib/irc-errors.js";
import { isSelfKick, nextBuffer, kickBanner } from "../lib/kick.js";
import { configAutojoin, connectAutojoin, takeOneShot, buffersToRestore, autojoinAfterDisconnect } from "../lib/autojoin.js";
import { createSelection } from "../lib/selection.js";
import { channelDisplay, setCatalogue, salonSensible, verrousCatalogue } from "./aurasync-channels.js";
import { expulsionAuto, cleSalon, noterExpulsion, oublierExpulsion, refusApresExpulsion } from "../lib/sanction-auto.js";
import { marquerHistorique } from "../lib/historique.js";
import { commandesSanction, demandeMotif, finEchec, SANS_IDENTIFIANTS } from "../lib/connexion.js";
import { commandesParole, estMuet, peutRendreMuet, salonDeNotice } from "../lib/mutisme.js";
import { lireAccueil } from "../lib/accueil.js";
import { echoVersService, noticeVersConversation } from "../lib/equipe.js";
import { RESTREINT } from "../lib/shun.js";
import { natureMessage, compterPourToi, totalPourToi } from "../lib/pour-toi.js";
import { contenuNotification, doitNotifier, optionsNotification, tagConversation, etatPermission, peutProposer, CLE_REFUS } from "../lib/notifications.js";
import { creerNotifier, enregistrerServiceWorker } from "../lib/notifier.js";
import { premiereConfig, relireConfig, FIN_SESSION } from "../lib/identifiants.js";
import { tenirPresence } from "../lib/presence.js";
import { creerCacheFiches } from "../lib/fiche.js";
import { estServeur } from "../lib/serveur.js";
import { lireAdresse, parserRecherche } from "../lib/adresse.js";
import { setup as setupKeybindings } from "../keybindings.js";
import * as store from "../store.js";

/*
 * Icone des notifications : celle de la PWA, lue sur la page (Parcel la
 * publie avec empreinte). Pas de new URL(..., import.meta.url) : voir
 * lib/notifier.js.
 */
function iconeNotification() {
	let lien = typeof document.querySelector === "function" ? document.querySelector("link[rel=\"icon\"][sizes=\"192x192\"]") : null;
	return lien ? lien.href : undefined;
}

/* Refus de la proposition des notifications (D-066), retenu dans le navigateur. */
function lireRefusNotifications() {
	try {
		return window.localStorage.getItem(CLE_REFUS) === "1";
	} catch {
		return false;
	}
}

const baseConfig = {
	server: {},
};

const chercher = (url, options) => fetch(url, options);

const CHATHISTORY_MAX_SIZE = 4000;

function isProduction() {
	// NODE_ENV is set by the Parcel build system
	try {
		return process.env.NODE_ENV === "production";
	} catch (_err) {
		return false;
	}
}

function splitHostPort(str) {
	let host = str;
	let port = null;

	// Literal IPv6 addresses contain colons and are enclosed in square brackets
	let i = str.lastIndexOf(":");
	if (i > 0 && !str.endsWith("]")) {
		host = str.slice(0, i);
		port = parseInt(str.slice(i + 1), 10);
	}

	if (host.startsWith("[") && host.endsWith("]")) {
		host = host.slice(1, host.length - 1);
	}

	return { host, port };
}

function fillConnectParams(params) {
	let host = window.location.host || "localhost:8080";
	let proto = "wss:";
	if (window.location.protocol !== "https:") {
		proto = "ws:";
	}
	let path = window.location.pathname || "/";
	if (!window.location.host) {
		path = "/";
	}

	params = { ...params };
	if (!params.url) {
		params.url = proto + "//" + host + path + "socket";
	}
	if (params.url.startsWith("/")) {
		params.url = proto + "//" + host + params.url;
	}
	if (params.url.indexOf("://") < 0) {
		params.url = proto + "//" + params.url;
	}
	if (!params.username) {
		params.username = params.nick;
	}
	if (!params.realname) {
		params.realname = params.nick;
	}
	return params;
}

function getReceipt(stored, type) {
	if (!stored || !stored.receipts) {
		return null;
	}
	return stored.receipts[ReceiptType.READ];
}

function getLatestReceipt(bufferStore, server, type) {
	let buffers = bufferStore.list(server);
	let last = null;
	for (let buf of buffers) {
		if (buf.name === "*") {
			continue;
		}
		let receipt = getReceipt(buf, type);
		if (isReceiptBefore(last, receipt)) {
			last = receipt;
		}
	}
	return last;
}

/*
 * Le nom d'un salon ou d'une personne dans l'adresse de la page. Le navigateur
 * rend location.hash encode (« #équipe » -> « #%C3%A9quipe ») : on ecrit donc
 * la forme encodee, la meme qu'il rendra, et on decode a la lecture.
 */
function decoderNom(nom) {
	try {
		return decodeURIComponent(nom);
	} catch {
		return nom; // « % » mal forme : aucun salon ne portera ce nom
	}
}

function parseWindowHash(loc) {
	if (loc.startsWith("#/")) {
		loc = loc.substring(1);
	}

	let host, entity;
	if (loc.startsWith("//")) {
		loc = loc.substring(2);
		let i = loc.indexOf("/");
		if (i < 0) {
			i = loc.length;
		}
		host = loc.substring(0, i);
		loc = loc.substring(i);
	}
	if (loc.startsWith("/")) {
		loc = loc.substring(1);
	}
	entity = decoderNom(loc);

	return { host, entity };
}

export default class App extends Component {
	state = {
		...State.create(),
		connectParams: {
			url: null,
			pass: null,
			username: null,
			realname: null,
			nick: null,
			saslPlain: null,
			saslExternal: false,
			autoconnect: false,
			autojoin: [],
			ping: 0,
		},
		connectForm: true,
		loading: true,
		// Un 001 recu depuis l'ouverture de la page : avant lui, l'ecran
		// d'attente (components/attente.js), jamais la saisie
		dejaConnecte: false,
		dialog: null,
		dialogData: null,
		error: null,
		// Fin de connexion sans reconnexion, compte suspendu compris (D-067) :
		// { titre, message, bouton }, montree par components/ecran.js
		fin: null,
		// Fiches des pseudos lues a l'API, par pseudo en minuscules :
		// { card, equipe } (D-066, point 8). La barre y lit les avatars.
		fiches: new Map(),
		restreint: false,
		// Menu « Réglages » ouvert (D-068, lot B) : { server, name, lu,
		// envois, refus, noteSujet }. `lu` : le 324 demande a l'ouverture
		// est arrive ; avant, le menu n'invente rien.
		reglages: null,
		openPanels: {
			bufferList: false,
			memberList: false,
		},
	};
	debug = !isProduction();
	config = { ...baseConfig };
	clients = new Map();
	cacheFiches = creerCacheFiches();
	// Labels des envois du menu « Réglages » : leurs refus s'affichent dans
	// le menu, pas en banniere
	labelsReglages = new Set();
	endOfHistory = new Map();
	receipts = new Map();
	buffer = createRef();
	composer = createRef();
	switchToChannel = null;
	/**
	 * Parsed irc:// URL to automatically open. The user will be prompted for
	 * confirmation for security reasons.
	 */
	autoOpenURL = null;
	/**
	 * Initial focused buffer from window hash.
	 */
	initialRoute = null;
	/* D-066 : la proposition des notifications n'est faite qu'une fois. */
	propositionNotifFaite = false;
	baseTitle = null;
	lastFocusPingDate = null;

	constructor(props) {
		super(props);

		// D-062 : derniere expulsion automatique d'AuraBot par salon, pour
		// expliquer le refus 474 qui suit. Memoire de session seulement.
		this.expulsionsAuto = new Map();
		// D-065 : salons du compte, lus a l'API et mis a jour par les gestes
		// (lib/selection.js). Le catalogue nomme et range les salons.
		this.selection = createSelection({
			fetch: (url, init) => window.fetch(url, init),
			onCatalogue: (lu) => {
				setCatalogue(lu);
				this.setState({ catalogueSalons: lu });
			},
		});

		// D-066, point 7 : notifications par le service worker du t'Chat. Un
		// clic sur l'une d'elles ouvre sa conversation.
		this.notifier = creerNotifier({
			Notification: window.Notification,
			serviceWorker: typeof navigator !== "undefined" ? navigator.serviceWorker : undefined,
			onOuvrir: (nom, serveur) => this.ouvrirConversation(nom, serveur),
		});
		this.state.permissionNotif = etatPermission(window.Notification);

		this.handleNotifActiver = this.handleNotifActiver.bind(this);
		this.handleNotifRefuser = this.handleNotifRefuser.bind(this);
		this.handleVisibilite = this.handleVisibilite.bind(this);
		this.handleJoinSubmit = this.handleJoinSubmit.bind(this);
		this.handleBufferListClick = this.handleBufferListClick.bind(this);
		this.handleBufferListClose = this.handleBufferListClose.bind(this);
		this.toggleBufferList = this.toggleBufferList.bind(this);
		this.toggleMemberList = this.toggleMemberList.bind(this);
		this.closeDrawers = this.closeDrawers.bind(this);
		this.handlePopState = this.handlePopState.bind(this);
		this.handleComposerSubmit = this.handleComposerSubmit.bind(this);
		this.handleChannelClick = this.handleChannelClick.bind(this);
		this.handleNickClick = this.handleNickClick.bind(this);
		this.handleNickMenuAction = this.handleNickMenuAction.bind(this);
		this.toggleReglages = this.toggleReglages.bind(this);
		this.retirerEntree = this.retirerEntree.bind(this);
		this.ajouterEntree = this.ajouterEntree.bind(this);
		this.fermerReglages = this.fermerReglages.bind(this);
		this.basculerReglage = this.basculerReglage.bind(this);
		this.envoyerSujet = this.envoyerSujet.bind(this);
		this.closeNickMenu = this.closeNickMenu.bind(this);
		this.handlePageHide = this.handlePageHide.bind(this);
		this.handlePageShow = this.handlePageShow.bind(this);
		this.handleMotifSubmit = this.handleMotifSubmit.bind(this);
		this.openWhois = this.openWhois.bind(this);
		this.allerSurSalon = this.allerSurSalon.bind(this);
		this.openChannelList = this.openChannelList.bind(this);
		this.closeChannelList = this.closeChannelList.bind(this);
		this.handleChannelListJoin = this.handleChannelListJoin.bind(this);
		this.autocomplete = this.autocomplete.bind(this);
		this.handleBufferScrollTop = this.handleBufferScrollTop.bind(this);
		this.dismissDialog = this.dismissDialog.bind(this);
		this.handleAddNetworkClick = this.handleAddNetworkClick.bind(this);
		this.handleNetworkSubmit = this.handleNetworkSubmit.bind(this);
		this.handleNetworkRemove = this.handleNetworkRemove.bind(this);
		this.showError = this.showError.bind(this);
		this.handleDismissError = this.handleDismissError.bind(this);
		this.handleAuthSubmit = this.handleAuthSubmit.bind(this);
		this.handleRegisterSubmit = this.handleRegisterSubmit.bind(this);
		this.handleVerifyClick = this.handleVerifyClick.bind(this);
		this.handleVerifySubmit = this.handleVerifySubmit.bind(this);
		this.handleOpenSettingsClick = this.handleOpenSettingsClick.bind(this);
		this.handleSettingsChange = this.handleSettingsChange.bind(this);
		this.handleSettingsDisconnect = this.handleSettingsDisconnect.bind(this);
		this.handleSwitchSubmit = this.handleSwitchSubmit.bind(this);
		this.handleWindowFocus = this.handleWindowFocus.bind(this);
		this.handleWindowHashChange = this.handleWindowHashChange.bind(this);

		this.state.settings = reglagesEffectifs(this.state.settings, store.settings.load());

		this.bufferStore = new store.Buffer();

		premiereConfig(chercher, () => this.showError(SANS_REPONSE)).then((lu) => {
			this.dismissError();
			// Session finie : comme une reponse sans identifiants, l'ecran
			// SANS_IDENTIFIANTS, qui mene a la page du t'Chat du site
			this.handleConfig(lu.config || { ...baseConfig, fin: lu.fin === FIN_SESSION ? null : lu.fin });
			// En dernier : le t'Chat n'attend pas la presence
			if (lu.config) {
				this.arreterPresence = tenirPresence(chercher);
			}
		});
	}

	/**
	 * Handle configuration data and populate the connection parameters.
	 *
	 * The priority order is:
	 *
	 * - URL params
	 * - Saved parameters in local storage
	 * - Configuration data (fetched from the config.json file)
	 * - Default server URL constructed from the current URL location (this is
	 *   done in fillConnectParams)
	 */
	async handleConfig(config) {
		// Suspendu(e) : aucune connexion, l'ecran de fin
		if (config.fin) {
			this.setState({ loading: false, connectForm: false, fin: config.fin });
			return;
		}

		let connectParams = { ...this.state.connectParams };

		if (typeof config.server.url === "string") {
			connectParams.url = config.server.url;
		}
		// Les salons du compte (D-065) : ils gagnent sur tout le reste
		let autojoin = connectAutojoin(configAutojoin(config.server.autojoin), takeOneShot(() => window.localStorage));
		if (typeof config.server.nick === "string") {
			connectParams.nick = config.server.nick;
		}
		if (typeof config.server.autoconnect === "boolean") {
			connectParams.autoconnect = config.server.autoconnect;
		}
		if (config.server.auth === "external") {
			connectParams.saslExternal = true;
		}
		if (config.server.saslPlain && typeof config.server.saslPlain.username === "string") {
			connectParams.saslPlain = {
				username: config.server.saslPlain.username,
				password: config.server.saslPlain.password,
			};
		}

		if (typeof config.server.ping === "number") {
			connectParams.ping = config.server.ping;
		}

		if (connectParams.autoconnect && config.server.auth === "mandatory") {
			console.error("Error in config.json: cannot set server.autoconnect = true and server.auth = \"mandatory\"");
			connectParams.autoconnect = false;
		}
		if (config.server.auth === "oauth2" && (!config.oauth2 || !config.oauth2.url || !config.oauth2.client_id)) {
			console.error("Error in config.json: server.auth = \"oauth2\" requires oauth2 settings");
			config.server.auth = null;
		}

		let autoconnect = store.autoconnect.load();
		if (autoconnect) {
			// On garde le saslPlain ET le nick de la config.json : ils sont
			// frais et lies a la session en cours. Une valeur perimee du
			// localStorage ferait se connecter le compte A sous le pseudo B
			// — usurpation d'identite jusqu'a ce que NickServ renomme.
			let freshSaslPlain = connectParams.saslPlain;
			let freshNick = connectParams.nick;
			connectParams = {
				...connectParams,
				...autoconnect,
				autoconnect: true,
			};
			// Jamais d'identifiants gardes dans le navigateur : seulement ceux
			// de config.json. Le formulaire de Gamja, retire le 26 octobre
			// (f2b49d7), pouvait les y enregistrer ; repris, ils ouvriraient
			// le t'Chat a une session expiree ou a un compte suspendu (D-067).
			connectParams.saslPlain = freshSaslPlain || null;
			if (autoconnect.saslPlain) {
				let sansIdentifiants = { ...autoconnect };
				delete sansIdentifiants.saslPlain;
				store.autoconnect.put(sansIdentifiants);
			}
			if (freshNick) {
				connectParams.nick = freshNick;
			}
			// Coherence : le pseudo doit toujours etre celui du compte
			// authentifie. Si les deux divergent, le compte fait foi.
			if (connectParams.saslPlain && connectParams.saslPlain.username) {
				connectParams.nick = connectParams.saslPlain.username;
			}
		}

		let adresse = lireAdresse(window.location.search, { production: isProduction() });
		// Don't allow to silently override the server URL if there's one in
		// config.json, because this has security implications. But still allow
		// setting server to an empty string to reveal the server field in the
		// connect form.
		if (typeof adresse.server === "string" && (!connectParams.url || !adresse.server)) {
			connectParams.url = adresse.server;

			// When using a custom server, some configuration options don't
			// make sense anymore.
			config.server.auth = null;
		}
		// Ni ?nick= (le pseudo est celui du compte, CGU § 7) ni ?channels=
		// (D-065) : lib/adresse.js ne les lit pas
		if (typeof adresse.open === "string") {
			this.autoOpenURL = irc.parseURL(adresse.open);
		}
		if (typeof adresse.debug === "boolean") {
			this.debug = adresse.debug;
		}

		if (window.location.hash) {
			// Un #salon dans l'adresse n'est pas rejoint non plus (D-065)
			if (window.location.hash.startsWith("#/")) {
				this.initialRoute = parseWindowHash(window.location.hash);
			}
		}

		this.config = config;

		if (!connectParams.nick && connectParams.autoconnect) {
			connectParams.nick = "user-*";
		}
		if (connectParams.nick && connectParams.nick.includes("*")) {
			let placeholder = Math.random().toString(36).substr(2, 7);
			connectParams.nick = connectParams.nick.replace("*", placeholder);
		}

		if (config.server.auth === "oauth2" && !connectParams.saslOauthBearer) {
			// Retour d'OAuth 2.0 seulement (gamja d'origine, inutilise par AuraSync)
			let queryParams = parserRecherche(window.location.search);
			if (queryParams.error) {
				console.error("OAuth 2.0 authorization failed: ", queryParams.error);
				this.setState({ fin: finEchec("Authentification refusée : " + (queryParams.error_description || queryParams.error)) });
				return;
			}

			if (!queryParams.code) {
				this.redirectOauth2Authorize();
				return;
			}

			// Strip code from query params, to prevent page refreshes from
			// trying to exchange the code again
			let url = new URL(window.location.toString());
			url.searchParams.delete("code");
			url.searchParams.delete("state");
			window.history.replaceState(null, "", url.toString());

			let saslOauthBearer;
			try {
				saslOauthBearer = await this.exchangeOauth2Code(queryParams.code);
			} catch (err) {
				this.setState({ fin: finEchec(displayError(err)) });
				return;
			}

			connectParams.saslOauthBearer = saslOauthBearer;

			if (saslOauthBearer.username && !connectParams.nick) {
				connectParams.nick = saslOauthBearer.username;
			}
		}
		// Toujours, connexion memorisee comprise : la memoire ne rejoint
		// plus de salon (buffersToRestore)
		connectParams.autojoin = autojoin;

		this.setState({ loading: false, connectParams });

		// Le t'Chat ne se connecte que par SASL, avec les identifiants que
		// config.json livre pour la session en cours. Sans eux (session
		// expiree, API injoignable, store perime), on ne se connecte pas :
		// le serveur refuserait, et aucun formulaire ne doit les demander.
		if (connectParams.autoconnect && connectParams.saslPlain) {
			this.setState({ connectForm: false });
			this.connect(connectParams);
		}
	}

	async redirectOauth2Authorize() {
		let serverMetadata;
		try {
			serverMetadata = await oauth2.fetchServerMetadata(this.config.oauth2.url);
		} catch (err) {
			console.error("Failed to fetch OAuth 2.0 server metadata:", err);
			this.showError("Impossible de récupérer les informations du serveur d'authentification");
			return;
		}

		oauth2.redirectAuthorize({
			serverMetadata,
			clientId: this.config.oauth2.client_id,
			redirectUri: window.location.toString(),
			scope: this.config.oauth2.scope,
		});
	}

	async exchangeOauth2Code(code) {
		let serverMetadata = await oauth2.fetchServerMetadata(this.config.oauth2.url);

		let redirectUri = new URL(window.location.toString());
		redirectUri.searchParams.delete("code");
		redirectUri.searchParams.delete("state");

		let data = await oauth2.exchangeCode({
			serverMetadata,
			redirectUri: redirectUri.toString(),
			code,
			clientId: this.config.oauth2.client_id,
			clientSecret: this.config.oauth2.client_secret,
		});

		// TODO: handle expires_in/refresh_token
		let token = data.access_token;

		let username = null;
		if (serverMetadata.introspection_endpoint) {
			try {
				let data = await oauth2.introspectToken({
					serverMetadata,
					token,
					clientId: this.config.oauth2.client_id,
					clientSecret: this.config.oauth2.client_secret,
				});
				username = data.username;
				if (!username) {
					console.warn("Username missing from OAuth 2.0 token introspection response");
				}
			} catch (err) {
				console.warn("Failed to introspect OAuth 2.0 token:", err);
			}
		}

		return { token, username };
	}

	showError(err) {
		console.error("App error: ", err);

		// Toute banniere passe par la traduction (D-056), ici et pas chez
		// l'appelant : une IRCError de join() ou de roundtrip() y arrivait
		// brute (« Cannot join channel (+b) »).
		let text = displayError(err);
		this.setState({ error: text });
	}

	dismissError() {
		this.setState({ error: null });
	}

	handleDismissError(event) {
		event.preventDefault();
		this.dismissError();
	}

	/*
	 * Un geste qui envoie (message, sanction, liste des salons) : pendant une
	 * coupure, client.send() leve ; la banniere le dit et la page continue.
	 * Rend false si rien n'est parti.
	 */
	tenter(geste) {
		try {
			geste();
			return true;
		} catch (err) {
			this.showError(err);
			return false;
		}
	}

	setServerState(id, updater, callback) {
		this.setState((state) => {
			return State.updateServer(state, id, updater);
		}, callback);
	}

	setBufferState(id, updater, callback) {
		this.setState((state) => {
			return State.updateBuffer(state, id, updater);
		}, callback);
	}

	syncBufferUnread(serverID, name) {
		let client = this.clients.get(serverID);

		let stored = this.bufferStore.get({ name, server: client.params });
		if (client.caps.enabled.has("draft/chathistory") && stored) {
			this.setBufferState({ server: serverID, name }, { unread: stored.unread }, () => {
				this.updateDocumentTitle();
			});
		}

		this.bufferStore.put({
			name,
			server: client.params,
			closed: false,
		});
	}

	createBuffer(serverID, name) {
		let client = this.clients.get(serverID);
		let id = null;
		let isNew = false;
		this.setState((state) => {
			let updated;
			[id, updated] = State.createBuffer(state, name, serverID, client);
			isNew = Boolean(updated);
			return updated;
		});
		if (isNew) {
			this.syncBufferUnread(serverID, name);
			// Conversation privee : sa fiche donne l'avatar de la barre
			if (client && name !== SERVER_BUFFER && !client.isChannel(name)) {
				this.chargerFiche(name);
			}
		}
		return id;
	}

	sendReadReceipt(client, storedBuffer) {
		if (!client.supportsReadMarker()) {
			return;
		}
		let readReceipt = storedBuffer.receipts[ReceiptType.READ];
		if (storedBuffer.name === "*" || !readReceipt) {
			return;
		}
		client.setReadMarker(storedBuffer.name, readReceipt.time);
	}

	switchBuffer(id) {
		let buf, isInitialSwitch;
		this.setState((state) => {
			buf = State.getBuffer(state, id);
			if (!buf) {
				return;
			}

			let client = this.clients.get(buf.server);
			let stored = this.bufferStore.get({ name: buf.name, server: client.params });
			let prevReadReceipt = getReceipt(stored, ReceiptType.READ);
			let update = State.updateBuffer(state, buf.id, { prevReadReceipt });

			isInitialSwitch = !state.activeBuffer;

			return { activeBuffer: buf.id, ...update };
		}, () => {
			if (!buf) {
				return;
			}

			if (this.buffer.current) {
				this.buffer.current.focus();
			}

			let server = this.state.servers.get(buf.server);
			if (buf.type === BufferType.NICK && !server.users.has(buf.name)) {
				this.whoUserBuffer(buf.name, buf.server);
			}

			if (buf.type === BufferType.CHANNEL && !buf.hasInitialWho) {
				this.whoChannelBuffer(buf.name, buf.server);
			}

			if (!(isInitialSwitch && this.initialRoute)) {
				// If this is the first switch and the hash is already
				// populated, don't overwrite it - leave time for the client to
				// connect and find the appropriate buffer.
				this.updateWindowHash();
			}
			this.updateDocumentTitle();
		});

		// TODO: only mark as read if user scrolled at the bottom
		this.markBufferAsRead(id);
	}

	markBufferAsRead(id) {
		let buf;
		this.setState((state) => {
			buf = State.getBuffer(state, id);
			if (!buf) {
				return;
			}
			return State.updateBuffer(state, buf.id, { unread: Unread.NONE, pourToi: 0 });
		}, () => {
			if (!buf) {
				return;
			}

			let client = this.clients.get(buf.server);

			this.notifier.fermer(tagConversation(buf.name));

			if (buf.messages.length > 0) {
				let lastMsg = buf.messages[buf.messages.length - 1];
				let stored = {
					name: buf.name,
					server: client.params,
					unread: Unread.NONE,
					receipts: { [ReceiptType.READ]: receiptFromMessage(lastMsg) },
				};
				if (this.bufferStore.put(stored)) {
					this.sendReadReceipt(client, stored);
				}
			}

			this.updateDocumentTitle();
		});
	}

	updateDocumentTitle() {
		// Aucun salon actif encore : une fin de connexion juste apres le 001
		let buf = this.state.buffers.get(this.state.activeBuffer);
		let server;
		if (buf) {
			server = this.state.servers.get(buf.server);
		}
		let bouncerNetwork;
		if (server && server.bouncerNetID) {
			bouncerNetwork = this.state.bouncerNetworks.get(server.bouncerNetID);
		}

		let numUnread = 0;
		for (let buffer of this.state.buffers.values()) {
			if (Unread.compare(buffer.unread, Unread.HIGHLIGHT) >= 0) {
				numUnread++;
			}
		}

		let parts = [];
		if (buf && buf.type !== BufferType.SERVER) {
			// D-071 : le nom d'affichage d'un salon, le pseudo d'un message prive
			parts.push(buf.type === BufferType.CHANNEL ? channelDisplay(buf.name) : buf.name);
		}
		if (bouncerNetwork) {
			parts.push(getServerName(server, bouncerNetwork));
		}
		parts.push(this.baseTitle);

		let title = "";
		if (numUnread > 0) {
			title = `(${numUnread}) `;
		}
		title += parts.join(" · ");

		document.title = title;
	}

	computeWindowHash() {
		// Aucun salon actif encore : une fin de connexion juste apres le 001
		let buf = this.state.buffers.get(this.state.activeBuffer);
		let server;
		if (buf) {
			server = this.state.servers.get(buf.server);
		}
		let bouncerNetwork;
		if (server && server.bouncerNetID) {
			bouncerNetwork = this.state.bouncerNetworks.get(server.bouncerNetID);
		}

		/* Syntax is one of:
		 *
		 *   #/                  server buffer without hostname
		 *   #/<entity>          buffer without hostname
		 *   #//<host>           server buffer with hostname
		 *   #//[host]/<entity>  buffer with hostname
		 */

		let loc = "#";
		if (bouncerNetwork) {
			loc += "//" + bouncerNetwork.host;
		}
		if (buf) {
			if (!bouncerNetwork && buf.name.startsWith("/")) {
				loc += "//"; // for disambiguation
			}
			if (buf.type === BufferType.SERVER) {
				if (loc === "#") {
					loc += "/";
				}
			} else {
				loc += "/" + encodeURI(buf.name);
			}
		}

		return loc;
	}

	updateWindowHash() {
		window.location = this.computeWindowHash();
	}

	prepareChatMessage(serverID, msg) {
		// D-062 : un message de l'historique n'est jamais une mention.
		marquerHistorique(msg);

		// Treat server-wide broadcasts as highlights. They're sent by server
		// operators and can contain important information.
		if (msg.isHighlight === undefined) {
			let client = this.clients.get(serverID);
			msg.isHighlight = irc.isHighlight(msg, client.nick, client.cm) || irc.isServerBroadcast(msg);
			// D-066 : ou ton pseudo apparait dans le texte affiche, pour le <mark>
			if (msg.isHighlight) {
				let ctcp = irc.parseCTCP(msg);
				let texte = ctcp ? (ctcp.command === "ACTION" ? ctcp.param : "") : msg.params[1];
				msg.marques = irc.highlightRanges(stripANSI(texte || ""), client.nick, client.cm);
			}
		}

		if (!msg.tags) {
			// Can happen for outgoing messages for instance
			msg.tags = {};
		}
		if (!msg.tags.time) {
			msg.tags.time = irc.formatDate(new Date());
		}
	}

	handleChatMessage(serverID, bufName, msg) {
		let client = this.clients.get(serverID);

		this.prepareChatMessage(serverID, msg);

		let stored = this.bufferStore.get({ name: bufName, server: client.params });
		let deliveryReceipt = getReceipt(stored, ReceiptType.DELIVERED);
		let readReceipt = getReceipt(stored, ReceiptType.READ);
		let isDelivered = isMessageBeforeReceipt(msg, deliveryReceipt);
		let isRead = isMessageBeforeReceipt(msg, readReceipt);

		if (client.isMyNick(msg.prefix.name)) {
			isRead = true;
		}

		// D-066 : mention, message prive ou simple non-lu. L'accueil d'un
		// salon et l'historique (D-062) ne comptent jamais.
		let nature = natureMessage(msg, { versMoi: client.isMyNick(msg.params[0]), dejaLu: isRead });
		let msgUnread = nature.unread;
		if (nature.pourToi && !isDelivered && !irc.parseCTCP(msg)) {
			this.notifierConversation(serverID, bufName, msg, nature.pourToi);
		}
		if (msg.command === "INVITE" && client.isMyNick(msg.params[0])) {
			msgUnread = Unread.HIGHLIGHT;
			this.notifierConversation(serverID, bufName, msg, "invitation");
		}
		// Une seule proposition d'activer les notifications, sous la premiere
		// mention ou le premier message prive recu
		let proposer = nature.pourToi !== null && bufName !== SERVER_BUFFER && this.proposerNotifications();

		// Open a new buffer if the message doesn't come from me or is a
		// self-message, or is the echo of my message to a service (D-084)
		if ((!client.isMyNick(msg.prefix.name) || client.isMyNick(bufName) || msg.echoService) && (msg.command !== "PART" && msg.command !== "QUIT" && msg.command !== irc.RPL_MONONLINE && msg.command !== irc.RPL_MONOFFLINE)) {
			this.createBuffer(serverID, bufName);
		}

		let bufID = { server: serverID, name: bufName };
		this.setState((state) => State.addMessage(state, msg, bufID));
		this.setBufferState(bufID, (buf) => {
			// TODO: set unread if scrolled up
			let unread = buf.unread;
			let pourToi = buf.pourToi || 0;
			let prevReadReceipt = buf.prevReadReceipt;
			let receipts = { [ReceiptType.DELIVERED]: receiptFromMessage(msg) };

			if (this.state.activeBuffer !== buf.id || !document.hasFocus()) {
				unread = Unread.union(unread, msgUnread);
				if (nature.pourToi) {
					pourToi++;
				}
			} else {
				receipts[ReceiptType.READ] = receiptFromMessage(msg);
			}

			// Don't show unread marker for my own messages, nor between my
			// own arrival and the channel's welcome (D-062)
			if ((client.isMyNick(msg.prefix.name) || msg.accueil) && !isMessageBeforeReceipt(msg, prevReadReceipt)) {
				prevReadReceipt = receiptFromMessage(msg);
			}

			let stored = {
				name: buf.name,
				server: client.params,
				unread,
				receipts,
			};
			if (this.bufferStore.put(stored)) {
				this.sendReadReceipt(client, stored);
			}
			let update = { unread, pourToi, prevReadReceipt };
			if (proposer) {
				update.propositionNotif = msg.key;
			}
			return update;
		}, () => {
			if (msgUnread === Unread.HIGHLIGHT) {
				this.updateDocumentTitle();
			}
		});
	}

	/*
	 * D-066, point 7 : notifie une mention, un message prive ou une
	 * invitation, si la personne ne lit pas deja la conversation. Jamais le
	 * texte du message (lib/notifications.js).
	 */
	notifierConversation(serverID, bufName, msg, nature) {
		let client = this.clients.get(serverID);
		let invitation = nature === "invitation";
		// Le tampon du serveur est cache : rien a y ouvrir
		if (bufName === SERVER_BUFFER && !invitation) {
			return;
		}
		let buf = State.getBuffer(this.state, { server: serverID, name: bufName });
		let affichee = Boolean(buf) && this.state.activeBuffer === buf.id;
		if (!doitNotifier({ cache: document.hidden === true, focus: document.hasFocus(), affichee })) {
			return;
		}
		let nom = invitation ? msg.params[1] : bufName;
		let salon = client.isChannel(nom);
		let contenu = contenuNotification({
			nature,
			salon,
			sensible: salon && salonSensible(nom),
			auteur: msg.prefix.name,
			nom,
		});
		let options = optionsNotification(contenu, { conversation: nom, serveur: serverID, icone: iconeNotification() });
		this.notifier.montrer(contenu.title, options, msg);
	}

	/* Vrai une seule fois, tant que la permission vaut « default » et sans refus. */
	proposerNotifications() {
		let oui = peutProposer({
			permission: this.notifier.permission(),
			refus: lireRefusNotifications(),
			dejaProposee: this.propositionNotifFaite,
		});
		if (oui) {
			this.propositionNotifFaite = true;
		}
		return oui;
	}

	/* Sur un geste : l'entree « Notifications » ou la proposition. */
	handleNotifActiver() {
		this.notifier.demanderPermission().then((permission) => {
			this.setState({ permissionNotif: permission });
			this.retirerPropositionNotif();
		});
	}

	handleNotifRefuser() {
		try {
			window.localStorage.setItem(CLE_REFUS, "1");
		} catch {
			// stockage indisponible : le refus vaut pour la session
		}
		this.retirerPropositionNotif();
	}

	retirerPropositionNotif() {
		for (let buf of this.state.buffers.values()) {
			if (buf.propositionNotif !== undefined && buf.propositionNotif !== null) {
				this.setBufferState(buf.id, { propositionNotif: null });
			}
		}
	}

	/* Clic sur une notification : la conversation, sur son serveur. */
	ouvrirConversation(nom, serveur) {
		let buf = State.getBuffer(this.state, { server: serveur, name: nom });
		if (!buf) {
			for (let id of this.state.servers.keys()) {
				buf = State.getBuffer(this.state, { server: id, name: nom });
				if (buf) {
					break;
				}
			}
		}
		if (buf) {
			this.switchBuffer(buf.id);
		}
	}

	/* La permission peut changer dans les reglages du navigateur. */
	handleVisibilite() {
		let permission = this.notifier.permission();
		if (permission !== this.state.permissionNotif) {
			this.setState({ permissionNotif: permission });
		}
	}

	connect(params) {
		// Merge our previous connection params so that config options such as
		// the ping interval are applied
		params = {
			...this.state.connectParams,
			...params,
		};

		let serverID = null;
		this.setState((state) => {
			let update;
			[serverID, update] = State.createServer(state);
			return update;
		});
		this.setState({ connectParams: params });

		let client = new Client({
			...fillConnectParams(params),
			eventPlayback: this.state.settings.bufferEvents !== BufferEventsDisplayMode.HIDE,
			// D-081 : le mot de passe technique perime deux minutes apres sa
			// remise ; chaque reconnexion relit config.json (lib/identifiants.js).
			// Hors des connectParams : jamais garde dans le navigateur.
			relireIdentifiants: () => relireConfig(chercher),
		});
		client.debug = this.debug;

		this.clients.set(serverID, client);
		this.setServerState(serverID, { status: client.status });

		client.addEventListener("status", () => {
			this.setServerState(serverID, { status: client.status });
			switch (client.status) {
			case Client.Status.DISCONNECTED:
				this.setServerState(serverID, { account: null, oper: false });
				this.setState((state) => {
					// Avant d'eteindre les salons : ceux ou la session etait,
					// rejoints au 001 de la reconnexion (D-086 point 3)
					client.params.autojoin = autojoinAfterDisconnect(client.params.autojoin, state.buffers.values(), serverID);
					let buffers = new Map(state.buffers);
					state.buffers.forEach((buf) => {
						if (buf.server !== serverID) {
							return;
						}
						buffers.set(buf.id, { ...buf, joined: false });
					});
					return { buffers };
				});
				if (!client.autoReconnect) {
					// Abandon avant la premiere connexion : l'attente ne
					// finirait pas, l'erreur prend sa place
					this.setState((state) => (state.error && !state.fin && !state.dejaConnecte ? { fin: finEchec(state.error) } : null));
				}
				break;
			case Client.Status.REGISTERED:
				this.setState({ connectForm: false, dejaConnecte: true });
				// « Connexion perdue… », ou le geste refuse pendant la coupure
				this.dismissError();
				this.selection.reprendre();
				break;
			}
		});

		client.addEventListener("message", (event) => {
			this.handleMessage(serverID, event.detail.message);
		});

		// Le serveur a mis fin a la connexion (kill, ban reseau…), le pseudo
		// reste pris, ou le compte est suspendu (D-067) : ecran de fin a la
		// place du t'Chat, sans reconnexion.
		client.addEventListener("fin", (event) => {
			this.setState({ fin: { ...event.detail, message: displayError(event.detail.message) } });
		});

		client.addEventListener("restriction", (event) => {
			this.setState({ restreint: event.detail.restreint });
		});

		client.addEventListener("error", (event) => {
			// Traduit a l'affichage (D-056) : une IRCError porte le texte
			// anglais du serveur, « Closing Link: … » compris.
			this.showError(event.detail);
		});

		this.createBuffer(serverID, SERVER_BUFFER);
		// On ne bascule jamais sur le tampon serveur : page technique que
		// le membre n'a pas a voir. Les salons arrivent juste apres, via
		// switchToChannel.

		if (params.autojoin.length > 0) {
			this.switchToChannel = params.autojoin[0];
		}
	}

	disconnect(serverID) {
		if (!serverID) {
			serverID = State.getActiveServerID(this.state);
		}

		let client = this.clients.get(serverID);
		if (client) {
			this.clients.delete(serverID);
			client.disconnect();
		}
	}

	reconnect(serverID) {
		if (!serverID) {
			serverID = State.getActiveServerID(this.state);
		}

		let client = this.clients.get(serverID);
		if (client) {
			client.reconnecterFrais();
		}
	}

	serverFromBouncerNetwork(bouncerNetworkID) {
		for (let [id, client] of this.clients) {
			if (client.params.bouncerNetwork === bouncerNetworkID) {
				return id;
			}
		}
		return null;
	}

	routeMessage(serverID, msg) {
		let client = this.clients.get(serverID);
		let chatHistoryBatch = irc.findBatchByType(msg, "chathistory");

		// Reply triggered by some command sent by us, not worth displaying to
		// the user
		if (msg.internal) {
			return [];
		}

		let target, channel, affectedBuffers;
		switch (msg.command) {
		case "MODE":
			target = msg.params[0];
			if (client.isChannel(target)) {
				return [target];
			}
			return [SERVER_BUFFER];
		case "NOTICE":
		case "PRIVMSG":
			target = msg.params[0];
			if (client.isMyNick(target)) {
				if (client.cm(msg.prefix.name) === client.cm(client.serverPrefix.name)) {
					target = SERVER_BUFFER;
				} else {
					let context = msg.tags["+draft/channel-context"];
					if (context && client.isChannel(context) && State.getBuffer(this.state, { server: serverID, name: context })) {
						target = context;
					} else {
						target = msg.prefix.name;
					}
				}
			}

			let allowedPrefixes = client.isupport.statusMsg();
			if (allowedPrefixes) {
				let parts = irc.parseTargetPrefix(target, allowedPrefixes);
				if (client.isChannel(parts.name)) {
					target = parts.name;
				}
			}

			// Don't open a new buffer if this is just a NOTICE or a garbage
			// CTCP message
			let openNewBuffer = true;
			if (msg.command !== "PRIVMSG") {
				openNewBuffer = false;
			} else {
				let ctcp = irc.parseCTCP(msg);
				if (ctcp && ctcp.command !== "ACTION") {
					openNewBuffer = false;
				}
			}
			// D-059 : mutisme annonce par un moderateur, sans conversation
			// ouverte avec lui. Range dans le salon qu'il nomme, pas dans
			// l'onglet serveur masque (D-012).
			if (msg.command === "NOTICE" && client.isMyNick(msg.params[0])) {
				let salon = this.salonMutisme(serverID, msg);
				if (salon) {
					target = salon;
				}
			}
			// D-062 : accueil du salon (ENTRYMSG), envoye par AuraBot. Range
			// dans le salon, sous sa propre arrivee, pas dans l'onglet masque.
			if (!chatHistoryBatch && client.isMyNick(msg.params[0])) {
				let accueil = this.accueilDe(serverID, msg);
				if (accueil) {
					msg.accueil = accueil;
					return [accueil.salon];
				}
			}
			// D-084 : la notice d'un service, pour une connexion +o, va dans
			// la conversation du service, qu'elle ouvre. Pour un utilisateur,
			// rien ne change : l'onglet masque, sauf conversation existante.
			if (!chatHistoryBatch && noticeVersConversation(msg, {
				estMoi: (n) => client.isMyNick(n),
				oper: this.state.servers.get(serverID).oper,
			})) {
				openNewBuffer = true;
				target = msg.prefix.name;
			}
			// D-084 : l'echo de son message a un service ouvre sa conversation.
			// Le serveur ne l'envoie que si le mur a laisse passer (531 sinon).
			if (!chatHistoryBatch && echoVersService(msg, (n) => client.isMyNick(n))) {
				msg.echoService = true;
			}
			if (!openNewBuffer && !State.getBuffer(this.state, { server: serverID, name: target })) {
				target = SERVER_BUFFER;
			}

			return [target];
		case "JOIN":
			channel = msg.params[0];
			if (!client.isMyNick(msg.prefix.name)) {
				return [channel];
			}
			// D-062 : sa propre arrivee, en direct (« Tu as rejoint #salon »).
			// Celles de l'historique ne se rejouent pas.
			if (chatHistoryBatch) {
				return [];
			}
			msg.arriveeSoi = true;
			return [channel];
		case "PART":
			channel = msg.params[0];
			return [channel];
		case "KICK":
			channel = msg.params[0];
			// Notre propre expulsion ferme l'onglet (handleSelfKick) : pas de
			// ligne, qui le recreerait. L'historique, lui, la garde.
			if (!chatHistoryBatch && isSelfKick(msg.params[1], client.nick, client.cm)) {
				return [];
			}
			return [channel];
		case "QUIT":
			affectedBuffers = [];
			if (chatHistoryBatch) {
				affectedBuffers.push(chatHistoryBatch.params[0]);
			} else {
				this.state.buffers.forEach((buf) => {
					if (buf.server !== serverID) {
						return;
					}
					if (!buf.members.has(msg.prefix.name)) {
						return;
					}
					affectedBuffers.push(buf.name);
				});
			}
			return affectedBuffers;
		case "NICK":
			let newNick = msg.params[0];

			affectedBuffers = [];
			if (chatHistoryBatch) {
				affectedBuffers.push(chatHistoryBatch.params[0]);
			} else {
				this.state.buffers.forEach((buf) => {
					if (buf.server !== serverID) {
						return;
					}
					if (!buf.members.has(msg.prefix.name)) {
						return;
					}
					affectedBuffers.push(buf.name);
				});
				if (client.isMyNick(newNick)) {
					affectedBuffers.push(SERVER_BUFFER);
				}
			}
			return affectedBuffers;
		case "TOPIC":
			channel = msg.params[0];
			return [channel];
		case "INVITE":
			channel = msg.params[1];

			// TODO: find a more reliable way to do this
			let bufName = channel;
			if (!State.getBuffer(this.state, { server: serverID, name: channel })) {
				bufName = SERVER_BUFFER;
			}

			return [bufName];
		case irc.RPL_CHANNELMODEIS:
		case irc.RPL_CREATIONTIME:
			// D-068 : l'etat des reglages, lu par state.js (buf.modes), jamais
			// affiche dans le fil.
			return [];
		case irc.ERR_MLOCKRESTRICTED:
			// D-068 : refus du verrou de SalonSync, dans le salon vise et non
			// dans l'onglet serveur masque.
			channel = msg.params[1];
			if (!State.getBuffer(this.state, { server: serverID, name: channel })) {
				return [SERVER_BUFFER];
			}
			return [channel];
		case irc.RPL_QUIETLIST:
		case irc.RPL_ENDOFQUIETLIST:
			channel = msg.params[1];
			return [channel];
		case irc.RPL_INVITING:
			channel = msg.params[2];
			return [channel];
		case irc.RPL_MONONLINE:
		case irc.RPL_MONOFFLINE:
			let targets = msg.params[1].split(",");
			affectedBuffers = [];
			for (let target of targets) {
				let prefix = irc.parsePrefix(target);
				affectedBuffers.push(prefix.name);
			}
			return affectedBuffers;
		case irc.RPL_YOURHOST:
		case irc.RPL_MYINFO:
		case irc.RPL_ISUPPORT:
		case irc.RPL_ENDOFMOTD:
		case irc.ERR_NOMOTD:
		case irc.RPL_AWAY:
		case irc.RPL_NOTOPIC:
		case irc.RPL_TOPIC:
		case irc.RPL_TOPICWHOTIME:
		case irc.RPL_NAMREPLY:
		case irc.RPL_ENDOFNAMES:
		case irc.RPL_SASLSUCCESS:
		case irc.RPL_CHANNEL_URL:
		case "AWAY":
		case "SETNAME":
		case "CHGHOST":
		case "ACCOUNT":
		case "CAP":
		case "AUTHENTICATE":
		case "PING":
		case "PONG":
		case "BATCH":
		case "TAGMSG":
		case "CHATHISTORY":
		case "ACK":
		case "BOUNCER":
		case "MARKREAD":
		case "REDACT":
		case irc.RPL_BANLIST: // listes lues par fetchListe, masques bruts (D-056)
		case irc.RPL_ENDOFBANLIST:
		case irc.RPL_EXCEPTLIST: // D-068, lot C : jamais dans le fil
		case irc.RPL_ENDOFEXCEPTLIST:
		case irc.RPL_INVITELIST:
		case irc.RPL_ENDOFINVITELIST:
			// Ignore these
			return [];
		default:
			return [SERVER_BUFFER];
		}
	}

	handleMessage(serverID, msg) {
		let client = this.clients.get(serverID);

		if (irc.findBatchByType(msg, "chathistory")) {
			return; // Handled by the caller
		}

		let destBuffers = this.routeMessage(serverID, msg);

		this.setState((state) => State.handleMessage(state, msg, serverID, client));

		// Reponse a un envoi du menu « Réglages » : le refus s'y affiche
		let duMenu = this.labelsReglages.has(irc.getMessageLabel(msg));

		let target, channel;
		switch (msg.command) {
		case irc.RPL_WELCOME:
			this.fetchBacklog(serverID);
			break;
		case "MODE":
			// D-068, lot C : les listes du menu ouvert suivent les MODE recus
			if (client.isChannel(msg.params[0])) {
				this.suivreListes(serverID, client, msg);
			}
			break;
		case irc.RPL_CHANNELMODEIS:
			// D-068 : le menu attendait l'etat du salon
			if (this.state.reglages && this.state.reglages.server === serverID
				&& client.cm(this.state.reglages.name) === client.cm(msg.params[1])) {
				this.majReglages(serverID, this.state.reglages.name, () => ({ lu: true }));
			}
			break;
		case irc.ERR_MLOCKRESTRICTED: {
			// D-068 : une lettre verrouillee que le catalogue ignore, le
			// catalogue est en retard sur un LOCK ADD
			let manque = horsCatalogue(verrousCatalogue(msg.params[1]), msg.params[3]);
			if (manque) {
				console.error(`Verrou de ${msg.params[1]} absent du catalogue de l'API : ${manque}`);
			}
			break;
		}
		case irc.RPL_ENDOFMOTD:
		case irc.ERR_NOMOTD:
			// These messages are used to indicate the end of the ISUPPORT list

			// Conversations privees de la session ; les salons viennent du
			// compte, par l'autojoin (D-065), jamais de la memoire
			let join = [];
			for (let name of buffersToRestore(this.bufferStore.list(client.params), (n) => client.isChannel(n))) {
				this.createBuffer(serverID, name);
				this.whoUserBuffer(name, serverID);
			}

			// Auto-join channels given at connect-time
			let server = this.state.servers.get(serverID);
			let bouncerNetID = server.bouncerNetID;
			let bouncerNetwork = null;
			if (bouncerNetID) {
				bouncerNetwork = this.state.bouncerNetworks.get(bouncerNetID);
			}
			if (!bouncerNetwork || bouncerNetwork.state === "connected") {
				join = join.concat(client.params.autojoin);
				client.params.autojoin = [];
			}

			// Un message IRC est limite a 512 octets : au-dela, le serveur
			// tronque et le dernier salon de la ligne arrive coupe. On envoie
			// donc plusieurs JOIN en bornant la longueur de chaque lot.
			if (join.length > 0) {
				const MAX_JOIN_LEN = 380;
				let batch = [], len = 0;
				for (let chan of join) {
					if (batch.length > 0 && len + 1 + chan.length > MAX_JOIN_LEN) {
						this.joinSuivi(client, batch);
						batch = []; len = 0;
					}
					len += (batch.length > 0 ? 1 : 0) + chan.length;
					batch.push(chan);
				}
				if (batch.length > 0) {
					this.joinSuivi(client, batch);
				}
			}

			let serverHost = bouncerNetwork ? bouncerNetwork.host : "";
			if (this.autoOpenURL && serverHost === this.autoOpenURL.host) {
				let url = this.autoOpenURL;
				this.autoOpenURL = null;

				// Roundtrip to ensure we've seen any server-initiated JOIN
				// messages sent right after connection registration
				client.ping().then(() => this.openURL(url), () => {});
			} else if (this.initialRoute && serverHost === (this.initialRoute.host || "")) {
				this.suivreRouteInitiale(client);
			}
			break;
		case "JOIN":
			channel = msg.params[0];

			if (client.isMyNick(msg.prefix.name)) {
				this.syncBufferUnread(serverID, channel);
				oublierExpulsion(this.expulsionsAuto, cleSalon(serverID, channel, client.cm));
			}
			if (channel === this.switchToChannel) {
				this.switchBuffer({ server: serverID, name: channel });
				this.switchToChannel = null;
			} else if (client.isMyNick(msg.prefix.name) && !this.state.activeBuffer) {
				// Application autonome : aucun salon demande par URL, on
				// ouvre le premier salon restaure par le store.
				this.switchBuffer({ server: serverID, name: channel });
			} else if (client.isMyNick(msg.prefix.name)) {
				// Salon ouvert pour la premiere fois pendant une coupure : ses
				// details n'ont pas pu etre demandes
				let actif = State.getBuffer(this.state, { server: serverID, name: channel });
				if (actif && actif.id === this.state.activeBuffer && !actif.hasInitialWho) {
					this.whoChannelBuffer(channel, serverID);
				}
			}
			break;
		case "KICK":
			if (isSelfKick(msg.params[1], client.nick, client.cm)) {
				this.handleSelfKick(serverID, msg);
			}
			break;
		case "NOTICE":
			// D-059 : le membre rendu muet le voit aussi en banniere.
			if (client.isMyNick(msg.params[0]) && this.salonMutisme(serverID, msg)) {
				this.showError(msg.params[1]);
			}
			// D-068 : refus de restrict-channelmodes, une NOTICE du serveur qui
			// partirait dans l'onglet masque.
			if (!duMenu && client.isMyNick(msg.params[0]) && estServeur(msg.prefix && msg.prefix.name) && refusReglageReserve(msg.params[1])) {
				this.showError(refusReglageReserve(msg.params[1]));
			}
			break;
		case "BOUNCER":
			if (msg.params[0] !== "NETWORK") {
				break; // We're only interested in network updates
			}

			if (client.isupport.bouncerNetID()) {
				// This can happen if the user has specified a network to bind
				// to via other means, e.g. "<username>/<network>".
				break;
			}

			let id = msg.params[1];
			let attrs = null;
			if (msg.params[2] !== "*") {
				attrs = irc.parseTags(msg.params[2]);
			}

			let isNew = false;
			this.setState((state) => {
				if (!attrs) {
					return State.deleteBouncerNetwork(state, id);
				} else {
					isNew = !state.bouncerNetworks.has(id);
					return State.storeBouncerNetwork(state, id, attrs);
				}
			}, () => {
				if (!attrs) {
					let serverID = this.serverFromBouncerNetwork(id);
					if (serverID) {
						this.close({ server: serverID, name: SERVER_BUFFER });
					}
				} else if (isNew) {
					this.connect({
						...client.params,
						bouncerNetwork: id,
					});
				}

				if (attrs && attrs.state === "connected") {
					let serverID = this.serverFromBouncerNetwork(id);
					let client = this.clients.get(serverID);
					if (client && client.status === Client.Status.REGISTERED && client.params.autojoin && client.params.autojoin.length > 0) {
						client.send({
							command: "JOIN",
							params: [client.params.autojoin.join(",")],
						});
						client.params.autojoin = [];
					}
				}
			});
			break;
		case "BATCH":
			if (!msg.params[0].startsWith("-")) {
				break;
			}
			let name = msg.params[0].slice(1);
			let batch = client.batches.get(name);
			if (!batch || batch.type !== "soju.im/bouncer-networks") {
				break;
			}

			// We've received a BOUNCER NETWORK batch. If we have a URL to
			// auto-open and no existing network matches it, ask the user to
			// create a new network.
			if (this.autoOpenURL && this.autoOpenURL.host && !this.findBouncerNetIDByHost(this.autoOpenURL.host)) {
				this.openURL(this.autoOpenURL);
				this.autoOpenURL = null;
			}
			break;
		case "MARKREAD":
			target = msg.params[0];
			let bound = msg.params[1];
			if (bound === "*" || !bound.startsWith("timestamp=")) {
				break;
			}
			let readReceipt = { time: bound.replace("timestamp=", "") };
			let stored = this.bufferStore.get({ name: target, server: client.params });
			if (isReceiptBefore(readReceipt, getReceipt(stored, ReceiptType.READ))) {
				break;
			}
			this.notifier.fermerSiLu(tagConversation(target), (m) => isMessageBeforeReceipt(m, readReceipt));
			let unread;
			let closed = true;
			this.setBufferState({ server: serverID, name: target }, (buf) => {
				closed = false;

				// Re-compute unread status
				unread = Unread.NONE;
				for (let i = buf.messages.length - 1; i >= 0; i--) {
					let msg = buf.messages[i];
					if (msg.command !== "PRIVMSG" && msg.command !== "NOTICE") {
						continue;
					}
					if (isMessageBeforeReceipt(msg, readReceipt)) {
						break;
					}

					if (msg.isHighlight || client.isMyNick(buf.name)) {
						unread = Unread.HIGHLIGHT;
						break;
					}

					unread = Unread.MESSAGE;
				}

				let pourToi = compterPourToi(buf.messages, {
					prive: buf.type === BufferType.NICK,
					deMoi: (nom) => client.isMyNick(nom),
					dejaLu: (m) => isMessageBeforeReceipt(m, readReceipt),
				});
				return { unread, pourToi };
			}, () => {
				this.bufferStore.put({
					name: target,
					server: client.params,
					unread,
					closed,
					receipts: { [ReceiptType.READ]: readReceipt },
				});
				this.updateDocumentTitle();
			});
			break;
		default:
			// 696, 972 et 974 sont hors de la plage de irc.isError : sans ce
			// test, le refus partait dans l'onglet serveur masque, en silence.
			if (!duMenu && ((irc.isError(msg.command) && msg.command !== irc.ERR_NOMOTD) || isRefusal(msg.command))) {
				let description = msg.params[msg.params.length - 1];
				this.showError(this.refusBanAuto(serverID, msg) || translateError(msg.command, description));
			}
		}

		destBuffers.forEach((bufName) => {
			this.handleChatMessage(serverID, bufName, msg);
		});
	}

	/* JOIN de la connexion, suivi : un ACK seul trahit un shun (D-059). */
	joinSuivi(client, salons) {
		client.sendSuivi({ command: "JOIN", params: [salons.join(",")] }).catch((err) => {
			console.error("Suivi du JOIN impossible :", err);
		});
	}

	/* Salon d'une NOTICE de mutisme recue d'un de ses moderateurs, ou null. */
	/* Accueil d'un salon ou l'on est : { salon, texte } ou null (lib/accueil.js). */
	accueilDe(serverID, msg) {
		let client = this.clients.get(serverID);
		return lireAccueil(msg, {
			cm: (s) => client.cm(s),
			estMoi: (pseudo) => client.isMyNick(pseudo),
			salonRejoint: (nom) => {
				let buf = State.getBuffer(this.state, { server: serverID, name: nom });
				return buf && buf.type === BufferType.CHANNEL && buf.joined ? buf.name : null;
			},
		});
	}

	salonMutisme(serverID, msg) {
		if (!msg.prefix) {
			return null;
		}
		return salonDeNotice(msg.params[1], msg.prefix.name, (salon, pseudo) => {
			let buf = State.getBuffer(this.state, { server: serverID, name: salon });
			return buf && buf.members ? buf.members.get(pseudo) : undefined;
		});
	}

	// Expulse(e) d'un salon : on le quitte comme un « Partir », sans PART (le
	// serveur nous en a deja sortis). La selection du compte n'est jamais
	// touchee (D-065) : le salon revient a la prochaine ouverture.
	handleSelfKick(serverID, msg) {
		let client = this.clients.get(serverID);
		let channel = msg.params[0];

		let buf = State.getBuffer(this.state, { server: serverID, name: channel });
		if (buf) {
			if (this.state.activeBuffer === buf.id) {
				let channels = [];
				for (let b of this.state.buffers.values()) {
					if (b.server === serverID && b.type === BufferType.CHANNEL) {
						channels.push(b);
					}
				}
				let next = nextBuffer(channels, buf.id, client.cm);
				this.switchBuffer(next ?? { server: serverID });
			}
			this.setState((state) => {
				let buffers = new Map(state.buffers);
				buffers.delete(buf.id);
				return { buffers };
			});
		}

		this.bufferStore.put({ name: channel, server: client.params, closed: true });

		let motif = expulsionAuto(msg.prefix.name, msg.params[2]);
		if (motif) {
			noterExpulsion(this.expulsionsAuto, cleSalon(serverID, channel, client.cm), motif, Date.now());
		}

		this.showError(kickBanner(channel, msg.prefix.name, msg.params[2]));
	}

	// Refus 474 juste apres une expulsion automatique d'AuraBot dans ce
	// salon : le ban automatique, sa duree et son motif (D-062). Sinon null,
	// et le texte ordinaire s'applique.
	refusBanAuto(serverID, msg) {
		if (!msg || msg.command !== irc.ERR_BANNEDFROMCHAN || !msg.params || !msg.params[1]) {
			return null;
		}
		let client = this.clients.get(serverID);
		if (!client) {
			return null;
		}
		let salon = msg.params[1];
		return refusApresExpulsion(this.expulsionsAuto, cleSalon(serverID, salon, client.cm), salon, Date.now());
	}

	async fetchBacklog(serverID) {
		let client = this.clients.get(serverID);
		if (!client.caps.enabled.has("draft/chathistory")) {
			return;
		}
		if (client.caps.enabled.has("soju.im/bouncer-networks") && !client.params.bouncerNetwork) {
			return;
		}

		let lastReceipt = getLatestReceipt(this.bufferStore, client.params, ReceiptType.DELIVERED);
		if (!lastReceipt) {
			return;
		}

		let now = irc.formatDate(new Date());
		let targets;
		try {
			targets = await client.fetchHistoryTargets(now, lastReceipt.time);
		} catch (err) {
			console.error("Historique manque indisponible :", err);
			return;
		}
		targets.forEach(async (target) => {
			let from = lastReceipt;
			let to = { time: now };

			// Maybe we've just received a READ update from the
			// server, avoid over-fetching history
			let stored = this.bufferStore.get({ name: target.name, server: client.params });
			let readReceipt = getReceipt(stored, ReceiptType.READ);
			if (isReceiptBefore(from, readReceipt)) {
				from = readReceipt;
			}

			// If we already have messages stored for the target,
			// fetch all messages we've missed
			let buf = State.getBuffer(this.state, { server: serverID, name: target.name });
			if (buf && buf.messages.length > 0) {
				let lastMsg = buf.messages[buf.messages.length - 1];
				from = receiptFromMessage(lastMsg);
			}

			// Query read marker if this is a user (ie, we haven't received
			// the read marker as part of a JOIN burst)
			if (client.supportsReadMarker() && client.isNick(target.name)) {
				client.fetchReadMarker(target.name);
			}

			let result;
			try {
				result = await client.fetchHistoryBetween(target.name, from, to, CHATHISTORY_MAX_SIZE);
			} catch (err) {
				console.error("Failed to fetch backlog for '" + target.name + "': ", err);
				if (client.status !== Client.Status.REGISTERED) {
					return; // coupure : la banniere la dit deja
				}
				this.showError("Impossible de récupérer l'historique de " + target.name);
				return;
			}

			for (let msg of result.messages) {
				let destBuffers = this.routeMessage(serverID, msg);
				for (let bufName of destBuffers) {
					this.handleChatMessage(serverID, bufName, msg);
				}
			}
		});
	}

	handleChannelClick(event) {
		let handled = this.openURL(event.target.href);
		if (handled) {
			event.preventDefault();
		}
	}

	findBouncerNetIDByHost(host) {
		for (let [id, bouncerNetwork] of this.state.bouncerNetworks) {
			if (bouncerNetwork.host === host) {
				return id;
			}
		}
		return null;
	}

	openURL(url) {
		if (typeof url === "string") {
			url = irc.parseURL(url);
		}
		if (!url) {
			return false;
		}

		let { host, port } = splitHostPort(url.host);

		let serverID;
		if (!url.host) {
			serverID = State.getActiveServerID(this.state);
		} else {
			let bouncerNetID = this.findBouncerNetIDByHost(host);
			if (!bouncerNetID) {
				// Open dialog to create network if bouncer
				let client = this.clients.values().next().value;
				if (!client || !client.caps.enabled.has("soju.im/bouncer-networks")) {
					return false;
				}

				let params = { host };
				if (typeof port === "number") {
					params.port = port;
				}
				this.openDialog("network", { params, autojoin: url.entity });
				return true;
			}

			for (let [id, server] of this.state.servers) {
				if (server.bouncerNetID === bouncerNetID) {
					serverID = id;
					break;
				}
			}
		}
		if (!serverID) {
			return false;
		}

		let buf = State.getBuffer(this.state, { server: serverID, name: url.entity || SERVER_BUFFER });
		if (buf) {
			this.switchBuffer(buf.id);
		} else {
			this.openDialog("join", { server: serverID, channel: url.entity });
		}
		return true;
	}

	handleNickClick(nick, event) {
		if (!event) {
			this.open(nick);
			return;
		}
		this.ouvrirFiche(nick, { x: event.clientX, y: event.clientY, centered: false });
	}

	/* La fiche d'un pseudo (D-066, point 8) : au point du clic, ou centree. */
	ouvrirFiche(nick, position) {
		this.setState({
			nickMenu: { nick, ...position, muet: null, erreur: false },
			whois: null,
		});
		this.fetchMuet(nick);
		this.chargerWhois(nick);
		this.chargerFiche(nick).catch(() => {
			this.setState((state) => {
				if (!state.nickMenu || state.nickMenu.nick !== nick) {
					return null;
				}
				return { nickMenu: { ...state.nickMenu, erreur: true } };
			});
		});
	}

	/*
	 * La fiche lue a l'API, gardee cinq minutes (lib/fiche.js), puis rangee
	 * dans l'etat pour la fiche ouverte et les avatars de la barre.
	 */
	chargerFiche(nick) {
		let promesse = this.cacheFiches.charger(nick).then((reponse) => {
			this.setState((state) => {
				let fiches = new Map(state.fiches);
				fiches.set(nick.toLowerCase(), reponse);
				return { fiches };
			});
			return reponse;
		});
		promesse.catch((err) => {
			console.error("Fiche indisponible :", err);
		});
		return promesse;
	}

	/* « Rendre muet » ou « Rendre la parole » : d'apres la liste des bans. */
	fetchMuet(nick) {
		let buf = this.state.buffers.get(this.state.activeBuffer);
		let client = buf ? this.clients.get(buf.server) : null;
		if (!client || buf.type !== BufferType.CHANNEL || !buf.members || !peutRendreMuet(buf.members.get(client.nick))) {
			return;
		}
		client.fetchBanList(buf.name).then((masques) => {
			this.setState((state) => {
				if (!state.nickMenu || state.nickMenu.nick !== nick || state.activeBuffer !== buf.id) {
					return null;
				}
				return { nickMenu: { ...state.nickMenu, muet: estMuet(masques, nick, client.cm) } };
			});
		}).catch((err) => {
			console.error("Liste des bans indisponible :", err);
		});
	}

	closeNickMenu() {
		this.setState({ nickMenu: null });
	}

	/* /whois : la fiche, centree, avec le WHOIS. */
	openWhois(nick) {
		this.ouvrirFiche(nick, { x: 0, y: 0, centered: true });
	}

	/*
	 * Le WHOIS de la fiche, demande a son ouverture, pour tout le monde
	 * (point 8 revise le 7 novembre). Le serveur decide de ce qu'il rend :
	 * aucun filtre ici.
	 */
	chargerWhois(nick) {
		let buf = this.state.buffers.get(this.state.activeBuffer);
		let client = buf ? this.clients.get(buf.server) : null;
		if (!client) {
			this.setState({ whois: { nick, loading: false, data: null, error: true } });
			return;
		}
		this.setState({ whois: { nick, loading: true, data: null, error: false } });
		let range = (maj) => this.setState((state) => {
			if (!state.whois || state.whois.nick !== nick) {
				return null;
			}
			return { whois: { ...state.whois, loading: false, ...maj } };
		});
		client.whois(nick).then((data) => range({ data }), () => range({ error: true }));
	}

	/*
	 * Un salon du WHOIS de la fiche : l'ouvrir si j'y suis deja, sinon le
	 * rejoindre comme par /join (D-065 : la selection suit, et un salon
	 * jamais retenu comme #addictions n'y entre pas). La fiche se ferme.
	 */
	allerSurSalon(nom) {
		let buf = this.state.buffers.get(this.state.activeBuffer);
		this.closeNickMenu();
		if (!buf) {
			return;
		}
		let salon = State.getBuffer(this.state, { server: buf.server, name: nom });
		if (salon && salon.joined) {
			this.switchBuffer(salon.id);
			return;
		}
		this.rejoindre(nom, buf.server);
	}

	openChannelList() {
		let buf = this.state.buffers.get(this.state.activeBuffer);
		let client = buf ? this.clients.get(buf.server) : null;
		if (!client) {
			this.setState({ chanList: { loading: false, channels: [] } });
			return;
		}
		if (!this.tenter(() => client.send({ command: "LIST", params: [] }))) {
			return;
		}
		this.setState({ chanList: { loading: true, channels: [] } });

		let collected = [];
		let handler = (event) => {
			let msg = event.detail.message;
			if (msg.command === irc.RPL_LIST) {
				collected.push({
					name: msg.params[1],
					users: parseInt(msg.params[2], 10) || 0,
					topic: msg.params[3] || "",
				});
			} else if (msg.command === irc.RPL_LISTEND) {
				client.removeEventListener("message", handler);
				this.setState({ chanList: { loading: false, channels: collected } });
			}
		};
		client.addEventListener("message", handler);

		/* Filet : si le serveur ne renvoie jamais la fin de liste. */
		setTimeout(() => {
			client.removeEventListener("message", handler);
			this.setState((state) => {
				if (!state.chanList || !state.chanList.loading) {
					return {};
				}
				return { chanList: { loading: false, channels: collected } };
			});
		}, 8000);
	}

	closeChannelList() {
		this.setState({ chanList: null });
	}

	handleChannelListJoin(name) {
		this.rejoindre(name);
		this.setState({ chanList: null });
	}

	/*
	 * Le salon du menu « Réglages », le client, le rang de la personne et
	 * les verrous (catalogue ∪ 742), ou null si le menu est ferme, le salon
	 * quitte ou le rang perdu.
	 */
	contexteReglages(state = this.state) {
		let r = state.reglages;
		if (!r) {
			return null;
		}
		let buf = State.getBuffer(state, { server: r.server, name: r.name });
		let client = this.clients.get(r.server);
		if (!buf || !client || !buf.members) {
			return null;
		}
		let rang = rangSalon(buf.members.get(client.nick));
		if (!rang) {
			return null;
		}
		return { buf, client, rang, verrous: verrousSalon(verrousCatalogue(buf.name), buf.verrous) };
	}

	toggleReglages() {
		if (this.state.reglages) {
			this.fermerReglages();
			return;
		}
		let buf = this.state.buffers.get(this.state.activeBuffer);
		if (!buf || buf.type !== BufferType.CHANNEL) {
			return;
		}
		let client = this.clients.get(buf.server);
		if (!client || !buf.members || !rangSalon(buf.members.get(client.nick))) {
			return;
		}
		// listes : lettre -> null (en lecture), [entrees] ou « erreur » ; une
		// lettre absente n'a pas encore ete demandee (lot C)
		this.setState({ reglages: { server: buf.server, name: buf.name, lu: false, envois: {}, refus: {}, noteSujet: null, listes: {} } });
		// Lecture a l'ouverture : 324 (modes) et 329 (creation), lus par
		// state.js ; le menu attend le 324
		try {
			client.send({ command: "MODE", params: [buf.name] });
		} catch (err) {
			this.showError(err);
		}
	}

	fermerReglages() {
		this.setState({ reglages: null });
	}

	/* Fusionne `maj(reglages)` dans le menu, s'il est encore ouvert sur ce salon. */
	majReglages(server, name, maj) {
		this.setState((state) => {
			let r = state.reglages;
			if (!r || r.server !== server || r.name !== name) {
				return null;
			}
			return { reglages: { ...r, ...maj(r) } };
		});
	}

	/* Un geste = un MODE suivi ; l'interrupteur suit l'echo (buf.modes). */
	basculerReglage(lettre) {
		let ctx = this.contexteReglages();
		if (!ctx) {
			return;
		}
		let { buf, client, rang, verrous } = ctx;
		let msg = envoiMode(buf.name, lettre, buf.modes, verrous, rang);
		if (!msg || this.state.reglages.envois[lettre]) {
			return;
		}
		let { server, name } = buf;
		this.majReglages(server, name, (r) => ({
			envois: { ...r.envois, [lettre]: true },
			refus: { ...r.refus, [lettre]: null },
		}));
		let fin = (issue) => this.majReglages(server, name, (r) => ({
			envois: { ...r.envois, [lettre]: false },
			refus: { ...r.refus, [lettre]: issue.refus || null },
		}));
		let envoi;
		try {
			envoi = client.sendLabeled(msg, this.labelsReglages);
		} catch (err) {
			fin({ refus: displayError(err) });
			return;
		}
		envoi.then((resultat) => fin(issueEnvoi(resultat)));
	}

	/*
	 * TOPIC suivi. Si SalonSync remet le sujet dans les 2 s (KEEPTOPIC, sujet
	 * regle par l'equipe), le menu le dit.
	 */
	envoyerSujet(texte) {
		let ctx = this.contexteReglages();
		if (!ctx || this.state.reglages.envois.sujet) {
			return;
		}
		let { buf, client } = ctx;
		let sujet = sujetAEnvoyer(texte);
		if (octets(sujet) > client.isupport.topicLen()) {
			return;
		}
		let { server, name } = buf;
		this.majReglages(server, name, (r) => ({
			envois: { ...r.envois, sujet: true },
			refus: { ...r.refus, sujet: null },
			noteSujet: null,
		}));
		let fin = (issue) => this.majReglages(server, name, (r) => ({
			envois: { ...r.envois, sujet: false },
			refus: { ...r.refus, sujet: issue.refus || null },
		}));
		let envoi;
		try {
			envoi = client.sendLabeled({ command: "TOPIC", params: [name, sujet] }, this.labelsReglages);
		} catch (err) {
			fin({ refus: displayError(err) });
			return;
		}
		envoi.then((resultat) => {
			let issue = issueEnvoi(resultat);
			fin(issue);
			if (!issue.echo) {
				return;
			}
			guetter(client, (m) => rebondSujet(m, name, client.cm), DELAI_REBOND).then((vu) => {
				if (vu) {
					this.majReglages(server, name, () => ({ noteSujet: REBOND_SUJET }));
				}
			});
		});
	}

	/*
	 * SECUREOPS : SalonSync retire un statut donne a quelqu'un qui n'est pas
	 * sur la liste d'acces du salon. Guette pendant 2 s apres l'envoi.
	 */
	guetterSecureops(client, salon, nick, lettres) {
		guetter(client, (m) => {
			if (m.command !== "MODE") {
				return false;
			}
			let changements = [];
			irc.forEachChannelModeUpdate(m, client.isupport, (mode, add, arg) => {
				changements.push({ mode, add, arg });
			});
			return rebondStatut(m, changements, salon, nick, lettres, client.cm);
		}, DELAI_REBOND).then((vu) => {
			if (vu) {
				this.showError(REBOND_STATUT);
			}
		});
	}

	handleNickMenuAction(action, nick) {
		let buf = this.state.buffers.get(this.state.activeBuffer);

		if (action === "query") {
			this.open(nick);
			return;
		}
		if (action === "mention") {
			let input = document.querySelector("#composer input[type=\"text\"]");
			if (input) {
				let sep = input.value && !input.value.endsWith(" ") ? " " : "";
				input.value = input.value + sep + nick + ": ";
				input.focus();
				input.dispatchEvent(new Event("input", { bubbles: true }));
			}
			return;
		}

		/* Actions de salon : necessitent un salon actif. */
		if (!buf || buf.type !== BufferType.CHANNEL) {
			return;
		}
		let client = this.clients.get(buf.server);
		if (!client) {
			return;
		}

		// D-058, D-059 : expulser, bannir ou rendre muet demande un motif,
		// que le membre verra.
		if (demandeMotif(action)) {
			this.openDialog("motif", { action, nick, channel: buf.name, server: buf.server });
			return;
		}

		this.tenter(() => {
			switch (action) {
			case "voice":
				client.send({ command: "MODE", params: [buf.name, "+v", nick] });
				break;
			case "devoice":
				client.send({ command: "MODE", params: [buf.name, "-v", nick] });
				break;
			case "op":
				client.send({ command: "MODE", params: [buf.name, "+o", nick] });
				this.guetterSecureops(client, buf.name, nick, "oh");
				break;
			case "deop":
				client.send({ command: "MODE", params: [buf.name, "-o", nick] });
				break;
			case "unmute":
				for (let msg of commandesParole(buf.name, nick)) {
					client.send(msg);
				}
				break;
			}
		});
	}

	handleMotifSubmit(motif, duree) {
		let { action, nick, channel, server } = this.state.dialogData;
		let client = this.clients.get(server);
		let buf = State.getBuffer(this.state, { server, name: channel });
		let cible = buf && buf.members ? buf.members.get(nick) : undefined;
		// D-068 : le ban vise le compte ; a defaut de le connaitre, le pseudo,
		// qui est celui du compte (D-033)
		let srv = this.state.servers.get(server);
		let personne = srv && srv.users ? srv.users.get(nick) : null;
		let compte = personne && personne.account ? personne.account : nick;
		let msgs = commandesSanction(action, channel, nick, motif, cible, { duree, compte });
		if (!client || !msgs) {
			return;
		}
		let parti = this.tenter(() => {
			for (let msg of msgs) {
				client.send(msg);
			}
		});
		// Rien n'est parti : la fenetre reste, avec le motif deja ecrit
		if (parti) {
			this.dismissDialog();
		}
	}

	/*
	 * WHO d'une conversation ou d'un salon : details demandes en fond. Pendant
	 * une coupure, rien : ils le sont au retour (RPL_ENDOFMOTD pour une
	 * conversation, JOIN pour un salon). Une coupure en cours de route les
	 * rejette, la banniere la dit deja.
	 */
	whoUserBuffer(target, serverID) {
		let client = this.clients.get(serverID);
		if (client.status !== Client.Status.REGISTERED) {
			return;
		}

		client.who(target, {
			fields: ["flags", "hostname", "nick", "realname", "username", "account"],
		}).catch(() => {});
		client.monitor(target);

		if (client.supportsReadMarker()) {
			client.fetchReadMarker(target);
		}
	}

	async whoChannelBuffer(target, serverID) {
		let client = this.clients.get(serverID);
		if (client.status !== Client.Status.REGISTERED) {
			return;
		}

		// Prevent multiple WHO commands for the same channel in parallel
		this.setBufferState({ name: target, server: serverID }, { hasInitialWho: true });

		let hasInitialWho = false;
		try {
			await client.who(target, {
				fields: ["flags", "hostname", "nick", "realname", "username", "account"],
			});
			hasInitialWho = true;
		} catch (err) {
			console.error("Details du salon indisponibles :", err);
		}
		this.setBufferState({ name: target, server: serverID }, { hasInitialWho });
	}

	open(target, serverID, password) {
		if (!serverID) {
			serverID = State.getActiveServerID(this.state);
		}

		let client = this.clients.get(serverID);
		if (client.isServer(target)) {
			this.switchBuffer({ server: serverID });
		} else if (client.isChannel(target)) {
			this.switchToChannel = target;
			return client.join(target, password).catch((err) => {
				this.showError((err && this.refusBanAuto(serverID, err.msg)) || err);
			});
		} else {
			this.whoUserBuffer(target, serverID);
			this.createBuffer(serverID, target);
			this.switchBuffer({ server: serverID, name: target });
		}
	}

	// D-065 : rejoindre par un geste (/join, panneau « Salons », fenetre
	// « Rejoindre », invitation). Une fois le JOIN accepte, le salon entre
	// dans la selection du compte ; un refus (474…) ne la change pas.
	rejoindre(target, serverID, password) {
		let promesse = this.open(target, serverID, password);
		if (promesse) {
			promesse.then((ok) => {
				if (ok) {
					this.selection.ajouter(target);
				}
			});
		}
	}

	// /part [salon] : comme « Partir » sur l'onglet du salon.
	partir(nom) {
		let actif = this.state.buffers.get(this.state.activeBuffer);
		if (!actif) {
			throw new Error("Aucun salon ouvert");
		}
		let buf = nom ? State.getBuffer(this.state, { server: actif.server, name: nom }) : actif;
		if (!buf || buf.type !== BufferType.CHANNEL) {
			throw new Error(nom ? "Tu n'es pas dans " + nom : "Ouvre le salon à quitter, ou indique son nom");
		}
		this.close(buf.id);
	}

	close(id) {
		let buf = State.getBuffer(this.state, id);
		if (!buf) {
			return;
		}

		let client = this.clients.get(buf.server);
		switch (buf.type) {
		case BufferType.SERVER:
			this.setState((state) => {
				let buffers = new Map(state.buffers);
				for (let [id, b] of state.buffers) {
					if (b.server === buf.server) {
						buffers.delete(id);
					}
				}

				let activeBuffer = state.activeBuffer;
				if (activeBuffer && state.buffers.get(activeBuffer).server === buf.server) {
					if (buffers.size > 0) {
						activeBuffer = buffers.keys().next().value;
					} else {
						activeBuffer = null;
					}
				}

				return { buffers, activeBuffer };
			});

			let disconnectAll = client && !client.params.bouncerNetwork && client.caps.enabled.has("soju.im/bouncer-networks");
			let isFirstServer = this.state.servers.keys().next().value === buf.server;

			this.disconnect(buf.server);

			this.setState((state) => {
				let servers = new Map(state.servers);
				servers.delete(buf.server);

				let connectForm = state.connectForm;
				if (servers.size === 0) {
					connectForm = true;
				}

				return { servers, connectForm };
			});

			if (disconnectAll) {
				for (let serverID of this.clients.keys()) {
					this.close({ server: serverID, name: SERVER_BUFFER });
				}
				this.bufferStore.clear();
			} else {
				this.bufferStore.clear(client.params);
			}

			// TODO: only clear autoconnect if this server is stored there
			if (isFirstServer) {
				store.autoconnect.put(null);
			}
			break;
		case BufferType.CHANNEL:
			if (buf.joined) {
				client.send({ command: "PART", params: [buf.name] });
			}
			// « Partir » est un choix : le salon sort de la selection du
			// compte (D-065). Une expulsion ne passe pas par ici. Pendant une
			// coupure, il sort aussi de ce que la reconnexion rejoindra.
			this.selection.retirer(buf.name);
			client.params.autojoin = client.params.autojoin.filter((nom) => client.cm(nom) !== client.cm(buf.name));
			// fallthrough
		case BufferType.NICK:
			if (this.state.activeBuffer === buf.id) {
				let fallback = null;
				for (let b of this.state.buffers.values()) {
					if (b.id !== buf.id && b.type === BufferType.CHANNEL) {
						fallback = b.id;
						break;
					}
				}
				this.switchBuffer(fallback ?? { name: SERVER_BUFFER });
			}
			this.setState((state) => {
				let buffers = new Map(state.buffers);
				buffers.delete(buf.id);
				return { buffers };
			});

			client.unmonitor(buf.name);

			this.bufferStore.put({
				name: buf.name,
				server: client.params,
				closed: true,
			});
			break;
		}
	}

	disconnectAll() {
		this.close(this.state.buffers.keys().next().value);
	}

	/* Rend false si la commande n'est pas partie (coupure) : la saisie la garde. */
	executeCommand(s) {
		let parts = s.split(" ");
		let name = parts[0].toLowerCase().slice(1);
		let args = parts.slice(1);

		let cmd = commands.get(name);
		if (!cmd) {
			this.showError(`Commande inconnue : /${name} — tape /aide pour la liste des commandes`);
			return true;
		}

		try {
			cmd.execute(this, args);
		} catch (error) {
			console.error(`Failed to execute command "${name}":`, error);
			this.showError(error);
			return error.message !== ENVOI_IMPOSSIBLE;
		}
		return true;
	}

	privmsg(target, text) {
		if (target === SERVER_BUFFER) {
			this.showError("Ouvre un salon pour envoyer un message");
			return;
		}

		let serverID = State.getActiveServerID(this.state);
		let client = this.clients.get(serverID);

		let msg = { command: "PRIVMSG", params: [target, text] };

		if (!client.caps.enabled.has("echo-message")) {
			client.send(msg);
			msg.prefix = { name: client.nick };
			this.handleChatMessage(serverID, target, msg);
			return;
		}

		// D-059 : envoi suivi. L'echo affiche le message comme avant ; un
		// shun ne renvoie qu'un ACK, et le message est alors marque non
		// transmis au lieu de disparaitre.
		client.sendSuivi(msg).then((decision) => {
			if (decision !== "shun") {
				return;
			}
			let nonTransmis = {
				...msg,
				prefix: { name: client.nick },
				tags: { time: new Date().toISOString() },
				nonTransmis: true,
			};
			this.handleChatMessage(serverID, target, nonTransmis);
		}).catch((err) => {
			console.error("Suivi du message impossible :", err);
		});
	}

	/* Rend false si le message n'est pas parti : la saisie le garde. */
	handleComposerSubmit(text) {
		if (!text) {
			return true;
		}

		if (text.startsWith("//")) {
			text = text.slice(1);
		} else if (text.startsWith("/")) {
			return this.executeCommand(text);
		}

		let buf = this.state.buffers.get(this.state.activeBuffer);
		if (!buf) {
			return true;
		}

		return this.tenter(() => this.privmsg(buf.name, text));
	}

	handleBufferListClick(id) {
		this.switchBuffer(id);
		this.closeBufferList();
	}

	handleBufferListClose(id) {
		this.close(id);
		this.closeBufferList();
	}

	toggleBufferList() {
		this.setState((state) => {
			let openPanels = {
				...state.openPanels,
				bufferList: !state.openPanels.bufferList,
			};
			return { openPanels };
		});
	}

	closeDrawers() {
		this.setState((state) => ({
			openPanels: { ...state.openPanels, bufferList: false, memberList: false },
		}));
	}

	handlePopState() {
		/* Le bouton retour ferme un tiroir avant de naviguer. */
		if (this.state.openPanels.bufferList || this.state.openPanels.memberList) {
			this.closeDrawers();
			window.history.pushState(null, "");
		}
	}

	toggleMemberList() {
		this.setState((state) => {
			let openPanels = {
				...state.openPanels,
				memberList: !state.openPanels.memberList,
			};
			return { openPanels };
		});
	}

	closeBufferList() {
		this.setState((state) => {
			let openPanels = {
				...state.openPanels,
				bufferList: false,
			};
			return { openPanels };
		});
	}

	closeMemberList() {
		this.setState((state) => {
			let openPanels = {
				...state.openPanels,
				memberList: false,
			};
			return { openPanels };
		});
	}

	handleJoinClick(buf) {
		switch (buf.type) {
		case BufferType.SERVER:
			this.openDialog("join", { server: buf.server });
			break;
		case BufferType.CHANNEL:
			this.rejoindre(buf.name, buf.server);
			break;
		}
	}

	handleJoinSubmit(data) {
		this.rejoindre(data.channel, this.state.dialogData.server);
		this.dismissDialog();
	}

	autocomplete(prefix) {
		function fromList(l, prefix) {
			prefix = prefix.toLowerCase();
			let repl = [];
			for (let item of l) {
				if (item.toLowerCase().startsWith(prefix)) {
					repl.push(item);
				}
			}
			return repl;
		}

		if (prefix.startsWith("/")) {
			let repl = fromList([...commands.keys()], prefix.slice(1));
			return repl.map((cmd) => "/" + cmd);
		}

		// TODO: consider using the CHANTYPES ISUPPORT token here
		if (prefix.startsWith("#")) {
			let chanNames = [];
			for (const buf of this.state.buffers.values()) {
				if (buf.name.startsWith("#")) {
					chanNames.push(buf.name);
				}
			}
			return fromList(chanNames, prefix);
		}

		let buf = this.state.buffers.get(this.state.activeBuffer);
		if (!buf || !buf.members) {
			return [];
		}
		return fromList(buf.members.keys(), prefix);
	}

	openHelp() {
		this.openDialog("help");
	}

	async handleBufferScrollTop() {
		let buf = this.state.buffers.get(this.state.activeBuffer);
		if (!buf || buf.type === BufferType.SERVER) {
			return;
		}

		let client = this.clients.get(buf.server);

		if (!client || !client.caps.enabled.has("draft/chathistory") || !client.caps.enabled.has("server-time")) {
			return;
		}
		if (this.endOfHistory.get(buf.id)) {
			return;
		}

		let before;
		if (buf.messages.length > 0) {
			before = buf.messages[0].tags["time"];
		} else {
			before = irc.formatDate(new Date());
		}

		// Avoids sending multiple CHATHISTORY commands in parallel
		this.endOfHistory.set(buf.id, true);

		let limit = 100;
		if (client.caps.enabled.has("draft/event-playback")) {
			limit = 200;
		}

		let result;
		try {
			result = await client.fetchHistoryBefore(buf.name, before, limit);
		} catch (err) {
			// Coupure : a redemander au prochain defilement
			console.error("Historique indisponible :", err);
			this.endOfHistory.set(buf.id, false);
			return;
		}
		this.endOfHistory.set(buf.id, !result.more);

		if (result.messages.length > 0) {
			let msg = result.messages[result.messages.length - 1];
			let receipts = { [ReceiptType.DELIVERED]: receiptFromMessage(msg) };
			if (this.state.activeBuffer === buf.id) {
				receipts[ReceiptType.READ] = receiptFromMessage(msg);
			}
			let stored = {
				name: buf.name,
				server: client.params,
				receipts,
			};
			if (this.bufferStore.put(stored)) {
				this.sendReadReceipt(client, stored);
			}
			this.setBufferState(buf, ({ prevReadReceipt }) => {
				if (!isMessageBeforeReceipt(msg, prevReadReceipt)) {
					prevReadReceipt = receiptFromMessage(msg);
				}
				return { prevReadReceipt };
			});
		}

		for (let msg of result.messages) {
			this.prepareChatMessage(buf.server, msg);
			let destBuffers = this.routeMessage(buf.server, msg);
			for (let bufName of destBuffers) {
				let bufID = { server: buf.server, name: bufName };
				this.setState((state) => State.addMessage(state, msg, bufID));
			}
		}
	}

	openDialog(name, data) {
		this.setState({ dialog: name, dialogData: data });
	}

	dismissDialog() {
		this.setState({ dialog: null, dialogData: null });
	}

	setDialogLoading(promise) {
		const setLoading = (loading) => {
			this.setState((state) => {
				return { dialogData: { ...state.dialogData, loading } };
			});
		};

		setLoading(true);
		promise.finally(() => setLoading(false));
	}

	handleAuthClick(serverID) {
		let client = this.clients.get(serverID);
		this.openDialog("auth", { username: client.nick });
	}

	handleAuthSubmit(username, password) {
		let serverID = State.getActiveServerID(this.state);
		let client = this.clients.get(serverID);
		let promise = client.authenticate("PLAIN", { username, password }).then(() => {
			this.dismissDialog();

			let firstClient = this.clients.values().next().value;
			if (client !== firstClient) {
				return;
			}

			let autoconnect = store.autoconnect.load();
			if (!autoconnect) {
				return;
			}

			console.log("Saving SASL PLAIN credentials");
			autoconnect = {
				...autoconnect,
				saslPlain: { username, password },
			};
			store.autoconnect.put(autoconnect);
		});
		this.setDialogLoading(promise);
	}

	handleRegisterClick(serverID) {
		let client = this.clients.get(serverID);
		let emailRequired = client.checkAccountRegistrationCap("email-required");
		this.openDialog("register", { emailRequired });
	}

	handleRegisterSubmit(email, password) {
		let serverID = State.getActiveServerID(this.state);
		let client = this.clients.get(serverID);
		// TODO: show registration status (pending/error) in dialog
		let promise = client.registerAccount(email, password).then((data) => {
			this.dismissDialog();

			if (data.verificationRequired) {
				this.handleVerifyClick(data.account, data.message);
			}

			let firstClient = this.clients.values().next().value;
			if (client !== firstClient) {
				return;
			}

			let autoconnect = store.autoconnect.load();
			if (!autoconnect) {
				return;
			}

			console.log("Saving account registration credentials");
			autoconnect = {
				...autoconnect,
				saslPlain: { username: data.account, password },
			};
			store.autoconnect.put(autoconnect);
		});
		this.setDialogLoading(promise);
	}

	handleVerifyClick(account, message) {
		this.openDialog("verify", { account, message });
	}

	handleVerifySubmit(code) {
		let serverID = State.getActiveServerID(this.state);
		let client = this.clients.get(serverID);
		// TODO: display verification status (pending/error) in dialog
		let promise = client.verifyAccount(this.state.dialogData.account, code).then(() => {
			this.dismissDialog();
		});
		this.setDialogLoading(promise);
	}

	handleAddNetworkClick() {
		this.openDialog("network");
	}

	handleManageNetworkClick(serverID) {
		let server = this.state.servers.get(serverID);
		let bouncerNetID = server.bouncerNetID;
		let bouncerNetwork = this.state.bouncerNetworks.get(bouncerNetID);
		this.openDialog("network", {
			id: bouncerNetID,
			params: bouncerNetwork,
		});
	}

	async handleNetworkSubmit(attrs, autojoin) {
		let client = this.clients.values().next().value;

		this.dismissDialog();

		if (this.state.dialogData && this.state.dialogData.id) {
			if (Object.keys(attrs).length === 0) {
				return;
			}

			client.send({
				command: "BOUNCER",
				params: ["CHANGENETWORK", this.state.dialogData.id, irc.formatTags(attrs)],
			});
		} else {
			attrs = { ...attrs, tls: "1" };
			let id = await client.createBouncerNetwork(attrs);
			if (!autojoin) {
				return;
			}

			// By this point, bouncer-networks-notify should've advertised
			// the new network
			let serverID = this.serverFromBouncerNetwork(id);
			let newClient = this.clients.get(serverID);
			newClient.params.autojoin = [autojoin];

			this.switchToChannel = autojoin;
		}
	}

	handleNetworkRemove() {
		let client = this.clients.values().next().value;

		client.send({
			command: "BOUNCER",
			params: ["DELNETWORK", this.state.dialogData.id],
		});

		this.dismissDialog();
	}

	handleOpenSettingsClick() {
		let showProtocolHandler = false;
		for (let [_id, client] of this.clients) {
			if (client.caps.enabled.has("soju.im/bouncer-networks")) {
				showProtocolHandler = true;
				break;
			}
		}

		this.openDialog("settings", { showProtocolHandler });
	}

	handleSettingsChange(settings) {
		store.settings.put(settings);
		this.setState({ settings: reglagesEffectifs(settings, null) });
	}

	handleSettingsDisconnect() {
		this.dismissDialog();
		this.disconnectAll();
	}

	handleSwitchSubmit(buf) {
		this.dismissDialog();
		if (buf) {
			this.switchBuffer(buf);
		}
	}

	handleWindowFocus() {
		this.handleVisibilite();
		if (this.state.activeBuffer) {
			// TODO: only do this if scrolled at the bottom
			this.markBufferAsRead(this.state.activeBuffer);
		}

		// When the user focuses gamja, send a PING to make sure we detect any
		// network errors ASAP

		let now = new Date();
		if (this.lastFocusPingDate && now.getTime() - this.lastFocusPingDate.getTime() < 15 * 1000) {
			return;
		}
		this.lastFocusPingDate = now;

		for (let client of this.clients.values()) {
			if (client.status === Client.Status.REGISTERED) {
				client.send({ command: "PING", params: ["gamja"] });
			}
		}
	}

	/*
	 * Le salon demande par l'adresse a l'ouverture de la page. Un aller-retour
	 * d'abord : les JOIN de la connexion sont alors tous arrives. initialRoute
	 * reste jusque-la, sinon le premier salon affiche (switchBuffer) ecraserait
	 * l'adresse demandee.
	 */
	suivreRouteInitiale(client) {
		return client.ping().then(() => {
			this.initialRoute = null;
			this.handleWindowHashChange();
			// Salon introuvable : l'adresse redevient celle du salon affiche
			if (window.location.hash !== this.computeWindowHash()) {
				this.updateWindowHash();
			}
		}, () => {});
	}

	handleWindowHashChange() {
		if (window.location.hash === this.computeWindowHash()) {
			return;
		}

		let { host, entity } = parseWindowHash(window.location.hash);

		let serverID;
		if (host) {
			let bouncerNetID = this.findBouncerNetIDByHost(host);
			if (!bouncerNetID) {
				console.error(`No network found with host "${host}"`);
				return;
			}

			for (let [id, server] of this.state.servers) {
				if (server.bouncerNetID === bouncerNetID) {
					serverID = id;
					break;
				}
			}
		} else {
			for (let [id, server] of this.state.servers) {
				if (!server.bouncerNetID) {
					serverID = id;
					break;
				}
			}
		}

		let buf = State.getBuffer(this.state, { server: serverID, name: entity });
		if (!buf) {
			console.error(`No buffer found with entity "${entity || "<none>"}"`);
			return;
		}

		this.switchBuffer(buf.id);
	}

	componentDidMount() {
		this.baseTitle = document.title;
		this.selection.charger();
		setupKeybindings(this);
		window.addEventListener("focus", this.handleWindowFocus);
		window.addEventListener("hashchange", this.handleWindowHashChange);
		window.history.pushState(null, "");
		window.addEventListener("popstate", this.handlePopState);
		window.addEventListener("pagehide", this.handlePageHide);
		window.addEventListener("pageshow", this.handlePageShow);
		document.addEventListener("visibilitychange", this.handleVisibilite);
		if (window.Notification) {
			enregistrerServiceWorker().then((registration) => {
				this.notifier.registration = registration;
			});
		}
	}

	// Page quittee ou rechargee : QUIT au serveur, pour liberer le pseudo
	// avant la connexion suivante. pagehide plutot que beforeunload : il
	// part aussi sur mobile, et n'empeche pas le cache de navigation.
	handlePageHide() {
		for (let client of this.clients.values()) {
			client.quit();
		}
	}

	// Retour par le cache de navigation : la connexion est fermee, on
	// recharge le t'Chat.
	handlePageShow(event) {
		if (event.persisted) {
			window.location.reload();
		}
	}

	componentDidUpdate() {
		// D-068 : le menu « Réglages » suit le salon actif, et se ferme a la
		// perte du rang (deop, depart, expulsion), en le disant
		let r = this.state.reglages;
		if (!r) {
			return;
		}
		let actif = this.state.buffers.get(this.state.activeBuffer);
		if (!actif || actif.server !== r.server || actif.name !== r.name) {
			this.setState({ reglages: null });
			return;
		}
		if (!this.contexteReglages()) {
			this.setState({ reglages: null });
			this.showError(PLUS_DE_RANG);
			return;
		}
		this.lireListes();
	}

	/*
	 * D-068, lot C : les listes du menu, lues une fois a l'ouverture. b
	 * toujours, e pour un @, I si le salon est +i (connu une fois le 324
	 * arrive). Ensuite, les MODE recus les tiennent a jour.
	 */
	lireListes() {
		let ctx = this.contexteReglages();
		let r = this.state.reglages;
		if (!ctx || !r.listes) {
			return;
		}
		let { buf, client, rang } = ctx;
		let { server, name } = buf;
		for (let lettre of listesALire(rang, r.lu ? buf.modes : {})) {
			if (lettre in r.listes) {
				continue;
			}
			// Note tout de suite : un second appel avant le setState ne relance pas
			r.listes = { ...r.listes, [lettre]: null };
			this.majReglages(server, name, (x) => ({ listes: { ...x.listes, [lettre]: null } }));
			client.fetchListe(name, lettre).then((reponses) => {
				let entrees = reponses.map(lireEntree);
				this.majReglages(server, name, (x) => ({ listes: { ...x.listes, [lettre]: entrees } }));
			}, () => {
				this.majReglages(server, name, (x) => ({ listes: { ...x.listes, [lettre]: "erreur" } }));
			});
		}
	}

	/* Un MODE recu sur le salon du menu : ajouts et retraits dans les listes. */
	suivreListes(serverID, client, msg) {
		let r = this.state.reglages;
		if (!r || !r.listes || r.server !== serverID || client.cm(r.name) !== client.cm(msg.params[0])) {
			return;
		}
		let changements = [];
		irc.forEachChannelModeUpdate(msg, client.isupport, (mode, add, arg) => {
			if (["b", "e", "I"].includes(mode) && arg) {
				changements.push({ mode, add, arg });
			}
		});
		if (!changements.length) {
			return;
		}
		let date = Math.floor(Date.now() / 1000);
		let auteur = msg.prefix ? msg.prefix.name : null;
		this.majReglages(serverID, r.name, (x) => {
			let listes = { ...x.listes };
			for (let c of changements) {
				listes[c.mode] = appliquerListe(listes[c.mode], c.add, c.arg, auteur, date);
			}
			return { listes };
		});
	}

	/*
	 * Retirer une entree : le masque exact recu, par un MODE suivi ; la ligne
	 * ne disparait qu'a l'echo. Un mutisme leve previent la personne (D-059),
	 * apres l'echo. Les exemptions sont au @ seulement.
	 */
	retirerEntree(lettre, masque) {
		let ctx = this.contexteReglages();
		if (!ctx || !["b", "e", "I"].includes(lettre) || (lettre === "e" && ctx.rang !== "@")) {
			return;
		}
		let { buf, client } = ctx;
		let liste = this.state.reglages.listes[lettre];
		let cle = "liste:" + lettre + ":" + masque;
		if (!Array.isArray(liste) || !liste.some((e) => e.masque === masque) || this.state.reglages.envois[cle]) {
			return;
		}
		let { mode, notice } = commandesRetrait(buf.name, lettre, masque);
		this.envoyerSuivi(ctx, cle, mode, (issue) => {
			if (issue.echo && notice) {
				client.send(notice);
			}
		});
	}

	/* Exempter (@) ou inviter en permanence (salon +i) un compte. */
	ajouterEntree(lettre, pseudo) {
		let ctx = this.contexteReglages();
		if (!ctx) {
			return;
		}
		let { buf, rang } = ctx;
		if ((lettre === "e" && rang !== "@") || (lettre === "I" && !("i" in buf.modes))) {
			return;
		}
		let msg = commandeAjout(buf.name, lettre, pseudo);
		let cle = "ajout:" + lettre;
		if (!msg || this.state.reglages.envois[cle]) {
			return;
		}
		this.envoyerSuivi(ctx, cle, msg);
	}

	/* Envoi suivi d'une ligne du menu : en cours, puis refus ou rien. */
	envoyerSuivi(ctx, cle, msg, apres = () => {}) {
		let { buf, client } = ctx;
		let { server, name } = buf;
		this.majReglages(server, name, (r) => ({
			envois: { ...r.envois, [cle]: true },
			refus: { ...r.refus, [cle]: null },
		}));
		let fin = (issue) => this.majReglages(server, name, (r) => ({
			envois: { ...r.envois, [cle]: false },
			refus: { ...r.refus, [cle]: issue.refus || null },
		}));
		let envoi;
		try {
			envoi = client.sendLabeled(msg, this.labelsReglages);
		} catch (err) {
			fin({ refus: displayError(err) });
			return;
		}
		envoi.then((resultat) => {
			let issue = issueEnvoi(resultat);
			fin(issue);
			apres(issue);
		});
	}

	componentWillUnmount() {
		document.title = this.baseTitle;
		window.removeEventListener("focus", this.handleWindowFocus);
		window.removeEventListener("hashchange", this.handleWindowHashChange);
		window.removeEventListener("popstate", this.handlePopState);
		window.removeEventListener("pagehide", this.handlePageHide);
		window.removeEventListener("pageshow", this.handlePageShow);
		document.removeEventListener("visibilitychange", this.handleVisibilite);
		this.arreterPresence?.();
	}

	banniere() {
		if (this.state.error) {
			return html`
				<div id="error-msg" role="alert">
					${this.state.error}
					${" "}
					<button onClick=${this.handleDismissError}>×</button>
				</div>
			`;
		}
		if (this.state.restreint) {
			// Shun detecte (D-059) : persistant, sans croix. Revient des
			// qu'une autre banniere est fermee.
			return html`<div id="error-msg" role="alert">${RESTREINT}</div>`;
		}
		return null;
	}

	render() {
		// Le serveur a mis fin a la connexion, le pseudo reste pris, ou le
		// compte est suspendu (D-067)
		if (this.state.fin) {
			return html`<${Ecran} ...${this.state.fin}/>`;
		}
		// config.json en route, puis la premiere connexion : une seule attente
		if (this.state.loading || (!this.state.connectForm && !this.state.dejaConnecte)) {
			return html`<${Attente} panne=${Boolean(this.state.error)}/>${this.banniere()}`;
		}
		// Plus de formulaire de connexion : tout passe par SASL (D-056). Cet
		// ecran remplace celui de Gamja quand le t'Chat n'a pas d'identifiants
		// ou que le dernier serveur a ete ferme.
		if (this.state.connectForm) {
			return html`<${Ecran} ...${SANS_IDENTIFIANTS}/>`;
		}

		let activeBuffer = null, activeServer = null, activeBouncerNetwork = null;
		if (this.state.buffers.get(this.state.activeBuffer)) {
			activeBuffer = this.state.buffers.get(this.state.activeBuffer);
			activeServer = this.state.servers.get(activeBuffer.server);

			let bouncerNetID = activeServer.bouncerNetID;
			if (bouncerNetID) {
				activeBouncerNetwork = this.state.bouncerNetworks.get(bouncerNetID);
			}
		}

		let activeClient = null;
		if (activeBuffer) {
			activeClient = this.clients.get(activeBuffer.server);
		}

		// D-068 : % ou @ du salon actif, d'apres buf.members ; pour l'en-tete
		// (mobile) et la tete de la colonne des personnes
		let rang = null;
		if (activeBuffer && activeBuffer.type === BufferType.CHANNEL && activeBuffer.members && activeClient) {
			rang = rangSalon(activeBuffer.members.get(activeClient.nick));
		}

		let bufferHeader = null;
		if (activeBuffer) {
			let activeUser = null;
			if (activeBuffer.type === BufferType.NICK) {
				activeUser = activeServer.users.get(activeBuffer.name);
			}

			bufferHeader = html`
				<section id="buffer-header" role="banner">
					<${BufferHeader}
						buffer=${activeBuffer}
						server=${activeServer}
						user=${activeUser}
						bouncerNetwork=${activeBouncerNetwork}
						onChannelClick=${this.handleChannelClick}
						onToggleBufferList=${this.toggleBufferList}
						onToggleMemberList=${this.toggleMemberList}
						rang=${rang}
						reglagesOuverts=${Boolean(this.state.reglages)}
						onToggleReglages=${this.toggleReglages}
						pourToi=${totalPourToi(this.state.buffers.values())}
						memberCount=${activeBuffer && activeBuffer.members ? activeBuffer.members.size : undefined}
							canPart=${Array.from(this.state.buffers.values()).filter((b) => b.type === BufferType.CHANNEL).length > 1}
						onClose=${() => this.close(activeBuffer)}
						onJoin=${() => this.handleJoinClick(activeBuffer)}
						onReconnect=${() => this.reconnect()}
						onAddNetwork=${this.handleAddNetworkClick}
						onManageNetwork=${() => this.handleManageNetworkClick(activeBuffer.server)}
						onOpenSettings=${this.handleOpenSettingsClick}
					/>
				</section>
			`;
		}

		let memberList = null;
		if (activeBuffer && activeBuffer.type === BufferType.CHANNEL) {
			memberList = html`
				<section
					id="member-list"
					class=${this.state.openPanels.memberList ? "expand" : ""}
					role="complementary"
					aria-label="Liste des personnes"
				>
					<button
						class="expander"
						onClick=${this.toggleMemberList}
					>
						<span></span>
						<span></span>
					</button>
					<section>
						<section id="member-list-header">
							<${TeteColonne}
								name=${activeBuffer.name}
								nombre=${activeBuffer.members.size}
								rang=${rang}
								reglagesOuverts=${Boolean(this.state.reglages)}
								onToggleReglages=${this.toggleReglages}
							/>
						</section>
						<${MemberList}
							members=${activeBuffer.members}
							users=${activeServer.users}
							onNickClick=${this.handleNickClick}
						/>
					</section>
				</section>
			`;
		}

		let dialog = null;
		let dialogData = this.state.dialogData || {};
		let dialogBody;
		switch (this.state.dialog) {
		case "network":
			let isNew = !dialogData.id;
			let title = isNew ? "Ajouter un serveur" : "Modifier le serveur";
			dialog = html`
				<${Dialog} title=${title} onDismiss=${this.dismissDialog}>
					<${NetworkForm}
						onSubmit=${this.handleNetworkSubmit}
						onRemove=${this.handleNetworkRemove}
						params=${dialogData.params}
						autojoin=${dialogData.autojoin}
						isNew=${isNew}
					/>
				</>
			`;
			break;
		case "help":
			dialog = html`
				<${Dialog} title="Aide" onDismiss=${this.dismissDialog}>
					<${Help}/>
				</>
			`;
			break;
		case "motif":
			dialog = html`
				<${Dialog} title=${titreMotif(dialogData.action, dialogData.nick)} onDismiss=${this.dismissDialog}>
					<${MotifForm} action=${dialogData.action} nick=${dialogData.nick} onSubmit=${this.handleMotifSubmit}/>
				</>
			`;
			break;
		case "join":
			dialog = html`
				<${Dialog} title="Rejoindre un salon" onDismiss=${this.dismissDialog}>
					<${JoinForm} channel=${dialogData.channel} onSubmit=${this.handleJoinSubmit}/>
				</>
			`;
			break;
		case "auth":
			if (dialogData.loading) {
				dialogBody = html`<p>Logging in…</p>`;
			} else {
				dialogBody = html`
					<${AuthForm} username=${dialogData.username} onSubmit=${this.handleAuthSubmit}/>
				`;
			}
			dialog = html`
				<${Dialog} title="Connexion à ${getServerName(activeServer, activeBouncerNetwork)}" onDismiss=${this.dismissDialog}>
					${dialogBody}
				</>
			`;
			break;
		case "register":
			if (dialogData.loading) {
				dialogBody = html`<p>Création du compte…</p>`;
			} else {
				dialogBody = html`
					<${RegisterForm} emailRequired=${dialogData.emailRequired} onSubmit=${this.handleRegisterSubmit}/>
				`;
			}
			dialog = html`
				<${Dialog} title="Créer un compte sur ${getServerName(activeServer, activeBouncerNetwork)}" onDismiss=${this.dismissDialog}>
					${dialogBody}
				</>
			`;
			break;
		case "verify":
			if (dialogData.loading) {
				dialogBody = html`<p>Vérification du compte…</p>`;
			} else {
				dialogBody = html`
					<${VerifyForm} account=${dialogData.account} message=${dialogData.message} onSubmit=${this.handleVerifySubmit}/>
				`;
			}
			dialog = html`
				<${Dialog} title="Vérifier le compte sur ${getServerName(activeServer, activeBouncerNetwork)}" onDismiss=${this.dismissDialog}>
					${dialogBody}
				</>
			`;
			break;
		case "settings":
			dialog = html`
				<${Dialog} title="Paramètres" onDismiss=${this.dismissDialog}>
					<${SettingsForm}
						settings=${this.state.settings}
						showProtocolHandler=${dialogData.showProtocolHandler}
						onChange=${this.handleSettingsChange}
						onDisconnect=${this.handleSettingsDisconnect}
						onClose=${this.dismissDialog}
					/>
				</>
			`;
			break;
		case "switch":
			dialog = html`
				<${Dialog} title="Aller à un salon ou une conversation" onDismiss=${this.dismissDialog}>
					<${SwitcherForm}
						buffers=${this.state.buffers}
						servers=${this.state.servers}
						bouncerNetworks=${this.state.bouncerNetworks}
						onSubmit=${this.handleSwitchSubmit}/>
				</>
			`;
			break;
		}

		let nickMenu = null;
		if (this.state.nickMenu) {
			let mBuf = this.state.buffers.get(this.state.activeBuffer);
			let members = mBuf && mBuf.members ? mBuf.members : null;
			let selfNick = null;
			let syntaxe = null;
			if (mBuf) {
				let c = this.clients.get(mBuf.server);
				selfNick = c ? c.nick : null;
				if (c) {
					// Pour lire les salons du WHOIS : CHANTYPES et PREFIX du serveur
					syntaxe = {
						types: c.isupport.chanTypes(),
						prefixes: c.isupport.membershipModes().map((m) => m.prefix).join(""),
					};
				}
			}
			let lue = this.state.fiches.get(this.state.nickMenu.nick.toLowerCase());
			let serveurFiche = mBuf ? this.state.servers.get(mBuf.server) : null;
			let etatFiche = {
				fiche: lue ? lue.card : null,
				erreur: this.state.nickMenu.erreur,
				// D-084 : le message prive a un service, pour une connexion +o
				oper: Boolean(serveurFiche && serveurFiche.oper),
			};
			nickMenu = html`
				<${NickMenu}
					nick=${this.state.nickMenu.nick}
					x=${this.state.nickMenu.x}
					y=${this.state.nickMenu.y}
					selfMembership=${members && selfNick ? members.get(selfNick) : null}
					targetMembership=${members ? members.get(this.state.nickMenu.nick) : null}
					muet=${this.state.nickMenu.muet}
					centered=${this.state.nickMenu.centered}
					etat=${etatFiche}
					whois=${this.state.whois && this.state.whois.nick === this.state.nickMenu.nick ? this.state.whois : null}
					onAction=${this.handleNickMenuAction}
					onSalon=${this.allerSurSalon}
					syntaxe=${syntaxe}
					onClose=${this.closeNickMenu}
				/>
			`;
		}

		let reglagesSalon = null;
		let ctxReglages = this.contexteReglages();
		if (ctxReglages) {
			let { buf, client, rang, verrous } = ctxReglages;
			let r = this.state.reglages;
			reglagesSalon = html`
				<${SalonReglages}
					key=${buf.id}
					salon=${buf.name}
					rang=${rang}
					lu=${r.lu}
					modes=${buf.modes}
					verrous=${verrous}
					sujet=${buf.topic}
					creation=${buf.creation}
					topicLen=${client.isupport.topicLen()}
					envois=${r.envois}
					refus=${r.refus}
					noteSujet=${r.noteSujet}
					listes=${r.listes}
					maxList=${{ b: client.isupport.maxList("b"), e: client.isupport.maxList("e"), I: client.isupport.maxList("I") }}
					onRetirer=${this.retirerEntree}
					onAjouter=${this.ajouterEntree}
					onBasculer=${this.basculerReglage}
					onSujet=${this.envoyerSujet}
					onClose=${this.fermerReglages}
				/>
			`;
		}

		let chanListPanel = null;
		if (this.state.chanList) {
			let joined = new Set();
			for (let b of this.state.buffers.values()) {
				if (b.type === BufferType.CHANNEL) {
					joined.add(b.name.toLowerCase());
				}
			}
			chanListPanel = html`
				<${ChannelList}
					channels=${this.state.chanList.channels}
					loading=${this.state.chanList.loading}
					joinedNames=${joined}
					onJoin=${this.handleChannelListJoin}
					onClose=${this.closeChannelList}
				/>
			`;
		}

		let composerReadOnly = false;
		if (activeServer && activeServer.status !== ServerStatus.REGISTERED) {
			composerReadOnly = true;
		}

		let commandOnly = false;
		let privmsgMaxLen;
		if (activeBuffer && activeBuffer.type === BufferType.SERVER) {
			/* Page technique : on bascule sur un salon des qu'il y en a un. */
			let firstChannel = null;
			for (let b of this.state.buffers.values()) {
				if (b.type === BufferType.CHANNEL) {
					firstChannel = b.id;
					break;
				}
			}
			if (firstChannel) {
				queueMicrotask(() => this.switchBuffer(firstChannel));
			}
			commandOnly = true;
		} else if (activeBuffer) {
			let client = this.clients.get(activeBuffer.server);
			privmsgMaxLen = irc.getMaxPrivmsgLen(client.isupport, client.nick, activeBuffer.name);
		}

		let drawerBackdrop = null;
		if (this.state.openPanels.bufferList || this.state.openPanels.memberList) {
			drawerBackdrop = html`
				<div class="drawer-backdrop" onClick=${this.closeDrawers}></div>
			`;
		}

		let app = html`
			${drawerBackdrop}
			<section
				id="buffer-list"
				class=${this.state.openPanels.bufferList ? "expand" : ""}
			>
				<${BufferList}
					buffers=${this.state.buffers}
					servers=${this.state.servers}
					bouncerNetworks=${this.state.bouncerNetworks}
					activeBuffer=${this.state.activeBuffer}
					fiches=${this.state.fiches}
					onBufferClick=${this.handleBufferListClick}
					onBufferClose=${this.handleBufferListClose}
					onOpenChannelList=${this.openChannelList}
					permissionNotif=${this.state.permissionNotif}
					onNotifActiver=${this.handleNotifActiver}
				/>
				<button
					class="expander"
					onClick=${this.toggleBufferList}
				>
					<span></span>
					<span></span>
				</button>
			</section>
			${bufferHeader}
			<${ScrollManager}
				target=${this.buffer}
				stickTo=".logline"
				scrollKey=${this.state.activeBuffer}
				onScrollTop=${this.handleBufferScrollTop}
			>
				<section id="buffer" ref=${this.buffer} tabindex="-1" role="log">
					<${Buffer}
						buffer=${activeBuffer}
						server=${activeServer}
						settings=${this.state.settings}
						onChannelClick=${this.handleChannelClick}
						onNickClick=${this.handleNickClick}
						onAuthClick=${() => this.handleAuthClick(activeBuffer.server)}
						onRegisterClick=${() => this.handleRegisterClick(activeBuffer.server)}
						onVerifyClick=${this.handleVerifyClick}
						onNotifActiver=${this.handleNotifActiver}
						onNotifRefuser=${this.handleNotifRefuser}
					/>
				</section>
			</>
			${memberList}
			<${Composer}
				ref=${this.composer}
				client=${activeClient}
				readOnly=${composerReadOnly}
				onSubmit=${this.handleComposerSubmit}
				onError=${this.showError}
				autocomplete=${this.autocomplete}
				commandOnly=${commandOnly}
				maxLen=${privmsgMaxLen}
			/>
			${dialog}
			${this.banniere()}
			${nickMenu}
			${reglagesSalon}
			${chanListPanel}
		`;

		return html`
			<${SettingsContext.Provider} value=${this.state.settings}>
				${app}
			</>
		`;
	}
}
